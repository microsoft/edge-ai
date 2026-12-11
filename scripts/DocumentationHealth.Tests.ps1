[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSReviewUnusedParameter', '', Justification = 'The URL callback parameter is required by the production health-check callback signature.')]
param()

Describe 'Markdown frontmatter validation' -Tag 'Unit' {
    BeforeAll {
        $script:FrontmatterSut = (Resolve-Path (Join-Path $PSScriptRoot 'Validate-MarkdownFrontmatter.ps1')).Path
        . $script:FrontmatterSut -Files @() -Paths @()
    }

    It 'parses arrays, reports required-field/date issues, and accepts valid content' {
        $docs = Join-Path $TestDrive 'docs'
        New-Item -ItemType Directory -Path $docs -Force | Out-Null
        $valid = Join-Path $docs 'valid.md'
        @'
---
title: Valid
description: Fixture
author: Edge AI
ms.date: 2026-12-10
ms.topic: reference
keywords:
  - edge
  - ai
---
# Valid
'@ | Set-Content -Path $valid
        $invalid = Join-Path $docs 'invalid.md'
        @'
---
title: Invalid
ms.date: yesterday
ms.topic: mystery
keywords: one
---
# Invalid
'@ | Set-Content -Path $invalid

        $parsed = Get-MarkdownFrontmatter -FilePath $valid
        $result = Test-FrontmatterValidation -Files @($valid, $invalid)

        $parsed.Frontmatter.keywords | Should -Contain 'edge'
        $parsed.Frontmatter.keywords | Should -Contain 'ai'
        $result.TotalFilesChecked | Should -Be 2
        ($result.Errors -join "`n") |
            Should -Match 'Missing required field ''description'' in:'
        $result.Warnings -join "`n" | Should -Match 'Invalid date format'
        $result.HasIssues | Should -BeTrue
    }

    It 'resolves full selection and rejects incomplete immutable ranges' {
        $full = Resolve-FrontmatterValidationSelection `
            -ChangeMode 'full' `
            -Paths @('docs')
        $full.Skip | Should -BeFalse
        $full.Parameters.Paths | Should -Contain 'docs'

        {
            Resolve-FrontmatterValidationSelection `
                -ChangeMode 'range' `
                -Paths @('docs') `
                -BaseSha '' `
                -HeadSha ''
        } | Should -Throw -ExpectedMessage '*immutable base and head SHAs*'
    }
}

Describe 'Docsify health checks' -Tag 'Unit' {
    BeforeAll {
        $script:HealthSut = (Resolve-Path (Join-Path $PSScriptRoot 'Invoke-DocsHealthCheck.ps1')).Path
        . $script:HealthSut -SiteUrl 'https://docs.example.test' -OutputJson
    }

    BeforeEach {
        Mock Invoke-WebRequest {
            [pscustomobject]@{
                StatusCode = 200
                Headers    = @{}
                Content    = @'
<script src="docsify.min.js"></script>
<script>window.$docsify={}</script>
<script src="docsify-url-config.js"></script>
<script>EDGE_AI_URL_CONFIG</script>
Getting Started
Project Planning
search.min.js
'@
            }
        }
        $script:Results = @{
            baseUrl = 'https://docs.example.test'
            timestamp = '2026-12-10T12:00:00Z'
            checks = @()
            summary = @{
                passed = 0
                failed = 0
                warnings = 0
            }
        }
    }

    It 'passes deterministic accessibility, Docsify, URL, sidebar, asset, and search checks' {
        Test-SiteAccessibility -BaseUrl 'https://docs.example.test' |
            Select-Object -ExpandProperty passed | Should -BeTrue
        Test-DocsifySetup -BaseUrl 'https://docs.example.test' |
            Select-Object -ExpandProperty passed | Should -BeTrue
        Test-UrlConfiguration -BaseUrl 'https://docs.example.test' |
            Select-Object -ExpandProperty passed | Should -BeTrue
        Test-SidebarNavigation -BaseUrl 'https://docs.example.test' |
            Select-Object -ExpandProperty passed | Should -BeTrue
        Test-AssetsAvailability -BaseUrl 'https://docs.example.test' |
            Select-Object -ExpandProperty passed | Should -BeTrue
        Test-SearchFunctionality -BaseUrl 'https://docs.example.test' |
            Select-Object -ExpandProperty passed | Should -BeTrue
    }

    It 'records failing and warning health checks in the summary' {
        Invoke-HealthCheck `
            -Name 'Failing check' `
            -Url 'https://docs.example.test' `
            -TestFunction { param($url) @{ passed = $false; message = 'failed'; severity = 'error' } }
        Invoke-HealthCheck `
            -Name 'Warning check' `
            -Url 'https://docs.example.test' `
            -TestFunction { param($url) @{ passed = $false; message = 'warning'; severity = 'warning' } }

        $script:Results.checks | Should -HaveCount 2
        $script:Results.summary.failed | Should -Be 1
        $script:Results.summary.warnings | Should -Be 1
        Write-HealthSummary | Should -BeFalse
    }
}
