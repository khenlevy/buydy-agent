import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classifyLsofListeners } from '../../src/deploy/releaseLocalMac.js';
import { rotateAgentLogs } from '../../src/audit/rotateAgentLogs.js';
import { hydrateAgentConfigEnv } from '../../src/security/ensureAgentSshTunnel.js';
import { agentTradingSettings } from '@buydy/se-agent-profile';

test('lsof check flags wildcard and LAN binds, keeps loopback', () => {
  const out = [
    'COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME',
    'java 1 k 1u IPv4 0x1 0t0 TCP 127.0.0.1:5055 (LISTEN)',
    'ssh 2 k 2u IPv6 0x1 0t0 TCP [::1]:5055 (LISTEN)',
    'java 1 k 3u IPv4 0x1 0t0 TCP *:5055 (LISTEN)',
    'x 3 k 4u IPv4 0x1 0t0 TCP 192.168.1.5:5055 (LISTEN)',
    'z 4 k 5u IPv6 0x1 0t0 TCP [::]:5055 (LISTEN)',
    'other 5 k 6u IPv4 0x1 0t0 TCP 127.0.0.1:15055 (LISTEN)',
  ].join('\n');
  const { listeners, exposed } = classifyLsofListeners(out, 5055);
  assert.equal(listeners.length, 5);
  assert.equal(exposed.length, 3);
  assert.ok(
    exposed.every((l) => !l.includes('127.0.0.1') && !l.includes('[::1]')),
  );
});

test('lsof check with no listeners is clean', () => {
  assert.deepEqual(classifyLsofListeners('', 3001), {
    listeners: [],
    exposed: [],
  });
});

test('log rotation keeps one previous day and empties the live file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-logs-'));
  const file = path.join(dir, 'trader-daemon.stdout.log');
  fs.writeFileSync(file, 'day1\n');
  const t0 = Date.parse('2026-12-01T00:00:00Z');
  assert.deepEqual(rotateAgentLogs({ logDir: dir, nowMs: t0 }).rotated, [
    'trader-daemon.stdout.log',
  ]);
  assert.equal(fs.readFileSync(file, 'utf8'), '');
  assert.equal(fs.readFileSync(`${file}.1`, 'utf8'), 'day1\n');

  fs.appendFileSync(file, 'day2\n');
  assert.deepEqual(
    rotateAgentLogs({ logDir: dir, nowMs: t0 + 60_000 }).rotated,
    [],
  );
  assert.deepEqual(
    rotateAgentLogs({ logDir: dir, nowMs: t0 + 25 * 3600_000 }).rotated,
    ['trader-daemon.stdout.log'],
  );
  assert.equal(fs.readFileSync(`${file}.1`, 'utf8'), 'day2\n');
  assert.equal(fs.readFileSync(file, 'utf8'), '');
});

test('trading settings are the same for dev and prod and ignore the shell', () => {
  for (const profile of ['dev', 'production']) {
    const env = {
      AGENT_ENV_PROFILE: profile,
      AGENT_RISK_MAX_OPEN_POSITIONS: '5',
    };
    hydrateAgentConfigEnv(env);
    for (const [key, value] of Object.entries(agentTradingSettings(null))) {
      assert.equal(env[key], value, `${profile} ${key}`);
    }
  }
});

test('Windows netstat listeners are read and a wildcard bind is exposed', async () => {
  const { netstatListenLines } = await import('../../src/deploy/releaseLocalMac/loopbackSockets.js');
  const out = [
    '  Proto  Local Address          Foreign Address        State           PID',
    '  TCP    127.0.0.1:11434        0.0.0.0:0              LISTENING       4120',
    '  TCP    0.0.0.0:27017          0.0.0.0:0              LISTENING       3300',
    '  TCP    127.0.0.1:50000        127.0.0.1:27017        ESTABLISHED     9',
    '  TCP    [::1]:5055             [::]:0                 LISTENING       77',
  ].join('\r\n');
  assert.equal(classifyLsofListeners(netstatListenLines(out, 11434), 11434).exposed.length, 0);
  assert.equal(classifyLsofListeners(netstatListenLines(out, 5055), 5055).exposed.length, 0);
  const mongo = classifyLsofListeners(netstatListenLines(out, 27017), 27017);
  assert.equal(mongo.listeners.length, 1);
  assert.equal(mongo.exposed.length, 1);
});
