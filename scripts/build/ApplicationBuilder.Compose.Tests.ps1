#Requires -Modules Pester

[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'Pester fixture constructors create in-memory test state only.')]
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseApprovedVerbs', '', Justification = 'The docker-compose function is an exact command-name test stub.')]
param()

$script:ModulesPath = Join-Path $PSScriptRoot 'modules'
Import-Module (Join-Path $script:ModulesPath 'ApplicationBuilder.Helpers.psm1') -Global -Force
Import-Module (Join-Path $script:ModulesPath 'ApplicationBuilder.Compose.psm1') -Global -Force

BeforeAll {
    $script:AddedDockerStub = $false
    $script:AddedLegacyComposeStub = $false

    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        function global:docker {
            throw 'Test stub must be mocked before invocation'
        }
        $script:AddedDockerStub = $true
    }

    if (-not (Get-Command 'docker-compose' -ErrorAction SilentlyContinue)) {
        function global:docker-compose {
            throw 'Test stub must be mocked before invocation'
        }
        $script:AddedLegacyComposeStub = $true
    }

    function New-ComposeContext {
        [pscustomobject]@{
            App = [pscustomobject]@{
                Name = 'edge-app'
            }
            Compose = [pscustomobject]@{
                Available  = $false
                Executable = $null
                ArgsPrefix = @()
            }
        }
    }
}

AfterAll {
    if ($script:AddedDockerStub) {
        Remove-Item Function:\global:docker -Force -ErrorAction SilentlyContinue
    }
    if ($script:AddedLegacyComposeStub) {
        Remove-Item 'Function:\global:docker-compose' -Force -ErrorAction SilentlyContinue
    }
}

Describe 'ApplicationBuilder Compose detection' -Tag 'Unit' {
    It 'returns an already-detected Compose executable without probing commands' {
        $context = New-ComposeContext
        $context.Compose.Available = $true
        $context.Compose.Executable = 'docker'
        $context.Compose.ArgsPrefix = @('compose')

        Mock Get-Command -ModuleName ApplicationBuilder.Compose { throw 'No probe expected' }
        Mock docker -ModuleName ApplicationBuilder.Compose { throw 'No invocation expected' }

        Test-ComposeRequirement -Context $context | Should -BeTrue
        Should -Invoke Get-Command -ModuleName ApplicationBuilder.Compose -Times 0 -Exactly
        Should -Invoke docker -ModuleName ApplicationBuilder.Compose -Times 0 -Exactly
    }

    It 'detects docker compose and records its command prefix' {
        $context = New-ComposeContext

        Mock Get-Command -ModuleName ApplicationBuilder.Compose `
            -ParameterFilter { $Name -eq 'docker' } `
            -MockWith { [pscustomobject]@{ Name = 'docker' } }
        Mock docker -ModuleName ApplicationBuilder.Compose -MockWith {
            $global:LASTEXITCODE = 0
            'Docker Compose version v2.40.0'
        }

        Test-ComposeRequirement -Context $context | Should -BeTrue
        $context.Compose.Executable | Should -Be 'docker'
        $context.Compose.ArgsPrefix | Should -Be @('compose')
        Should -Invoke docker -ModuleName ApplicationBuilder.Compose -Times 1 -Exactly
    }

    It 'falls back from docker compose to docker-compose' {
        $context = New-ComposeContext

        Mock Get-Command -ModuleName ApplicationBuilder.Compose {
            [pscustomobject]@{ Name = $Name }
        }
        Mock docker -ModuleName ApplicationBuilder.Compose -MockWith {
            $global:LASTEXITCODE = 1
        }
        Mock 'docker-compose' -ModuleName ApplicationBuilder.Compose -MockWith {
            $global:LASTEXITCODE = 0
            'docker-compose version 1.29.2'
        }

        Test-ComposeRequirement -Context $context | Should -BeTrue
        $context.Compose.Executable | Should -Be 'docker-compose'
        $context.Compose.ArgsPrefix | Should -HaveCount 0
        Should -Invoke docker -ModuleName ApplicationBuilder.Compose -Times 1 -Exactly
        Should -Invoke 'docker-compose' -ModuleName ApplicationBuilder.Compose -Times 1 -Exactly
    }

    It 'returns false and resets state when no Compose command succeeds' {
        $context = New-ComposeContext
        $context.Compose.Available = $false
        $context.Compose.Executable = 'stale'
        $context.Compose.ArgsPrefix = @('stale')

        Mock Get-Command -ModuleName ApplicationBuilder.Compose {
            [pscustomobject]@{ Name = $Name }
        }
        Mock docker -ModuleName ApplicationBuilder.Compose -MockWith {
            $global:LASTEXITCODE = 1
        }
        Mock 'docker-compose' -ModuleName ApplicationBuilder.Compose -MockWith {
            $global:LASTEXITCODE = 2
        }

        Test-ComposeRequirement -Context $context | Should -BeFalse
        $context.Compose.Available | Should -BeFalse
        $context.Compose.Executable | Should -BeNullOrEmpty
        $context.Compose.ArgsPrefix | Should -HaveCount 0
    }

    It 'rejects a missing Compose context state' {
        { Test-ComposeRequirement -Context ([pscustomobject]@{}) } |
            Should -Throw -ExpectedMessage '*compose state is required*'
    }
}

Describe 'ApplicationBuilder Compose formatting and invocation' -Tag 'Unit' {
    It 'formats unavailable Compose commands without inventing executable state' {
        $context = New-ComposeContext

        Format-ComposeCommand -Context $context |
            Should -Be 'docker compose (unavailable)'
        Format-ComposeCommand -Context $context -Arguments @('build', '--parallel') |
            Should -Be 'docker compose (unavailable) build --parallel'
    }

    It 'formats prefixes and quotes arguments containing spaces' {
        $context = New-ComposeContext
        $context.Compose.Available = $true
        $context.Compose.Executable = 'docker'
        $context.Compose.ArgsPrefix = @('compose')

        Format-ComposeCommand `
            -Context $context `
            -Arguments @('build', '--project-directory', 'path with spaces') |
            Should -Be "docker compose build --project-directory 'path with spaces'"
    }

    It 'captures successful output and preserves exit state' {
        $context = New-ComposeContext
        $context.Compose.Available = $true
        $context.Compose.Executable = 'docker'
        $context.Compose.ArgsPrefix = @('compose')

        Mock docker -ModuleName ApplicationBuilder.Compose -MockWith {
            $global:LASTEXITCODE = 0
            @('line one', 'line two')
        }

        $output = @(Invoke-Compose `
                -Context $context `
                -Arguments @('build') `
                -CaptureOutput)

        $output | Should -Be @('line one', 'line two')
        Should -Invoke docker -ModuleName ApplicationBuilder.Compose -Times 1 -Exactly
    }

    It 'throws with the last output when the Compose command fails' {
        $context = New-ComposeContext
        $context.Compose.Available = $true
        $context.Compose.Executable = 'docker'
        $context.Compose.ArgsPrefix = @('compose')

        Mock docker -ModuleName ApplicationBuilder.Compose -MockWith {
            $global:LASTEXITCODE = 3
            @('starting', 'compose failed')
        }

        { Invoke-Compose -Context $context -Arguments @('build') -CaptureOutput } |
            Should -Throw -ExpectedMessage '*exit code 3*Last output: compose failed*'
    }

    It 'throws before invoking a command when Compose remains unavailable' {
        $context = New-ComposeContext
        Mock Test-ComposeRequirement -ModuleName ApplicationBuilder.Compose { $false }
        Mock docker -ModuleName ApplicationBuilder.Compose { throw 'Compose should not run' }

        { Invoke-Compose -Context $context -Arguments @('build') } |
            Should -Throw -ExpectedMessage '*is not available*'
        Should -Invoke docker -ModuleName ApplicationBuilder.Compose -Times 0 -Exactly
    }
}
