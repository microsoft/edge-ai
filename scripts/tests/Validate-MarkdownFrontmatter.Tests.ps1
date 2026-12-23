#Requires -Modules Pester
# Copyright (c) Microsoft Corporation.
# SPDX-License-Identifier: MIT

BeforeAll {
    $script:RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
    $script:Instructions = Get-Content -Raw -LiteralPath (
        Join-Path $script:RepoRoot '.github/instructions/build-documentation.instructions.md')
    $validator = Get-Content -Raw -LiteralPath (
        Join-Path $script:RepoRoot 'scripts/Validate-MarkdownFrontmatter.ps1')
    $tokens = $null
    $errors = $null
    $ast = [System.Management.Automation.Language.Parser]::ParseFile(
        (Join-Path $script:RepoRoot 'scripts/Validate-MarkdownFrontmatter.ps1'),
        [ref]$tokens, [ref]$errors)
    $functions = $ast.FindAll(
        { param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] },
        $true)
    . ([scriptblock]::Create(($functions | ForEach-Object { $_.Extent.Text }) -join "`n"))

    $dateLine = $validator -split '\r?\n' |
        Where-Object { $_ -match '\$date -notmatch' } |
        Select-Object -First 1
    $script:DatePattern = (
        [regex]::Match($dateLine, "'(?<pattern>[^']+)'").Groups['pattern'].Value
    )
    $topicLine = $validator -split '\r?\n' |
        Where-Object { $_ -match '\$validTopics\s*=' } |
        Select-Object -First 1
    $script:ValidTopics = @(
        [regex]::Matches($topicLine, "'(?<topic>[^']+)'") |
            ForEach-Object { $_.Groups['topic'].Value }
    )

    $dateExample = [regex]::Match(
        $script:Instructions,
        '(?m)^ms\.date:\s*(?<value>[^\r\n]+)\r?$'
    )
    $script:DocumentedDate = $dateExample.Groups['value'].Value
    $topicLine = $script:Instructions -split '\r?\n' |
        Where-Object { $_ -match '^- `ms\.topic`: One of ' } |
        Select-Object -First 1
    $script:DocumentedTopics = @(
        [regex]::Matches($topicLine, '`(?<topic>[^`]+)`') |
            ForEach-Object { $_.Groups['topic'].Value } |
            Where-Object { $_ -ne 'ms.topic' }
    )
    $script:FrontmatterSample = [regex]::Match(
        $script:Instructions,
        '(?ms)^```yaml\r?\n(?<sample>.*?)^```\r?$'
    ).Groups['sample'].Value
}

Describe 'Build documentation frontmatter contract' -Tag 'Unit' {
    It 'documents a date accepted by the executable validator' {
        $script:DocumentedDate | Should -Match $script:DatePattern
    }

    It 'documents every accepted topic and no others' {
        Compare-Object $script:DocumentedTopics $script:ValidTopics |
            Should -BeNullOrEmpty
    }

    It 'contains no retired date or topic vocabulary' {
        $script:Instructions | Should -Not -Match 'MM/DD/YYYY|how-to-guide'
    }

    It 'validates the copyable YAML sample through the canonical parser' {
        $docs = Join-Path $TestDrive 'docs/build-cicd'
        New-Item -ItemType Directory -Path $docs -Force | Out-Null
        $sample = Join-Path $docs 'frontmatter-sample.md'
        Set-Content -LiteralPath $sample -Value $script:FrontmatterSample -Encoding utf8
        $result = Test-FrontmatterValidation -Files @($sample) -WarningsAsErrors

        $result.HasIssues | Should -BeFalse
        $result.Errors | Should -BeNullOrEmpty
        $result.Warnings | Should -BeNullOrEmpty
    }
}
