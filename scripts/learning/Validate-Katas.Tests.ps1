[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSAvoidGlobalVars', '', Justification = 'The Pester npx mock shares its invocation counter across command scopes.')]
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'Pester fixture constructors create kata test data only.')]
param()

Describe 'Kata validation and repair behavior' -Tag 'Unit' {
    BeforeAll {
        $script:SutPath = (Resolve-Path (Join-Path $PSScriptRoot 'kata-validation/Validate-Katas.ps1')).Path
        . $script:SutPath -Quiet
        $global:KataNpxCalls = 0
        function global:npx {
            $global:KataNpxCalls++
            $global:LASTEXITCODE = 0
            ''
        }

        function New-KataFixture {
            param(
                [Parameter(Mandatory)]
                [string]$Path,
                [string]$KataId = 'kata-1',
                [string]$Body = '',
                [string]$Prerequisites = ''
            )

            $prerequisiteYaml = if ($Prerequisites) {
                "`nprerequisite_katas:`n  - $Prerequisites"
            }
            else {
                "`nprerequisite_katas: []"
            }
            @"
---
title: Test Kata
description: Deterministic fixture
author: Test
ms.date: 2026-12-10
kata_id: $KataId
kata_category: edge-deployment
kata_difficulty: 1
learning_objectives:
  - Learn a concept
success_criteria:
  - Complete the task
estimated_time_minutes: 30
required_tools:
  - PowerShell
related_katas: []
tags:
  - edge
focus_concept: testing
focus_platform: edge
setup_time_minutes: 5
practice_time_minutes: 20
conceptual_depth: 2
conceptual_breadth: 2
ai_coaching_enabled: false
hint_strategy: progressive$prerequisiteYaml
---
$Body
"@ | Set-Content -Path $Path -Encoding UTF8
        }
    }

    AfterAll {
        Remove-Item Function:\global:npx -Force -ErrorAction SilentlyContinue
        Remove-Variable -Name KataNpxCalls -Scope Global -ErrorAction SilentlyContinue
    }

    BeforeEach {
        $Script:Errors = @()
        $Script:Warnings = @()
        $Script:KataFiles = @()
        $Script:KataIdLookup = @{}
        $Script:CategoryStats = @{}
        $Script:KataPath = @()
        $Script:ProjectRoot = $TestDrive
        $Script:KataDirectory = Join-Path $TestDrive 'learning/katas'
        $Script:TemplatePath = Join-Path $TestDrive 'kata-template.md'
        New-Item -ItemType Directory -Path $Script:KataDirectory -Force | Out-Null
    }

    It 'parses valid frontmatter and reports malformed or missing frontmatter' {
        $valid = Join-Path $TestDrive 'valid.md'
        New-KataFixture -Path $valid
        $invalid = Join-Path $TestDrive 'invalid.md'
        'name: missing delimiters' | Set-Content -Path $invalid
        $badYaml = Join-Path $TestDrive 'bad-yaml.md'
        "---`ntitle: [broken`n---`n# Body" | Set-Content -Path $badYaml

        $frontmatter = Get-YamlFrontmatter -FilePath $valid
        $missing = Get-YamlFrontmatter -FilePath $invalid
        $malformed = Get-YamlFrontmatter -FilePath $badYaml

        $frontmatter.title | Should -Be 'Test Kata'
        $frontmatter.kata_id | Should -Be 'kata-1'
        $missing | Should -BeNullOrEmpty
        $malformed | Should -BeNullOrEmpty
        $Script:Errors.Count | Should -BeGreaterThan 1
    }

    It 'records missing fields, sections, task structure, and unknown sections' {
        $file = Join-Path $TestDrive 'incomplete.md'
        @'
---
title: Incomplete
---
## Surprise Section
No task.
'@ | Set-Content -Path $file
        $frontmatter = Get-YamlFrontmatter -FilePath $file

        Test-RequiredField -Frontmatter $frontmatter -FilePath $file
        Test-RequiredSection -FilePath $file
        Test-SectionCompliance -FilePath $file | Should -BeTrue

        ($Script:Errors.Message -join "`n") |
            Should -Match 'Missing required fields: description'
        $Script:Errors.Message | Should -Contain 'No task sections found (expected format: ''## Task 1:'', ''## Task 2:'', etc.)'
        $Script:Warnings.Message | Should -Contain 'Unknown section ''## Surprise Section'' not defined in template. Consider using standard sections: ''Quick Context'', ''Essential Setup'', ''Practice Tasks'', ''Completion Check'', ''Reference Appendix'''
    }

    It 'discovers kata paths and validates prerequisite references' {
        $category = Join-Path $Script:KataDirectory 'edge-deployment'
        New-Item -ItemType Directory -Path $category -Force | Out-Null
        $first = Join-Path $category '01-first.md'
        $second = Join-Path $category '02-second.md'
        New-KataFixture -Path $first -KataId 'first-kata'
        New-KataFixture -Path $second -KataId 'second-kata' -Prerequisites 'first-kata'

        $Script:KataPath = @($category)
        $files = @(Find-KataFile)
        $frontmatter = Get-YamlFrontmatter -FilePath $second
        Test-Prerequisite -Frontmatter $frontmatter -FilePath $second

        $files | Should -HaveCount 2
        $Script:Errors | Should -HaveCount 0

        $frontmatter.prerequisite_katas = @('missing-kata')
        Test-Prerequisite -Frontmatter $frontmatter -FilePath $second
        $Script:Errors.Message | Should -Contain 'Prerequisite kata not found: missing-kata'
    }

    It 'repairs inclusive-language and duplicate-frontmatter issues without real markdownlint' {
        $file = Join-Path $TestDrive 'repair.md'
        @'
---
title: Repair
---
## Quick Context
Master how to operate the line.
---
duplicate: true
field: one
other: two
extra: three
---
'@ | Set-Content -Path $file
        Repair-KataContent -FilePath $file
        $content = Get-Content -Path $file -Raw

        $content | Should -Match 'Learn how to operate the line'
        $content | Should -Not -Match 'duplicate: true'
        $global:KataNpxCalls | Should -Be 1
    }
}
