import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { createGulfWingReceiver, INBOX_FILENAME, readGulfWingInbox } from '../lib/server/gulf-wing-integration.ts';

const cli = fileURLToPath(new URL('./gulf-wing-inbox-backup.mjs', import.meta.url));

test('online backup retains committed WAL receipts and duplicate handling after restore', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'gw-inbox-backup-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const inbox = path.join(root, 'live');
  const restored = path.join(root, 'restored');
  const archive = path.join(root, 'inbox-backup.sqlite');
  const key = randomBytes(32).toString('hex');
  const companyId = 'backup-test-company';
  const env = { GULF_WING_COMPANY_ID: companyId, GULF_WING_INTEGRATION_KEY: key };
  const live = createGulfWingReceiver({ env, dataDir: inbox });

  function run(action, filename) {
    return spawnSync(process.execPath, [cli, action, filename], {
      encoding: 'utf8', timeout: 15000, env: { ...process.env, GW_SYNC_DATA_DIR: inbox },
    });
  }

  const occurredAt = new Date().toISOString();
  async function deliver(receiver, eventId) {
    const body = JSON.stringify({
      version: 1, companyId, eventId, eventType: 'job.approved', jobId: 'backup-test-job', occurredAt,
    });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', Buffer.from(key, 'hex')).update(timestamp + '.' + body).digest('hex');
    const request = new Request('http://fixture.invalid/events', {
      method: 'POST', body,
      headers: {
        'content-type': 'application/json', 'x-gw-timestamp': timestamp, 'x-gw-signature': signature,
      },
    });
    const response = await receiver.handle(request, 'events');
    assert.equal(response.status, 200);
    return (await response.json()).duplicate;
  }

  assert.equal(run('backup', archive).status, 1);
  assert.equal(existsSync(archive), false);
  assert.equal(await deliver(live, 'first'), false);
  const liveDb = new DatabaseSync(path.join(inbox, INBOX_FILENAME));
  try {
    liveDb.exec('BEGIN');
    liveDb.prepare('SELECT event_id FROM gulf_wing_events').get();
    assert.equal(await deliver(live, 'in-wal'), false);
    assert.ok(statSync(path.join(inbox, INBOX_FILENAME + '-wal')).size > 32);

    const saved = run('backup', archive);
    assert.equal(saved.status, 0, saved.stderr);
    assert.equal(run('verify', archive).status, 0);
    assert.equal(run('backup', path.join(inbox, 'inside.sqlite')).status, 1);

    assert.equal(await deliver(live, 'after-backup'), false);
    assert.match(run('backup', archive).stderr, /already exists/);
    assert.equal(run('verify', archive).status, 0);
    assert.deepEqual(readdirSync(root).sort(), ['inbox-backup.sqlite', 'live']);

    mkdirSync(restored);
    copyFileSync(archive, path.join(restored, INBOX_FILENAME));
    assert.deepEqual(readGulfWingInbox({ env, dataDir: restored }).map(row => row.eventId).sort(), ['first', 'in-wal']);
    const recovered = createGulfWingReceiver({ env, dataDir: restored });
    assert.equal(await deliver(recovered, 'in-wal'), true);
    assert.equal(readGulfWingInbox({ env, dataDir: restored }).length, 2);

    // An isolated restore can resume accepting new work without changing
    // either the live inbox or the archived snapshot.
    assert.equal(await deliver(recovered, 'after-restore'), false);
    const restarted = createGulfWingReceiver({ env, dataDir: restored });
    assert.equal(await deliver(restarted, 'after-restore'), true);
    assert.deepEqual(readGulfWingInbox({ env, dataDir: restored }).map(row => row.eventId).sort(),
      ['after-restore', 'first', 'in-wal']);
    assert.deepEqual(readGulfWingInbox({ env, dataDir: inbox }).map(row => row.eventId).sort(),
      ['after-backup', 'first', 'in-wal']);
    const snapshot = new DatabaseSync(archive, { readOnly: true });
    try {
      assert.deepEqual(snapshot.prepare('SELECT event_id FROM gulf_wing_events ORDER BY event_id')
        .all().map(row => row.event_id), ['first', 'in-wal']);
    } finally {
      snapshot.close();
    }

    const corrupt = path.join(root, 'corrupt.sqlite');
    writeFileSync(corrupt, 'Invalid SQLite data');
    assert.equal(run('verify', corrupt).status, 1);
  } finally {
    liveDb.close();
  }
});
