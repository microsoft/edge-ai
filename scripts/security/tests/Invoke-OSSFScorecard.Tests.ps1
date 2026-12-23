Describe 'OSSF Scorecard integration' -Tag 'Unit' {
    BeforeAll {
        $script:SutPath = (Resolve-Path (Join-Path $PSScriptRoot '../Invoke-OSSFScorecard.ps1')).Path
        . $script:SutPath `
            -Repository 'microsoft/edge-ai' `
            -Token 'token-1' `
            -Format 'json' `
            -OutputPath (Join-Path $TestDrive 'scorecard.json')
    }

    BeforeEach {
        Remove-Item Env:GITHUB_AUTH_TOKEN -ErrorAction SilentlyContinue
        Remove-Item Env:GITHUB_ACTIONS -ErrorAction SilentlyContinue
        Remove-Item Env:GITHUB_OUTPUT -ErrorAction SilentlyContinue
        Remove-Item Env:TF_BUILD -ErrorAction SilentlyContinue
    }

    It 'uses explicit repository and token configuration without network access' {
        Get-RepositoryInfo | Should -Be 'microsoft/edge-ai'
        Initialize-GitHubToken | Should -Be 'token-1'
    }

    It 'runs a fixture scorecard executable and writes parsed JSON results' {
        $fixture = Join-Path $TestDrive 'fake-scorecard.ps1'
        @'
$global:LASTEXITCODE = 0
Write-Output '{"score":8.4,"date":"2026-12-10","scorecard":{"version":"fixture"},"checks":[{"name":"Pinned-Dependencies","score":10}]}'
'@ | Set-Content -Path $fixture

        $result = Invoke-ScorecardAnalysis `
            -ScorecardPath $fixture `
            -RepoToAnalyze 'microsoft/edge-ai' `
            -GitHubToken 'token-1' `
            -Format $Format `
            -OutputPath $OutputPath `
            -Branch $Branch `
            -Checks $Checks

        ($result | ConvertFrom-Json).score | Should -Be 8.4
        (Get-Content -Path $OutputPath -Raw | ConvertFrom-Json).score |
            Should -Be 8.4
        Test-Path Env:GITHUB_AUTH_TOKEN | Should -BeFalse
    }

    It 'fails explicitly when the fixture executable reports a tool failure' {
        $fixture = Join-Path $TestDrive 'failed-scorecard.ps1'
        @'
$global:LASTEXITCODE = 2
Write-Output 'failure'
'@ | Set-Content -Path $fixture

        {
            Invoke-ScorecardAnalysis `
                -ScorecardPath $fixture `
                -RepoToAnalyze 'microsoft/edge-ai' `
                -GitHubToken '' `
                -Format $Format `
                -OutputPath $OutputPath `
                -Branch $Branch `
                -Checks $Checks
        } | Should -Throw -ExpectedMessage '*exit code: 2*'
    }

    It 'exports GitHub Actions result paths and artifact copies' {
        $results = Join-Path $TestDrive 'scorecard-results.json'
        '{"score":9}' | Set-Content -Path $results
        $githubOutput = Join-Path $TestDrive 'github-output.txt'
        $env:GITHUB_ACTIONS = 'true'
        $env:GITHUB_OUTPUT = $githubOutput

        Push-Location $TestDrive
        try {
            Export-ScorecardArtifact -ResultsPath $results
        }
        finally {
            Pop-Location
        }

        Get-Content -Path $githubOutput -Raw |
            Should -Match 'scorecard-results='
        Test-Path (Join-Path $TestDrive 'scorecard-artifacts/scorecard-results.json') |
            Should -BeTrue
    }

    It 'does not create artifacts for absent reports' {
        { Export-ScorecardArtifact -ResultsPath (Join-Path $TestDrive 'missing.json') } |
            Should -Not -Throw
    }
}
