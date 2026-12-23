Describe 'Security analysis planning without Azure or Checkov' -Tag 'Unit' {
    BeforeAll {
        $script:SutPath = (Resolve-Path (Join-Path $PSScriptRoot 'Invoke-SecurityAnalysisWithWorkItems.ps1')).Path
        . $script:SutPath -OutputFolder $TestDrive -SeverityThreshold 'HIGH'
    }

    It 'loads target configuration from JSON text or file with a safe fallback' {
        $config = Get-TargetComponentsConfig -TargetComponents '{"terraform":{"folders":{}}}'
        $file = Join-Path $TestDrive 'targets.json'
        '{"bicep":{"has_changes":true}}' | Set-Content -Path $file
        $fromFile = Get-TargetComponentsConfig -TargetComponents $file
        $fallback = Get-TargetComponentsConfig -TargetComponents '{invalid'

        $config.ContainsKey('terraform') | Should -BeTrue
        $fromFile.ContainsKey('bicep') | Should -BeTrue
        $fallback.ContainsKey('terraform') | Should -BeTrue
    }

    It 'parses, classifies, scores, and filters K8s/Arc findings' {
        New-Item -ItemType Directory -Path $TestDrive -Force | Out-Null
        @{
            results = @{
                failed_checks = @(
                    @{
                        check_id = 'CKV_K8S_20'
                        check_name = 'Privileged container'
                        severity = 'CRITICAL'
                        resource = 'Deployment.app'
                        file_path = 'src/100-edge/100-cncf-cluster/deploy.yml'
                        description = 'Privileged container'
                    }
                    @{
                        check_id = 'CKV_LOW_1'
                        check_name = 'Low concern'
                        severity = 'LOW'
                        resource = 'Other'
                        file_path = 'docs/example.yml'
                        description = 'Low concern'
                    }
                )
            }
        } | ConvertTo-Json -Depth 8 |
            Set-Content -Path (Join-Path $TestDrive 'checkov.json')

        $all = @(Get-CheckovFinding -OutputFolder $TestDrive)
        $filtered = @(Get-KubernetesArcFinding -AllFindings $all)
        $selected = @(Get-FindingForWorkItem `
                -Findings $filtered `
                -SeverityThreshold 'HIGH' `
                -Interactive $false)

        $all | Should -HaveCount 2
        $filtered | Should -HaveCount 1
        $filtered[0].component_type | Should -Be 'CNCF-Cluster'
        Get-FindingSeverity $filtered[0] | Should -Be 'CRITICAL'
        $selected | Should -HaveCount 1
    }

    It 'writes planning files and a report for selected findings' {
        $finding = [pscustomobject]@{
            check_id = 'CKV_K8S_20'
            check_name = 'Privileged container'
            severity = 'CRITICAL'
            component_type = 'CNCF-Cluster'
            resource = 'Deployment.app'
            file_path = 'src/100-edge/100-cncf-cluster/deploy.yml'
            description = 'Privileged container'
        }

        Push-Location $TestDrive
        try {
            $planning = New-WorkItemPlanningFile `
                -Findings @($finding) `
                -Project 'edge-ai' `
                -AreaPath 'Edge' `
                -IterationPath 'Sprint 1'
            $report = Write-SecurityAnalysisReport `
                -AllFindings @($finding) `
                -FilteredFindings @($finding) `
                -SelectedFindings @($finding) `
                -PlanningFiles $planning `
                -OutputFolder $TestDrive
        }
        finally {
            Pop-Location
        }

        $planning.WorkItemCount | Should -Be 1
        Test-Path $planning.WorkItemsFile | Should -BeTrue
        Get-Content -Raw $planning.WorkItemsFile |
            Should -Match 'CKV_K8S_20'
        Test-Path $report | Should -BeTrue
        Get-Content -Raw $report |
            Should -Match 'Total Findings'
    }
}
