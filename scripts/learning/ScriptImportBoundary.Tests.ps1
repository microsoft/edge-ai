Describe 'Learning and wiki script import boundaries' -Tag 'Unit' {
    BeforeAll {
        $script:ValidateKatasPath = (Resolve-Path (Join-Path $PSScriptRoot 'kata-validation/Validate-Katas.ps1')).Path
        $script:CatalogPath = (Resolve-Path (Join-Path $PSScriptRoot 'Generate-LearningCatalog.ps1')).Path
        $script:WikiPath = (Resolve-Path (Join-Path $PSScriptRoot '../Build-Wiki.ps1')).Path
        Mock Install-Module { throw 'PowerShell modules must not be installed during test import' }
    }

    It 'loads the kata validator without module installation or validation exit' {
        . $script:ValidateKatasPath -Quiet

        Get-Command Invoke-KataValidation -ErrorAction Stop |
            Should -Not -BeNullOrEmpty
        Should -Invoke Install-Module -Times 0 -Exactly
    }

    It 'loads catalog functions without writing learning documents' {
        $learningRoot = Join-Path $TestDrive 'learning'
        New-Item -ItemType Directory -Path $learningRoot -Force | Out-Null
        $sentinel = Join-Path $learningRoot 'catalog.md'
        'existing catalog' | Set-Content -Path $sentinel

        . $script:CatalogPath -LearningRoot $learningRoot

        Get-Command Format-CatalogMarkdown -ErrorAction Stop |
            Should -Not -BeNullOrEmpty
        Get-Content -Path $sentinel -Raw | Should -Match 'existing catalog'
    }

    It 'loads wiki functions without clearing an existing wiki directory' {
        $wikiRoot = Join-Path $TestDrive '.wiki'
        New-Item -ItemType Directory -Path $wikiRoot -Force | Out-Null
        $sentinel = Join-Path $wikiRoot 'sentinel.md'
        'keep me' | Set-Content -Path $sentinel

        Push-Location $TestDrive
        try {
            . $script:WikiPath
        }
        finally {
            Pop-Location
        }

        Get-Command Build-WikiStructure -ErrorAction Stop |
            Should -Not -BeNullOrEmpty
        Get-Content -Path $sentinel -Raw | Should -Match 'keep me'
    }
}
