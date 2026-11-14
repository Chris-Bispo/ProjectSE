#!/usr/bin/env node
// SE RPG - Database Backup Script (Node.js, cross-platform)
// Uses file copy after WAL checkpoint for reliable backups
// Usage: npm run backup [output-dir]

import { mkdirSync, readdirSync, statSync, unlinkSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';

const DB_FILE = process.env.DB_FILE || 'data/se-rpg.db';
const BACKUP_DIR = process.argv[2] || 'backups';
const TIMESTAMP = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const BACKUP_FILE = join(BACKUP_DIR, `se-rpg_${TIMESTAMP}.db`);

console.log(`📦 Backing up ${DB_FILE} → ${BACKUP_FILE}`);

try {
  statSync(DB_FILE);
} catch {
  console.error(`❌ Database not found: ${DB_FILE}`);
  process.exit(1);
}

mkdirSync(BACKUP_DIR, { recursive: true });

try {
  // Open database and checkpoint WAL for consistent state
  const db = new Database(DB_FILE);
  db.pragma('wal_checkpoint = TRUNCATE');
  db.close();

  // Copy database file (atomic on same filesystem)
  copyFileSync(DB_FILE, BACKUP_FILE);

  // Verify backup integrity
  const verifyDb = new Database(BACKUP_FILE, { readonly: true });
  const check = verifyDb.prepare('PRAGMA integrity_check;').get();
  verifyDb.close();

  if (check.integrity_check !== 'ok') {
    throw new Error(`Integrity check failed: ${check.integrity_check}`);
  }

  const stats = statSync(BACKUP_FILE);
  console.log(`✅ Backup created: ${BACKUP_FILE} (${(stats.size / 1024).toFixed(1)} KB)`);

  // Keep only last 30 backups
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  let removed = 0;
  for (const file of readdirSync(BACKUP_DIR)) {
    if (file.startsWith('se-rpg_') && file.endsWith('.db')) {
      const filepath = join(BACKUP_DIR, file);
      if (statSync(filepath).mtimeMs < cutoff) {
        unlinkSync(filepath);
        removed++;
        console.log(`🗑️  Removed old backup: ${file}`);
      }
    }
  }
  if (removed === 0) console.log('🧹 Old backups cleaned (kept last 30 days)');

  // List recent backups
  console.log('\n📋 Recent backups:');
  const backups = readdirSync(BACKUP_DIR)
    .filter(f => f.startsWith('se-rpg_') && f.endsWith('.db'))
    .map(f => ({ name: f, mtime: statSync(join(BACKUP_DIR, f)).mtime, size: statSync(join(BACKUP_DIR, f)).size }))
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, 5);

  for (const b of backups) {
    console.log(`  ${b.mtime.toISOString().slice(0, 19)}  ${(b.size / 1024).toFixed(1).padStart(8)} KB  ${b.name}`);
  }

} catch (err) {
  console.error(`❌ Backup failed: ${err.message}`);
  process.exit(1);
}