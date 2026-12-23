[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSAvoidGlobalVars', '', Justification = 'Pester command mocks share this fixture counter across mock scopes.')]
param()

Describe 'Bicep variable compliance' -Tag 'Unit' {
    BeforeAll {
        $script:SutPath = (Resolve-Path (Join-Path $PSScriptRoot 'Bicep-Var-Compliance-Check.ps1')).Path
        . $script:SutPath -DirectoryPaths @()
        function global:az {
            $global:BicepAzCalls++
            $argsList = @($args)
            $outputIndex = [array]::IndexOf($argsList, '--outfile')
            if ($outputIndex -ge 0) {
                @{
                    parameters = @{
                        location = @{
                            type = 'string'
                            defaultValue = 'eastus'
                            metadata = @{ description = 'Deployment location' }
                        }
                    }
                    variables = @{ prefix = 'edge' }
                } | ConvertTo-Json -Depth 8 |
                    Set-Content -Path $argsList[$outputIndex + 1]
            }
            $global:LASTEXITCODE = 0
        }
    }

    AfterAll {
        Remove-Item Function:\global:az -Force -ErrorAction SilentlyContinue
    }

    BeforeEach {
        $global:BicepAzCalls = 0
    }

    It 'finds Bicep files while excluding shared modules' {
        $root = Join-Path $TestDrive 'blueprints'
        New-Item -ItemType Directory -Path (
            Join-Path $root 'app'
        ), (
            Join-Path $root 'modules/shared'
        ) -Force | Out-Null
        'param name string' | Set-Content -Path (Join-Path $root 'app/main.bicep')
        'param shared string' | Set-Content -Path (Join-Path $root 'modules/shared/module.bicep')

        Push-Location $TestDrive
        try {
            $files = @(Find-BicepFile -DirectoryPaths @('blueprints'))
        }
        finally {
            Pop-Location
        }

        $files | Should -HaveCount 1
        $files[0] | Should -Match 'app[/\\]main\.bicep$'
    }

    It 'converts Bicep through a deterministic CLI fixture and extracts definitions' {
        $bicep = Join-Path $TestDrive 'main.bicep'
        @'
param location string = 'eastus'
var prefix = 'edge'
'@ | Set-Content -Path $bicep

        Push-Location $TestDrive
        try {
            $arm = Convert-BicepToArmTemplate -BicepFilePath $bicep
            $definitions = @(Get-BicepVariableFromJson -ArmTemplatePath $arm -BicepFilePath $bicep)
        }
        finally {
            Pop-Location
        }

        $global:BicepAzCalls | Should -Be 1
        $definitions | Should -HaveCount 2
        ($definitions | Where-Object Name -eq 'location').LineNumber |
            Should -Be 1
        ($definitions | Where-Object Name -eq 'prefix').ElementType |
            Should -Be 'variable'
    }

    It 'reports descriptions that differ across Bicep definitions' {
        $variables = @(
            [pscustomobject]@{
                Name = 'location'
                Description = 'Deployment region'
                RepoRelativePath = '/src/one/main.bicep'
                LineNumber = 2
            }
            [pscustomobject]@{
                Name = 'location'
                Description = 'Region'
                RepoRelativePath = '/src/two/main.bicep'
                LineNumber = 5
            }
            [pscustomobject]@{
                Name = 'prefix'
                Description = 'Prefix'
                RepoRelativePath = '/src/one/main.bicep'
                LineNumber = 8
            }
        )

        $differences = @(Compare-BicepVariable -VariablesList $variables)

        $differences | Should -HaveCount 1
        $differences[0].variable | Should -Be 'location'
        $differences[0].locations | Should -HaveCount 2
    }
}
