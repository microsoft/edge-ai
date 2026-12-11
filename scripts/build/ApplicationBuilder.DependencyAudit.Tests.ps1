#Requires -Modules Pester

[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSAvoidGlobalVars', '', Justification = 'Pester module mocks share dependency-audit fixture state across mock scopes.')]
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'Pester fixture constructors create test files and in-memory state only.')]
param()

$script:ModulesPath = Join-Path $PSScriptRoot 'modules'
Import-Module (Join-Path $script:ModulesPath 'ApplicationBuilder.Helpers.psm1') -Global -Force
Import-Module (Join-Path $script:ModulesPath 'ApplicationBuilder.DependencyAudit.psm1') -Global -Force

BeforeAll {
    function global:dotnet { throw 'Test stub must be mocked before invocation' }
    function global:cargo { throw 'Test stub must be mocked before invocation' }
    function global:npm { throw 'Test stub must be mocked before invocation' }
    function global:python { throw 'Test stub must be mocked before invocation' }
    function global:python3 { throw 'Test stub must be mocked before invocation' }
    function global:pip3 { throw 'Test stub must be mocked before invocation' }

    function New-AuditContext {
        param(
            [Parameter(Mandatory)]
            [string]$AppPath
        )

        New-BuildContext `
            -AppPath $AppPath `
            -AppName 'edge-app' `
            -BuildId '42' `
            -BuildEnv 'test' `
            -CommitSha 'abc123' `
            -Confirm:$false
    }

    function New-AuditFile {
        param(
            [Parameter(Mandatory)]
            [string]$Path,
            [string]$Content = ''
        )

        $parent = Split-Path $Path -Parent
        New-Item -ItemType Directory -Path $parent -Force | Out-Null
        $Content | Set-Content -LiteralPath $Path -Encoding UTF8
    }
}

AfterAll {
    Remove-Item Function:\global:dotnet -Force -ErrorAction SilentlyContinue
    Remove-Item Function:\global:cargo -Force -ErrorAction SilentlyContinue
    Remove-Item Function:\global:npm -Force -ErrorAction SilentlyContinue
    Remove-Item Function:\global:python -Force -ErrorAction SilentlyContinue
    Remove-Item Function:\global:python3 -Force -ErrorAction SilentlyContinue
    Remove-Item Function:\global:pip3 -Force -ErrorAction SilentlyContinue
}

Describe 'ApplicationBuilder DependencyAudit' -Tag 'Unit' {
    BeforeEach {
        $global:DependencyAuditState = @{
            Tools = @{
                dotnet  = $true
                cargo   = $true
                npm     = $true
                python  = $true
                python3 = $true
                pip3    = $true
            }
            Dotnet = @{
                Mode = 'clean'
            }
            Cargo = @{
                Mode          = 'clean'
                WorkspaceRoot = $null
            }
            Npm = @{
                Mode = 'clean'
            }
            Python = @{
                Mode = 'clean'
            }
        }

        Mock Get-Command -ModuleName ApplicationBuilder.DependencyAudit -MockWith {
            if ($global:DependencyAuditState.Tools[$Name]) {
                [pscustomobject]@{
                    Name   = $Name
                    Source = $Name
                }
            }
            else {
                $null
            }
        }

        Mock dotnet -ModuleName ApplicationBuilder.DependencyAudit -MockWith {
            if ($args[0] -eq 'restore') {
                $global:LASTEXITCODE = 0
                return
            }

            switch ($global:DependencyAuditState.Dotnet.Mode) {
                'vulnerable' {
                    $global:LASTEXITCODE = 0
                    '{"projects":[{"frameworks":[{"topLevelPackages":[{"id":"Example.Package","resolvedVersion":"1.0.0","vulnerabilities":[{"severity":"High","advisoryUrl":"https://example.test/CVE-1"}]}]}]}]}'
                }
                'invalid' {
                    $global:LASTEXITCODE = 2
                    'not-json'
                }
                'problem' {
                    $global:LASTEXITCODE = 0
                    '{"problems":[{"text":"restore failed"}]}'
                }
                default {
                    $global:LASTEXITCODE = 0
                    '{"projects":[]}'
                }
            }
        }

        Mock cargo -ModuleName ApplicationBuilder.DependencyAudit -MockWith {
            if ($args[0] -eq 'audit' -and $args[1] -eq '--version') {
                $global:LASTEXITCODE = 0
                return 'cargo-audit 0.21.0'
            }

            if ($args[0] -eq 'metadata') {
                $global:LASTEXITCODE = 0
                $workspace = $global:DependencyAuditState.Cargo.WorkspaceRoot
                if ($workspace) {
                    return (@{ workspace_root = $workspace } | ConvertTo-Json -Compress)
                }
                return (@{ workspace_root = $TestDrive } | ConvertTo-Json -Compress)
            }

            if ($args[0] -eq 'audit') {
                switch ($global:DependencyAuditState.Cargo.Mode) {
                    'vulnerable' {
                        $global:LASTEXITCODE = 1
                        'Vulnerability: advisory RUSTSEC-2026-0001'
                    }
                    'error' {
                        $global:LASTEXITCODE = 2
                        'error: could not read advisory database'
                    }
                    default {
                        $global:LASTEXITCODE = 0
                        'No vulnerabilities found'
                    }
                }
                return
            }

            throw "Unexpected cargo invocation: $($args -join ' ')"
        }

        Mock npm -ModuleName ApplicationBuilder.DependencyAudit -MockWith {
            switch ($global:DependencyAuditState.Npm.Mode) {
                'vulnerable' {
                    $global:LASTEXITCODE = 1
                    '{"vulnerabilities":{"example":{"severity":"high"}},"metadata":{"vulnerabilities":{"total":1}}}'
                }
                'invalid' {
                    $global:LASTEXITCODE = 2
                    'npm audit failed'
                }
                default {
                    $global:LASTEXITCODE = 0
                    '{"vulnerabilities":{},"metadata":{"vulnerabilities":{"total":0}}}'
                }
            }
        }

        Mock python -ModuleName ApplicationBuilder.DependencyAudit -MockWith {
            if ($args -contains '--version') {
                $global:LASTEXITCODE = 0
                return 'pip 24.3.1'
            }

            if ($args -contains 'pip_audit' -and $args[-1] -eq '--version') {
                $global:LASTEXITCODE = 0
                return 'pip-audit 2.9.0'
            }

            switch ($global:DependencyAuditState.Python.Mode) {
                'vulnerable' {
                    $global:LASTEXITCODE = 1
                    '{"dependencies":[{"name":"demo","vulns":[{"id":"PYSEC-1"}]}]}'
                }
                'invalid' {
                    $global:LASTEXITCODE = 1
                    'Found vulnerabilities but output is not JSON'
                }
                'error' {
                    $global:LASTEXITCODE = 2
                    'pip-audit internal error'
                }
                default {
                    $global:LASTEXITCODE = 0
                    '[]'
                }
            }
        }

        Mock python3 -ModuleName ApplicationBuilder.DependencyAudit -MockWith {
            $global:LASTEXITCODE = 0
            'pip 24.3.1'
        }
        Mock pip3 -ModuleName ApplicationBuilder.DependencyAudit -MockWith {
            $global:LASTEXITCODE = 0
            'pip 24.3.1'
        }
    }

    AfterEach {
        Remove-Variable DependencyAuditState -Scope Global -ErrorAction SilentlyContinue
    }

    It 'returns true with an empty summary when no dependency manifests exist' {
        $appPath = Join-Path $TestDrive 'empty-app'
        New-Item -ItemType Directory -Path $appPath -Force | Out-Null
        $context = New-AuditContext -AppPath $appPath

        Test-DependencyAudit -Context $context | Should -BeTrue

        $context.DependencyAudit.Results | Should -HaveCount 0
        $context.DependencyAudit.Summary.Total | Should -Be 0
        $context.DependencyAudit.Summary.Clean | Should -Be 0
    }

    It 'throws for an invalid app path and restores the working directory' {
        $before = (Get-Location).Path
        $context = New-AuditContext -AppPath (Join-Path $TestDrive 'missing')

        { Test-DependencyAudit -Context $context } |
            Should -Throw -ExpectedMessage '*Invalid project path*'
        (Get-Location).Path | Should -Be $before
    }

    It 'records .NET as unavailable without invoking a real command' {
        $appPath = Join-Path $TestDrive 'dotnet-missing'
        New-AuditFile -Path (Join-Path $appPath 'edge.sln')
        $context = New-AuditContext -AppPath $appPath
        $global:DependencyAuditState.Tools.dotnet = $false

        Test-DependencyAudit -Context $context | Should -BeFalse

        $context.DependencyAudit.Results[0].Language | Should -Be '.NET'
        $context.DependencyAudit.Results[0].Status | Should -Be 'ERROR'
        $context.DependencyAudit.Results[0].Details | Should -Match 'not available'
        Should -Invoke dotnet -ModuleName ApplicationBuilder.DependencyAudit -Times 0 -Exactly
    }

    It 'records clean and vulnerable .NET audit results from synthetic JSON' -ForEach @(
        @{ Mode = 'clean'; Status = 'CLEAN'; Result = $true }
        @{ Mode = 'vulnerable'; Status = 'VULNERABLE'; Result = $false }
        @{ Mode = 'problem'; Status = 'ERROR'; Result = $false }
        @{ Mode = 'invalid'; Status = 'ERROR'; Result = $false }
    ) {
        param($Mode, $Status, $Result)

        $appPath = Join-Path $TestDrive "dotnet-$Mode"
        New-AuditFile -Path (Join-Path $appPath 'edge.sln')
        $context = New-AuditContext -AppPath $appPath
        $global:DependencyAuditState.Dotnet.Mode = $Mode

        Test-DependencyAudit -Context $context | Should -Be $Result

        $context.DependencyAudit.Results | Should -HaveCount 1
        $context.DependencyAudit.Results[0].Language | Should -Be '.NET'
        $context.DependencyAudit.Results[0].Status | Should -Be $Status
        Should -Invoke dotnet -ModuleName ApplicationBuilder.DependencyAudit -Times 2 -Exactly
    }

    It 'records clean and vulnerable Rust audits with a lockfile' -ForEach @(
        @{ Mode = 'clean'; Status = 'CLEAN'; Result = $true }
        @{ Mode = 'vulnerable'; Status = 'VULNERABLE'; Result = $false }
        @{ Mode = 'error'; Status = 'ERROR'; Result = $false }
    ) {
        param($Mode, $Status, $Result)

        $appPath = Join-Path $TestDrive "rust-$Mode"
        New-AuditFile -Path (Join-Path $appPath 'Cargo.toml') -Content '[package]'
        New-AuditFile -Path (Join-Path $appPath 'Cargo.lock') -Content 'version = 3'
        $context = New-AuditContext -AppPath $appPath
        $global:DependencyAuditState.Cargo.Mode = $Mode

        Test-DependencyAudit -Context $context | Should -Be $Result

        $context.DependencyAudit.Results | Should -HaveCount 1
        $context.DependencyAudit.Results[0].Language | Should -Be 'Rust'
        $context.DependencyAudit.Results[0].Status | Should -Be $Status
        Should -Invoke cargo -ModuleName ApplicationBuilder.DependencyAudit -ParameterFilter {
            $args[0] -eq 'install'
        } -Times 0 -Exactly
    }

    It 'records a missing Rust lockfile without installing tools' {
        $appPath = Join-Path $TestDrive 'rust-no-lock'
        New-AuditFile -Path (Join-Path $appPath 'Cargo.toml') -Content '[package]'
        $context = New-AuditContext -AppPath $appPath
        $global:DependencyAuditState.Cargo.WorkspaceRoot = Join-Path $TestDrive 'missing-workspace-lock'

        Test-DependencyAudit -Context $context | Should -BeFalse

        $context.DependencyAudit.Results | Should -HaveCount 1
        $context.DependencyAudit.Results[0].Status | Should -Be 'ERROR'
        $context.DependencyAudit.Results[0].Details | Should -Match 'Cargo.lock not found'
        Should -Invoke cargo -ModuleName ApplicationBuilder.DependencyAudit -ParameterFilter {
            $args[0] -eq 'install'
        } -Times 0 -Exactly
    }

    It 'records clean, vulnerable, and invalid Node audit output' -ForEach @(
        @{ Mode = 'clean'; Status = 'CLEAN'; Result = $true }
        @{ Mode = 'vulnerable'; Status = 'VULNERABLE'; Result = $false }
        @{ Mode = 'invalid'; Status = 'ERROR'; Result = $false }
    ) {
        param($Mode, $Status, $Result)

        $appPath = Join-Path $TestDrive "node-$Mode"
        New-AuditFile -Path (Join-Path $appPath 'package.json') -Content '{"name":"demo"}'
        New-AuditFile -Path (Join-Path $appPath 'package-lock.json') -Content '{"lockfileVersion":3}'
        $context = New-AuditContext -AppPath $appPath
        $global:DependencyAuditState.Npm.Mode = $Mode

        Test-DependencyAudit -Context $context | Should -Be $Result

        $context.DependencyAudit.Results | Should -HaveCount 1
        $context.DependencyAudit.Results[0].Language | Should -Be 'Node.js'
        $context.DependencyAudit.Results[0].Status | Should -Be $Status
        Should -Invoke npm -ModuleName ApplicationBuilder.DependencyAudit -Times 1 -Exactly
    }

    It 'records clean, vulnerable, non-JSON, and tool-failure Python audit output' -ForEach @(
        @{ Mode = 'clean'; Status = 'CLEAN'; Result = $true }
        @{ Mode = 'vulnerable'; Status = 'VULNERABLE'; Result = $false }
        @{ Mode = 'invalid'; Status = 'ERROR'; Result = $false }
        @{ Mode = 'error'; Status = 'ERROR'; Result = $false }
    ) {
        param($Mode, $Status, $Result)

        $appPath = Join-Path $TestDrive "python-$Mode"
        New-AuditFile -Path (Join-Path $appPath 'requirements.txt') -Content 'requests==2.32.0'
        $context = New-AuditContext -AppPath $appPath
        $global:DependencyAuditState.Python.Mode = $Mode

        Test-DependencyAudit -Context $context | Should -Be $Result

        $context.DependencyAudit.Results | Should -HaveCount 1
        $context.DependencyAudit.Results[0].Language | Should -Be 'Python'
        $context.DependencyAudit.Results[0].Status | Should -Be $Status
        Should -Invoke python -ModuleName ApplicationBuilder.DependencyAudit -ParameterFilter {
            $args[0] -eq '-m' -and $args[1] -eq 'pip' -and $args[2] -eq 'install'
        } -Times 0 -Exactly
    }

    It 'aggregates clean, vulnerable, and error counts across languages' {
        $appPath = Join-Path $TestDrive 'all-languages'
        New-AuditFile -Path (Join-Path $appPath 'edge.sln')
        New-AuditFile -Path (Join-Path $appPath 'Cargo.toml') -Content '[package]'
        New-AuditFile -Path (Join-Path $appPath 'Cargo.lock') -Content 'version = 3'
        New-AuditFile -Path (Join-Path $appPath 'package.json') -Content '{"name":"demo"}'
        New-AuditFile -Path (Join-Path $appPath 'package-lock.json') -Content '{"lockfileVersion":3}'
        New-AuditFile -Path (Join-Path $appPath 'requirements.txt') -Content 'requests==2.32.0'
        $context = New-AuditContext -AppPath $appPath
        $global:DependencyAuditState.Cargo.Mode = 'vulnerable'
        $global:DependencyAuditState.Python.Mode = 'error'

        Test-DependencyAudit -Context $context | Should -BeFalse

        $context.DependencyAudit.Summary.Total | Should -Be 4
        $context.DependencyAudit.Summary.Clean | Should -Be 2
        $context.DependencyAudit.Summary.Vulnerable | Should -Be 1
        $context.DependencyAudit.Summary.Errors | Should -Be 1
    }
}
