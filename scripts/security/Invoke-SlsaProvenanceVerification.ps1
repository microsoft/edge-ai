#!/usr/bin/env pwsh
# Copyright (c) 2026 Microsoft Corporation. All rights reserved.
# SPDX-License-Identifier: MIT
#Requires -Version 7.4

<#
.SYNOPSIS
Verifies one artifact against the Edge AI fail-closed SLSA consumer policy.
.DESCRIPTION
Authenticates a GitHub provenance or SPDX attestation, validates the complete
predicate shape, and checks that released sidecars equal the authenticated
bundle and envelope.
.PARAMETER Subject
Local artifact path or immutable OCI subject beginning with oci://.
.PARAMETER ExpectedSubjectName
Subject name required in the authenticated statement.
.PARAMETER ExpectedSubjectDigest
Optional SHA-256 digest for an OCI subject. For local files the digest is
computed and any supplied value must match.
.PARAMETER BundlePath
Full Sigstore bundle path supplied to the GitHub CLI.
.PARAMETER IntotoPath
Released in-toto DSSE envelope sidecar path.
.PARAMETER Repository
GitHub repository in owner/name form.
.PARAMETER SignerWorkflow
Approved signer workflow path in the repository.
.PARAMETER ExpectedSignerSha
Full signer workflow revision.
.PARAMETER ExpectedSourceSha
Full source commit SHA.
.PARAMETER ExpectedSourceRef
Immutable tag or main branch ref recorded in provenance.
.PARAMETER PredicateType
SLSA provenance or SPDX predicate type.
.PARAMETER ProducerWorkflow
Top-level producer workflow path expected in the authenticated predicate.
.EXAMPLE
./Invoke-SlsaProvenanceVerification.ps1 -Subject ./artifact.tar.gz `
  -ExpectedSubjectName artifact.tar.gz -BundlePath ./artifact.sigstore.json `
  -IntotoPath ./artifact.intoto.jsonl -Repository microsoft/edge-ai `
  -SignerWorkflow .github/workflows/slsa-release-provenance-signer.yml `
  -ExpectedSignerSha 0123456789012345678901234567890123456789 `
  -ExpectedSourceSha abcdefabcdefabcdefabcdefabcdefabcdefabcd `
  -ExpectedSourceRef refs/tags/v1.0.0 `
  -PredicateType https://slsa.dev/provenance/v1 `
  -ProducerWorkflow .github/workflows/slsa-release-producer.yml
#>

[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string]$Subject,

    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string]$ExpectedSubjectName,

    [Parameter(Mandatory = $false)]
    [ValidatePattern('^(?:sha256:)?[0-9a-f]{64}$')]
    [string]$ExpectedSubjectDigest,

    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string]$BundlePath,

    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string]$IntotoPath,

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$')]
    [string]$Repository,

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^\.github/workflows/.+\.yml$')]
    [string]$SignerWorkflow,

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[0-9a-f]{40}$')]
    [string]$ExpectedSignerSha,

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[0-9a-f]{40}$')]
    [string]$ExpectedSourceSha,

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^refs/(tags/v[0-9]+\.[0-9]+\.[0-9]+|heads/main)$')]
    [string]$ExpectedSourceRef,

    [Parameter(Mandatory = $true)]
    [ValidateSet('https://slsa.dev/provenance/v1', 'https://spdx.dev/Document/v2.3')]
    [string]$PredicateType,

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^\.github/workflows/.+\.yml$')]
    [string]$ProducerWorkflow
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Assert-Object {
    [CmdletBinding()]
    [OutputType([void])]
    param(
        [Parameter(Mandatory = $true)]
        [AllowNull()]
        [object]$Value,

        [Parameter(Mandatory = $true)]
        [string]$Name
    )

    if ($null -eq $Value -or $Value -isnot [psobject] -or
        $Value -is [System.Array]) {
        throw "Consumer policy failed: $Name must be an object."
    }
}

function Assert-Array {
    [CmdletBinding()]
    [OutputType([void])]
    param(
        [Parameter(Mandatory = $true)]
        [AllowNull()]
        [object]$Value,

        [Parameter(Mandatory = $true)]
        [string]$Name
    )

    if ($null -eq $Value -or $Value -isnot [System.Array]) {
        throw "Consumer policy failed: $Name must be an array."
    }
}

function Assert-PropertySet {
    [CmdletBinding()]
    [OutputType([void])]
    param(
        [Parameter(Mandatory = $true)]
        [psobject]$Value,

        [Parameter(Mandatory = $true)]
        [string[]]$Required,

        [Parameter(Mandatory = $true)]
        [string[]]$Allowed,

        [Parameter(Mandatory = $true)]
        [string]$Name
    )

    $actual = @($Value.PSObject.Properties.Name)
    $missing = @($Required | Where-Object { $_ -notin $actual })
    $unknown = @($actual | Where-Object { $_ -notin $Allowed })
    if ($missing.Count -ne 0 -or $unknown.Count -ne 0) {
        throw "Consumer policy failed: $Name has missing or unknown fields."
    }
}

function Assert-Text {
    [CmdletBinding()]
    [OutputType([void])]
    param(
        [Parameter(Mandatory = $true)]
        [AllowNull()]
        [object]$Actual,

        [Parameter(Mandatory = $true)]
        [string]$Expected,

        [Parameter(Mandatory = $true)]
        [string]$Name
    )

    if ($Actual -isnot [string] -or
        -not [string]::Equals(
            $Actual,
            $Expected,
            [System.StringComparison]::Ordinal)) {
        throw "Consumer policy failed: $Name differs from the approved value."
    }
}

function ConvertTo-CanonicalJson {
    [CmdletBinding()]
    [OutputType([string])]
    param(
        [Parameter(Mandatory = $true)]
        [AllowNull()]
        [object]$Value
    )

    if ($Value -is [psobject] -and $Value -isnot [string] -and
        $Value -isnot [System.Array]) {
        $sorted = [ordered]@{}
        foreach ($property in $Value.PSObject.Properties |
                Sort-Object -Property Name) {
            $sorted[$property.Name] = ConvertTo-CanonicalValue $property.Value
        }
        return $sorted | ConvertTo-Json -Depth 100 -Compress
    }

    return ConvertTo-Json -InputObject $Value -Depth 100 -Compress
}

function ConvertTo-CanonicalValue {
    [CmdletBinding()]
    [OutputType(
        [object],
        [object[]],
        [System.Collections.Specialized.OrderedDictionary])]
    param(
        [Parameter(Mandatory = $true)]
        [AllowNull()]
        [object]$Value
    )

    if ($null -eq $Value) {
        return $null
    }
    if ($Value -is [psobject] -and $Value -isnot [string] -and
        $Value -isnot [System.Array]) {
        $sorted = [ordered]@{}
        foreach ($property in $Value.PSObject.Properties |
                Sort-Object -Property Name) {
            $sorted[$property.Name] = ConvertTo-CanonicalValue $property.Value
        }
        return $sorted
    }
    if ($Value -is [System.Array]) {
        return @(
            foreach ($item in $Value) {
                ConvertTo-CanonicalValue $item
            }
        )
    }
    return $Value
}

function Assert-SlsaPredicate {
    [CmdletBinding()]
    [OutputType([void])]
    param(
        [Parameter(Mandatory = $true)]
        [psobject]$Predicate
    )

    Assert-PropertySet -Value $Predicate `
        -Required @('buildDefinition', 'runDetails') `
        -Allowed @('buildDefinition', 'runDetails') `
        -Name 'SLSA predicate'

    $definition = $Predicate.buildDefinition
    Assert-Object -Value $definition -Name 'build definition'
    Assert-PropertySet -Value $definition `
        -Required @(
            'buildType',
            'externalParameters',
            'internalParameters',
            'resolvedDependencies') `
        -Allowed @(
            'buildType',
            'externalParameters',
            'internalParameters',
            'resolvedDependencies') `
        -Name 'build definition'
    Assert-Text -Actual $definition.buildType `
        -Expected 'https://actions.github.io/buildtypes/workflow/v1' `
        -Name 'build type'

    $external = $definition.externalParameters
    Assert-Object -Value $external -Name 'external parameters'
    Assert-PropertySet -Value $external `
        -Required @('workflow') -Allowed @('workflow') `
        -Name 'external parameters'
    $workflow = $external.workflow
    Assert-Object -Value $workflow -Name 'external workflow'
    Assert-PropertySet -Value $workflow `
        -Required @('ref', 'repository', 'path') `
        -Allowed @('ref', 'repository', 'path') `
        -Name 'external workflow'
    Assert-Text -Actual $workflow.ref -Expected $ExpectedSourceRef `
        -Name 'external workflow ref'
    Assert-Text -Actual $workflow.repository `
        -Expected "https://github.com/$Repository" `
        -Name 'external workflow repository'
    Assert-Text -Actual $workflow.path -Expected $ProducerWorkflow `
        -Name 'external workflow path'

    $internal = $definition.internalParameters
    Assert-Object -Value $internal -Name 'internal parameters'
    Assert-PropertySet -Value $internal `
        -Required @('github') -Allowed @('github') `
        -Name 'internal parameters'
    $github = $internal.github
    Assert-Object -Value $github -Name 'internal GitHub parameters'
    Assert-PropertySet -Value $github `
        -Required @(
            'event_name',
            'repository_id',
            'repository_owner_id',
            'runner_environment') `
        -Allowed @(
            'event_name',
            'repository_id',
            'repository_owner_id',
            'runner_environment') `
        -Name 'internal GitHub parameters'
    Assert-Text -Actual $github.event_name -Expected 'push' `
        -Name 'event name'
    Assert-Text -Actual $github.runner_environment -Expected 'github-hosted' `
        -Name 'runner environment'
    foreach ($identifier in @('repository_id', 'repository_owner_id')) {
        $value = $github.$identifier
        if ($value -isnot [string] -or $value -notmatch '^[0-9]+$') {
            throw "Consumer policy failed: $identifier is not a decimal ID."
        }
    }

    $dependencies = $definition.resolvedDependencies
    Assert-Array -Value $dependencies -Name 'resolved dependencies'
    if ($dependencies.Count -ne 1) {
        throw 'Consumer policy failed: exactly one resolved dependency is required.'
    }
    $dependency = $dependencies[0]
    Assert-Object -Value $dependency -Name 'resolved dependency'
    Assert-PropertySet -Value $dependency `
        -Required @('uri', 'digest') `
        -Allowed @('uri', 'digest') `
        -Name 'resolved dependency'
    Assert-Text -Actual $dependency.uri `
        -Expected "git+https://github.com/$Repository@$ExpectedSourceRef" `
        -Name 'resolved dependency URI'
    Assert-Object -Value $dependency.digest -Name 'dependency digest'
    Assert-PropertySet -Value $dependency.digest `
        -Required @('gitCommit') -Allowed @('gitCommit') `
        -Name 'dependency digest'
    Assert-Text -Actual $dependency.digest.gitCommit `
        -Expected $ExpectedSourceSha `
        -Name 'resolved dependency digest'

    $details = $Predicate.runDetails
    Assert-Object -Value $details -Name 'run details'
    Assert-PropertySet -Value $details `
        -Required @('builder') `
        -Allowed @('builder', 'metadata', 'byproducts') `
        -Name 'run details'
    Assert-Object -Value $details.builder -Name 'builder'
    Assert-PropertySet -Value $details.builder `
        -Required @('id') -Allowed @('id') `
        -Name 'builder'
    Assert-Text -Actual $details.builder.id `
        -Expected "https://github.com/$Repository/$ProducerWorkflow@$ExpectedSourceRef" `
        -Name 'builder identity'
    foreach ($optional in @('metadata', 'byproducts')) {
        if ($details.PSObject.Properties.Name -contains $optional) {
            $value = $details.$optional
            if ($optional -eq 'metadata') {
                Assert-Object -Value $value -Name 'run metadata'
            }
            else {
                Assert-Array -Value $value -Name 'run byproducts'
            }
        }
    }
}

function Assert-SpdxPredicate {
    [CmdletBinding()]
    [OutputType([void])]
    param(
        [Parameter(Mandatory = $true)]
        [AllowNull()]
        [object]$Predicate
    )

    if (-not (Test-Path -LiteralPath $Subject -PathType Leaf)) {
        throw 'Consumer policy failed: the SPDX subject is not a local file.'
    }
    try {
        $expected = Get-Content -LiteralPath $Subject -Raw |
            ConvertFrom-Json -Depth 100
    }
    catch {
        throw 'Consumer policy failed: the SPDX subject is malformed JSON.'
    }
    if (-not [string]::Equals(
            (ConvertTo-CanonicalJson $Predicate),
            (ConvertTo-CanonicalJson $expected),
            [System.StringComparison]::Ordinal)) {
        throw 'Consumer policy failed: the SPDX predicate differs from the artifact.'
    }
}

function Invoke-Verification {
    [CmdletBinding()]
    [OutputType([object])]
    param()

    $isOci = $Subject.StartsWith(
        'oci://',
        [System.StringComparison]::Ordinal)
    if ($isOci) {
        if ([string]::IsNullOrWhiteSpace($ExpectedSubjectDigest)) {
            throw 'Consumer policy failed: OCI verification requires a digest.'
        }
    }
    elseif (-not (Test-Path -LiteralPath $Subject -PathType Leaf)) {
        throw "Consumer policy failed: subject not found: $Subject"
    }

    if (-not (Test-Path -LiteralPath $BundlePath -PathType Leaf) -or
        -not (Test-Path -LiteralPath $IntotoPath -PathType Leaf)) {
        throw 'Consumer policy failed: required provenance sidecar is absent.'
    }

    $subjectDigest = if ($isOci) {
        $ExpectedSubjectDigest -replace '^sha256:', ''
    }
    else {
        (Get-FileHash -LiteralPath $Subject -Algorithm SHA256).Hash.ToLowerInvariant()
    }
    if (-not [string]::IsNullOrWhiteSpace($ExpectedSubjectDigest) -and
        $subjectDigest -cne ($ExpectedSubjectDigest -replace '^sha256:', '')) {
        throw 'Consumer policy failed: the local subject digest differs from policy.'
    }

    $arguments = @(
        'attestation',
        'verify',
        $Subject,
        '--repo',
        $Repository,
        '--bundle',
        $BundlePath,
        '--signer-workflow',
        "$Repository/$SignerWorkflow",
        '--signer-digest',
        $ExpectedSignerSha,
        '--cert-oidc-issuer',
        'https://token.actions.githubusercontent.com',
        '--source-digest',
        $ExpectedSourceSha,
        '--source-ref',
        $ExpectedSourceRef,
        '--predicate-type',
        $PredicateType,
        '--deny-self-hosted-runners',
        '--format',
        'json'
    )
    $output = @(& gh @arguments)
    if ($LASTEXITCODE -ne 0) {
        throw "GitHub attestation verification failed with exit code $LASTEXITCODE."
    }

    try {
        $results = ConvertFrom-Json -InputObject ($output -join [Environment]::NewLine) `
            -Depth 100 -NoEnumerate
    }
    catch {
        throw 'Consumer policy failed: authenticated output is malformed JSON.'
    }
    Assert-Array -Value $results -Name 'authenticated verification output'
    if ($results.Count -ne 1) {
        throw 'Consumer policy failed: exactly one authenticated result is required.'
    }

    $result = $results[0]
    Assert-Object -Value $result -Name 'authenticated verification result'
    Assert-PropertySet -Value $result `
        -Required @('attestation', 'verificationResult') `
        -Allowed @('attestation', 'verificationResult') `
        -Name 'authenticated verification result'
    Assert-Object -Value $result.attestation -Name 'authenticated attestation'
    Assert-Object -Value $result.verificationResult -Name 'verification result'
    Assert-PropertySet -Value $result.verificationResult `
        -Required @('signature', 'verifiedTimestamps', 'statement') `
        -Allowed @('signature', 'verifiedTimestamps', 'statement') `
        -Name 'verification result'

    $statement = $result.verificationResult.statement
    Assert-Object -Value $statement -Name 'statement'
    Assert-PropertySet -Value $statement `
        -Required @('_type', 'subject', 'predicateType', 'predicate') `
        -Allowed @('_type', 'subject', 'predicateType', 'predicate') `
        -Name 'statement'
    Assert-Text -Actual $statement._type `
        -Expected 'https://in-toto.io/Statement/v1' `
        -Name 'statement type'
    Assert-Text -Actual $statement.predicateType -Expected $PredicateType `
        -Name 'predicate type'
    $subjects = $statement.subject
    Assert-Array -Value $subjects -Name 'statement subjects'
    if ($subjects.Count -ne 1) {
        throw 'Consumer policy failed: exactly one statement subject is required.'
    }
    $subjectEntry = $subjects[0]
    Assert-Object -Value $subjectEntry -Name 'statement subject'
    Assert-PropertySet -Value $subjectEntry `
        -Required @('name', 'digest') -Allowed @('name', 'digest') `
        -Name 'statement subject'
    Assert-Text -Actual $subjectEntry.name -Expected $ExpectedSubjectName `
        -Name 'subject name'
    Assert-Object -Value $subjectEntry.digest -Name 'subject digest'
    Assert-PropertySet -Value $subjectEntry.digest `
        -Required @('sha256') -Allowed @('sha256') `
        -Name 'subject digest'
    Assert-Text -Actual $subjectEntry.digest.sha256 -Expected $subjectDigest `
        -Name 'subject digest'

    if ($PredicateType -eq 'https://slsa.dev/provenance/v1') {
        Assert-SlsaPredicate -Predicate $statement.predicate
    }
    else {
        Assert-SpdxPredicate -Predicate $statement.predicate
    }

    try {
        $bundle = Get-Content -LiteralPath $BundlePath -Raw |
            ConvertFrom-Json -Depth 100
        $intotoLines = @(Get-Content -LiteralPath $IntotoPath |
                Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
        if ($intotoLines.Count -ne 1) {
            throw 'exactly one envelope is required'
        }
        $envelope = $intotoLines[0] | ConvertFrom-Json -Depth 100
    }
    catch {
        throw 'Consumer policy failed: released provenance sidecar is malformed.'
    }
    if (-not $bundle.PSObject.Properties['dsseEnvelope']) {
        throw 'Consumer policy failed: the Sigstore bundle has no DSSE envelope.'
    }
    if (-not [string]::Equals(
            (ConvertTo-CanonicalJson $result.attestation),
            (ConvertTo-CanonicalJson $bundle),
            [System.StringComparison]::Ordinal)) {
        throw 'Consumer policy failed: released bundle differs from authenticated evidence.'
    }
    if (-not [string]::Equals(
            (ConvertTo-CanonicalJson $bundle.dsseEnvelope),
            (ConvertTo-CanonicalJson $envelope),
            [System.StringComparison]::Ordinal)) {
        throw 'Consumer policy failed: released envelope differs from the bundle.'
    }

    return $result
}

if ($MyInvocation.InvocationName -ne '.') {
    try {
        $policyInputs = @(
            $Subject,
            $ExpectedSubjectName,
            $ExpectedSubjectDigest,
            $BundlePath,
            $IntotoPath,
            $Repository,
            $SignerWorkflow,
            $ExpectedSignerSha,
            $ExpectedSourceSha,
            $ExpectedSourceRef,
            $PredicateType,
            $ProducerWorkflow)
        if ($policyInputs.Count -ne 12) {
            throw 'Consumer policy inputs are incomplete.'
        }
        $null = Invoke-Verification
        Write-Output 'SLSA consumer policy verification passed.'
    }
    catch {
        Write-Error -ErrorAction Continue $_.Exception.Message
        exit 1
    }
}
