Describe 'Wiki navigation and file structure' -Tag 'Unit' {
    BeforeAll {
        $script:SutPath = (Resolve-Path (Join-Path $PSScriptRoot 'Build-Wiki.ps1')).Path
        . $script:SutPath
    }

    It 'parses nested bold, linked, and plain sidebar entries' {
        $sidebar = Join-Path $TestDrive '_sidebar.md'
        @'
- **Getting Started**
  - [Overview](docs/overview.md)
  - **Reference**
    - [Config](docs/reference/config.md)
- Plain Section
'@ | Set-Content -Path $sidebar
        $SidebarFile = $sidebar
        $SidebarFile | Should -Be $sidebar

        $items = @(ConvertFrom-SidebarNavigation)

        $items | Should -HaveCount 2
        $items[0].Title | Should -Be 'Getting Started'
        $items[0].Children | Should -HaveCount 2
        $items[0].Children[0].Path | Should -Be 'docs/overview.md'
        $items[0].Children[1].Children[0].Title | Should -Be 'Config'
        Get-NavItemCount $items[0] | Should -Be 4
    }

    It 'builds ordered wiki folders while preserving source files' {
        $source = Join-Path $TestDrive 'docs'
        $target = Join-Path $TestDrive 'wiki'
        New-Item -ItemType Directory -Path $source, $target -Force | Out-Null
        $overview = Join-Path $source 'overview.md'
        '# Overview' | Set-Content -Path $overview
        $items = [System.Collections.Generic.List[WikiNavItem]]::new()
        $folder = [WikiNavItem]::new('Getting Started', '', 0)
        $page = [WikiNavItem]::new('Overview', $overview, 1)
        $folder.AddChild($page)
        $items.Add($folder)

        Build-WikiStructure -NavItems $items -BasePath $target

        Test-Path (Join-Path $target 'getting-started/overview.md') |
            Should -BeTrue
        Get-Content -Path (Join-Path $target '.order') -Raw |
            Should -Match 'getting-started'
        Get-Content -Path $overview -Raw | Should -Match '# Overview'
    }

    It 'normalizes empty and unsafe wiki names' {
        Get-SafeFileName '  Edge AI: Overview!?  ' |
            Should -Be 'edge-ai:-overview?'
        Get-SafeFileName '...' | Should -Be 'unnamed'
    }
}
