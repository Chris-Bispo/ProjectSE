<#
.SYNOPSIS
    SE RPG - Database Backup Script (PowerShell)

.DESCRIPTION
    Creates timestamped SQLite backup with WAL checkpoint.
    Uses SQLite's backup API for consistent snapshots.

.PARAMETER OutputDir
    Directory to store backups (default: backups)

.PARAMETER DbFile
    Path to SQLite database (default: data/se-rpg.db)

.EXAMPLE
    .\scripts\backup.ps1

.EXAMPLE
    .\scripts\backup.ps1 -OutputDir "D:\Backups\se-rpg"
#>

param(
    [string]$OutputDir = "backups",
    [string]$DbFile = "data/se-rpg.db"
)

$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$backupFile = Join-Path $OutputDir "se-rpg_${timestamp}.db"

Write-Host "📦 Backing up $DbFile → $backupFile" -ForegroundColor Cyan

if (-not (Test-Path $DbFile)) {
    Write-Error "❌ Database not found: $DbFile"
    exit 1
}

# Create backup directory
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null

# Use SQLite's backup API via sqlite3 command
# Check if sqlite3 is available
$sqlite3 = Get-Command sqlite3 -ErrorAction SilentlyContinue
if (-not $sqlite3) {
    Write-Warning "sqlite3 not in PATH, trying .\sqlite3.exe"
    if (Test-Path ".\sqlite3.exe") {
        $sqlite3 = ".\sqlite3.exe"
    } else {
        Write-Error "❌ sqlite3 not found. Install SQLite tools or add to PATH."
        exit 1
    }
}

# Perform backup
& $sqlite3 $DbFile ".backup '$backupFile'"
if ($LASTEXITCODE -ne 0) {
    Write-Error "❌ Backup failed!"
    exit 1
}

# Verify backup integrity
$check = & $sqlite3 $backupFile "PRAGMA integrity_check;"
if ($check -notmatch "ok") {
    Write-Error "❌ Backup integrity check failed: $check"
    Remove-Item -Force $backupFile
    exit 1
}

$size = (Get-Item $backupFile).Length / 1KB
Write-Host "✅ Backup created: $backupFile ($([math]::Round($size, 1)) KB)" -ForegroundColor Green

# Keep only last 30 backups
$cutoff = (Get-Date).AddDays(-30)
Get-ChildItem $OutputDir -Filter "se-rpg_*.db" | Where-Object { $_.LastWriteTime -lt $cutoff } | Remove-Item -Force
Write-Host "🧹 Old backups cleaned (kept last 30 days)" -ForegroundColor Yellow

# List recent backups
Write-Host "`n📋 Recent backups:"
Get-ChildItem $OutputDir -Filter "se-rpg_*.db" | Sort-Object LastWriteTime -Descending | Select-Object -First 5 | Format-Table LastWriteTime, Length, Name -AutoSize