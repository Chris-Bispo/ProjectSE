#!/bin/bash
# SE RPG - Database Backup Script
# Usage: ./scripts/backup.sh [output-dir]
# Creates timestamped SQLite backup with WAL checkpoint

set -euo pipefail

DB_FILE="${DB_FILE:-data/se-rpg.db}"
BACKUP_DIR="${1:-backups}"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_FILE="${BACKUP_DIR}/se-rpg_${TIMESTAMP}.db"

mkdir -p "${BACKUP_DIR}"

echo "📦 Backing up ${DB_FILE} → ${BACKUP_FILE}"

# Check if database exists
if [[ ! -f "${DB_FILE}" ]]; then
    echo "❌ Database not found: ${DB_FILE}"
    exit 1
fi

# Use SQLite's backup API for consistent snapshot (handles WAL)
sqlite3 "${DB_FILE}" ".backup '${BACKUP_FILE}'"

# Verify backup
sqlite3 "${BACKUP_FILE}" "PRAGMA integrity_check;" | grep -q "ok" || {
    echo "❌ Backup integrity check failed!"
    rm -f "${BACKUP_FILE}"
    exit 1
}

SIZE=$(du -h "${BACKUP_FILE}" | cut -f1)
echo "✅ Backup created: ${BACKUP_FILE} (${SIZE})"

# Keep only last 30 backups
find "${BACKUP_DIR}" -name "se-rpg_*.db" -type f -mtime +30 -delete
echo "🧹 Old backups cleaned (kept last 30 days)"

# List recent backups
echo ""
echo "📋 Recent backups:"
ls -lh "${BACKUP_DIR}"/se-rpg_*.db 2>/dev/null | tail -5