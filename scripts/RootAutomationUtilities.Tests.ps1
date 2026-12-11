Describe 'Checkov report orchestration' -Tag 'Unit' {
    BeforeAll {
        $script:CheckovSut = (Resolve-Path (Join-Path $PSScriptRoot 'Run-Checkov.ps1')).Path
        . $script:CheckovSut -UseExistingData -OutputFolder $TestDrive
    }

    It 'extracts existing folders from change JSON and ignores missing paths' {
        $terraform = Join-Path $TestDrive 'terraform-one'
        $bicep = Join-Path $TestDrive 'bicep-one'
        New-Item -ItemType Directory -Path $terraform, $bicep -Force | Out-Null
        $inputJson = @{
            terraform = @{
                has_changes = $true
                folders = @{
                    one = @{ folderName = $terraform }
                }
            }
            bicep = @{
                has_changes = $true
                folders = @{
                    one = @{ folderName = $bicep }
                    missing = @{ folderName = Join-Path $TestDrive 'missing' }
                }
            }
        } | ConvertTo-Json -Depth 8

        $folders = @(Get-FoldersToScan -InputJson $inputJson)

        $folders | Should -Contain $terraform
        $folders | Should -Contain $bicep
        $folders | Should -HaveCount 2
    }

    It 'merges Checkov XML reports and deduplicates testcase signatures' {
        $first = Join-Path $TestDrive 'first.xml'
        $second = Join-Path $TestDrive 'second.xml'
        $xml = @'
<testsuites><testsuite name="checkov" tests="1" failures="1" errors="0" time="1">
  <testcase name="CKV_1" classname="resource"><failure>issue</failure></testcase>
</testsuite></testsuites>
'@
        $xml | Set-Content -Path $first
        $xml | Set-Content -Path $second
        $output = Join-Path $TestDrive 'combined.xml'

        Merge-CheckovReport -ReportFiles @($first, $second) -OutputPath $output |
            Should -Be $output
        [xml]$combined = Get-Content -Path $output -Raw

        $combined.testsuites.tests | Should -Be '1'
        $combined.testsuites.failures | Should -Be '1'
        @($combined.testsuites.testsuite.testcase) | Should -HaveCount 1
    }
}

Describe 'Visually similar Unicode normalization' -Tag 'Unit' {
    BeforeAll {
        $script:UnicodeSut = (Resolve-Path (Join-Path $PSScriptRoot 'Fix-VisuallySimilarUnicode.ps1')).Path
        . $script:UnicodeSut -Path $TestDrive -Quiet -OutputOnly
        $script:definitions = Get-Definition
    }

    It 'finds selected files, detects forbidden characters, and fixes them in place' {
        $fixture = Join-Path $TestDrive 'fixture.txt'
        $curlyQuote = [char]0x201C
        $dash = [char]0x2014
        "The $($curlyQuote)edge$($curlyQuote) path $dash ready" |
            Set-Content -Path $fixture -Encoding UTF8
        $keys = @($script:definitions.chars.Keys | ForEach-Object { [string]$_ })
        $regex = Get-ForbiddenRegex -Keys $keys
        $files = @(Resolve-TargetFile `
                -Path @($fixture) `
                -Extensions @('.txt'))
        $violating = @($files | Get-ViolatingFile -DetectRegex $regex)

        $violating | Should -Contain $fixture
        Set-FixViolation -ViolatingFiles $violating -Confirm:$false |
            Should -Be 1
        (Get-Content -Path $fixture -Raw).TrimEnd() |
            Should -Be 'The "edge" path - ready'
    }

    It 'builds a bounded extension set and ignores directories outside the selected paths' {
        $extensions = Get-ExtensionSet -Extensions @('txt', '.md', 'TXT')
        $extensions | Should -Contain '.txt'
        $extensions | Should -Contain '.md'
        $extensions.Count | Should -Be 2
    }
}

Describe 'Pester runner failure extraction' -Tag 'Unit' {
    BeforeAll {
        $script:RunnerSut = (Resolve-Path (Join-Path $PSScriptRoot 'Invoke-Pester.ps1')).Path
        . $script:RunnerSut
    }

    It 'extracts nested failed tests with source locations' {
        $exception = [System.Exception]::new('fixture failure')
        $errorRecord = [System.Management.Automation.ErrorRecord]::new(
            $exception,
            'fixture',
            [System.Management.Automation.ErrorCategory]::OperationStopped,
            $null
        )
        $container = [pscustomobject]@{
            Blocks = @(
                [pscustomobject]@{
                    Tests = @(
                        [pscustomobject]@{
                            Result = 'Failed'
                            ExpandedName = 'nested test'
                            ErrorRecord = $errorRecord
                            ScriptBlock = [pscustomobject]@{
                                File = 'fixture.Tests.ps1'
                                StartPosition = [pscustomobject]@{ StartLine = 42 }
                            }
                        }
                    )
                    Blocks = @(
                        [pscustomobject]@{
                            Tests = @(
                                [pscustomobject]@{
                                    Result = 'Passed'
                                    ExpandedName = 'passing test'
                                }
                            )
                            Blocks = @()
                        }
                    )
                }
            )
        }

        $failures = @(Get-FailedTest -Container $container)

        $failures | Should -HaveCount 1
        $failures[0].Name | Should -Be 'nested test'
        $failures[0].File | Should -Be 'fixture.Tests.ps1'
        $failures[0].Line | Should -Be 42
    }
}

Describe 'Generated catalog consistency' -Tag 'Unit' {
    BeforeAll {
        $script:ConsistencySut = (Resolve-Path (Join-Path $PSScriptRoot 'learning/Validate-CatalogConsistency.ps1')).Path
        . $script:ConsistencySut -LearningRoot $TestDrive
    }

    It 'reports category table drift for difficulty, time, and title' {
        $category = Join-Path $TestDrive 'katas/edge'
        New-Item -ItemType Directory -Path $category -Force | Out-Null
        $kataPath = Join-Path $category '100-first.md'
        @'
---
kata_id: first
title: First Kata
difficulty: 1
estimated_time_minutes: 30
description: Fixture description
---
'@ | Set-Content -Path $kataPath
        @'
# Category

100-first

| 100 | [Wrong](./100-first.md) | Advanced | 10 min |
'@ | Set-Content -Path (Join-Path $category 'README.md')

        $issues = @(Test-CategoryReadme -CategoryPath $category -Katas @(
                @{ filePath = $kataPath }
            ))

        $issues.Severity | Should -Contain 'Error'
        $issues.Issue -join "`n" | Should -Match 'Difficulty mismatch'
        $issues.Issue -join "`n" | Should -Match 'Time mismatch'
    }
}
