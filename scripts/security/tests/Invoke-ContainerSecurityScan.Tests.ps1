# Copyright (c) Microsoft Corporation.
# SPDX-License-Identifier: MIT

# Regression tests for issue #362: Security Gate Naming Mismatch.
# Verifies the writer contract in Invoke-GrypeScan so generated report
# basenames match the 'grype-*.json' glob enforced by the gate reader.

BeforeAll {
    $script:SutPath = (Resolve-Path (Join-Path -Path $PSScriptRoot -ChildPath '../Invoke-ContainerSecurityScan.ps1')).Path
    $script:AddedGrypeStub = $false
    $script:AddedDockerStub = $false

    if (-not (Get-Command grype -ErrorAction SilentlyContinue)) {
        function global:grype {
            throw 'Grype test stub must be mocked before invocation'
        }
        $script:AddedGrypeStub = $true
    }

    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        function global:docker {
            throw 'Docker test stub must be mocked before invocation'
        }
        $script:AddedDockerStub = $true
    }

    $previousErrorActionPreference = $ErrorActionPreference
    $previousDefaultParameterValues = $PSDefaultParameterValues.Clone()

    . $script:SutPath `
        -ImageName 'test/service' `
        -ImageTag 'test' `
        -OutputPath $TestDrive `
        -DryRun `
        -Quiet

    $ErrorActionPreference = $previousErrorActionPreference
    $PSDefaultParameterValues.Clear()
    foreach ($entry in $previousDefaultParameterValues.GetEnumerator()) {
        $PSDefaultParameterValues[$entry.Key] = $entry.Value
    }
}

AfterAll {
    if ($script:AddedGrypeStub) {
        Remove-Item Function:\global:grype -Force -ErrorAction SilentlyContinue
    }
    if ($script:AddedDockerStub) {
        Remove-Item Function:\global:docker -Force -ErrorAction SilentlyContinue
    }
}

Describe 'Invoke-GrypeScan filename contract (issue #362)' -Tag 'Unit' {

    BeforeEach {
        Mock grype { throw 'Grype must not run outside a scanner fixture' }
        Mock docker { throw 'Docker must not run in scanner tests' }
    }

    It 'prefixes report basenames with grype- and sanitizes / and : separators' {
        $result = Invoke-GrypeScan `
            -FullImageName 'reg.example.io/mqtt-tools/edge-mqtt-broker:1.0' `
            -ImageName    'mqtt-tools/edge-mqtt-broker' `
            -ImageTag     '1.0' `
            -OutputPath   $TestDrive `
            -DryRun

        $result.success | Should -BeTrue

        $jsonLeaf  = Split-Path $result.jsonReport  -Leaf
        $sarifLeaf = Split-Path $result.sarifReport -Leaf
        $tableLeaf = Split-Path $result.tableReport -Leaf

        $pattern = '^grype-mqtt-tools_edge-mqtt-broker-1\.0-[0-9a-f]{32}'
        $jsonLeaf  | Should -Match ($pattern + '\.json$')
        $sarifLeaf | Should -Match ($pattern + '\.sarif$')
        $tableLeaf | Should -Match ($pattern + '\.txt$')
    }

    It 'sanitizes colon characters in image tags' {
        $result = Invoke-GrypeScan `
            -FullImageName 'svc:port/img:tag' `
            -ImageName    'svc:port/img' `
            -ImageTag     'tag:weird' `
            -OutputPath   $TestDrive `
            -DryRun

        $jsonLeaf = Split-Path $result.jsonReport -Leaf
        $jsonLeaf | Should -Match '^grype-svc_port_img-tag_weird-[0-9a-f]{32}\.json$'
    }

    It 'uses a distinct report identity for consecutive scans' {
        $first = Invoke-GrypeScan `
            -FullImageName 'team/service:42' `
            -ImageName 'team/service' `
            -ImageTag '42' `
            -OutputPath $TestDrive `
            -DryRun
        $second = Invoke-GrypeScan `
            -FullImageName 'team/service:42' `
            -ImageName 'team/service' `
            -ImageTag '42' `
            -OutputPath $TestDrive `
            -DryRun

        $first.jsonReport | Should -Not -Be $second.jsonReport
    }
}

Describe 'Invoke-ContainerSecurityScan parsing and thresholds' -Tag 'Unit' {
    BeforeEach {
        Mock grype { throw 'Grype must not run outside a scanner fixture' }
        Mock docker { throw 'Docker must not run in parsing tests' }
    }

    It 'extracts and rewrites the first valid Grype JSON document from mixed output' {
        $reportPath = Join-Path $TestDrive 'grype-mixed.json'
        'scanner prefix {"matches":[{"vulnerability":{"severity":"High"}},{"vulnerability":{"severity":"medium"}}]} trailing' |
            Set-Content -Path $reportPath

        $counts = Get-VulnerabilityCount -JsonReport $reportPath
        $written = Get-Content -Path $reportPath -Raw | ConvertFrom-Json

        $counts.high | Should -Be 1
        $counts.medium | Should -Be 1
        $counts.critical | Should -Be 0
        $written.matches | Should -HaveCount 2
        $written.source | Should -BeNullOrEmpty
    }

    It 'returns zero counts when the report is missing' {
        $counts = Get-VulnerabilityCount -JsonReport (Join-Path $TestDrive 'missing.json')

        $counts.critical | Should -Be 0
        $counts.high | Should -Be 0
        $counts.medium | Should -Be 0
        $counts.low | Should -Be 0
        $counts.negligible | Should -Be 0
    }

    It 'fails a threshold when a vulnerability is at or above the configured severity' {
        $result = Test-SecurityThreshold -VulnerabilityCounts @{
            critical   = 0
            high       = 1
            medium     = 2
            low        = 0
            negligible = 0
        } -FailOnSeverity 'medium'

        $result | Should -BeFalse
        $script:ThresholdFailureReasons | Should -Contain '1 high vulnerabilities'
        $script:ThresholdFailureReasons | Should -Contain '2 medium vulnerabilities'
    }
}

Describe 'Invoke-GrypeScan report failures' -Tag 'Unit' {
    BeforeEach {
        Mock docker { throw 'Docker must not run in Grype tests' }
        Mock grype { throw 'Grype must not run outside a scanner fixture' }
    }

    It 'produces parsed counts and all requested report paths from mocked Grype output' {
        Mock grype {
            $global:LASTEXITCODE = 0
            $fileIndex = [array]::IndexOf([object[]]$args, '--file')
            $formatIndex = [array]::IndexOf([object[]]$args, '--output')
            $reportPath = $args[$fileIndex + 1]
            $format = $args[$formatIndex + 1]

            if ($format -eq 'json') {
                '{"matches":[{"vulnerability":{"severity":"critical"}},{"vulnerability":{"severity":"low"}}]}' |
                    Set-Content -Path $reportPath
            }
            else {
                $format | Set-Content -Path $reportPath
            }
        }

        $result = Invoke-GrypeScan `
            -FullImageName 'registry.example.io/team/service:42' `
            -ImageName 'team/service' `
            -ImageTag '42' `
            -OutputPath $TestDrive `
            -ScanTimeout 5

        $result.success | Should -BeTrue
        $result.vulnerabilities.critical | Should -Be 1
        $result.vulnerabilities.low | Should -Be 1
        Test-Path $result.jsonReport | Should -BeTrue
        Test-Path $result.sarifReport | Should -BeTrue
        Test-Path $result.tableReport | Should -BeTrue
        Should -Invoke grype -Times 3 -Exactly
    }

    It 'fails closed when Grype does not create the JSON report' {
        Mock grype {
            $global:LASTEXITCODE = 9
            'mock scanner failure'
        }

        {
            Invoke-GrypeScan `
                -FullImageName 'registry.example.io/team/service:42' `
                -ImageName 'team/service' `
                -ImageTag '42' `
                -OutputPath $TestDrive `
                -ScanTimeout 5
        } | Should -Throw -ExpectedMessage '*Grype did not generate expected JSON report*'

        Should -Invoke grype -Times 1 -Exactly
    }
}
