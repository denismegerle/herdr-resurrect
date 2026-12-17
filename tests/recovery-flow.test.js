'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('fs');
const os = require('os');
const path = require('path');
// Isolated on-disk state; never touch the user's snapshots or running server.
const state = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-recovery-test-'));
process.env.HERDR_PLUGIN_STATE_DIR = state;
process.env.HERDR_PLUGIN_CONFIG_DIR = path.join(state, 'config');
const herdr = require('../lib/herdr');
const pstree = require('../lib/pstree');
const { save } = require('../lib/snapshot');
const { loadModel, restore } = require('../lib/restore');

test('live save -> shutdown loss -> default boot restore keeps the exact session', () => {
  const original = { ...herdr, query: pstree.query };
  let active = true;
  const commands = [];
  const pane = () => ({ pane_id: 'w1:p1', tab_id: 'w1:t1', cwd: '/work',
    ...(active ? { agent: 'pi', agent_session: { value: '/exact.jsonl' } } : {}) });
  herdr.snapshot = () => ({
    workspaces: [{ workspace_id: 'w1', number: 1, label: 'work' }],
    tabs: [{ tab_id: 'w1:t1', workspace_id: 'w1', number: 1 }], panes: [pane()],
  });
  herdr.processInfo = () => ({ shell_pid: 1, foreground_processes: [{ pid: 1, name: 'zsh' }] });
  herdr.tabList = () => [{ tab_id: 'w1:t1', number: 1 }];
  herdr.paneList = () => [pane()];
  herdr.runInPane = (id, command) => commands.push([id, command]);
  pstree.query = () => null;
  try {
    assert.equal(save().agents, 1);
    active = false;
    assert.equal(save().agents, 0); // raw snapshot remains truthful
    assert.equal(JSON.parse(fs.readFileSync(path.join(state, 'last.json')))
      .workspaces[0].tabs[0].panes[0].agent, undefined);
    const recovered = loadModel();
    assert.equal(recovered.workspaces[0].tabs[0].panes[0].agent.session.value, '/exact.jsonl');
    restore(recovered, { mode: 'rehydrate' });
    assert.deepEqual(commands, [['w1:p1', 'pi --session /exact.jsonl']]);
    assert.equal(loadModel(path.join(state, 'last.json')).workspaces[0].tabs[0].panes[0].agent, undefined);
  } finally {
    Object.assign(herdr, original);
    pstree.query = original.query;
  }
});
