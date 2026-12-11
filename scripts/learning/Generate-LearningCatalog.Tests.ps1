[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'Pester fixture constructors create catalog test data only.')]
param()

Describe 'Learning catalog fixtures and generation' -Tag 'Unit' {
    BeforeAll {
        $script:SutPath = (Resolve-Path (Join-Path $PSScriptRoot 'Generate-LearningCatalog.ps1')).Path
        . $script:SutPath -LearningRoot $TestDrive

        function New-CatalogFixture {
            param(
                [Parameter(Mandatory)]
                [string]$Path,
                [Parameter(Mandatory)]
                [string]$Title,
                [string]$Id = '',
                [string]$Difficulty = 'Foundation',
                [string[]]$Prerequisites = @(),
                [string[]]$Technologies = @(),
                [string]$Type = 'kata'
            )

            $idField = switch ($Type) {
                'path' { "path_id: $Id" }
                'lab' { "lab_id: $Id" }
                default { "kata_id: $Id" }
            }
            $prerequisitesYaml = if ($Prerequisites.Count -gt 0) {
                "prerequisite_katas:`n" + ($Prerequisites | ForEach-Object { "  - $_" } | Out-String).TrimEnd()
            }
            else {
                'prerequisite_katas: []'
            }
            $technologiesYaml = if ($Technologies.Count -gt 0) {
                "technologies:`n" + ($Technologies | ForEach-Object { "  - $_" } | Out-String).TrimEnd()
            }
            else {
                'technologies: []'
            }
            @"
---
$idField
title: $Title
lab_title: $Title
difficulty: $Difficulty
estimated_time_minutes: 30
$prerequisitesYaml
$technologiesYaml
tags:
  - edge
description: Fixture description
scaffolding_level: medium
---
# $Title
"@ | Set-Content -Path $Path -Encoding UTF8
        }
    }

    It 'scans kata, path, and lab metadata with array normalization' {
        $katas = Join-Path $TestDrive 'katas/edge-deployment'
        $paths = Join-Path $TestDrive 'paths'
        $labs = Join-Path $TestDrive 'training-labs'
        New-Item -ItemType Directory -Path $katas, $paths, $labs -Force | Out-Null
        New-CatalogFixture -Path (Join-Path $katas '100-first.md') -Title 'First Kata' -Id 'first-kata' -Technologies 'pwsh'
        New-CatalogFixture -Path (Join-Path $paths 'edge-path.md') -Title 'Edge Path' -Id 'edge-path' -Type 'path' -Prerequisites 'first-kata'
        New-CatalogFixture -Path (Join-Path $labs 'lab-one.md') -Title 'Lab One' -Id 'lab-one' -Type 'lab'

        $kataItems = @(Get-KataItem -BasePath (Split-Path $katas -Parent))
        $pathItems = @(Get-PathItem -BasePath $paths -SignaturePaths @('edge-path.md'))
        $labItems = @(Get-LabItem -BasePath $labs)

        $kataItems | Should -HaveCount 1
        $kataItems[0].kata_id | Should -Be 'first-kata'
        $kataItems[0].technologies | Should -Contain 'pwsh'
        $pathItems | Should -HaveCount 1
        $pathItems[0].path_id | Should -Be 'edge-path'
        $labItems | Should -HaveCount 1
        $labItems[0].lab_id | Should -Be 'lab-one'
    }

    It 'formats catalog ordering, metadata, and progression deterministically' {
        $foundation = [pscustomobject]@{
            filePath = 'C:/learning/katas/edge/100-first.md'
            kata_id = 'first'
            title = 'Kata: First'
            difficulty = 'Foundation'
            estimated_time_minutes = 30
            prerequisite_katas = @()
            technologies = @('pwsh')
            description = 'First kata'
            scaffolding_level = 'Heavy'
        }
        $advanced = [pscustomobject]@{
            filePath = 'C:/learning/katas/edge/300-later.md'
            kata_id = 'later'
            title = 'Later'
            difficulty = 'Advanced'
            estimated_time_minutes = 60
            prerequisite_katas = @('first')
            technologies = @('docker')
            description = 'Later kata'
            scaffolding_level = 'Light'
        }

        $entry = Format-CatalogEntry -Item $foundation -RelativePath 'katas/edge/100-first.md'
        $catalog = Format-CatalogMarkdown -Katas @($advanced, $foundation)
        $table = Format-KataProgressionTable -Katas @($advanced, $foundation)

        $entry | Should -Match '\*\*Technologies:\*\* pwsh'
        $entry | Should -Match '\*\*Prerequisites:\*\* None'
        $catalog | Should -Match 'Total Content:\*\* 2 items'
        $catalog.IndexOf('Foundation Level') |
            Should -BeLessThan $catalog.IndexOf('Advanced Level')
        $table | Should -Match 'First'
        $table | Should -Match 'Later'
    }

    It 'updates generated category markers while preserving manual content' {
        $readme = Join-Path $TestDrive 'category-readme.md'
        @'
# Category

Manual introduction.

<!-- AUTO-GENERATED: Kata Progression Table START -->
old table
<!-- AUTO-GENERATED: Kata Progression Table END -->

Manual conclusion.
'@ | Set-Content -Path $readme
        $kata = [pscustomobject]@{
            filePath = 'C:/learning/katas/edge/100-first.md'
            title = 'First Kata'
            difficulty = 'Foundation'
            estimated_time_minutes = 20
            prerequisite_katas = @()
            technologies = @('pwsh')
            scaffolding_level = 'Heavy'
            description = 'First kata'
        }

        $updated = Update-CategoryReadmeSection -CategoryPath $readme -Katas @($kata)

        $updated | Should -Match 'Manual introduction'
        $updated | Should -Match 'First Kata'
        $updated | Should -Not -Match 'old table'
        Format-CategoryReadme `
            -Category 'edge' `
            -Katas @($kata) `
            -CategoryPath $readme |
            Should -Match 'First Kata'
    }
}
