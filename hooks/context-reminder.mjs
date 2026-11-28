import {
  closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync,
  statSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
import { additionalContext, estimateContext, positiveSetting, runHook, statePath } from './lib.mjs';

await runHook('CONTEXT', input => {
  if (!['UserPromptSubmit', 'PostToolUse'].includes(input.hook_event_name)) return;
  if (typeof input.session_id !== 'string' || !input.session_id
    || typeof input.transcript_path !== 'string') return;
  const tokens = estimateContext(input.transcript_path);
  if (tokens === undefined) return;
  const limit = positiveSetting('TOKEN_SAVER_CONTEXT_LIMIT', 100000);
  const growth = positiveSetting('TOKEN_SAVER_REMIND_EVERY', 25000);
  const file = statePath(input.session_id);
  const lock = `${file}.lock`;
  const pending = `${file}.${process.pid}.tmp`;
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  // Serialize concurrent prompt/tool hooks. Recover a lock left by a killed process.
  if (existsSync(lock) && Date.now() - statSync(lock).mtimeMs > 30000) unlinkSync(lock);
  let fd;
  try { fd = openSync(lock, 'wx', 0o600); } catch { return; }
  try {
    let previous;
    try { previous = JSON.parse(readFileSync(file, 'utf8')); } catch { /* First use or damaged state. */ }
    const last = previous?.lastReminderTokens;
    const shouldRemind = tokens > limit
      && (!Number.isSafeInteger(last) || last < 0 || tokens - last >= growth);
    const state = {
      version: 1,
      tokens,
      updatedAt: new Date().toISOString(),
      lastReminderTokens: tokens <= limit ? null : shouldRemind ? tokens : last,
    };
    writeFileSync(pending, JSON.stringify(state), { mode: 0o600 });
    renameSync(pending, file);
    if (shouldRemind) {
      return additionalContext(input.hook_event_name,
        `Context is large (approximately ${tokens.toLocaleString('en-US')} input tokens; `
        + `threshold ${limit.toLocaleString('en-US')}). At the next natural milestone, `
        + 'run /handoff, then /clear (or /compact with the user). The /handoff command '
        + 'rewrites a short handoff/state file with the goal, decisions, changed files, '
        + 'validation, next step, and running watchers. Ask the user to run /clear; '
        + 'a recent handoff is restored automatically.');
    }
  } finally {
    closeSync(fd);
    try { unlinkSync(pending); } catch { /* Already renamed. */ }
    try { unlinkSync(lock); } catch { /* Best-effort cleanup. */ }
  }
});
