import { statSync } from 'node:fs';
import { additionalContext, positiveSetting, runHook } from './lib.mjs';
import { ageLabel, handoffLimitBytes, handoffPath, readPrefix } from './handoff-lib.mjs';

await runHook('RESTORE', input => {
  if (input.hook_event_name !== 'SessionStart') return;
  if (input.source && !['clear', 'compact', 'resume'].includes(input.source)) return;
  const file = handoffPath(input.cwd);
  const info = statSync(file.absolute);
  if (!info.isFile() || !info.size) return;
  const age = Math.max(0, Date.now() - info.mtimeMs);
  if (age >= positiveSetting('TOKEN_SAVER_HANDOFF_MAX_AGE_H', 72) * 3600000) return;
  const header = `Restored handoff from ${file.configured} (${ageLabel(age)})\n\n`;
  const limit = handoffLimitBytes();
  const note = '\n\n[Handoff truncated to the configured size limit.]';
  const truncated = info.size > limit - Buffer.byteLength(header);
  const available = limit - Buffer.byteLength(header) - (truncated ? Buffer.byteLength(note) : 0);
  if (available <= 0) return;
  const content = readPrefix(file.absolute, Math.min(info.size, available));
  if (!content.trim()) return;
  return additionalContext('SessionStart', header + content + (truncated ? note : ''));
});
