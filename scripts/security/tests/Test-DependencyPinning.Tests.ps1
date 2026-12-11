Describe 'Dependency pinning compliance' -Tag 'Unit' {
    BeforeAll {
        $script:SutPath = (Resolve-Path (Join-Path $PSScriptRoot '../Test-DependencyPinning.ps1')).Path
        . $script:SutPath `
            -Path $TestDrive `
            -Format 'json' `
            -OutputPath (Join-Path $TestDrive 'dependency-report.json')
    }

    BeforeEach {
        Mock Invoke-RestMethod { throw 'Dependency remediation must not use the network in tests' }
    }

    It 'distinguishes immutable references by dependency ecosystem' {
        Test-SHAPinning `
            -Version ('a' * 40) `
            -Type 'github-actions' |
            Should -BeTrue
        Test-SHAPinning `
            -Version ('sha256:' + ('b' * 64)) `
            -Type 'docker' |
            Should -BeTrue
        Test-SHAPinning -Version 'v4' -Type 'github-actions' |
            Should -BeFalse
    }

    It 'records unpinned workflow and Docker dependencies from fixtures' {
        $workflow = Join-Path $TestDrive 'workflow.yml'
        "steps:`n  - uses: owner/action@v4" |
            Set-Content -Path $workflow
        $dockerfile = Join-Path $TestDrive 'Dockerfile.fixture'
        'FROM ubuntu:24.04' | Set-Content -Path $dockerfile

        $actionViolations = @(Get-DependencyViolation -FileInfo @{
                Path         = $workflow
                Type         = 'github-actions'
                RelativePath = 'workflow.yml'
            })
        $dockerViolations = @(Get-DependencyViolation -FileInfo @{
                Path         = $dockerfile
                Type         = 'docker'
                RelativePath = 'Dockerfile.fixture'
            })

        $actionViolations | Should -HaveCount 1
        $actionViolations[0].Name | Should -Be 'owner/action'
        $actionViolations[0].Severity | Should -Be 'High'
        $dockerViolations | Should -HaveCount 1
        $dockerViolations[0].Name | Should -Be 'ubuntu'
        $dockerViolations[0].Severity | Should -Be 'Medium'
    }

    It 'requires Cargo.lock and keeps remediation network-free by default' {
        $cargoDir = Join-Path $TestDrive 'src/fixture'
        New-Item -ItemType Directory -Path $cargoDir -Force | Out-Null
        $cargoFile = Join-Path $cargoDir 'Cargo.toml'
        "[package]`nname = 'fixture'`nversion = '0.1.0'" |
            Set-Content -Path $cargoFile

        $violations = @(Get-DependencyViolation -FileInfo @{
                Path         = $cargoFile
                Type         = 'rust-cargo'
                RelativePath = 'src/fixture/Cargo.toml'
            })

        $violations | Should -HaveCount 1
        $violations[0].Name | Should -Be 'Cargo.lock'
        Get-RemediationSuggestion -Violation $violations[0] |
            Should -Match "cargo generate-lockfile"
        Should -Invoke Invoke-RestMethod -Times 0 -Exactly
    }

    It 'builds a truthful report and exports JSON, SARIF, CSV, and Markdown' {
        $violation = [DependencyViolation]::new()
        $violation.File = 'workflow.yml'
        $violation.Line = 2
        $violation.Type = 'github-actions'
        $violation.Name = 'owner/action'
        $violation.Version = 'v4'
        $violation.CurrentRef = 'uses: owner/action@v4'
        $violation.Severity = 'High'
        $violation.Description = 'Unpinned action'
        $violation.Remediation = 'Pin it'
        $report = Get-ComplianceReportData `
            -Violations @($violation) `
            -ScannedFiles @(@{ RelativePath = 'workflow.yml' }) `
            -ScanPath $TestDrive

        $report.TotalDependencies | Should -Be 1
        $report.UnpinnedDependencies | Should -Be 1
        $report.ComplianceScore | Should -Be 0
        $report.Summary.'github-actions'.High | Should -Be 1

        $base = Join-Path $TestDrive 'exports'
        New-Item -ItemType Directory -Path $base -Force | Out-Null
        Export-ComplianceReport `
            -Report $report `
            -Format 'json' `
            -OutputPath (Join-Path $base 'report.json')
        Export-ComplianceReport `
            -Report $report `
            -Format 'sarif' `
            -OutputPath (Join-Path $base 'report.sarif')
        Export-ComplianceReport `
            -Report $report `
            -Format 'csv' `
            -OutputPath (Join-Path $base 'report.csv')
        Export-ComplianceReport `
            -Report $report `
            -Format 'markdown' `
            -OutputPath (Join-Path $base 'report.md')

        (Get-Content -Raw (Join-Path $base 'report.json') |
                ConvertFrom-Json).ComplianceScore | Should -Be 0
        (Get-Content -Raw (Join-Path $base 'report.sarif') |
                ConvertFrom-Json).version | Should -Be '2.1.0'
        Get-Content -Raw (Join-Path $base 'report.csv') |
            Should -Match 'owner/action'
        Get-Content -Raw (Join-Path $base 'report.md') |
            Should -Match '# Dependency Pinning Compliance Report'
    }
}
