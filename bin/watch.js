#!/usr/bin/env node
'use strict';
// Startup hooks exist in Herdr 0.9.1. Poll session refs as well as shape: switching
// Pi conversations does not necessarily emit pane.agent_detected a second time.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const boot = require('../lib/boot');
const { STATE_DIR, ensureDirs } = require('../lib/paths');
const herdr = require('../lib/herdr');
const { save } = require('../lib/snapshot');

function signature(snap) {
  return JSON.stringify((snap.panes || []).map((p) => [
    p.pane_id, p.tab_id, p.cwd, p.agent, p.agent_session,
  ]).sort((a, b) => a[0].localeCompare(b[0])));
}

async function main() {
  ensureDirs();
  if (process.argv.includes('--start')) {
    const fd = fs.openSync(path.join(STATE_DIR, 'watch.log'), 'a', 0o600);
    try {
      const child = spawn(process.execPath, [__filename], {
        detached: true, stdio: ['ignore', fd, fd], env: process.env,
      });
      child.unref();
    } finally { fs.closeSync(fd); }
    return;
  }
  const token = boot.token();
  if (!token) throw new Error('cannot identify Herdr server boot');
  const lock = path.join(STATE_DIR, `watch-${token.replace(/[^A-Za-z0-9]/g, '_')}.json`);
  try {
    const previous = JSON.parse(fs.readFileSync(lock, 'utf8'));
    process.kill(previous.pid, 0);
    return;
  } catch { /* no live worker for this boot */ }
  // Startup runs once per server; manual starts are sequential and idempotent.
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, token }), { mode: 0o600 });
  await require('./on-event').main(); // restore BEFORE the first autosave
  let last = '';
  const tick = () => {
    if (boot.token() !== token) return false;
    const snap = herdr.snapshot();
    if (!snap || !Array.isArray(snap.panes)) throw new Error('Herdr API unavailable');
    const next = signature(snap);
    if (next !== last) { save(); last = next; }
    return true;
  };
  // Do not save on termination: the OS may already have killed the agents.
  let failures = 0;
  while (true) {
    try {
      if (!tick()) break;
      failures = 0;
    } catch (e) {
      console.error(new Date().toISOString(), e.message);
      if (++failures >= 3) throw e;
    }
    await new Promise((resolve) => setTimeout(resolve, 10000));
  }
}

if (require.main === module) main().catch((e) => {
  console.error(new Date().toISOString(), e.message);
  process.exitCode = 1;
});
module.exports = { signature };
