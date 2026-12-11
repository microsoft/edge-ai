Describe 'GitHub branch command construction' -Tag 'Unit' {
    BeforeAll {
        $script:BranchSut = (Resolve-Path (Join-Path $PSScriptRoot 'New-GitHubBranch.ps1')).Path
        . $script:BranchSut `
            -InstallationToken 'fixture-token' `
            -Repository 'microsoft/edge-ai' `
            -BranchName 'feature/test' `
            -SourceBranch 'main'
    }

    BeforeEach {
        Mock Invoke-RestMethod { throw 'GitHub access must be mocked' }
    }

    It 'builds authenticated source-ref and create-ref requests' {
        $script:Requests = @()
        Mock Invoke-RestMethod {
            $script:Requests += [pscustomobject]@{
                Uri     = $Uri
                Method  = $Method
                Headers = $Headers
                Body    = $Body
            }

            if ($Method -eq 'Get') {
                return [pscustomobject]@{
                    object = [pscustomobject]@{ sha = 'a' * 40 }
                }
            }

            return [pscustomobject]@{
                ref    = 'refs/heads/feature/test'
                object = [pscustomobject]@{ sha = 'b' * 40 }
            }
        }

        $response = Invoke-GitHubBranchCreation `
            -InstallationToken 'fixture-token' `
            -Repository 'microsoft/edge-ai' `
            -BranchName 'feature/test' `
            -SourceBranch 'main'

        $response.ref | Should -Be 'refs/heads/feature/test'
        $script:Requests | Should -HaveCount 2
        $script:Requests[0].Uri |
            Should -Be 'https://api.github.com/repos/microsoft/edge-ai/git/ref/heads/main'
        $script:Requests[0].Method | Should -Be 'Get'
        $script:Requests[0].Headers.Authorization | Should -Be 'Bearer fixture-token'
        $script:Requests[1].Uri |
            Should -Be 'https://api.github.com/repos/microsoft/edge-ai/git/refs'
        $script:Requests[1].Method | Should -Be 'Post'
        ($script:Requests[1].Body | ConvertFrom-Json).ref |
            Should -Be 'refs/heads/feature/test'
        ($script:Requests[1].Body | ConvertFrom-Json).sha |
            Should -Be ('a' * 40)
    }

    It 'fails before branch creation when the source ref has no SHA' {
        Mock Invoke-RestMethod {
            [pscustomobject]@{ object = [pscustomobject]@{} }
        } -ParameterFilter { $Method -eq 'Get' }

        {
            Invoke-GitHubBranchCreation `
                -InstallationToken 'fixture-token' `
                -Repository 'microsoft/edge-ai' `
                -BranchName 'feature/test' `
                -SourceBranch 'missing'
        } | Should -Throw -ExpectedMessage "*Failed to retrieve SHA for source branch 'missing'*"

        Should -Invoke Invoke-RestMethod -Times 1 -Exactly
        Should -Invoke Invoke-RestMethod -Times 0 -Exactly -ParameterFilter {
            $Method -eq 'Post'
        }
    }

    It 'maps GitHub not-found responses to exit code two' {
        $notFoundException = [System.Exception]::new('not found')
        $notFoundException | Add-Member -MemberType NoteProperty -Name Response -Value (
            [pscustomobject]@{ StatusCode = 404 }
        )
        $serverException = [System.Exception]::new('server failure')
        $serverException | Add-Member -MemberType NoteProperty -Name Response -Value (
            [pscustomobject]@{ StatusCode = 500 }
        )
        $notFound = [System.Management.Automation.ErrorRecord]::new(
            $notFoundException,
            'NotFound',
            [System.Management.Automation.ErrorCategory]::ResourceUnavailable,
            $null
        )
        $serverFailure = [System.Management.Automation.ErrorRecord]::new(
            $serverException,
            'ServerFailure',
            [System.Management.Automation.ErrorCategory]::InvalidResult,
            $null
        )

        Get-GitHubBranchExitCode -ErrorRecord $notFound | Should -Be 2
        Get-GitHubBranchExitCode -ErrorRecord $serverFailure | Should -Be 1
    }
}

Describe 'GitHub pull-request command construction' -Tag 'Unit' {
    BeforeAll {
        $script:PullRequestSut = (Resolve-Path (Join-Path $PSScriptRoot 'New-GitHubPullRequest.ps1')).Path
        . $script:PullRequestSut `
            -InstallationToken 'fixture-token' `
            -Repository 'microsoft/edge-ai' `
            -Head 'feature/test' `
            -Base 'main' `
            -Title 'Fixture pull request'
    }

    BeforeEach {
        Mock Invoke-RestMethod { throw 'GitHub access must be mocked' }
        Mock Write-Warning
    }

    It 'includes optional body and draft fields only as configured' {
        $withBody = New-GitHubPullRequestBody `
            -Head 'feature/test' `
            -Base 'main' `
            -Title 'Fixture' `
            -Body 'Details' `
            -Draft $true
        $withoutBody = New-GitHubPullRequestBody `
            -Head 'feature/test' `
            -Base 'main' `
            -Title 'Fixture'

        $withBody.head | Should -Be 'feature/test'
        $withBody.base | Should -Be 'main'
        $withBody.draft | Should -BeTrue
        $withBody.body | Should -Be 'Details'
        $withoutBody.ContainsKey('body') | Should -BeFalse
        $withoutBody.draft | Should -BeFalse
    }

    It 'creates the pull request and applies labels with the same token' {
        $script:Requests = @()
        Mock Invoke-RestMethod {
            $script:Requests += [pscustomobject]@{
                Uri     = $Uri
                Method  = $Method
                Headers = $Headers
                Body    = $Body
            }

            if ($Uri -like '*/pulls') {
                return [pscustomobject]@{
                    number   = 42
                    html_url = 'https://github.test/microsoft/edge-ai/pull/42'
                    state    = 'open'
                    draft    = $true
                }
            }

            return [pscustomobject]@{ labels = @('automation') }
        }

        $response = Invoke-GitHubPullRequestCreation `
            -InstallationToken 'fixture-token' `
            -Repository 'microsoft/edge-ai' `
            -Head 'feature/test' `
            -Base 'main' `
            -Title 'Fixture pull request' `
            -Body 'Details' `
            -Draft $true `
            -Labels @('automation')

        $response.number | Should -Be 42
        $script:Requests | Should -HaveCount 2
        $script:Requests[0].Headers.Authorization | Should -Be 'Bearer fixture-token'
        ($script:Requests[0].Body | ConvertFrom-Json).body | Should -Be 'Details'
        ($script:Requests[0].Body | ConvertFrom-Json).draft | Should -BeTrue
        $script:Requests[1].Uri |
            Should -Be 'https://api.github.com/repos/microsoft/edge-ai/issues/42/labels'
        ($script:Requests[1].Body | ConvertFrom-Json).labels |
            Should -Contain 'automation'
    }

    It 'keeps a created pull request successful when labels fail' {
        Mock Invoke-RestMethod {
            if ($Uri -like '*/pulls') {
                return [pscustomobject]@{
                    number   = 43
                    html_url = 'https://github.test/microsoft/edge-ai/pull/43'
                    state    = 'open'
                    draft    = $false
                }
            }

            throw 'label service unavailable'
        }

        $response = Invoke-GitHubPullRequestCreation `
            -InstallationToken 'fixture-token' `
            -Repository 'microsoft/edge-ai' `
            -Head 'feature/test' `
            -Base 'main' `
            -Title 'Fixture pull request' `
            -Labels @('automation')

        $response.number | Should -Be 43
        Should -Invoke Invoke-RestMethod -Times 2 -Exactly
        Should -Invoke Write-Warning -Times 1 -Exactly -ParameterFilter {
            $Message -match 'PR created successfully'
        }
    }

    It 'propagates pull-request creation failures without applying labels' {
        Mock Invoke-RestMethod { throw 'pull request service unavailable' }

        {
            Invoke-GitHubPullRequestCreation `
                -InstallationToken 'fixture-token' `
                -Repository 'microsoft/edge-ai' `
                -Head 'feature/test' `
                -Base 'main' `
                -Title 'Fixture pull request' `
                -Labels @('automation')
        } | Should -Throw -ExpectedMessage '*pull request service unavailable*'

        Should -Invoke Invoke-RestMethod -Times 1 -Exactly
    }
}
