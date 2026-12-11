Describe 'ApplicationBuilder entrypoint setup' -Tag 'Unit' {
    BeforeAll {
        $script:PreviousBaseImageTag = $env:BASE_IMAGE_TAG
        $script:BuilderPath = (Resolve-Path (Join-Path $PSScriptRoot 'Application-Builder.ps1')).Path
        . $script:BuilderPath `
            -AppPath $TestDrive `
            -AppName 'edge-app' `
            -Registry 'registry.example.io' `
            -BuildId 'build id!' `
            -BuildEnv 'dev environment!' `
            -CommitSha 'abc123' `
            -DryRun
        $script:NormalizedBuildId = $BuildId
        $script:NormalizedBuildEnv = $BuildEnv
        $script:NormalizedBaseImageTag = $BaseImageTag
    }

    AfterAll {
        $env:BASE_IMAGE_TAG = $script:PreviousBaseImageTag
    }

    It 'normalizes Docker metadata and configures the environment without running the build' {
        $script:NormalizedBuildId | Should -Not -Match '[ !]'
        $script:NormalizedBuildEnv | Should -Not -Match '[ !]'
        $script:NormalizedBaseImageTag | Should -Be $script:NormalizedBuildId
        $env:BASE_IMAGE_TAG | Should -Be $script:NormalizedBuildId
        $env:DOCKER_CLI_EXPERIMENTAL | Should -Not -BeNullOrEmpty
    }
}

Describe 'Build consistency helpers' -Tag 'Unit' {
    BeforeAll {
        $script:ConsistencyPath = (Resolve-Path (Join-Path $PSScriptRoot 'Build-Consistency-Check.ps1')).Path
        . $script:ConsistencyPath
    }

    It 'removes Azure DevOps template suffixes without changing GitHub names' {
        Get-BaseName -FileName 'build-template.yml' -System 'AzDo' |
            Should -Be 'build'
        Get-BaseName -FileName 'build.yml' -System 'GitHub' |
            Should -Be 'build'
    }

    It 'reports parameter differences and file-size similarity' {
        $azdo = Join-Path $TestDrive 'build-template.yml'
        $github = Join-Path $TestDrive 'build.yml'
        @'
parameters:
  - name: project
  - name: environment
jobs:
  - job: build
'@ | Set-Content -Path $azdo
        @'
on: workflow_call
  inputs:
    project:
    region:
jobs:
  build:
'@ | Set-Content -Path $github

        $result = Compare-FileContent -AzDoFilePath $azdo -GitHubFilePath $github

        $result.ParameterDifferences.OnlyInAzDo | Should -Contain 'environment'
        $result.ParameterDifferences.OnlyInGitHub | Should -Contain 'region'
        $result.ContentSimilarity.DifferencePercent | Should -BeGreaterOrEqual 0
    }
}

Describe 'CI helper output contracts' -Tag 'Unit' {
    BeforeAll {
        Import-Module (Join-Path $PSScriptRoot '../ci/Modules/CIHelpers.psm1') -Force
        $script:CIEnvironmentNames = @(
            'GITHUB_ACTIONS',
            'TF_BUILD',
            'AZURE_PIPELINES',
            'GITHUB_OUTPUT',
            'GITHUB_ENV'
        )
        $script:PreviousCIEnvironment = @{}
        foreach ($name in $script:CIEnvironmentNames) {
            $script:PreviousCIEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
        }
    }

    BeforeEach {
        foreach ($name in $script:CIEnvironmentNames) {
            [Environment]::SetEnvironmentVariable($name, $null, 'Process')
        }
    }

    AfterEach {
        foreach ($name in $script:CIEnvironmentNames) {
            [Environment]::SetEnvironmentVariable(
                $name,
                $script:PreviousCIEnvironment[$name],
                'Process'
            )
        }
    }

    It 'detects local, GitHub, and Azure DevOps platforms' {
        Get-CIPlatform | Should -Be 'local'
        $env:GITHUB_ACTIONS = 'true'
        Get-CIPlatform | Should -Be 'github'
        Remove-Item Env:GITHUB_ACTIONS
        $env:TF_BUILD = 'True'
        Get-CIPlatform | Should -Be 'azdo'
    }

    It 'escapes GitHub property data and Azure DevOps commands' {
        ConvertTo-GitHubActionsEscaped -Value "a:b,c%`n::" -ForProperty |
            Should -Be 'a%3Ab%2Cc%25%0A%3A%3A'
        ConvertTo-AzureDevOpsEscaped -Value "a;b[1]%`n" -ForProperty |
            Should -Be 'a%AZP3Bb%AZP5B1%AZP5D%AZP25%AZP0A'
    }

    It 'writes multiline GitHub outputs and environment values with safe delimiters' {
        $env:GITHUB_ACTIONS = 'true'
        $env:GITHUB_OUTPUT = Join-Path $TestDrive 'github-output'
        $env:GITHUB_ENV = Join-Path $TestDrive 'github-env'

        Set-CIOutput -Name 'matrix' -Value "line1`nline2"
        Set-CIEnv -Name 'VALID_NAME' -Value "secret`nvalue"

        Get-Content -Path $env:GITHUB_OUTPUT -Raw |
            Should -Match 'matrix=line1%0Aline2'
        Get-Content -Path $env:GITHUB_ENV -Raw |
            Should -Match '(?s)VALID_NAME<<EOF_[a-f0-9]+.*secret.*value'
    }
}
