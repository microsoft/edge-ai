Describe 'SHA staleness reporting' -Tag 'Unit' {
    BeforeAll {
        $script:SutPath = (Resolve-Path (Join-Path $PSScriptRoot '../Test-SHAStaleness.ps1')).Path
        . $script:SutPath `
            -OutputFormat 'json' `
            -LogPath (Join-Path $TestDrive 'staleness.log') `
            -OutputPath (Join-Path $TestDrive 'stale.json') `
            -ExitOnFailure $false
    }

    BeforeEach {
        $script:StaleDependencies = @()
        Mock Invoke-RestMethod { throw 'Network access must be mocked in staleness tests' }
        Mock Invoke-WebRequest { throw 'Registry access must be mocked in staleness tests' }
    }

    It 'detects a stale Docker Hub manifest digest with deterministic responses' {
        Mock Invoke-RestMethod {
            [pscustomobject]@{ token = 'registry-token' }
        }
        Mock Invoke-WebRequest {
            [pscustomobject]@{
                Headers = @{ 'Docker-Content-Digest' = 'sha256:newdigest' }
            }
        }

        $result = Get-DockerHubManifestDigest `
            -Repository 'library/ubuntu' `
            -Tag '24.04' `
            -CurrentDigest 'sha256:olddigest'

        $result.IsStale | Should -BeTrue
        $result.LatestDigest | Should -Be 'sha256:newdigest'
        Should -Invoke Invoke-RestMethod -Times 1 -Exactly
        Should -Invoke Invoke-WebRequest -Times 1 -Exactly
    }

    It 'normalizes Docker Hub image references and avoids unsupported registries' {
        Mock Get-DockerHubManifestDigest {
            @{
                CurrentDigest = $CurrentDigest
                LatestDigest  = 'sha256:new'
                IsStale       = $true
                Message       = 'mock'
            }
        }

        $dockerHub = Get-DockerImageLatestDigest `
            -ImageName 'ubuntu:24.04' `
            -CurrentDigest 'sha256:old'
        $mcr = Get-DockerImageLatestDigest `
            -ImageName 'mcr.microsoft.com/example/service:1' `
            -CurrentDigest 'sha256:old'

        $dockerHub.IsStale | Should -BeTrue
        Should -Invoke Get-DockerHubManifestDigest `
            -ParameterFilter { $Repository -eq 'library/ubuntu' -and $Tag -eq '24.04' } `
            -Times 1 `
            -Exactly
        $mcr.IsStale | Should -BeFalse
        $mcr.LatestDigest | Should -Be 'unknown'
    }

    It 'records stale GitHub Actions from fixture workflows without live calls' {
        $workflowDir = Join-Path $TestDrive '.github/workflows'
        New-Item -ItemType Directory -Path $workflowDir -Force | Out-Null
        $sha = 'a' * 40
        "jobs:`n  test:`n    steps:`n      - uses: owner/action@$sha" |
            Set-Content -Path (Join-Path $workflowDir 'ci.yml')
        Mock Get-BulkGitHubActionsStalenesss {
            @(
                @{
                    ActionRepo  = 'owner/action'
                    CurrentSHA  = $ShaToActionMap.Keys | Select-Object -First 1
                    LatestSHA   = 'b' * 40
                    DaysOld     = 91
                    IsStale     = $true
                    File        = (Join-Path $TestDrive '.github/workflows/ci.yml')
                }
            )
        }
        Push-Location $TestDrive
        try {
            Test-GitHubActionsForStaleness
        }
        finally {
            Pop-Location
        }

        $script:StaleDependencies | Should -HaveCount 1
        $script:StaleDependencies[0].Type | Should -Be 'GitHubAction'
        $script:StaleDependencies[0].Severity | Should -Be 'High'
    }

    It 'records stale Docker and shell-script references from TestDrive fixtures' {
        $digest = 'c' * 64
        "FROM ubuntu:24.04@sha256:$digest" |
            Set-Content -Path (Join-Path $TestDrive 'Dockerfile')
        '#!/bin/sh
# TODO: Pin external/tool - https://example.test/tool
echo ok' | Set-Content -Path (Join-Path $TestDrive 'install.sh')
        Mock Get-DockerImageLatestDigest {
            @{
                IsStale      = $true
                LatestDigest = 'sha256:new'
                Message      = 'digest differs'
            }
        }

        Push-Location $TestDrive
        try {
            Test-DockerImagesForStaleness
            Test-ShellScriptsForStaleness
        }
        finally {
            Pop-Location
        }

        $script:StaleDependencies.Type | Should -Contain 'DockerImage'
        $script:StaleDependencies.Type | Should -Contain 'ShellScriptDependency'
        $script:StaleDependencies.Count | Should -Be 2
    }

    It 'writes JSON and emits CI summary formats' {
        $dependencies = @(
            [pscustomobject]@{
                Type     = 'DockerImage'
                File     = 'Dockerfile'
                Name     = 'ubuntu:24.04'
                Severity = 'Medium'
                Message  = 'digest differs'
            }
        )
        $outputPath = Join-Path $TestDrive 'report/stale.json'

        Write-OutputResult `
            -Dependencies $dependencies `
            -OutputFormat 'json' `
            -OutputPath $outputPath
        $github = @(Write-OutputResult `
                -Dependencies $dependencies `
                -OutputFormat 'github' `
                -OutputPath $outputPath)
        $summary = @(Write-OutputResult `
                -Dependencies $dependencies `
                -OutputFormat 'Summary' `
                -OutputPath $outputPath)

        $json = Get-Content -Path $outputPath -Raw | ConvertFrom-Json
        $json.TotalStaleItems | Should -Be 1
        $github | Should -Contain '::error::Found 1 stale dependencies that may pose security risks'
        $summary | Should -Contain 'DockerImage: 1'
    }
}
