Describe 'GitHub App authentication helpers' -Tag 'Unit' {
    BeforeAll {
        $script:SutPath = (Resolve-Path (Join-Path $PSScriptRoot 'auth/Get-GitHubInstallationToken.ps1')).Path
        . $script:SutPath `
            -ClientId '12345' `
            -PrivateKey 'fixture' `
            -Repository 'microsoft/edge-ai'
    }

    It 'normalizes escaped PEM content and validates malformed keys' {
        $privateKeyLabel = 'PRIVATE ' + 'KEY'
        $escaped = "-----BEGIN $privateKeyLabel-----`nfixture`n-----END $privateKeyLabel-----" -replace "`n", '\n'

        ConvertTo-ProperPemFormat -PemContent $escaped |
            Should -Be "-----BEGIN $privateKeyLabel-----`nfixture`n-----END $privateKeyLabel-----"
        {
            ConvertTo-ProperPemFormat -PemContent 'not a key'
        } | Should -Throw -ExpectedMessage '*expected header*'
    }

    It 'generates a decodable RS256 JWT with GitHub claims' {
        $rsa = [System.Security.Cryptography.RSA]::Create(2048)
        try {
            $pem = $rsa.ExportRSAPrivateKeyPem()
            $jwt = New-GitHubAppJWT -ClientId '12345' -PrivateKeyContent $pem
        }
        finally {
            $rsa.Dispose()
        }

        $segments = $jwt -split '\.'
        $segments | Should -HaveCount 3
        $pad = ('=' * ((4 - ($segments[0].Length % 4)) % 4))
        $header = [System.Text.Encoding]::UTF8.GetString(
            [Convert]::FromBase64String($segments[0].Replace('-', '+').Replace('_', '/') + $pad)
        ) | ConvertFrom-Json
        $pad = ('=' * ((4 - ($segments[1].Length % 4)) % 4))
        $payload = [System.Text.Encoding]::UTF8.GetString(
            [Convert]::FromBase64String($segments[1].Replace('-', '+').Replace('_', '/') + $pad)
        ) | ConvertFrom-Json

        $header.alg | Should -Be 'RS256'
        $payload.iss | Should -Be '12345'
        $payload.exp - $payload.iat | Should -Be 600
    }
}
