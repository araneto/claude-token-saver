import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture, run, runAsync, usage } from './helpers.mjs';

const fx = fixture();
after(() => fx.cleanup());
const script = 'hooks/context-reminder.mjs';
let sequence = 0;
function input(tokens, extra = {}) {
  return {
    hook_event_name: 'UserPromptSubmit', session_id: `context-${sequence++}`,
    cwd: fx.dir, transcript_path: fx.file(`transcript-${sequence}.jsonl`, usage(tokens)), ...extra,
  };
}
function check(result, silent = false) {
  assert.equal(result.status, 0, result.error?.message);
  assert.equal(result.stderr, '');
  if (silent) assert.equal(result.stdout, '');
  return result.stdout ? JSON.parse(result.stdout).hookSpecificOutput : undefined;
}

test('under and exactly at the default context limit are silent', () => {
  check(run(script, input(99999), fx.env), true);
  check(run(script, input(100000), fx.env), true);
});

test('adds input, cache read, and cache creation tokens from the latest assistant entry', () => {
  const data = input(1);
  writeFileSync(data.transcript_path, usage(900000)
    + usage(20000, { cache_read_input_tokens: 80000, cache_creation_input_tokens: 10001 })
    + JSON.stringify({ type: 'user', message: { content: 'next' } }) + '\n');
  const output = check(run(script, data, fx.env));
  assert.equal(output.hookEventName, 'UserPromptSubmit');
  assert.match(output.additionalContext, /110,001/);
  assert.match(output.additionalContext, /handoff\/state file/);
  assert.match(output.additionalContext, /run \/handoff, then \/clear/);
});

test('PostToolUse uses the matching event in its output', () => {
  const output = check(run(script, input(100001, { hook_event_name: 'PostToolUse' }), fx.env));
  assert.equal(output.hookEventName, 'PostToolUse');
});

test('throttles reminders until the full growth interval and resets below threshold', () => {
  const data = input(110000);
  assert.ok(check(run(script, data, fx.env)));
  writeFileSync(data.transcript_path, usage(134999));
  check(run(script, data, fx.env), true);
  writeFileSync(data.transcript_path, usage(135000));
  assert.ok(check(run(script, data, fx.env)));
  check(run(script, data, fx.env), true);
  writeFileSync(data.transcript_path, usage(100));
  check(run(script, data, fx.env), true);
  writeFileSync(data.transcript_path, usage(110000));
  assert.ok(check(run(script, data, fx.env)));
});

test('custom threshold and growth interval', () => {
  const data = input(51);
  const env = { ...fx.env, TOKEN_SAVER_CONTEXT_LIMIT: '50', TOKEN_SAVER_REMIND_EVERY: '10' };
  assert.ok(check(run(script, data, env)));
  writeFileSync(data.transcript_path, usage(60));
  check(run(script, data, env), true);
  writeFileSync(data.transcript_path, usage(61));
  assert.ok(check(run(script, data, env)));
});

test('sessions have independent reminder state, including unsafe-looking session IDs', () => {
  assert.ok(check(run(script, input(110000, { session_id: '../one/session' }), fx.env)));
  assert.ok(check(run(script, input(110000, { session_id: '../two/session' }), fx.env)));
});

test('simultaneous hooks emit only one reminder', async () => {
  const data = input(150000);
  const results = await Promise.all(Array.from({ length: 6 }, () => runAsync(script, data, fx.env)));
  for (const result of results) check(result);
  assert.equal(results.filter(result => result.stdout).length, 1);
});

test('large transcript reads only the tail and uses the latest complete usage', () => {
  const data = input(1);
  const padding = (JSON.stringify({ type: 'user', message: 'x'.repeat(10000) }) + '\n').repeat(200);
  writeFileSync(data.transcript_path, usage(10) + padding + usage(120000) + '{"type":"assistant"');
  assert.match(check(run(script, data, fx.env)).additionalContext, /120,000/);
  const older = input(1);
  writeFileSync(older.transcript_path, usage(120000) + padding);
  check(run(script, older, fx.env), true);
});

test('missing transcript, missing session, unknown event, and absent usage are silent', () => {
  check(run(script, input(120000, { transcript_path: join(fx.dir, 'missing') }), fx.env), true);
  check(run(script, input(120000, { session_id: '' }), fx.env), true);
  check(run(script, input(120000, { hook_event_name: 'SessionStart' }), fx.env), true);
  const data = input(1);
  writeFileSync(data.transcript_path, '{"type":"assistant","message":{}}\n');
  check(run(script, data, fx.env), true);
});

test('malformed JSON and invalid token counts are silent', () => {
  for (const raw of ['{oops', '', 'null', '[]']) check(run(script, raw, fx.env), true);
  const data = input(1);
  writeFileSync(data.transcript_path, usage(-1) + usage('120000')
    + usage(10, { cache_read_input_tokens: -1 }) + 'invalid\n');
  check(run(script, data, fx.env), true);
});

test('global and context kill switches suppress output and state updates', () => {
  for (const key of ['TOKEN_SAVER_DISABLE', 'TOKEN_SAVER_DISABLE_CONTEXT']) {
    const data = input(120000);
    check(run(script, data, { ...fx.env, [key]: '1' }), true);
    assert.ok(check(run(script, data, fx.env)));
  }
});

test('invalid environment values fall back to defaults', () => {
  check(run(script, input(99999), { ...fx.env, TOKEN_SAVER_CONTEXT_LIMIT: 'invalid' }), true);
  assert.ok(check(run(script, input(100001), { ...fx.env, TOKEN_SAVER_CONTEXT_LIMIT: '-1' })));
});

test('snapshot records the latest estimate even when a reminder is throttled', () => {
  const data = input(180000);
  check(run(script, data, fx.env));
  writeFileSync(data.transcript_path, usage(180100));
  check(run(script, data, fx.env), true);
  const files = readdirSync(join(fx.env.TEMP, 'token-saver')).filter(name => name.endsWith('.json'));
  const snapshots = files.map(name => JSON.parse(readFileSync(join(fx.env.TEMP, 'token-saver', name), 'utf8')));
  assert.ok(snapshots.some(state => state.tokens === 180100 && state.lastReminderTokens === 180000));
});
