import {
  chmodSync, linkSync, lstatSync, mkdtempSync, realpathSync, rmSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { INBOX_FILENAME, projectGulfWingInboxEvent } from '../lib/server/gulf-wing-integration.ts';

function requireRegularFile(filename) {
  if (!lstatSync(filename).isFile()) throw new Error('Expected a regular file');
}

function verify(filename) {
  requireRegularFile(filename);
  const db = new DatabaseSync(filename, { readOnly: true, timeout: 5000 });
  try {
    if (db.prepare('PRAGMA journal_mode').get().journal_mode !== 'delete') {
      throw new Error('Expected a standalone backup');
    }
    const checks = db.prepare('PRAGMA integrity_check').all();
    if (checks.length !== 1 || checks[0].integrity_check !== 'ok') {
      throw new Error('SQLite integrity check failed');
    }
    const receipts = db.prepare(
      'SELECT company_id, event_id, digest, payload, received_at FROM gulf_wing_events',
    );
    for (const row of receipts.iterate()) {
      const { receivedAt: _receivedAt, ...event } = projectGulfWingInboxEvent(
        { ...JSON.parse(row.payload), receivedAt: row.received_at }, row.company_id,
      );
      // Check the stored lookup keys and canonical bytes used to deduplicate
      // replays, not just whether SQLite can read the database.
      if (event.eventId !== row.event_id ||
          JSON.stringify(event) !== row.payload ||
          createHash('sha256').update(row.payload).digest('hex') !== row.digest) {
        throw new Error('Inbox receipt verification failed');
      }
    }
  } finally {
    db.close();
  }
}

async function saveBackup(filename) {
  const inboxDir = realpathSync(process.env.GW_SYNC_DATA_DIR || '.gulf-wing');
  const source = path.join(inboxDir, INBOX_FILENAME);
  requireRegularFile(source);
  const destinationDir = realpathSync(path.dirname(filename));
  const relative = path.relative(inboxDir, destinationDir);
  if (relative === '' || (!path.isAbsolute(relative) && relative.split(path.sep)[0] !== '..')) {
    throw new Error('Backup destination must be outside the live inbox directory');
  }

  const destination = path.join(destinationDir, path.basename(filename));
  const staging = mkdtempSync(path.join(destinationDir, '.gulf-wing-backup-'));
  const staged = path.join(staging, INBOX_FILENAME);
  try {
    const live = new DatabaseSync(source, { readOnly: true, timeout: 5000 });
    try {
      await backup(live, staged);
    } finally {
      live.close();
    }
    chmodSync(staged, 0o600);
    const snapshot = new DatabaseSync(staged, { timeout: 5000 });
    try {
      snapshot.prepare('PRAGMA journal_mode=DELETE').get();
    } finally {
      snapshot.close();
    }

    verify(staged);
    // Publish a complete file atomically and refuse an existing destination.
    linkSync(staged, destination);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

const [action, filename, ...extraArgs] = process.argv.slice(2);
if (!['backup', 'verify'].includes(action) || !filename || extraArgs.length) {
  console.error('Usage: node scripts/gulf-wing-inbox-backup.mjs <backup|verify> <backup-file>');
  process.exitCode = 2;
} else {
  try {
    if (action === 'backup') await saveBackup(filename);
    else verify(filename);
    console.log(action === 'backup' ? 'Inbox backup created and verified.' : 'Inbox backup verified.');
  } catch (error) {
    console.error(error?.code === 'EEXIST'
      ? 'Backup destination already exists.'
      : action === 'backup'
        ? 'Inbox backup failed. Check the source database and the private destination outside the inbox directory.'
        : 'Inbox backup verification failed. Expected a standalone inbox database with valid receipts.');
    process.exitCode = 1;
  }
}
