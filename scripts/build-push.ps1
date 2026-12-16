# Builds the backend/frontend images and pushes them to the private registry.
# Usage: scripts\build-push.ps1 -Registry registry.example.com/sentinel -Tag 1.0.0 [-NoPush]
param(
    [Parameter(Mandatory = $true)][string]$Registry,
    [Parameter(Mandatory = $true)][string]$Tag,
    [switch]$NoPush
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    foreach ($svc in @(
        @{ Name = 'backend';  File = 'app/java-backend/Dockerfile' },
        @{ Name = 'frontend'; File = 'app/Dockerfile.frontend' })) {
        $image = "$Registry/sentinel-cve-$($svc.Name)"
        docker build -f $svc.File -t "${image}:$Tag" -t "${image}:latest" ./app
        if ($LASTEXITCODE -ne 0) { throw "build failed: $($svc.Name)" }
        if (-not $NoPush) {
            docker push "${image}:$Tag"
            if ($LASTEXITCODE -ne 0) { throw "push failed: $($svc.Name)" }
            docker push "${image}:latest"
            if ($LASTEXITCODE -ne 0) { throw "push failed: $($svc.Name)" }
        }
    }
} finally { Pop-Location }
