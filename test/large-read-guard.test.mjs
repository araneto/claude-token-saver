import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fixture, run } from './helpers.mjs';

const fx = fixture();
after(() => fx.cleanup());
fx.file('small.txt', 'small\n');
const big = fx.file('big file.txt', Buffer.alloc(201 * 1024, 120));
fx.file('boundary.txt', Buffer.alloc(200 * 1024, 120));
const script = 'hooks/large-read-guard.mjs';
function invoke(tool = 'Read', toolInput = { file_path: big }, env = {}, extra = {}) {
  return run(script, {
    hook_event_name: 'PreToolUse', tool_name: tool, tool_input: toolInput, cwd: fx.dir, ...extra,
  }, { ...fx.env, ...env });
}
function check(result, expected = 'silent') {
  assert.equal(result.status, 0, result.error?.message);
  assert.equal(result.stderr, '');
  if (expected === 'silent') return assert.equal(result.stdout, '');
  const output = JSON.parse(result.stdout).hookSpecificOutput;
  assert.equal(output.hookEventName, 'PreToolUse');
  if (expected === 'warn') {
    assert.equal(output.permissionDecision, undefined);
    assert.match(output.additionalContext, /offset\/limit/);
    assert.match(output.additionalContext, /cheaper subagent/);
  } else assert.equal(output.permissionDecision, 'deny');
}

test('small and boundary-sized files are silent', () => {
  check(invoke('Read', { file_path: 'small.txt' }));
  check(invoke('Read', { file_path: 'boundary.txt' }));
});
test('big file warns by default, with absolute and relative paths', () => {
  check(invoke(), 'warn');
  check(invoke('Read', { file_path: 'big file.txt' }), 'warn');
  check(invoke('Bash', { command: `cat "${big}"` }), 'warn');
});
test('block mode denies a big read', () => check(invoke('Read', { file_path: big }, {
  TOKEN_SAVER_READ_MODE: 'block',
}), 'block'));
test('Read with a positive limit is silent; offset alone and zero limit still warn', () => {
  check(invoke('Read', { file_path: big, offset: 10, limit: 20 }));
  check(invoke('Read', { file_path: big, offset: 10 }), 'warn');
  check(invoke('Read', { file_path: big, limit: 0 }), 'warn');
});
for (const tool of ['Bash', 'PowerShell', 'powershell']) {
  for (const command of ["cat 'big file.txt'", 'type "big file.txt"', "Get-Content 'big file.txt'",
    "Get-Content -LiteralPath 'big file.txt'", "cat -- 'big file.txt'", "cat -n 'big file.txt'",
    "Get-Content -Raw -Path 'big file.txt'"]) {
    test(`${tool}: single file ${command}`, () => check(invoke(tool, { command }), 'warn'));
  }
  test(`${tool}: shell read block mode`, () => check(invoke(tool, {
    command: "cat 'big file.txt'",
  }, { TOKEN_SAVER_READ_MODE: 'block' }), 'block'));
}
for (const command of [
  'cat small.txt', "cat 'big file.txt' small.txt", "cat 'big file.txt' | head -n 5",
  "Get-Content 'big file.txt' -TotalCount 10", "echo 'cat big file.txt'",
  "cat 'big file.txt' > out.txt", 'cat *.txt', 'cat "$TARGET"',
  "cat 'big file.txt'; echo done", "cat 'missing.txt'", 'cat',
]) test(`conservative shell matching: ${command}`, () => check(invoke('Bash', { command })));

test('custom size limit', () => {
  check(invoke('Read', { file_path: big }, { TOKEN_SAVER_MAX_READ_KB: '300' }));
  check(invoke('Read', { file_path: big }, { TOKEN_SAVER_MAX_READ_KB: '100' }), 'warn');
});
test('invalid size limit and read mode use warning defaults', () => {
  check(invoke('Read', { file_path: big }, { TOKEN_SAVER_MAX_READ_KB: 'bad', TOKEN_SAVER_READ_MODE: 'other' }), 'warn');
});
test('global and read kill switches', () => {
  for (const key of ['TOKEN_SAVER_DISABLE', 'TOKEN_SAVER_DISABLE_READ']) {
    check(invoke('Read', { file_path: big }, { [key]: '1' }));
  }
});
test('missing files, directories, tools, wrong event, and malformed input are silent', () => {
  check(invoke('Read', { file_path: 'missing.txt' }));
  check(invoke('Read', { file_path: fx.dir }));
  check(invoke('Write', { file_path: big }));
  check(invoke('Read', { file_path: big }, {}, { hook_event_name: 'PostToolUse' }));
  check(invoke('Read', {}));
  for (const raw of ['{bad', '', 'null', '[]']) check(run(script, raw, fx.env));
});
