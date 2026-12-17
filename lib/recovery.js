'use strict';
// Keep the last exact conversation reference for each surviving pane. Shutdown
// can clear agent detection before pane.exited autosaves run. Raw snapshots must
// remain truthful, but those bare shells must not erase the recovery journal.
const fs = require('fs');
const path = require('path');
const { STATE_DIR } = require('./paths');
const { isShell } = require('./allowlist');
const FILE = path.join(STATE_DIR, 'recovery.json');

function read() {
  try {
    const model = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (model.tool === 'herdr-resurrect' && Array.isArray(model.workspaces)) return model;
  } catch { /* first run */ }
  return null;
}

function merge(model, previous) {
  const old = new Map();
  for (const w of previous?.workspaces || [])
    for (const t of w.tabs)
      for (const p of t.panes) old.set(p.pane_id, { w, t, p });
  // Only iterate current topology: explicitly closed panes stay closed.
  return {
    ...model,
    workspaces: model.workspaces.map((w) => ({
      ...w,
      tabs: w.tabs.map((t) => ({
        ...t,
        panes: t.panes.map((p) => {
          const prior = old.get(p.pane_id);
          if (p.agent || (p.command && !isShell(p.command)) || !prior ||
              prior.w.workspace_id !== w.workspace_id || prior.t.tab_id !== t.tab_id ||
              prior.p.cwd !== p.cwd || !prior.p.agent?.session?.value) return p;
          const copy = { ...p, agent: prior.p.agent };
          delete copy.command;
          return copy;
        }),
      })),
    })),
  };
}

function write(model) {
  const tmp = `${FILE}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(model, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}

module.exports = { FILE, read, merge, write };
