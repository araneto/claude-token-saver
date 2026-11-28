import { statSync } from 'node:fs';
import { positiveSetting, runHook } from './lib.mjs';
import { ageLabel, handoffPath } from './handoff-lib.mjs';

await runHook('COMPACT', input => {
  if (input.hook_event_name !== 'PreCompact') return;
  const file = handoffPath(input.cwd);
  let status = 'missing';
  try {
    const info = statSync(file.absolute);
    if (!info.isFile()) return;
    const age = Math.max(0, Date.now() - info.mtimeMs);
    if (info.size && age <= positiveSetting('TOKEN_SAVER_HANDOFF_STALE_MIN', 30) * 60000) return;
    status = info.size ? ageLabel(age) : 'empty';
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  // PreCompact has no tool-denial response: stdout is an advisory only.
  return `Handoff reminder: ${file.configured} is ${status}. Run /handoff to rewrite `
    + 'a lean state file before compaction when possible. Compaction may continue; this reminder never blocks it.';
});
