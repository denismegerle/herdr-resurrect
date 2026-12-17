'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { merge } = require('../lib/recovery');
const { signature } = require('../bin/watch');
const { isShell } = require('../lib/allowlist');

const agent = { name: 'pi', session: { kind: 'path', value: '/session.jsonl' } };
function model(panes) {
  return { tool: 'herdr-resurrect', workspaces: [{ workspace_id: 'w1', tabs: [{ tab_id: 'w1:t1', panes }] }] };
}
const pane = { pane_id: 'w1:p1', cwd: '/work' };
const previous = model([{ ...pane, agent }]);
const restored = (m) => m.workspaces[0].tabs[0].panes;

test('shutdown bare-shell saves preserve exact last conversation in recovery only', () => {
  const current = model([{ ...pane, command: { name: '-zsh' } }]);
  const recovered = merge(current, previous);
  assert.deepEqual(restored(recovered)[0].agent, agent);
  assert.equal(restored(recovered)[0].command, undefined);
  assert.equal(restored(current)[0].agent, undefined);
  assert.deepEqual(restored(merge(current, recovered))[0].agent, agent);
});
test('new conversations replace old refs', () => {
  const next = { ...agent, session: { value: '/new.jsonl' } };
  assert.deepEqual(restored(merge(model([{ ...pane, agent: next }]), previous))[0].agent, next);
});
test('explicitly closed panes stay closed', () => {
  assert.deepEqual(restored(merge(model([]), previous)), []);
});
test('changed cwd, tab, or workspace never inherits a conversation', () => {
  const current = model([{ ...pane, cwd: '/other' }]);
  assert.equal(restored(merge(current, previous))[0].agent, undefined);
  for (const kind of ['tab', 'workspace']) {
    const m = model([pane]);
    if (kind === 'tab') m.workspaces[0].tabs[0].tab_id = 'w1:t2';
    else m.workspaces[0].workspace_id = 'w2';
    assert.equal(restored(merge(m, previous))[0].agent, undefined);
  }
});
test('ordinary programs supersede prior agents, even if not allowlisted', () => {
  assert.equal(restored(merge(model([{ ...pane, command: { name: 'vim' } }]), previous))[0].agent, undefined);
});
test('login shells count as shells', () => {
  assert.equal(isShell({ name: '-zsh' }), true);
  assert.equal(isShell({ name: '-bash' }), true);
});
test('watcher notices session changes without agent identity transitions', () => {
  const first = { panes: [{ ...pane, agent: 'pi', agent_session: { value: '/one' } }] };
  const second = { panes: [{ ...first.panes[0], agent_session: { value: '/two' } }] };
  assert.notEqual(signature(first), signature(second));
  assert.equal(signature(first), signature({ ...first, focused_pane_id: 'other' }));
});
