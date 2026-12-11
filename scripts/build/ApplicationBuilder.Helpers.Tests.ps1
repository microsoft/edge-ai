#Requires -Modules Pester

[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'Pester fixture constructors create in-memory test state only.')]
param()

$script:HelpersModulePath = Join-Path $PSScriptRoot 'modules/ApplicationBuilder.Helpers.psm1'
Import-Module $script:HelpersModulePath -Force

BeforeAll {
    function New-HelperContext {
        param(
            [Parameter(Mandatory)]
            [string]$AppPath
        )

        New-BuildContext `
            -AppPath $AppPath `
            -AppName 'edge-app' `
            -Registry 'registry.example.io' `
            -BuildId 'Build 42' `
            -BuildEnv 'dev environment' `
            -CommitSha 'ABCDEF1234567890' `
            -DockerBuildArgs $null `
            -Confirm:$false
    }
}

Describe 'ApplicationBuilder helper normalization' -Tag 'Unit' {
    It 'flattens hashtable build arguments in deterministic input order' {
        $inputArgs = [ordered]@{
            API_URL = 'https://example.test'
            BUILD   = 42
        }

        @(ConvertTo-BuildArgList -InputArgs $inputArgs) |
            Should -Be @('--build-arg', 'API_URL=https://example.test', '--build-arg', 'BUILD=42')
    }

    It 'parses JSON and returns a scalar invalid value unchanged' {
        @(ConvertTo-BuildArgList -InputArgs '{"TOKEN":"value"}') |
            Should -Be @('--build-arg', 'TOKEN=value')

        @(ConvertTo-BuildArgList -InputArgs 'not-json') |
            Should -Be @('not-json')
    }

    It 'returns empty values for null and whitespace inputs' {
        @(ConvertTo-BuildArgList -InputArgs $null) | Should -HaveCount 0
        @(ConvertTo-BuildArgList -InputArgs '   ') | Should -HaveCount 0
    }

    It 'builds deduplicated common arguments and preserves caller values' {
        $result = @(Get-CommonBuildArgument `
                -AppName 'edge-app' `
                -BuildId '42' `
                -BuildEnv 'dev' `
                -CommitSha 'abc123' `
                -BaseImageTag 'base' `
                -DockerBuildArgs @{
                    buildArgs = [ordered]@{
                        CHANNEL = 'stable'
                        APP_NAME = 'edge-app'
                    }
                })

        $result | Should -Contain 'APP_NAME=edge-app'
        $result | Should -Contain 'BUILD_ID=42'
        $result | Should -Contain 'BUILD_ENVIRONMENT=dev'
        $result | Should -Contain 'COMMIT_SHA=abc123'
        $result | Should -Contain 'BASE_IMAGE_TAG=base'
        $result | Should -Contain 'CHANNEL=stable'
        @($result | Where-Object { $_ -eq 'APP_NAME=edge-app' }) | Should -HaveCount 1
    }

    It 'normalizes additional Docker options and appends verbose progress once' {
        $result = @(Get-AdditionalDockerBuildArgument `
                -DockerBuildArgs @{
                    options = @('--no-cache', '--pull')
                    flags = @('--progress', 'plain')
                } `
                -EnableVerboseProgress)

        $result | Should -Be @('--no-cache', '--pull', '--progress', 'plain')
    }

    It 'formats safe names and file sizes at their boundaries' {
        ConvertTo-SafeFileName -InputString ' image:with/slashes?.tar ' -Replacement '-' |
            Should -Be ' image-with-slashes-.tar '
        Format-FileSize -Bytes 1024 | Should -Be '1.00 KB'
        Format-FileSize -Bytes 1048576 | Should -Be '1.00 MB'
        Format-FileSize -Bytes 1073741824 | Should -Be '1.00 GB'
    }
}

Describe 'ApplicationBuilder path and tag behavior' -Tag 'Unit' {
    InModuleScope ApplicationBuilder.Helpers {
        It 'resolves relative, empty, and rooted paths without escaping the base by policy' {
            $base = Join-Path $TestDrive 'app-root'
            $expected = [IO.Path]::GetFullPath((Join-Path $base 'services/api'))

            Resolve-AppRelativePath -BasePath $base -RelativePath 'services/api' |
                Should -Be $expected
            Resolve-AppRelativePath -BasePath $base -RelativePath '' |
                Should -Be $base

            $rooted = [IO.Path]::GetFullPath((Join-Path $TestDrive 'absolute/dockerfile'))
            Resolve-AppRelativePath -BasePath $base -RelativePath $rooted |
                Should -Be $rooted
        }
    }

    It 'normalizes Docker tag components and enforces tag constraints' {
        ConvertTo-DockerTagValue -Source 'Release Candidate #1' -Fallback 'release' |
            Should -Be 'release-candidate-1'
        ConvertTo-DockerTagValue -Source '###' -Fallback 'fallback' |
            Should -Be 'fallback'
        (ConvertTo-DockerTagValue -Source ('a' * 140)).Length | Should -Be 128

        { Test-DockerTagValue -Value 'UPPER CASE' -Name 'BuildId' } |
            Should -Throw -ExpectedMessage '*invalid characters*'
    }

    It 'builds registry-qualified default and custom image tags without duplicates' {
        $metadata = [pscustomobject]@{
            Name       = 'api'
            Repository = 'edge-app/api'
            Tags       = @('preview', 'edge-app/api:preview', 'Release Candidate')
        }

        $tags = @(Get-ServiceBuildTag `
                -ServiceMetadata $metadata `
                -AppName 'edge-app' `
                -Registry 'registry.example.io/' `
                -BuildId 'Build 42' `
                -BuildEnv 'dev environment' `
                -CommitSha 'ABCDEF1234567890')

        $tags | Should -Contain 'registry.example.io/edge-app/api:build-42'
        $tags | Should -Contain 'registry.example.io/edge-app/api:dev-environment'
        $commitTag = 'registry.example.io/edge-app/api:' + 'abcdef123456'
        $tags | Should -Contain $commitTag
        $tags | Should -Contain 'registry.example.io/edge-app/api:preview'
        $tags | Should -Contain 'registry.example.io/edge-app/api:release-candidate'
        @($tags | Where-Object { $_ -eq 'registry.example.io/edge-app/api:preview' }) |
            Should -HaveCount 1
    }

    It 'normalizes invalid build metadata into fallback-safe tags' {
        $metadata = [pscustomobject]@{
            Name = 'api'
            Tags = @($null, '')
        }

        { Get-ServiceBuildTag `
                -ServiceMetadata $metadata `
                -AppName 'edge-app' `
                -Registry 'local' `
                -BuildId '!!!' `
                -BuildEnv 'dev' `
                -CommitSha '!' } |
            Should -Not -Throw
    }

    It 'normalizes compose project names and safely retrieves optional properties' {
        Get-ComposeProjectName -AppName ' Edge App! ' | Should -Be 'edge-app'
        Get-ComposeProjectName -AppPath '/tmp/500-Media-Capture' | Should -Be '500-media-capture'
        Get-ComposeProjectName | Should -Be 'app'

        $object = [pscustomobject]@{ present = 'value' }
        Get-SafeProperty -Object $object -PropertyName 'present' | Should -Be 'value'
        Get-SafeProperty -Object $object -PropertyName 'missing' | Should -BeNullOrEmpty
    }
}

Describe 'ApplicationBuilder retry and context behavior' -Tag 'Unit' {
    BeforeEach {
        Mock Start-Sleep -ModuleName ApplicationBuilder.Helpers
    }

    It 'returns after a transient failure and records the retry wait' {
        $state = [pscustomobject]@{ Attempts = 0 }

        $result = Invoke-WithRetry `
            -ScriptBlock {
                $state.Attempts++
                if ($state.Attempts -lt 3) { throw 'temporary' }
                'complete'
            } `
            -MaxAttempts 3 `
            -DelaySeconds 7 `
            -OperationDescription 'fixture operation'

        $result | Should -Be 'complete'
        $state.Attempts | Should -Be 3
        Should -Invoke Start-Sleep -ModuleName ApplicationBuilder.Helpers -Times 2 -Exactly
        Should -Invoke Start-Sleep -ModuleName ApplicationBuilder.Helpers -ParameterFilter { $Seconds -eq 7 } -Times 2 -Exactly
    }

    It 'throws after retry exhaustion and performs only the configured waits' {
        $state = [pscustomobject]@{ Attempts = 0 }

        {
            Invoke-WithRetry `
                -ScriptBlock {
                    $state.Attempts++
                    throw 'persistent'
                } `
                -MaxAttempts 2 `
                -DelaySeconds 1 `
                -OperationDescription 'fixture operation'
        } | Should -Throw

        $state.Attempts | Should -Be 2
        Should -Invoke Start-Sleep -ModuleName ApplicationBuilder.Helpers -Times 1 -Exactly
    }

    It 'constructs a complete context and honors WhatIf' {
        $context = New-HelperContext -AppPath $TestDrive

        $context.App.Path | Should -Be $TestDrive
        $context.App.Name | Should -Be 'edge-app'
        $context.App.Registry | Should -Be 'registry.example.io'
        $context.App.BaseImageTag | Should -Be 'Build 42'
        $context.Compose.ProjectName | Should -Be 'edge-app'
        $context.DependencyAudit.Results | Should -HaveCount 0
        $context.Build.Results | Should -HaveCount 0
        $context.Flags.DryRun | Should -BeFalse

        New-BuildContext `
            -AppPath $TestDrive `
            -AppName 'edge-app' `
            -BuildId '42' `
            -BuildEnv 'dev' `
            -CommitSha 'abc123' `
            -WhatIf `
            -Confirm:$false |
            Should -BeNullOrEmpty
    }

    It 'validates required containers and application properties' {
        $valid = New-HelperContext -AppPath $TestDrive
        { Test-Parameter -Context $valid } | Should -Not -Throw

        $missingContainer = [pscustomobject]@{}
        { Test-Parameter -Context $missingContainer } | Should -Throw

        $missingProperty = New-HelperContext -AppPath $TestDrive
        $missingProperty.App.CommitSha = ' '
        { Test-Parameter -Context $missingProperty } | Should -Throw
    }

    It 'checks command and application-path dependencies without invoking Docker' {
        $context = New-HelperContext -AppPath $TestDrive

        Mock Test-CommandExist -ModuleName ApplicationBuilder.Helpers { $true }
        { Test-Dependency -Context $context } | Should -Not -Throw

        Mock Test-CommandExist -ModuleName ApplicationBuilder.Helpers { $false }
        { Test-Dependency -Context $context } | Should -Throw -ExpectedMessage '*Docker is not installed*'

        Mock Test-CommandExist -ModuleName ApplicationBuilder.Helpers { $true }
        $context.App.Path = Join-Path $TestDrive 'missing-app'
        { Test-Dependency -Context $context } | Should -Throw -ExpectedMessage '*Application path does not exist*'
    }
}

Describe 'ApplicationBuilder application structure' -Tag 'Unit' {
    It 'short-circuits a .nobuild component' {
        $appPath = Join-Path $TestDrive 'nobuild'
        New-Item -ItemType Directory -Path $appPath -Force | Out-Null
        New-Item -ItemType File -Path (Join-Path $appPath '.nobuild') -Force | Out-Null
        $context = New-HelperContext -AppPath $appPath
        $context.Compose.Available = $true
        $context.Compose.DetectedServices = @('stale')
        $context.Compose.BuildableServices = @('stale')

        Get-ApplicationStructure -Context $context

        $context.Compose.Available | Should -BeFalse
        $context.Compose.DetectedServices | Should -HaveCount 0
        $context.Compose.BuildableServices | Should -HaveCount 0
    }

    It 'records Dockerfiles when no compose manifest exists' {
        $appPath = Join-Path $TestDrive 'dockerfile-only'
        $servicePath = Join-Path $appPath 'services/api'
        New-Item -ItemType Directory -Path $servicePath -Force | Out-Null
        New-Item -ItemType File -Path (Join-Path $servicePath 'Dockerfile.dev') -Force | Out-Null
        $context = New-HelperContext -AppPath $appPath

        Get-ApplicationStructure -Context $context

        $context.Compose.ManifestFiles | Should -HaveCount 0
        $context.Compose.PrimaryFile | Should -BeNullOrEmpty
        $context.HasDockerfiles | Should -BeTrue
        $context.Dockerfiles.Name | Should -Contain 'Dockerfile.dev'
    }

    It 'parses compose build metadata and detects buildable services' {
        $appPath = Join-Path $TestDrive 'compose-app'
        $apiPath = Join-Path $appPath 'services/api'
        New-Item -ItemType Directory -Path $apiPath -Force | Out-Null
        $composePath = Join-Path $appPath 'docker-compose.yml'
        New-Item -ItemType File -Path $composePath -Force | Out-Null
        New-Item -ItemType File -Path (Join-Path $apiPath 'Dockerfile') -Force | Out-Null

        Mock Get-Command -ModuleName ApplicationBuilder.Helpers `
            -ParameterFilter { $Name -eq 'ConvertFrom-Yaml' } `
            -MockWith { [pscustomobject]@{ Name = 'ConvertFrom-Yaml' } }
        Mock ConvertFrom-Yaml -ModuleName ApplicationBuilder.Helpers {
            @{
                services = @{
                    api = @{
                        build = @{
                            context = './services/api'
                            dockerfile = 'Dockerfile'
                            target = 'runtime'
                            args = [ordered]@{
                                VERSION = '1.2.3'
                                CHANNEL = 'stable'
                            }
                        }
                        image = '${REGISTRY}/edge-app/api:${BUILD_ID}'
                        profiles = @('local')
                        tags = @('dev')
                    }
                    external = @{
                        image = 'dependency:latest'
                    }
                }
            }
        }

        $context = New-HelperContext -AppPath $appPath
        Get-ApplicationStructure -Context $context

        $context.Compose.ManifestFiles | Should -HaveCount 1
        $context.Compose.PrimaryFile | Should -Be $composePath
        $context.Compose.Available | Should -BeTrue
        $context.Compose.DetectedServices | Should -Contain 'api'
        $context.Compose.DetectedServices | Should -Contain 'external'
        @($context.Compose.BuildableServices).Count | Should -Be 1

        $service = $context.Compose.BuildableServices[0]
        $service.Name | Should -Be 'api'
        $service.BuildContext | Should -Be (Join-Path 'services' 'api')
        $service.Dockerfile | Should -Be 'Dockerfile'
        $service.Target | Should -Be 'runtime'
        $service.BuildArgs | Should -Contain 'VERSION=1.2.3'
        $service.BuildArgs | Should -Contain 'CHANNEL=stable'
        $service.ImageName | Should -Be 'registry.example.io/edge-app/api:Build 42'
        $service.Profiles | Should -Contain 'local'
        $service.Tags | Should -Contain 'dev'
    }

    It 'continues safely when compose YAML parsing fails' {
        $appPath = Join-Path $TestDrive 'invalid-compose'
        New-Item -ItemType Directory -Path $appPath -Force | Out-Null
        New-Item -ItemType File -Path (Join-Path $appPath 'compose.yml') -Force | Out-Null

        Mock Get-Command -ModuleName ApplicationBuilder.Helpers `
            -ParameterFilter { $Name -eq 'ConvertFrom-Yaml' } `
            -MockWith { [pscustomobject]@{ Name = 'ConvertFrom-Yaml' } }
        Mock ConvertFrom-Yaml -ModuleName ApplicationBuilder.Helpers { throw 'invalid yaml' }

        $context = New-HelperContext -AppPath $appPath
        { Get-ApplicationStructure -Context $context } | Should -Not -Throw

        $context.Compose.Available | Should -BeTrue
        $context.Compose.DetectedServices | Should -HaveCount 0
        $context.Compose.BuildableServices | Should -HaveCount 0
    }

    It 'skips compose service extraction when YAML parsing is unavailable' {
        $appPath = Join-Path $TestDrive 'yaml-unavailable'
        New-Item -ItemType Directory -Path $appPath -Force | Out-Null
        New-Item -ItemType File -Path (Join-Path $appPath 'compose.yaml') -Force | Out-Null

        Mock Get-Command -ModuleName ApplicationBuilder.Helpers `
            -ParameterFilter { $Name -eq 'ConvertFrom-Yaml' } `
            -MockWith { $null }

        $context = New-HelperContext -AppPath $appPath
        Get-ApplicationStructure -Context $context

        $context.Compose.Available | Should -BeTrue
        $context.Compose.DetectedServices | Should -HaveCount 0
    }
}
