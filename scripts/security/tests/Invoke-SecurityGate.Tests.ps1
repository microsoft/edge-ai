# Copyright (c) Microsoft Corporation.
# SPDX-License-Identifier: MIT

[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'The helper resets Pester-owned in-memory test state only.')]
param()

# Regression tests for issue #362: Security Gate Naming Mismatch.
# Verifies the fail-closed reader contract in Get-GrypeScanResult so missing
# grype-*.json reports cause the gate to throw rather than silently pass.

BeforeAll {
    $script:SutPath = (Resolve-Path (Join-Path -Path $PSScriptRoot -ChildPath '../Invoke-SecurityGate.ps1')).Path
    $previousErrorActionPreference = $ErrorActionPreference
    . $script:SutPath
    $ErrorActionPreference = $previousErrorActionPreference

    function Reset-SecurityGateState {
        $script:SecurityGateResults.Passed = $true
        $script:SecurityGateResults.FailureReasons = @()
        $script:SecurityGateResults.TotalFindings = 0
        $script:SecurityGateResults.CriticalFindings = 0
        $script:SecurityGateResults.HighFindings = 0
        $script:SecurityGateResults.MediumFindings = 0
        $script:SecurityGateResults.IaCFindings = 0
        $script:SecurityGateResults.DependencyFindings = 0
        $script:SecurityGateResults.ContainerFindings = 0
    }
}

Describe 'Get-GrypeScanResult fail-closed contract (issue #362)' -Tag 'Unit' {
    BeforeEach {
        Reset-SecurityGateState
    }

    It 'throws when no grype-*.json reports exist under ResultsPath' {
        $emptyDir = Join-Path $TestDrive 'empty-results'
        New-Item -ItemType Directory -Path $emptyDir -Force | Out-Null

        { Get-GrypeScanResult -ResultsPath $emptyDir } |
            Should -Throw -ExpectedMessage '*no grype-*.json reports discovered*Refusing to pass*'
    }

    It 'throws when only non-grype JSON files exist' {
        $dir = Join-Path $TestDrive 'wrong-prefix'
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        '{"matches":[]}' | Set-Content -Path (Join-Path $dir 'scan-output.json')
        '{}'             | Set-Content -Path (Join-Path $dir 'results-2026.json')

        { Get-GrypeScanResult -ResultsPath $dir } |
            Should -Throw -ExpectedMessage '*no grype-*.json reports discovered*'
    }

    It 'discovers grype-*.json nested in per-service subdirectories' {
        $root = Join-Path $TestDrive 'nested-results'
        $svc  = Join-Path $root 'svcA'
        New-Item -ItemType Directory -Path $svc -Force | Out-Null
        '{"matches":[]}' |
            Set-Content -Path (Join-Path $svc 'grype-svcA-1.0-20260101-000000.json')

        { Get-GrypeScanResult -ResultsPath $root } | Should -Not -Throw
    }

    It 'parses grype matches into vulnerability records with expected fields' {
        $dir = Join-Path $TestDrive 'with-findings'
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        $payload = @{
            matches = @(
                @{
                    vulnerability = @{
                        id          = 'CVE-2026-0001'
                        severity    = 'High'
                        description = 'example'
                        fix         = @{ versions = @('1.2.4') }
                    }
                    artifact = @{
                        name    = 'libexample'
                        version = '1.2.3'
                        type    = 'deb'
                    }
                }
            )
        } | ConvertTo-Json -Depth 6
        $payload | Set-Content -Path (Join-Path $dir 'grype-img-tag-20260101-000000.json')

        $result = @(Get-GrypeScanResult -ResultsPath $dir)
        $result.Count              | Should -Be 1
        $result[0].Type            | Should -Be 'Vulnerability'
        $result[0].Source          | Should -Be 'Grype'
        $result[0].VulnerabilityId | Should -Be 'CVE-2026-0001'
        $result[0].Severity        | Should -Be 'High'
        $result[0].PackageName     | Should -Be 'libexample'
        $result[0].Target          | Should -Be 'deb'
    }

    It 'returns no findings when missing reports are explicitly allowed' {
        $result = @(Get-GrypeScanResult `
                -ResultsPath (Join-Path $TestDrive 'allow-missing') `
                -AllowMissing)

        $result | Should -HaveCount 0
    }
}

Describe 'Security gate report parsers' -Tag 'Unit' {
    BeforeEach {
        Reset-SecurityGateState
    }

    It 'parses JSON and XML Checkov findings and ignores malformed reports' {
        $dir = Join-Path $TestDrive 'checkov-results'
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        @{
            results = @{
                failed_checks = @(
                    @{
                        severity  = 'Critical'
                        check_name = 'CKV_TEST_1'
                        file_path = 'main.bicep'
                        guideline = 'Fix the resource'
                    }
                )
            }
        } | ConvertTo-Json -Depth 8 |
            Set-Content -Path (Join-Path $dir 'checkov-main.json')
        @'
<testsuites>
  <testsuite>
    <testcase name="CKV_TEST_2" classname="main.tf">
      <failure message="unencrypted resource" />
    </testcase>
  </testsuite>
</testsuites>
'@ | Set-Content -Path (Join-Path $dir 'code-analysis.xml')
        '{not json' | Set-Content -Path (Join-Path $dir 'checkov-malformed.json')

        $results = @(Get-CheckovScanResult -ResultsPath $dir)

        $results | Should -HaveCount 2
        $results[0].Severity | Should -Be 'Critical'
        $results[0].Rule | Should -Be 'CKV_TEST_1'
        $results[1].Severity | Should -Be 'High'
        $results[1].Rule | Should -Be 'CKV_TEST_2'
    }

    It 'promotes vulnerable and failed dependency audits into findings' {
        $dir = Join-Path $TestDrive 'dependency-results'
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        @{
            results = @(
                @{
                    Status   = 'VULNERABLE'
                    Language = 'Node'
                    Details  = @('CVE-1')
                }
                @{
                    Status   = 'ERROR'
                    Language = 'Rust'
                    Details  = 'audit unavailable'
                }
                @{
                    Status   = 'CLEAN'
                    Language = 'Python'
                    Details  = @()
                }
            )
        } | ConvertTo-Json -Depth 8 |
            Set-Content -Path (Join-Path $dir 'dependency-audit-node.json')

        $results = @(Get-DependencyAuditResult -ResultsPath $dir)

        $results | Should -HaveCount 2
        $results[0].Severity | Should -Be 'High'
        $results[0].Status | Should -Be 'VULNERABLE'
        $results[1].Severity | Should -Be 'Critical'
        $results[1].Status | Should -Be 'ERROR'
    }

    It 'returns empty optional-parser results when reports are absent' {
        $dir = Join-Path $TestDrive 'optional-empty'
        New-Item -ItemType Directory -Path $dir -Force | Out-Null

        @(Get-CheckovScanResult -ResultsPath $dir) | Should -HaveCount 0
        @(Get-DependencyAuditResult -ResultsPath $dir) | Should -HaveCount 0
    }
}

Describe 'Security gate policy evaluation' -Tag 'Unit' {
    BeforeEach {
        Reset-SecurityGateState
    }

    It 'maps known severities and fails counts or findings above policy' {
        Get-SeverityScore -Severity 'critical' | Should -Be 5
        Get-SeverityScore -Severity 'high' | Should -Be 4
        Get-SeverityScore -Severity 'unknown' | Should -Be 3

        $findings = @(
            [pscustomobject]@{ Severity = 'Critical' }
            [pscustomobject]@{ Severity = 'High' }
            [pscustomobject]@{ Severity = 'Medium' }
        )
        $failures = @(Test-VulnerabilityThreshold `
                -Findings $findings `
                -Threshold 'high' `
                -MaxCritical 0 `
                -MaxHigh 0 `
                -MaxMedium 1)

        $failures | Should -Contain 'Critical vulnerabilities (1) exceed maximum allowed (0)'
        $failures | Should -Contain 'High vulnerabilities (1) exceed maximum allowed (0)'
        $failures | Should -Contain 'Found 1 vulnerabilities above threshold (high)'
        $script:SecurityGateResults.CriticalFindings | Should -Be 1
        $script:SecurityGateResults.HighFindings | Should -Be 1
        $script:SecurityGateResults.MediumFindings | Should -Be 1
    }

    It 'aggregates Grype, IaC, and dependency failures into one gate result' {
        $dir = Join-Path $TestDrive 'combined-results'
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        @{
            matches = @(
                @{
                    vulnerability = @{
                        id          = 'CVE-2'
                        severity    = 'High'
                        description = 'package issue'
                        fix         = @{ versions = @('2.0.0') }
                    }
                    artifact = @{
                        name = 'lib'
                        type = 'deb'
                    }
                }
            )
        } | ConvertTo-Json -Depth 8 |
            Set-Content -Path (Join-Path $dir 'grype-app.json')
        @{
            results = @{
                failed_checks = @(
                    @{
                        severity  = 'High'
                        check_name = 'CKV_TEST'
                        file_path = 'main.bicep'
                        guideline = 'secure it'
                    }
                )
            }
        } | ConvertTo-Json -Depth 8 |
            Set-Content -Path (Join-Path $dir 'checkov-main.json')
        @{
            results = @(
                @{
                    Status   = 'VULNERABLE'
                    Language = 'Node'
                    Details  = @('CVE-3')
                }
            )
        } | ConvertTo-Json -Depth 8 |
            Set-Content -Path (Join-Path $dir 'dependency-audit-node.json')

        $result = Invoke-SecurityGateEvaluation `
            -SecurityResultsPath $dir `
            -VulnerabilityThreshold 'critical' `
            -MaxCriticalVulnerabilities 0 `
            -MaxHighVulnerabilities 0 `
            -MaxMediumVulnerabilities 10 `
            -EnforceIaCSecurity $true `
            -FailOnDependencyVulnerabilities $true

        $result.Passed | Should -BeFalse
        $result.TotalFindings | Should -Be 3
        $result.ContainerFindings | Should -Be 1
        $result.IaCFindings | Should -Be 1
        $result.DependencyFindings | Should -Be 1
        $result.FailureReasons | Should -Contain 'Found 1 Infrastructure as Code security violations'
        $result.FailureReasons | Should -Contain 'Found 1 dependency vulnerabilities (fail-on-dependency enabled)'
        $result.FailureReasons | Should -Contain 'High vulnerabilities (1) exceed maximum allowed (0)'
    }
}

Describe 'Security gate reports' -Tag 'Unit' {
    BeforeEach {
        Reset-SecurityGateState
    }

    It 'returns command-line configuration when no config file exists' {
        $config = Get-SecurityConfiguration `
            -ConfigPath (Join-Path $TestDrive 'missing.yml') `
            -EnvironmentName '' `
            -VulnerabilityThreshold 'medium' `
            -MaxCriticalVulnerabilities 1 `
            -MaxHighVulnerabilities 2 `
            -MaxMediumVulnerabilities 3 `
            -EnforceIaCSecurity $false `
            -FailOnDependencyVulnerabilities $true `
            -OutputFormat 'json'

        $config.VulnerabilityThreshold | Should -Be 'medium'
        $config.MaxCriticalVulnerabilities | Should -Be 1
        $config.MaxHighVulnerabilities | Should -Be 2
        $config.MaxMediumVulnerabilities | Should -Be 3
        $config.EnforceIaCSecurity | Should -BeFalse
        $config.FailOnDependencyVulnerabilities | Should -BeTrue
        $config.OutputFormat | Should -Be 'json'
    }

    It 'writes a failed JUnit report with semantic failure details' {
        $results = [pscustomobject]@{
            Passed                = $false
            FailureReasons        = @('critical threshold exceeded')
            TotalFindings         = 3
            CriticalFindings      = 1
            HighFindings          = 1
            MediumFindings        = 1
            IaCFindings           = 1
            DependencyFindings    = 1
            ContainerFindings     = 1
        }

        $path = New-JUnitSecurityReport `
            -GateResults $results `
            -SecurityResultsPath $TestDrive
        [xml]$report = Get-Content -Path $path -Raw

        $report.testsuites.tests | Should -Be '1'
        $report.testsuites.failures | Should -Be '1'
        $report.testsuites.testsuite.testcase.failure.message |
            Should -Be 'Security gate failed'
        Get-Content -Path $path -Raw |
            Should -Match 'critical threshold exceeded'
    }
}
