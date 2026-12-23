[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSReviewUnusedParameter', '', Justification = 'The Install-Module stub preserves the cmdlet signature for parameter-bound mocking.')]
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSAvoidOverwritingBuiltInCmdlets', '', Justification = 'The Install-Module definition is a guarded Pester fallback stub only.')]
param()

Describe 'PSScriptAnalyzer command wrapper' -Tag 'Unit' {
    BeforeAll {
        Import-Module (Join-Path $PSScriptRoot '../ci/Modules/CIHelpers.psm1') -Force
        Import-Module (Join-Path $PSScriptRoot 'Modules/LintingHelpers.psm1') -Force
        $script:AnalyzerSut = (Resolve-Path (Join-Path $PSScriptRoot 'Invoke-PSScriptAnalyzer.ps1')).Path

        if (-not (Get-Command Install-Module -ErrorAction SilentlyContinue)) {
            function Install-Module {
                [CmdletBinding()]
                param(
                    [string]$Name,
                    [string]$RequiredVersion,
                    [switch]$Force,
                    [string]$Scope,
                    [switch]$AllowClobber
                )
            }
            $script:InstallModuleStubbed = $true
        }

        Mock Import-Module
        Mock Install-Module
        . $script:AnalyzerSut
    }

    AfterAll {
        if ($script:InstallModuleStubbed) {
            Remove-Item Function:\Install-Module -ErrorAction SilentlyContinue
        }
    }

    BeforeEach {
        Mock Invoke-PSScriptAnalyzerFile
        Mock Write-CIStepSummary
        Mock Set-CIOutput
        Mock Write-CIAnnotation
    }

    It 'loads without importing or installing analyzer modules' {
        Get-Command Invoke-PSScriptAnalyzerLint -ErrorAction Stop |
            Should -Not -BeNullOrEmpty
        Should -Invoke Import-Module -Times 0 -Exactly
        Should -Invoke Install-Module -Times 0 -Exactly
    }

    It 'initializes local helpers and installs only a missing analyzer' {
        Mock Get-Module { $null }
        Mock Import-Module
        Mock Install-Module

        Initialize-PSScriptAnalyzer

        Should -Invoke Import-Module -Times 3 -Exactly
        Should -Invoke Install-Module -Times 1 -Exactly -ParameterFilter {
            $Name -eq 'PSScriptAnalyzer' -and $RequiredVersion -eq '1.23.0'
        }
        Should -Invoke Import-Module -Times 1 -Exactly -ParameterFilter {
            $Name -eq 'PSScriptAnalyzer' -and $RequiredVersion -eq '1.23.0'
        }
    }

    It 'selects changed files only when requested' {
        Mock Get-ChangedFilesFromGit { @('changed.ps1') }
        Mock Get-FilesRecursive { @('all.ps1', 'other.psm1') }

        @(Get-PSScriptAnalyzerFile -ChangedOnly) | Should -Be @('changed.ps1')
        @(Get-PSScriptAnalyzerFile) | Should -Be @('all.ps1', 'other.psm1')
        Should -Invoke Get-ChangedFilesFromGit -Times 1 -Exactly -ParameterFilter {
            $Extension -contains '.ps1' -and $Extension -contains '.psm1'
        }
        Should -Invoke Get-FilesRecursive -Times 1 -Exactly
    }

    It 'preserves analyzer results while isolating internal analyzer failures' {
        Mock Invoke-PSScriptAnalyzerFile {
            if ($Path -eq 'broken.ps1') {
                throw 'synthetic analyzer failure'
            }

            [pscustomobject]@{
                RuleName = 'PSUseFixture'
                Severity = 'Warning'
            }
        }

        $scan = Invoke-PSScriptAnalyzerScan `
            -Files @('good.ps1', 'broken.ps1') `
            -SettingsPath 'settings.psd1'

        $scan.Results | Should -HaveCount 1
        $scan.Results[0].RuleName | Should -Be 'PSUseFixture'
        $scan.CrashedFiles | Should -Be @('broken.ps1')
        Should -Invoke Invoke-PSScriptAnalyzerFile -Times 2 -Exactly
    }

    It 'maps analyzer severities to CI annotation levels' {
        ConvertTo-PSScriptAnalyzerAnnotationLevel -Severity 'Error' |
            Should -Be 'Error'
        ConvertTo-PSScriptAnalyzerAnnotationLevel -Severity 'Warning' |
            Should -Be 'Warning'
        ConvertTo-PSScriptAnalyzerAnnotationLevel -Severity 'Information' |
            Should -Be 'Notice'
        ConvertTo-PSScriptAnalyzerAnnotationLevel -Severity 'Unknown' |
            Should -Be 'Notice'
    }

    It 'writes deterministic JSON, annotations, summary counts, and CI output' {
        $results = @(
            [pscustomobject]@{
                RuleName   = 'RuleError'
                Message    = 'Error finding'
                Severity   = 'Error'
                ScriptPath = 'one.ps1'
                Line       = 4
                Column     = 2
            },
            [pscustomobject]@{
                RuleName   = 'RuleWarning'
                Message    = 'Warning finding'
                Severity   = 'Warning'
                ScriptPath = 'two.ps1'
                Line       = 8
                Column     = 1
            },
            [pscustomobject]@{
                RuleName   = 'RuleInfo'
                Message    = 'Information finding'
                Severity   = 'Information'
                ScriptPath = 'three.ps1'
                Line       = 12
                Column     = 3
            }
        )
        $script:CapturedSummary = $null
        Mock Write-CIStepSummary { $script:CapturedSummary = $Content }
        $outputPath = Join-Path $TestDrive 'lint-results'

        $report = Write-PSScriptAnalyzerReport `
            -Results $results `
            -Files @('one.ps1', 'two.ps1', 'three.ps1') `
            -OutputPath $outputPath

        $report.ErrorCount | Should -Be 1
        $report.WarningCount | Should -Be 1
        $report.InformationCount | Should -Be 1
        $report.TotalCount | Should -Be 3
        $script:CapturedSummary | Should -Match 'Files scanned: 3'
        (Get-Content (Join-Path $outputPath 'psscriptanalyzer-results.json') -Raw |
                ConvertFrom-Json) | Should -HaveCount 3
        Should -Invoke Write-CIAnnotation -Times 3 -Exactly
        Should -Invoke Set-CIOutput -Times 1 -Exactly -ParameterFilter {
            $Name -eq 'has-findings' -and $Value -eq 'true'
        }
    }

    It 'returns success without scanning when changed-only mode has no files' {
        Mock Initialize-PSScriptAnalyzer
        Mock Get-PSScriptAnalyzerFile { @() }

        Invoke-PSScriptAnalyzerLint `
            -ChangedOnly `
            -SettingsPath 'settings.psd1' `
            -OutputPath (Join-Path $TestDrive 'empty-results') |
            Should -Be 0

        Should -Invoke Initialize-PSScriptAnalyzer -Times 1 -Exactly
        Should -Invoke Invoke-PSScriptAnalyzerFile -Times 0 -Exactly
        Should -Invoke Set-CIOutput -Times 1 -Exactly -ParameterFilter {
            $Name -eq 'has-findings' -and $Value -eq 'false'
        }
    }

    It 'returns failure for findings unless soft-fail is enabled' {
        Mock Initialize-PSScriptAnalyzer
        Mock Get-PSScriptAnalyzerFile { @('one.ps1') }
        Mock Invoke-PSScriptAnalyzerScan {
            [pscustomobject]@{
                Results = @([pscustomobject]@{ RuleName = 'Fixture' })
                CrashedFiles = @()
            }
        }
        Mock Write-PSScriptAnalyzerReport {
            [pscustomobject]@{ TotalCount = 1 }
        }

        Invoke-PSScriptAnalyzerLint `
            -SettingsPath 'settings.psd1' `
            -OutputPath (Join-Path $TestDrive 'failed-results') |
            Should -Be 1
        Invoke-PSScriptAnalyzerLint `
            -SoftFail `
            -SettingsPath 'settings.psd1' `
            -OutputPath (Join-Path $TestDrive 'soft-results') |
            Should -Be 0
    }

    It 'fails on analyzer crashes unless soft-fail is enabled' {
        Mock Initialize-PSScriptAnalyzer
        Mock Get-PSScriptAnalyzerFile { @('broken.ps1') }
        Mock Invoke-PSScriptAnalyzerScan {
            [pscustomobject]@{
                Results      = @()
                CrashedFiles = @('broken.ps1')
            }
        }
        Mock Write-PSScriptAnalyzerReport {
            [pscustomobject]@{ TotalCount = 0 }
        }

        Invoke-PSScriptAnalyzerLint `
            -SettingsPath 'settings.psd1' `
            -OutputPath (Join-Path $TestDrive 'crashed-results') |
            Should -Be 1
        Invoke-PSScriptAnalyzerLint `
            -SoftFail `
            -SettingsPath 'settings.psd1' `
            -OutputPath (Join-Path $TestDrive 'crashed-soft-results') |
            Should -Be 0

        Should -Invoke Write-CIAnnotation -Times 2 -Exactly -ParameterFilter {
            $Level -eq 'Error' -and $File -eq 'broken.ps1'
        }
        Should -Invoke Set-CIOutput -Times 2 -Exactly -ParameterFilter {
            $Name -eq 'has-findings' -and $Value -eq 'true'
        }
    }
}
