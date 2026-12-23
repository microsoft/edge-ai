Describe 'Changed Pester test discovery' -Tag 'Unit' {
    BeforeAll {
        $script:ChangedTestsSut = (Resolve-Path (Join-Path $PSScriptRoot 'Get-ChangedTestFiles.ps1')).Path
        Mock git { throw 'Git access must be mocked' }
        . $script:ChangedTestsSut
    }

    BeforeEach {
        Mock git {
            $global:LASTEXITCODE = 0
            @()
        }
    }

    It 'loads without resolving the repository or running Git' {
        Get-Command Get-ChangedTestFile -ErrorAction Stop |
            Should -Not -BeNullOrEmpty
        Should -Invoke git -Times 0 -Exactly
    }

    It 'discovers existing tests by case-compatible filename patterns' {
        $testRoot = Join-Path $TestDrive 'discovery-branch'
        New-Item -ItemType Directory -Path (Join-Path $testRoot 'scripts/unit') -Force | Out-Null
        New-Item -ItemType Directory -Path (Join-Path $testRoot 'scripts/lib') -Force | Out-Null
        Set-Content -LiteralPath (Join-Path $testRoot 'scripts/unit/alpha.Tests.ps1') -Value '# test'
        Set-Content -LiteralPath (Join-Path $testRoot 'scripts/lib/beta.tests.ps1') -Value '# test'
        Set-Content -LiteralPath (Join-Path $testRoot 'scripts/lib/readme.md') -Value '# not a test'

        $script:GitArguments = @()
        Mock git {
            $script:GitArguments = @($args)
            $global:LASTEXITCODE = 0
            @(
                'scripts/unit/alpha.Tests.ps1',
                'scripts/lib/beta.tests.ps1',
                'scripts/lib/readme.md',
                'scripts/unit/missing.Tests.ps1'
            )
        }

        Push-Location $testRoot
        try {
            $files = @(Get-ChangedTestFile -BaseBranch 'origin/release')
        }
        finally {
            Pop-Location
        }

        $files | Should -HaveCount 2
        $files.Path | Should -Contain (Join-Path $testRoot 'scripts/unit/alpha.Tests.ps1')
        $files.Path | Should -Contain (Join-Path $testRoot 'scripts/lib/beta.tests.ps1')
        $script:GitArguments | Should -Be @(
            'diff',
            '--name-only',
            '--diff-filter=d',
            'origin/release...HEAD'
        )
    }

    It 'uses immutable base and head refs for range mode' {
        $testRoot = Join-Path $TestDrive 'discovery-range'
        New-Item -ItemType Directory -Path (Join-Path $testRoot 'scripts') -Force | Out-Null
        Set-Content -LiteralPath (Join-Path $testRoot 'scripts/range.Tests.ps1') -Value '# test'

        $script:GitArguments = @()
        Mock git {
            $script:GitArguments = @($args)
            $global:LASTEXITCODE = 0
            @('scripts/range.Tests.ps1')
        }

        Push-Location $testRoot
        try {
            $files = @(Get-ChangedTestFile `
                    -ChangeMode 'range' `
                    -BaseSha '1111111' `
                    -HeadSha '2222222')
        }
        finally {
            Pop-Location
        }

        $files | Should -HaveCount 1
        $script:GitArguments | Should -Be @(
            'diff',
            '--name-only',
            '--diff-filter=d',
            '1111111',
            '2222222'
        )
    }

    It 'rejects incomplete range input and failed Git comparisons' {
        {
            Get-ChangedTestFile -ChangeMode 'range' -BaseSha '1111111'
        } | Should -Throw -ExpectedMessage '*Range mode requires both BaseSha and HeadSha*'

        Mock git {
            $global:LASTEXITCODE = 1
            @('ignored')
        }

        {
            Get-ChangedTestFile -BaseBranch 'origin/main'
        } | Should -Throw -ExpectedMessage "*Failed to resolve changed tests using 'branch' mode*"
    }

    It 'returns an empty result when no tracked test changes exist' {
        $files = @(Get-ChangedTestFile -BaseBranch 'origin/main')

        $files | Should -HaveCount 0
        Should -Invoke git -Times 1 -Exactly
    }
}

Describe 'Pester configuration behavior' -Tag 'Unit' {
    BeforeAll {
        $script:ConfigPath = (Resolve-Path (Join-Path $PSScriptRoot 'pester.config.ps1')).Path
    }

    It 'configures normal local discovery without coverage' {
        $config = & $script:ConfigPath `
            -OutputPath (Join-Path $TestDrive 'normal-results') `
            -Path @('scripts/github', 'scripts/linting')

        $config.Run.Path.Value | Should -Be @('scripts/github', 'scripts/linting')
        $config.Run.Exit.Value | Should -BeFalse
        $config.Run.PassThru.Value | Should -BeTrue
        $config.Output.Verbosity.Value | Should -Be 'Normal'
        $config.TestResult.Enabled.Value | Should -BeTrue
        $config.TestResult.OutputFormat.Value | Should -Be 'NUnitXml'
        $config.TestResult.OutputPath.Value |
            Should -Be (Join-Path $TestDrive 'normal-results/test-results.xml')
        $config.CodeCoverage.Enabled.Value | Should -BeFalse
        $config.Filter.ExcludeTag.Value | Should -Be @('Integration', 'Slow')
    }

    It 'configures detailed CI JaCoCo coverage for the selected paths' {
        $config = & $script:ConfigPath `
            -CI `
            -CodeCoverage `
            -OutputPath (Join-Path $TestDrive 'ci-results') `
            -Path @('scripts/dev-tools', 'scripts/tests')

        $config.Output.Verbosity.Value | Should -Be 'Detailed'
        $config.CodeCoverage.Enabled.Value | Should -BeTrue
        $config.CodeCoverage.OutputFormat.Value | Should -Be 'JaCoCo'
        $config.CodeCoverage.OutputPath.Value |
            Should -Be (Join-Path $TestDrive 'ci-results/coverage.xml')
        $config.CodeCoverage.Path.Value |
            Should -Be @('scripts/dev-tools', 'scripts/tests')
    }
}
