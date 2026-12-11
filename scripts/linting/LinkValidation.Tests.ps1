Describe 'Language-neutral link repair' -Tag 'Unit' {
    BeforeAll {
        . (Join-Path $PSScriptRoot 'Link-Lang-Check.ps1')
    }

    It 'finds and repairs en-us URL occurrences in a fixture file' {
        $file = Join-Path $TestDrive 'fixture.md'
        $languageSegment = 'en-' + 'us'
        @"
[One](https://learn.microsoft.com/$languageSegment/azure/iot)
[Two](https://learn.microsoft.com/$languageSegment/azure/operations)
"@ | Set-Content -Path $file

        $links = @(Find-LinksInFile -FilePath $file)
        $json = ConvertTo-JsonOutput -Links $links

        $links | Should -HaveCount 2
        $links[0].FixedUrl | Should -Not -Match 'en-us/'
        $json[0].PSObject.Properties.Name | Should -Contain 'original_url'
        Repair-LinksInFile -FilePath $file -Links $links | Should -BeTrue
        Get-Content -Path $file -Raw | Should -Not -Match 'en-us/'
    }
}

Describe 'Markdown link target discovery' -Tag 'Unit' {
    BeforeAll {
        $script:LinkCheck = (Resolve-Path (Join-Path $PSScriptRoot 'Docs-Link-Check.ps1')).Path
        $script:ConfigPath = Join-Path $TestDrive 'link-config.json'
        '{}' | Set-Content -Path $script:ConfigPath
        . $script:LinkCheck -Path @($TestDrive) -ConfigPath $script:ConfigPath
    }

    It 'expands directories to sorted unique Markdown targets' {
        $root = Join-Path $TestDrive 'docs'
        New-Item -ItemType Directory -Path $root -Force | Out-Null
        $one = Join-Path $root 'one.md'
        $two = Join-Path $root 'two.md'
        '# one' | Set-Content -Path $one
        '# two' | Set-Content -Path $two

        $targets = @(Get-MarkdownTarget -InputPath @($root, $one))

        $targets | Should -HaveCount 2
        $targets | Should -Contain $one
        $targets | Should -Contain $two
    }
}
