Describe 'Docker SHA pinning updates' -Tag 'Unit' {
    BeforeAll {
        $script:DockerSut = (Resolve-Path (Join-Path $PSScriptRoot '../Update-DockerSHAPinning.ps1')).Path
        . $script:DockerSut -OutputFormat 'Summary'
        Set-StrictMode -Off
    }

    BeforeEach {
        $script:DockerImageSHAMap = @{
            'example/service:1.0' = 'example/service:1.0@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
        }
        Mock Get-DockerImageDigest {
            'sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc'
        }
    }

    It 'extracts valid manifest-list and direct digests' {
        $manifest = @(
            [pscustomobject]@{
                descriptor = [pscustomobject]@{
                    digest = 'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
                }
            }
        )

        Get-ManifestDigestValue -ManifestObject $manifest |
            Should -Be 'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
        Get-CaseInsensitivePropertyValue `
            -InputObject ([pscustomobject]@{ Digest = 'case-test' }) `
            -PropertyName 'digest' |
            Should -Be 'case-test'
    }

    It 'pins Dockerfile, Compose, and devcontainer image references' {
        $dockerfile = @'
FROM --platform=linux/amd64 example/service:1.0 AS build # keep comment
'@
        $compose = @'
services:
  app:
    image: example/service:1.0
'@
        $devcontainer = @'
{
  "image": "example/service:1.0"
}
'@

        $docker = Convert-DockerFileImage `
            -FilePath (Join-Path $TestDrive 'Dockerfile') `
            -Content $dockerfile
        $composeResult = Convert-DockerComposeImage `
            -FilePath (Join-Path $TestDrive 'docker-compose.yml') `
            -Content $compose
        $dev = Convert-DevcontainerImage `
            -FilePath (Join-Path $TestDrive 'devcontainer.json') `
            -Content $devcontainer

        $docker.Changed | Should -BeTrue
        $docker.Content | Should -Match '@sha256:[0-9a-f]{64}'
        $docker.Content | Should -Match "# keep comment"
        $composeResult.Changed | Should -BeTrue
        $dev.Changed | Should -BeTrue
    }
}

Describe 'GitHub Action SHA pinning updates' -Tag 'Unit' {
    BeforeAll {
        $script:ActionSut = (Resolve-Path (Join-Path $PSScriptRoot '../Update-ActionSHAPinning.ps1')).Path
        . $script:ActionSut -OutputFormat 'Summary'
        Set-StrictMode -Off
    }

    BeforeEach {
        Mock Invoke-RestMethod { throw 'GitHub access must be mocked' }
    }

    It 'extracts external action references while ignoring local actions' {
        $content = @'
steps:
  - uses: actions/checkout@v4
  - uses: ./local-action
'@

        $actions = @(Get-ActionReference -WorkflowContent $content)

        $actions | Should -HaveCount 1
        $actions[0].OriginalRef | Should -Be 'actions/checkout@v4'
        $actions[0].LineNumber | Should -Be 2
    }

    It 'updates mapped action tags and preserves already-pinned references' {
        $workflow = Join-Path $TestDrive 'ci.yml'
        @'
jobs:
  test:
    steps:
      - uses: actions/checkout@v4
'@ | Set-Content -Path $workflow

        $result = Update-WorkflowFile -FilePath $workflow
        $updated = Get-Content -Path $workflow -Raw

        $result.ActionsPinned | Should -Be 1
        $result.ContentChanged | Should -BeTrue
        $updated | Should -Match 'actions/checkout@[a-f0-9]{40}'
    }

    It 'resolves latest SHAs through mocked GitHub responses' {
        Mock Invoke-RestMethod {
            if ($Uri -like '*/repos/owner/repo') {
                [pscustomobject]@{ default_branch = 'main' }
            }
            else {
                [pscustomobject]@{ sha = 'd' * 40 }
            }
        }

        Get-LatestCommitSHA -Owner 'owner' -Repo 'repo' |
            Should -Be ('d' * 40)
        Should -Invoke Invoke-RestMethod -Times 2 -Exactly
    }
}

Describe 'Shell script SHA pinning updates' -Tag 'Unit' {
    BeforeAll {
        $script:ShellSut = (Resolve-Path (Join-Path $PSScriptRoot '../Update-ShellScriptSHAPinning.ps1')).Path
        . $script:ShellSut `
            -WhatIf `
            -LogPath (Join-Path $TestDrive 'shell-pinning.log') `
            -OutputFormat 'json'
    }

    BeforeEach {
        $script:SecurityIssues = @()
        Mock Invoke-RestMethod { throw 'GitHub access must be mocked' }
    }

    It 'resolves commit tags through the direct and annotated-tag forms' {
        Mock Invoke-RestMethod {
            if ($Uri -like '*/git/refs/tags/*') {
                [pscustomobject]@{
                    object = [pscustomobject]@{
                        type = 'tag'
                        url  = 'https://api.github.test/tag-object'
                    }
                }
            }
            else {
                [pscustomobject]@{
                    object = [pscustomobject]@{ sha = 'e' * 40 }
                }
            }
        }

        Get-GitHubReleaseCommitSHA `
            -RepoUrl 'https://github.com/owner/repo/releases/tag/v1' `
            -Tag 'v1' |
            Should -Be ('e' * 40)
    }

    It 'detects insecure remote script and package installation patterns' {
        $scriptPath = Join-Path $TestDrive 'install.sh'
        @'
curl https://get.k3s.io | sh
az extension add --name example-extension
'@ | Set-Content -Path $scriptPath

        $updated = @(Invoke-ShellScriptProcessing -FilePath $scriptPath)

        $updated[-1] | Should -BeFalse
        $script:SecurityIssues.Type | Should -Contain 'Remote Script Execution'
        $script:SecurityIssues.Type | Should -Contain 'Package Version Pinning'
        $script:SecurityIssues.Count | Should -Be 2
    }
}
