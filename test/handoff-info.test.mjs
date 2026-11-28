import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { join } from 'node:path';
import { fixture, root, run } from './helpers.mjs';

const fx = fixture();
after(() => fx.cleanup());
function invoke(env = {}) {
  const result = run('scripts/handoff-info.mjs', '', { ...fx.env, ...env });
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  return JSON.parse(result.stdout);
}
test('handoff command destination defaults to the project state file', () => {
  const output = invoke();
  assert.equal(output.path, join(root, '.claude', 'handoff.md'));
  assert.equal(output.maxLines, 60);
});
test('handoff command resolves relative and absolute overrides', () => {
  assert.equal(invoke({ TOKEN_SAVER_HANDOFF_FILE: 'notes/state.md' }).path, join(root, 'notes', 'state.md'));
  const file = join(fx.dir, 'state.md');
  assert.equal(invoke({ TOKEN_SAVER_HANDOFF_FILE: file }).path, file);
});
