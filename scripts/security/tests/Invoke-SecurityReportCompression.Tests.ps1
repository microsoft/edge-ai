Describe 'Security report compression' -Tag 'Unit' {
    BeforeAll {
        $script:SourceRoot = Join-Path $TestDrive 'reports'
        New-Item -ItemType Directory -Path $script:SourceRoot -Force | Out-Null
        $script:SutPath = (Resolve-Path (Join-Path $PSScriptRoot '../Invoke-SecurityReportCompression.ps1')).Path
        . $script:SutPath `
            -SecurityReportsPath $script:SourceRoot `
            -OutputPath (Join-Path $TestDrive 'compressed') `
            -CompressionLevel 9 `
            -PreservePaths $true `
            -GenerateManifest $true
        Set-StrictMode -Off
    }

    BeforeEach {
        Mock Compress-Archive {
            New-Item -ItemType Directory -Path (Split-Path $DestinationPath -Parent) -Force |
                Out-Null
            'archive-fixture' | Set-Content -Path $DestinationPath
        }
    }

    It 'selects bounded compression levels by file type' {
        (Get-OptimalCompressionMethod -FilePath 'report.log' -Level 9).Level |
            Should -Be 6
        (Get-OptimalCompressionMethod -FilePath 'report.xml' -Level 4).Level |
            Should -Be 4
        (Get-OptimalCompressionMethod -FilePath 'artifact.bin' -Level 8).Method |
            Should -Be 'Deflate'
    }

    It 'compresses a fixture directory and reports deterministic stats' {
        $service = Join-Path $script:SourceRoot 'service'
        New-Item -ItemType Directory -Path $service -Force | Out-Null
        ('x' * 100) | Set-Content -Path (Join-Path $service 'report.json')
        $archive = Join-Path $TestDrive 'output/service.zip'

        $stats = Compress-SecurityReportDirectory `
            -SourcePath $service `
            -DestinationPath $archive `
            -ArchiveName 'service.zip' `
            -Level 8

        Test-Path $archive | Should -BeTrue
        $stats.ArchiveName | Should -Be 'service.zip'
        $stats.OriginalSize | Should -BeGreaterThan 0
        $stats.CompressedSize | Should -BeGreaterThan 0
        Should -Invoke Compress-Archive -Times 1 -Exactly
    }

    It 'creates a manifest with aggregate savings' {
        $manifestPath = Join-Path $TestDrive 'manifest.json'
        $stats = @(
            @{
                ArchiveName         = 'one.zip'
                OriginalSize        = 1000
                CompressedSize      = 400
                CompressionRatio    = 0.6
                CompressionDuration = 0.2
                FilePath            = 'one.zip'
            }
        )

        $manifest = New-CompressionManifest `
            -CompressionStats $stats `
            -ManifestPath $manifestPath `
            -Level 8

        $manifest.TotalArchives | Should -Be 1
        $manifest.Summary.TotalOriginalSize | Should -Be 1000
        $manifest.Summary.TotalCompressedSize | Should -Be 400
        $manifest.Summary.OverallCompressionRatio | Should -Be 0.6
        Test-Path $manifestPath | Should -BeTrue
    }

    It 'compresses the whole source when it has no subdirectories' {
        $flatRoot = Join-Path $TestDrive 'flat'
        $output = Join-Path $TestDrive 'flat-output'
        New-Item -ItemType Directory -Path $flatRoot -Force | Out-Null
        'report' | Set-Content -Path (Join-Path $flatRoot 'report.sarif')

        $stats = @(Invoke-SecurityReportCompression `
                -SecurityReportsPath $flatRoot `
                -OutputPath $output `
                -CompressionLevel 6 `
                -PreservePaths $true `
                -GenerateManifest $true)

        $stats | Should -HaveCount 1
        $stats[0].ArchiveName | Should -Be 'security-reports.zip'
        Test-Path (Join-Path $output 'compression-manifest.json') |
            Should -BeTrue
    }
}
