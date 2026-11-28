import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fixture, run } from './helpers.mjs';

const fx = fixture();
after(() => fx.cleanup());
const script = 'hooks/pre-compact.mjs';
let sequence = 0;
function project(content, minutes = 0, configured = '.claude/handoff.md') {
  const cwd = join(fx.dir, `project-${sequence++}`);
  const file = join(cwd, configured);
  mkdirSync(dirname(file), { recursive: true });
  if (content !== undefined) {
    writeFileSync(file, content);
    const time = new Date(Date.now() - minutes * 60000);
    utimesSync(file, time, time);
  }
  return { cwd, file };
}
function invoke(cwd, env = {}, extra = {}) {
  return run(script, { hook_event_name: 'PreCompact', cwd, ...extra }, { ...fx.env, ...env });
}
function check(result, silent = false) {
  assert.equal(result.status, 0, result.error?.message);
  assert.equal(result.stderr, '');
  if (silent) return assert.equal(result.stdout, '');
  assert.match(result.stdout, /Handoff reminder:/);
  assert.match(result.stdout, /Run \/handoff/);
  assert.match(result.stdout, /never blocks/);
  assert.ok(!result.stdout.includes('permissionDecision'));
  return result.stdout;
}

test('fresh handoff is silent', () => check(invoke(project('current state', 29).cwd), true));
test('stale handoff prints an advisory without blocking compaction', () => {
  const output = check(invoke(project('stale state', 31).cwd));
  assert.match(output, /31m old/);
});
test('missing and empty handoffs remind the model to create one', () => {
  assert.match(check(invoke(project(undefined).cwd)), /missing/);
  assert.match(check(invoke(project('').cwd)), /empty/);
});
test('custom freshness setting and invalid fallback', () => {
  const { cwd } = project('state', 2);
  check(invoke(cwd, { TOKEN_SAVER_HANDOFF_STALE_MIN: '1' }));
  check(invoke(cwd, { TOKEN_SAVER_HANDOFF_STALE_MIN: '3' }), true);
  check(invoke(cwd, { TOKEN_SAVER_HANDOFF_STALE_MIN: 'invalid' }), true);
});
test('custom relative and absolute path', () => {
  const { cwd, file } = project('state', 45, 'notes/state.md');
  assert.match(check(invoke(cwd, { TOKEN_SAVER_HANDOFF_FILE: 'notes/state.md' })), /notes\/state.md/);
  check(invoke(cwd, { TOKEN_SAVER_HANDOFF_FILE: file }));
});
test('global and compact kill switches', () => {
  const { cwd } = project('state', 45);
  for (const key of ['TOKEN_SAVER_DISABLE', 'TOKEN_SAVER_DISABLE_COMPACT']) {
    check(invoke(cwd, { [key]: '1' }), true);
  }
});
test('directory path, wrong event, and malformed input are silent', () => {
  const { cwd, file } = project(undefined);
  mkdirSync(file);
  check(invoke(cwd), true);
  check(invoke(project('state', 45).cwd, {}, { hook_event_name: 'SessionStart' }), true);
  for (const raw of ['{bad', 'null', '[]', '']) check(run(script, raw, fx.env), true);
});
