[CmdletBinding()]
param(
    [switch]$ChangedOnly,
    [switch]$SoftFail,
    [string]$SettingsPath = (Join-Path $PSScriptRoot '../../PSScriptAnalyzerSettings.psd1'),
    [string]$OutputPath = './lint-results'
)

$ErrorActionPreference = 'Stop'

function Initialize-PSScriptAnalyzer {
    [CmdletBinding()]
    param()

    Import-Module (Join-Path $PSScriptRoot '../ci/Modules/CIHelpers.psm1') -Force
    Import-Module (Join-Path $PSScriptRoot 'Modules/LintingHelpers.psm1') -Force

    $pinnedAnalyzer = Get-Module -ListAvailable -Name PSScriptAnalyzer |
        Where-Object Version -eq ([version]'1.23.0') |
        Select-Object -First 1
    if (-not $pinnedAnalyzer) {
        Install-Module -Name PSScriptAnalyzer -RequiredVersion '1.23.0' -Force -Scope CurrentUser -AllowClobber
    }
    Import-Module -Name PSScriptAnalyzer -RequiredVersion '1.23.0' -Force
}

function Get-PSScriptAnalyzerFile {
    [CmdletBinding()]
    [OutputType([object[]])]
    param(
        [Parameter(Mandatory = $false)]
        [switch]$ChangedOnly
    )

    if ($ChangedOnly) {
        return @(Get-ChangedFilesFromGit -Extension @('.ps1', '.psm1', '.psd1'))
    }

    return @(Get-FilesRecursive -Extension @('.ps1', '.psm1', '.psd1'))
}

function Invoke-PSScriptAnalyzerFile {
    [CmdletBinding()]
    [OutputType([object[]])]
    param(
        [Parameter(Mandatory = $true)]
        [string]$Path,

        [Parameter(Mandatory = $true)]
        [string]$SettingsPath
    )

    return @(Invoke-ScriptAnalyzer `
            -Path $Path `
            -Settings $SettingsPath `
            -ReportSummary `
            -ErrorAction Stop)
}

function Invoke-PSScriptAnalyzerScan {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true)]
        [string[]]$Files,

        [Parameter(Mandatory = $true)]
        [string]$SettingsPath
    )

    $allResults = @()
    $crashedFiles = @()
    foreach ($file in $Files) {
        try {
            $results = @(Invoke-PSScriptAnalyzerFile -Path $file -SettingsPath $SettingsPath)
            $allResults += $results
        }
        catch {
            $crashedFiles += $file
            Write-Warning "PSScriptAnalyzer internal error on file '$file': $($_.Exception.Message)"
        }
    }

    return [pscustomobject]@{
        Results      = @($allResults)
        CrashedFiles = @($crashedFiles)
    }
}

function ConvertTo-PSScriptAnalyzerAnnotationLevel {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true)]
        [string]$Severity
    )

    $level = switch ($Severity) {
        'Error'       { 'Error' }
        'Warning'     { 'Warning' }
        'Information' { 'Notice' }
        default       { 'Notice' }
    }

    return $level
}

function Write-PSScriptAnalyzerReport {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true)]
        [AllowEmptyCollection()]
        [object[]]$Results,

        [Parameter(Mandatory = $true)]
        [AllowEmptyCollection()]
        [object[]]$Files,

        [Parameter(Mandatory = $true)]
        [string]$OutputPath
    )

    if (-not (Test-Path $OutputPath)) {
        New-Item -ItemType Directory -Path $OutputPath -Force | Out-Null
    }

    $Results | ConvertTo-Json -Depth 5 |
        Set-Content (Join-Path $OutputPath 'psscriptanalyzer-results.json')

    foreach ($result in $Results) {
        $type = ConvertTo-PSScriptAnalyzerAnnotationLevel -Severity $result.Severity
        Write-CIAnnotation -Level $type -Message "$($result.RuleName): $($result.Message)" `
            -File $result.ScriptPath -Line $result.Line -Column $result.Column
    }

    $errorCount = @($Results | Where-Object Severity -eq 'Error').Count
    $warningCount = @($Results | Where-Object Severity -eq 'Warning').Count
    $infoCount = @($Results | Where-Object Severity -eq 'Information').Count

    $summary = @"
## PSScriptAnalyzer Results

| Severity | Count |
|----------|-------|
| Error | $errorCount |
| Warning | $warningCount |
| Information | $infoCount |
| **Total** | **$($Results.Count)** |

Files scanned: $($Files.Count)
"@

    Write-CIStepSummary $summary
    Set-CIOutput -Name 'has-findings' -Value ($Results.Count -gt 0).ToString().ToLower()

    return [pscustomobject]@{
        ErrorCount       = $errorCount
        WarningCount     = $warningCount
        InformationCount = $infoCount
        TotalCount       = $Results.Count
        Summary          = $summary
    }
}

function Invoke-PSScriptAnalyzerLint {
    [CmdletBinding()]
    [OutputType([int])]
    param(
        [Parameter(Mandatory = $false)]
        [switch]$ChangedOnly,

        [Parameter(Mandatory = $false)]
        [switch]$SoftFail,

        [Parameter(Mandatory = $true)]
        [string]$SettingsPath,

        [Parameter(Mandatory = $true)]
        [string]$OutputPath
    )

    Initialize-PSScriptAnalyzer

    $files = @(Get-PSScriptAnalyzerFile -ChangedOnly:$ChangedOnly)
    if ($ChangedOnly -and $files.Count -eq 0) {
        Write-Host 'No changed PowerShell files found.'
        Write-CIStepSummary '## PSScriptAnalyzer Results\n\nNo changed PowerShell files to scan.'
        Set-CIOutput -Name 'has-findings' -Value 'false'
        return 0
    }

    Write-Host "Scanning $($files.Count) file(s)..."

    $scan = Invoke-PSScriptAnalyzerScan -Files $files -SettingsPath $SettingsPath
    $report = Write-PSScriptAnalyzerReport `
        -Results $scan.Results `
        -Files $files `
        -OutputPath $OutputPath

    $hasExecutionFailures = @($scan.CrashedFiles).Count -gt 0
    if ($hasExecutionFailures) {
        foreach ($file in $scan.CrashedFiles) {
            Write-CIAnnotation `
                -Level 'Error' `
                -Message "PSScriptAnalyzer failed to analyze '$file'." `
                -File $file
        }
        Set-CIOutput -Name 'has-findings' -Value 'true'
    }

    if (($report.TotalCount -gt 0 -or $hasExecutionFailures) -and -not $SoftFail) {
        Write-Host "Found $($report.TotalCount) issue(s)."
        if ($hasExecutionFailures) {
            Write-Host "PSScriptAnalyzer could not analyze $(@($scan.CrashedFiles).Count) file(s)."
        }
        return 1
    }

    return 0
}

if ($MyInvocation.InvocationName -ne '.') {
    exit (Invoke-PSScriptAnalyzerLint `
        -ChangedOnly:$ChangedOnly `
        -SoftFail:$SoftFail `
        -SettingsPath $SettingsPath `
        -OutputPath $OutputPath)
}
