import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fixture, run } from './helpers.mjs';

const fx = fixture();
after(() => fx.cleanup());
const script = 'hooks/polling-guard.mjs';
function invoke(command, options = {}) {
  const { tool = 'Bash', env = {} } = options;
  return run(script, {
    hook_event_name: 'PreToolUse', tool_name: tool, tool_input: { command }, cwd: fx.dir,
  }, { ...fx.env, ...env });
}
function check(result, blocked) {
  assert.equal(result.status, 0, result.error?.message);
  assert.equal(result.stderr, '');
  if (!blocked) return assert.equal(result.stdout, '');
  const output = JSON.parse(result.stdout).hookSpecificOutput;
  assert.equal(output.permissionDecision, 'deny');
  assert.equal(output.hookEventName, 'PreToolUse');
  assert.match(output.permissionDecisionReason, /run_in_background/);
  assert.match(output.permissionDecisionReason, /timeout/);
}

const cases = [
  ['short sleep', 'sleep 5', false],
  ['long sleep', 'sleep 60', true],
  ['threshold is inclusive', 'sleep 30', true],
  ['fraction below threshold', 'sleep 29.9', false],
  ['minute duration', 'sleep 1m', true],
  ['combined durations', 'sleep 20 20', true],
  ['quoted numeric argument', 'sleep "60"', true],
  ['until polling loop', 'until gh run view 123 --json status; do sleep 20; done', true],
  ['while polling loop', 'while true; do gh pr checks; sleep 5; done', true],
  ['for polling loop', 'for i in 1 2 3; do curl -fsS https://example.test/health; sleep 2; done', true],
  ['nested polling loop', 'for i in 1 2; do while true; do git status; sleep 1; done; done', true],
  ['condition test loop', 'until [ -f ready.flag ]; do sleep 5; done', true],
  ['non-status loop', 'for i in 1 2; do echo "$i"; sleep 1; done', false],
  ['status outside loop', 'git status; for i in 1 2; do echo "$i"; sleep 1; done', false],
  ['single quoted text', "echo 'sleep 60'", false],
  ['double quoted text', 'printf "%s" "while true; do sleep 60; done"', false],
  ['quoted loop keyword', 'echo "while"; sleep 5', false],
  ['filename', 'cat ./sleep-60.txt', false],
  ['comment', '# sleep 60\necho done', false],
  ['trailing comment', 'echo okay # sleep 60', false],
  ['other command arguments', 'echo sleep 60', false],
  ['real command after text', 'echo "sleep 5"; sleep 60', true],
  ['command in conditional', 'if true; then sleep 60; fi', true],
  ['line continuation', 'sleep \\\n60', true],
  ['variable duration is unknown', 'sleep "$delay"', false],
  ['unterminated quote', 'echo "sleep 60', false],
  ['here-document body', "cat <<EOF\nsleep 60\nEOF", false],
  ['quoted here-document delimiter', "cat <<'EOF'\nsleep 60\nEOF", false],
];
for (const [name, command, blocked] of cases) test(name, () => check(invoke(command), blocked));

for (const tool of ['PowerShell', 'powershell']) {
  for (const [command, blocked] of [
    ['Start-Sleep 5', false], ['Start-Sleep -Seconds 60', true],
    ['Start-Sleep -Milliseconds 5000', false], ['Start-Sleep -Milliseconds 30000', true],
    ['sleep -s 60', true], ['Write-Output "Start-Sleep -Seconds 60"', false],
    ['while (-not (Test-Path ready.flag)) { Start-Sleep -Seconds 5 }', true],
    ['foreach ($i in 1..3) { Get-Process worker; Start-Sleep 1 }', true],
    ["Write-Output @'\nStart-Sleep 60\n'@", false],
  ]) test(`${tool}: ${command}`, () => check(invoke(command, { tool }), blocked));
}

test('custom sleep threshold', () => {
  check(invoke('sleep 5', { env: { TOKEN_SAVER_MAX_SLEEP: '5' } }), true);
  check(invoke('sleep 60', { env: { TOKEN_SAVER_MAX_SLEEP: '90' } }), false);
});

test('global and polling kill switches', () => {
  for (const key of ['TOKEN_SAVER_DISABLE', 'TOKEN_SAVER_DISABLE_POLLING']) {
    check(invoke('sleep 60', { env: { [key]: '1' } }), false);
  }
});

test('invalid threshold falls back to default', () => {
  check(invoke('sleep 60', { env: { TOKEN_SAVER_MAX_SLEEP: 'NaN' } }), true);
  check(invoke('sleep 5', { env: { TOKEN_SAVER_MAX_SLEEP: '0' } }), false);
});

test('other tools, wrong event, missing command, and malformed input are silent', () => {
  check(invoke('sleep 60', { tool: 'Read' }), false);
  for (const data of ['{bad', 'null', {
    hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'sleep 60' },
  }, { hook_event_name: 'PreToolUse', tool_name: 'Bash' }]) {
    check(run(script, data, fx.env), false);
  }
});

test('background watcher loops are allowed', () => {
  const result = run(script, {
    hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: fx.dir,
    tool_input: { command: 'until gh run view 1 | grep -q completed; do sleep 60; done', run_in_background: true },
  }, fx.env);
  check(result, false);
  check(invoke('until gh run view 1 | grep -q completed; do sleep 60; done'), true);
});
