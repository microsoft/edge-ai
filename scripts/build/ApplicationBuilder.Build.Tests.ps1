#Requires -Modules Pester

[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'Pester fixture constructors create in-memory test state only.')]
param()

$script:ModulesPath = Join-Path $PSScriptRoot 'modules'
Import-Module (Join-Path $script:ModulesPath 'ApplicationBuilder.Helpers.psm1') -Global -Force
Import-Module (Join-Path $script:ModulesPath 'ApplicationBuilder.Compose.psm1') -Global -Force
Import-Module (Join-Path $script:ModulesPath 'ApplicationBuilder.Build.psm1') -Global -Force

BeforeAll {
    $script:AddedGrypeStub = $false
    if (-not (Get-Command grype -ErrorAction SilentlyContinue)) {
        function global:grype {
            throw 'Test stub must be mocked before invocation'
        }
        $script:AddedGrypeStub = $true
    }

    function New-BuildModuleContext {
        param(
            [Parameter(Mandatory)]
            [string]$AppPath,
            [switch]$DryRun
        )

        New-BuildContext `
            -AppPath $AppPath `
            -AppName 'edge-app' `
            -Registry 'registry.example.io' `
            -BuildId '42' `
            -BuildEnv 'dev' `
            -CommitSha 'abcdef1234567890' `
            -DryRun:$DryRun `
            -Confirm:$false
    }

    function New-BuildService {
        param(
            [string]$Name = 'api',
            [string]$BuildContext = '.',
            [string]$Dockerfile = 'Dockerfile'
        )

        [pscustomobject]@{
            Name         = $Name
            BuildContext = $BuildContext
            Dockerfile   = $Dockerfile
            BuildArgs    = @()
            Platform     = $null
            Target       = $null
            ImageName    = "edge-app/$Name"
            Repository   = "edge-app/$Name"
            Tags         = @()
        }
    }
}

AfterAll {
    if ($script:AddedGrypeStub) {
        Remove-Item Function:\global:grype -Force -ErrorAction SilentlyContinue
    }
}

Describe 'ApplicationBuilder Build orchestration' -Tag 'Unit' {
    It 'records compose dry-run success without invoking Docker' {
        $appPath = Join-Path $TestDrive 'compose-build'
        New-Item -ItemType Directory -Path $appPath -Force | Out-Null
        $context = New-BuildModuleContext -AppPath $appPath -DryRun
        $context.Compose.Available = $true
        $context.Compose.Executable = 'docker'
        $context.Compose.ArgsPrefix = @('compose')
        $service = New-BuildService

        Mock Invoke-Compose -ModuleName ApplicationBuilder.Build { throw 'Docker must not run in dry-run' }
        Mock docker -ModuleName ApplicationBuilder.Build { throw 'Docker must not run in dry-run' }

        Build-ServicesWithCompose -Context $context -Services @($service) -DryRun

        $context.Build.Successful | Should -Contain 'api'
        $context.Build.Results | Should -HaveCount 1
        $context.Build.Results[0].success | Should -BeTrue
        $context.Build.Results[0].built_with | Should -Be 'docker-compose (dry-run)'
        Should -Invoke Invoke-Compose -ModuleName ApplicationBuilder.Build -Times 0 -Exactly
        Should -Invoke docker -ModuleName ApplicationBuilder.Build -Times 0 -Exactly
    }

    It 'records missing context and Dockerfile failures in non-compose dry-run' {
        $appPath = Join-Path $TestDrive 'docker-build'
        $validServicePath = Join-Path $appPath 'services/valid'
        New-Item -ItemType Directory -Path $validServicePath -Force | Out-Null
        New-Item -ItemType File -Path (Join-Path $validServicePath 'Dockerfile') -Force | Out-Null

        $context = New-BuildModuleContext -AppPath $appPath -DryRun
        $missingContext = New-BuildService -Name 'missing-context' -BuildContext 'missing' -Dockerfile 'Dockerfile'
        $missingDockerfile = New-BuildService -Name 'missing-dockerfile' -BuildContext 'services/valid' -Dockerfile 'Missingfile'
        $valid = New-BuildService -Name 'valid' -BuildContext 'services/valid'

        Mock docker -ModuleName ApplicationBuilder.Build { throw 'Docker must not run in dry-run' }

        Build-ServicesWithoutCompose `
            -Context $context `
            -Services @($missingContext, $missingDockerfile, $valid) `
            -DryRun

        $context.Build.Failed | Should -Contain 'missing-context'
        $context.Build.Failed | Should -Contain 'missing-dockerfile'
        $context.Build.Successful | Should -Contain 'valid'
        $context.Build.Results[0].error | Should -Match 'Build context'
        $context.Build.Results[1].error | Should -Match 'Dockerfile'
        $context.Build.Results[2].success | Should -BeTrue
        Should -Invoke docker -ModuleName ApplicationBuilder.Build -Times 0 -Exactly
    }

    It 'skips an empty build and rejects a compose file with no detected services' {
        $appPath = Join-Path $TestDrive 'empty-build'
        New-Item -ItemType Directory -Path $appPath -Force | Out-Null
        $context = New-BuildModuleContext -AppPath $appPath -DryRun
        Mock Test-ComposeRequirement -ModuleName ApplicationBuilder.Build { $false }

        { Build-AllService -Context $context -DryRun } | Should -Not -Throw
        $context.Build.Successful | Should -HaveCount 0

        New-Item -ItemType File -Path (Join-Path $appPath 'docker-compose.yml') -Force | Out-Null
        { Build-AllService -Context $context -DryRun } | Should -Throw -ExpectedMessage '*no buildable services detected*'
    }

    It 'selects the compose build branch from available context state' {
        $appPath = Join-Path $TestDrive 'branch-build'
        New-Item -ItemType Directory -Path $appPath -Force | Out-Null
        $service = New-BuildService
        $context = New-BuildModuleContext -AppPath $appPath -DryRun
        $context.Compose.Available = $true
        $context.Compose.BuildableServices = @($service)

        Mock Test-ComposeRequirement -ModuleName ApplicationBuilder.Build { $true }
        Mock Build-ServicesWithCompose -ModuleName ApplicationBuilder.Build
        Mock Build-ServicesWithoutCompose -ModuleName ApplicationBuilder.Build

        Build-AllService -Context $context -DryRun

        Should -Invoke Build-ServicesWithCompose -ModuleName ApplicationBuilder.Build -Times 1 -Exactly
        Should -Invoke Build-ServicesWithoutCompose -ModuleName ApplicationBuilder.Build -Times 0 -Exactly
    }

    It 'selects the no-compose build branch for a buildable service' {
        $appPath = Join-Path $TestDrive 'fallback-branch-build'
        New-Item -ItemType Directory -Path $appPath -Force | Out-Null
        $service = New-BuildService
        $context = New-BuildModuleContext -AppPath $appPath -DryRun
        $context.Compose.Available = $false
        $context.Compose.BuildableServices = @($service)

        Mock Test-ComposeRequirement -ModuleName ApplicationBuilder.Build { $false }
        Mock Build-ServicesWithCompose -ModuleName ApplicationBuilder.Build
        Mock Build-ServicesWithoutCompose -ModuleName ApplicationBuilder.Build

        Build-AllService -Context $context -DryRun

        Should -Invoke Build-ServicesWithCompose -ModuleName ApplicationBuilder.Build -Times 0 -Exactly
        Should -Invoke Build-ServicesWithoutCompose -ModuleName ApplicationBuilder.Build -Times 1 -Exactly
    }
}

Describe 'ApplicationBuilder scanner output parsing' -Tag 'Unit' {
    InModuleScope ApplicationBuilder.Build {
        It 'extracts the first valid JSON document from mixed stream text' {
            $output = @(
                'scanner log',
                '{"success":true,"nested":{"items":[1,2]}}',
                '{"ignored":true}'
            )

            Get-SecurityScannerJsonContent -Output $output |
                Should -Be '{"success":true,"nested":{"items":[1,2]}}'
        }

        It 'returns null for empty or unbalanced output' {
            Get-SecurityScannerJsonContent -Output @() | Should -BeNullOrEmpty
            Get-SecurityScannerJsonContent -Output @('text only', '{"missing":') |
                Should -BeNullOrEmpty
        }

        It 'understands PowerShell warning and information stream records' {
            $warning = [System.Management.Automation.WarningRecord]::new('{"success":false,"thresholdPassed":false}')
            $information = [System.Management.Automation.InformationRecord]::new(
                '{"success":true}',
                'scanner'
            )

            Get-SecurityScannerJsonContent -Output @($information) |
                Should -Be '{"success":true}'
            Get-SecurityScannerJsonContent -Output @($warning) |
                Should -Be '{"success":false,"thresholdPassed":false}'
        }
    }
}

Describe 'ApplicationBuilder security scan behavior' -Tag 'Unit' {
    It 'synthesizes passing dry-run scans for each built service' {
        $context = New-BuildModuleContext -AppPath $TestDrive -DryRun
        $context.Build.Successful = @('api', 'worker')

        Invoke-SecurityScan -Context $context -Threshold 'high'

        $context.Security.Results | Should -HaveCount 2
        @($context.Security.Passed).Count | Should -Be 2
        $context.Security.Results[0].service | Should -Be 'api'
        $context.Security.Results[0].thresholdPassed | Should -BeTrue
        $context.Security.Results[1].vulnerabilities.critical | Should -Be 0
    }

    It 'parses a passing non-dry-run scanner result without external tools' {
        $context = New-BuildModuleContext -AppPath $TestDrive
        $context.Build.Successful = @('api')
        $payload = '{"success":true,"thresholdPassed":true,"vulnerabilities":{"critical":0,"high":0,"medium":0,"low":0,"negligible":0},"thresholdReasons":[],"image":"registry.example.io/edge-app/api:42"}'

        Push-Location $TestDrive
        try {
            Mock pwsh -ModuleName ApplicationBuilder.Build -MockWith {
                $global:LASTEXITCODE = 0
                "scanner prefix`n$payload`nscanner suffix"
            }
            Mock docker -ModuleName ApplicationBuilder.Build { throw 'Docker must not be reached' }

            Invoke-SecurityScan -Context $context -Threshold 'high'
        }
        finally {
            Pop-Location
        }

        $context.Security.Results | Should -HaveCount 1
        $context.Security.Passed | Should -Be 1
        @($context.Security.Failed).Count | Should -Be 0
        $context.Security.Results[0].service | Should -Be 'api'
        $context.Security.Results[0].toolFailure | Should -BeFalse
        Should -Invoke pwsh -ModuleName ApplicationBuilder.Build -Times 1 -Exactly
        Should -Invoke docker -ModuleName ApplicationBuilder.Build -Times 0 -Exactly
    }

    It 'records threshold failure while preserving scanner semantics' {
        $context = New-BuildModuleContext -AppPath $TestDrive
        $context.Build.Successful = @('api')
        $payload = '{"success":true,"thresholdPassed":false,"vulnerabilities":{"critical":0,"high":1,"medium":0},"thresholdReasons":["high vulnerability"]}'

        Push-Location $TestDrive
        try {
            Mock pwsh -ModuleName ApplicationBuilder.Build -MockWith {
                $global:LASTEXITCODE = 1
                $payload
            }
            Mock docker -ModuleName ApplicationBuilder.Build { throw 'Docker must not be reached' }

            Invoke-SecurityScan -Context $context -Threshold 'high'
        }
        finally {
            Pop-Location
        }

        $context.Security.Failed | Should -Be 1
        $context.Security.Results[0].thresholdPassed | Should -BeFalse
        $context.Security.Results[0].thresholdReasons | Should -Contain 'high vulnerability'
    }

    It 'records invalid scanner output as a tool failure' {
        $context = New-BuildModuleContext -AppPath $TestDrive
        $context.Build.Successful = @('api')

        Push-Location $TestDrive
        try {
            Mock pwsh -ModuleName ApplicationBuilder.Build -MockWith {
                $global:LASTEXITCODE = 0
                'scanner emitted non-json output'
            }
            Mock docker -ModuleName ApplicationBuilder.Build { throw 'Docker must not be reached' }

            Invoke-SecurityScan -Context $context -Threshold 'medium'
        }
        finally {
            Pop-Location
        }

        $context.Security.Failed | Should -Be 1
        $context.Security.Results[0].toolFailure | Should -BeTrue
        $context.Security.Results[0].error | Should -Match 'Failed to parse scanner output'
    }

    It 'uses fail-closed Docker and Grype probes when the scanner emits no output' {
        $context = New-BuildModuleContext -AppPath $TestDrive
        $context.Build.Successful = @('api')

        Push-Location $TestDrive
        try {
            Mock pwsh -ModuleName ApplicationBuilder.Build -MockWith {
                $global:LASTEXITCODE = 9
                $null
            }
            Mock docker -ModuleName ApplicationBuilder.Build -MockWith {
                $global:LASTEXITCODE = 1
                'missing image'
            }
            Mock grype -ModuleName ApplicationBuilder.Build { throw 'Grype must not be reached after a missing image' }

            Invoke-SecurityScan -Context $context -Threshold 'medium'
        }
        finally {
            Pop-Location
        }

        $context.Security.Failed | Should -Be 1
        $context.Security.Results[0].toolFailure | Should -BeTrue
        $context.Security.Results[0].error | Should -Match 'Container image not found'
        Should -Invoke docker -ModuleName ApplicationBuilder.Build -Times 1 -Exactly
        Should -Invoke grype -ModuleName ApplicationBuilder.Build -Times 0 -Exactly
    }

    It 'records Grype diagnostics when the image exists but the scanner emits no output' {
        $context = New-BuildModuleContext -AppPath $TestDrive
        $context.Build.Successful = @('api')

        Push-Location $TestDrive
        try {
            Mock pwsh -ModuleName ApplicationBuilder.Build -MockWith {
                $global:LASTEXITCODE = 9
                $null
            }
            Mock docker -ModuleName ApplicationBuilder.Build -MockWith {
                $global:LASTEXITCODE = 0
                'registry.example.io/edge-app/api:42'
            }
            Mock grype -ModuleName ApplicationBuilder.Build -MockWith {
                $global:LASTEXITCODE = 0
                'grype 0.80.0'
            }

            Invoke-SecurityScan -Context $context -Threshold 'medium'
        }
        finally {
            Pop-Location
        }

        $context.Security.Failed | Should -Be 1
        $context.Security.Results[0].toolFailure | Should -BeTrue
        $context.Security.Results[0].thresholdPassed | Should -BeTrue
        $context.Security.Results[0].diagnostics.imageExists | Should -BeTrue
        $context.Security.Results[0].diagnostics.grypeCheck | Should -Contain 'grype 0.80.0'
        Should -Invoke docker -ModuleName ApplicationBuilder.Build -Times 1 -Exactly
        Should -Invoke grype -ModuleName ApplicationBuilder.Build -Times 1 -Exactly
    }
}

Describe 'ApplicationBuilder build output and failure summary' -Tag 'Unit' {
    It 'aggregates build, security, and dependency outcomes' {
        $context = New-BuildModuleContext -AppPath $TestDrive
        $context.Compose.DetectedServices = @('api', 'worker')
        $context.Build.Successful = @('api')
        $context.Build.Failed = @('worker')
        $context.Build.Results = @(
            [pscustomobject]@{ service = 'api'; success = $true },
            [pscustomobject]@{ service = 'worker'; success = $false; error = 'build failed' }
        )
        $context.Security.Results = @([pscustomobject]@{
                service = 'api'
                thresholdPassed = $true
                success = $true
            })
        $context.Security.Passed = @(1)
        $context.DependencyAudit.Results = @(
            [pscustomobject]@{ Language = 'Node.js'; Status = 'CLEAN'; Details = '' },
            [pscustomobject]@{ Language = 'Rust'; Status = 'VULNERABLE'; Details = 'CVE' },
            [pscustomobject]@{ Language = 'Python'; Status = 'ERROR'; Details = 'audit failed' }
        )

        $output = Get-BuildOutput -Context $context

        $output.success | Should -BeFalse
        $output.totalServices | Should -Be 2
        $output.successfulServices | Should -Be 1
        $output.failedServices | Should -Be 1
        $output.securityScans.enabled | Should -BeTrue
        $output.dependencyAudits.cleanAudits | Should -Be 1
        $output.dependencyAudits.vulnerableAudits | Should -Be 1
        $output.dependencyAudits.errorAudits | Should -Be 1
    }

    It 'emits semantic build, security, and dependency failure summaries' {
        $context = New-BuildModuleContext -AppPath $TestDrive
        $context.Build.Results = @([pscustomobject]@{
                service = 'api'
                success = $false
                error = "first line`nsecond line"
            })
        $context.Security.Results = @([pscustomobject]@{
                service = 'api'
                thresholdPassed = $false
                thresholdReasons = @('high vulnerability')
            })
        $context.DependencyAudit.Results = @([pscustomobject]@{
                Language = 'Node.js'
                Project = 'web'
                Status = 'VULNERABLE'
                Details = "advisory`nmore"
            })

        Mock Write-Warn -ModuleName ApplicationBuilder.Build
        Mock Write-BuildLog -ModuleName ApplicationBuilder.Build

        Write-FailureSummary -Context $context

        Should -Invoke Write-Warn -ModuleName ApplicationBuilder.Build -ParameterFilter {
            $Message -match 'Build failures'
        } -Times 1 -Exactly
        Should -Invoke Write-Warn -ModuleName ApplicationBuilder.Build -ParameterFilter {
            $Message -match 'Security scan issues'
        } -Times 1 -Exactly
        Should -Invoke Write-Warn -ModuleName ApplicationBuilder.Build -ParameterFilter {
            $Message -match 'Dependency audit findings'
        } -Times 1 -Exactly
    }

    It 'writes a dry-run SLSA intention without creating an artifact' {
        $context = New-BuildModuleContext -AppPath $TestDrive -DryRun
        { New-SlsaBundle -Context $context } | Should -Not -Throw
        Test-Path (Join-Path $TestDrive '.slsa-bundles') | Should -BeFalse
    }
}
