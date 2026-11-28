import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fixture, run } from './helpers.mjs';

const fx = fixture();
after(() => fx.cleanup());
const script = 'hooks/handoff-restore.mjs';
let sequence = 0;
function project(content, hours = 0, configured = '.claude/handoff.md') {
  const cwd = join(fx.dir, `project-${sequence++}`);
  const file = join(cwd, configured);
  mkdirSync(dirname(file), { recursive: true });
  if (content !== undefined) {
    writeFileSync(file, content);
    const time = new Date(Date.now() - hours * 3600000);
    utimesSync(file, time, time);
  }
  return { cwd, file };
}
function invoke(cwd, env = {}, extra = {}) {
  return run(script, {
    hook_event_name: 'SessionStart', source: 'resume', cwd, session_id: 'restored', ...extra,
  }, { ...fx.env, ...env });
}
function check(result, silent = false) {
  assert.equal(result.status, 0, result.error?.message);
  assert.equal(result.stderr, '');
  if (silent) return assert.equal(result.stdout, '');
  const output = JSON.parse(result.stdout).hookSpecificOutput;
  assert.equal(output.hookEventName, 'SessionStart');
  assert.equal(output.permissionDecision, undefined);
  return output.additionalContext;
}

for (const source of ['clear', 'compact', 'resume']) {
  test(`restores a recent handoff on ${source}`, () => {
    const { cwd } = project('# Goal\nFinish the parser.\n# Next steps\nRun validation.\n', 1);
    const output = check(invoke(cwd, {}, { source }));
    assert.match(output, /^Restored handoff from \.claude\/handoff\.md \(1\.0h old\)/);
    assert.match(output, /Finish the parser/);
  });
}
test('missing, empty, stale, and directory handoffs are silent', () => {
  check(invoke(project(undefined).cwd), true);
  check(invoke(project('').cwd), true);
  check(invoke(project('old state', 73).cwd), true);
  const { cwd, file } = project(undefined);
  mkdirSync(file);
  check(invoke(cwd), true);
});
test('custom age limit accepts or rejects the same note', () => {
  const { cwd } = project('recent enough', 2);
  check(invoke(cwd, { TOKEN_SAVER_HANDOFF_MAX_AGE_H: '1' }), true);
  assert.match(check(invoke(cwd, { TOKEN_SAVER_HANDOFF_MAX_AGE_H: '3' })), /recent enough/);
});
test('relative and absolute handoff overrides', () => {
  const { cwd, file } = project('custom location', 0, 'notes/current.md');
  assert.match(check(invoke(cwd, { TOKEN_SAVER_HANDOFF_FILE: 'notes/current.md' })), /notes\/current.md/);
  assert.match(check(invoke(cwd, { TOKEN_SAVER_HANDOFF_FILE: file })), /custom location/);
});
test('default injected-text cap includes header and truncation note', () => {
  const { cwd } = project('x'.repeat(20000));
  const output = check(invoke(cwd));
  assert.ok(Buffer.byteLength(output) <= 8192);
  assert.match(output, /Handoff truncated/);
});
test('custom cap truncates UTF-8 safely and never loads the complete large note', () => {
  const { cwd } = project('\u2603'.repeat(700000));
  const output = check(invoke(cwd, { TOKEN_SAVER_HANDOFF_MAX_KB: '1' }));
  assert.ok(Buffer.byteLength(output) <= 1024);
  assert.match(output, /Handoff truncated/);
  assert.ok(!output.includes('\ufffd'));
});
test('tiny caps and blank content are silent', () => {
  check(invoke(project('some content').cwd, { TOKEN_SAVER_HANDOFF_MAX_KB: '0.001' }), true);
  check(invoke(project('  \n').cwd), true);
});
test('invalid settings fall back to default age and size', () => {
  const { cwd } = project('x'.repeat(10000), 2);
  const output = check(invoke(cwd, {
    TOKEN_SAVER_HANDOFF_MAX_AGE_H: 'bad', TOKEN_SAVER_HANDOFF_MAX_KB: '-1',
  }));
  assert.ok(Buffer.byteLength(output) <= 8192);
});
test('global and restore kill switches', () => {
  const { cwd } = project('restore me');
  for (const key of ['TOKEN_SAVER_DISABLE', 'TOKEN_SAVER_DISABLE_RESTORE']) {
    check(invoke(cwd, { [key]: '1' }), true);
  }
});
test('startup source, wrong event, and malformed input are silent', () => {
  const { cwd } = project('restore me');
  check(invoke(cwd, {}, { source: 'startup' }), true);
  check(invoke(cwd, {}, { hook_event_name: 'PreToolUse' }), true);
  for (const raw of ['{bad', 'null', '[]', '']) check(run(script, raw, fx.env), true);
});
