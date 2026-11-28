import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fixture, run, usage } from './helpers.mjs';

const fx = fixture();
after(() => fx.cleanup());
function snapshot(session, tokens) {
  const result = run('hooks/context-reminder.mjs', {
    hook_event_name: 'UserPromptSubmit', session_id: session,
    transcript_path: fx.file(`${session}.jsonl`, usage(tokens)), cwd: fx.dir,
  }, fx.env);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
}
function check(session, env = {}) {
  const result = run('scripts/token-check.mjs', '', { ...fx.env, ...env }, session ? [session] : []);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  return result.stdout;
}

test('reports an observed high estimate with its timestamp and next action', () => {
  snapshot('high', 110000);
  const output = check('high');
  assert.match(output, /110,000 input tokens/);
  assert.match(output, /Observed: \d{4}-/);
  assert.match(output, /\/clear or \/compact/);
});
test('reports a small estimate, including a custom threshold', () => {
  snapshot('low', 100);
  assert.match(check('low'), /continue with bounded reads/);
  assert.match(check('low', { TOKEN_SAVER_CONTEXT_LIMIT: '50' }), /handoff/);
});
test('uses the session environment when no argument is supplied', () => {
  snapshot('env-session', 111);
  assert.match(check(undefined, { CLAUDE_SESSION_ID: 'env-session' }), /111 input tokens/);
});
test('unknown session and unexpanded variables report unavailable', () => {
  assert.match(check('missing'), /estimate unavailable/);
  assert.match(check('${CLAUDE_SESSION_ID}'), /estimate unavailable/);
});
test('disabled context or plugin reports no fresh estimate', () => {
  assert.match(check('high', { TOKEN_SAVER_DISABLE: '1' }), /disabled/);
  assert.match(check('high', { TOKEN_SAVER_DISABLE_CONTEXT: '1' }), /disabled/);
});
