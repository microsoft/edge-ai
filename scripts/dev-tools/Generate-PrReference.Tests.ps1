Describe 'PR reference helper command construction' -Tag 'Unit' {
    BeforeAll {
        $script:PrReferenceSut = (Resolve-Path (Join-Path $PSScriptRoot 'Generate-PrReference.ps1')).Path
        Mock git { throw 'Git access must be mocked' }
        . $script:PrReferenceSut -BaseBranch 'main'
    }

    BeforeEach {
        Mock git {
            $global:LASTEXITCODE = 0
            'fixture'
        }
    }

    It 'loads helpers without invoking Git or generating a reference file' {
        Get-Command Invoke-PrReferenceGeneration -ErrorAction Stop |
            Should -Not -BeNullOrEmpty
        Should -Invoke git -Times 0 -Exactly
    }

    It 'checks Git availability and creates the tracking directory on demand' {
        Mock Get-Command { $null } -ParameterFilter { $Name -eq 'git' }
        { Test-GitAvailability } | Should -Throw '*Git is required*'

        $repoRoot = Join-Path $TestDrive 'repo'
        New-Item -ItemType Directory -Path $repoRoot -Force | Out-Null

        $directory = New-PrDirectory -RepoRoot $repoRoot

        $directory | Should -Be (Join-Path $repoRoot '.copilot-tracking/pr')
        Test-Path -LiteralPath $directory | Should -BeTrue
    }

    It 'prefers origin refs and falls back to the requested base ref' {
        $script:CheckedRefs = @()
        Mock git {
            $candidate = $args[-1]
            $script:CheckedRefs += $candidate
            $global:LASTEXITCODE = if ($candidate -eq 'release') { 0 } else { 1 }
        }

        $result = Resolve-ComparisonReference -BaseBranch 'release'

        $result.Ref | Should -Be 'release'
        $result.Label | Should -Be 'release'
        $script:CheckedRefs | Should -Be @('origin/release', 'release')

        $script:CheckedRefs = @()
        Mock git {
            $script:CheckedRefs += $args[-1]
            $global:LASTEXITCODE = 0
        }

        $result = Resolve-ComparisonReference -BaseBranch 'main'
        $result.Ref | Should -Be 'origin/main'
        $result.Label | Should -Be 'main (via origin/main)'
        $script:CheckedRefs | Should -Be @('origin/main')
    }

    It 'throws for inaccessible comparison refs and failed commit lookups' {
        Mock git { $global:LASTEXITCODE = 1 }

        {
            Resolve-ComparisonReference -BaseBranch 'missing'
        } | Should -Throw "*Branch 'missing' does not exist*"
        {
            Get-ShortCommitHash -Ref 'missing'
        } | Should -Throw "*Failed to resolve ref 'missing'*"
    }

    It 'adds markdown exclusion arguments to diff and summary commands' {
        $script:DiffArgs = @()
        $script:SummaryArgs = @()
        Mock git {
            $global:LASTEXITCODE = 0
            if ($args -contains '--shortstat') {
                $script:SummaryArgs = @($args)
                return '1 file changed, 2 insertions(+), 1 deletion(-)'
            }
            $script:DiffArgs = @($args)
            return 'diff --git a/a.ps1 b/a.ps1'
        }

        Get-DiffOutput -ComparisonRef 'origin/main' -ExcludeMarkdownDiff |
            Should -Be 'diff --git a/a.ps1 b/a.ps1'
        Get-DiffSummary -ComparisonRef 'origin/main' -ExcludeMarkdownDiff |
            Should -Be '1 file changed, 2 insertions(+), 1 deletion(-)'

        $script:DiffArgs | Should -Contain ':!*.md'
        $script:SummaryArgs | Should -Contain '--shortstat'
        $script:SummaryArgs | Should -Contain ':!*.md'
    }

    It 'builds deterministic XML and handles singular and plural line impact' {
        $xml = Get-PrXmlContent `
            -CurrentBranch 'feature/test' `
            -BaseBranch 'main' `
            -CommitEntries @('<commit hash="abc"></commit>') `
            -DiffOutput @('diff --git a/a.ps1 b/a.ps1')

        $xml | Should -Match '(?s)<current_branch>.*feature/test.*</current_branch>'
        $xml | Should -Match '(?s)<base_branch>.*main.*</base_branch>'
        $xml | Should -Match '<commit hash="abc"></commit>'
        $xml | Should -Match 'diff --git a/a.ps1 b/a.ps1'
        Get-LineImpact -DiffSummary '1 file changed, 1 insertion(+), 2 deletions(-)' |
            Should -Be 3
        Get-LineImpact -DiffSummary '0 files changed' | Should -Be 0
    }

    It 'generates the reference file and reports unexpectedly large diffs' {
        $repoRoot = Join-Path $TestDrive 'repo-workflow'
        $prDirectory = Join-Path $repoRoot '.copilot-tracking/pr'
        New-Item -ItemType Directory -Path $prDirectory -Force | Out-Null

        Mock Test-GitAvailability
        Mock Get-RepositoryRoot { $repoRoot }
        Mock New-PrDirectory { $prDirectory }
        Mock git {
            $global:LASTEXITCODE = 0
            'feature/reference'
        }
        Mock Resolve-ComparisonReference {
            [pscustomobject]@{
                Ref   = 'origin/main'
                Label = 'main (via origin/main)'
            }
        }
        Mock Get-ShortCommitHash { 'a1b2c3d' }
        Mock Get-CommitEntry { @('<commit hash="a1b2c3d"></commit>') }
        Mock Get-CommitCount { 2 }
        Mock Get-DiffOutput { @('diff --git a/a.ps1 b/a.ps1') }
        Mock Get-DiffSummary { '1 file changed, 800 insertions(+), 300 deletions(-)' }
        Mock Write-Host

        $file = Invoke-PrReferenceGeneration -BaseBranch 'main' -ExcludeMarkdownDiff

        $file.FullName | Should -Be (Join-Path $prDirectory 'pr-reference.xml')
        Test-Path -LiteralPath $file.FullName | Should -BeTrue
        Get-Content -LiteralPath $file.FullName -Raw |
            Should -Match 'feature/reference'
        Should -Invoke Write-Host -Times 1 -Exactly -ParameterFilter {
            $Object -match 'Large diff detected'
        }
        Should -Invoke Get-DiffOutput -Times 1 -Exactly -ParameterFilter {
            $ExcludeMarkdownDiff
        }
        Should -Invoke Get-DiffSummary -Times 1 -Exactly -ParameterFilter {
            $ExcludeMarkdownDiff
        }
    }
}
