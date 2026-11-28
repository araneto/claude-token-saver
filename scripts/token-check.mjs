import { readFileSync } from 'node:fs';
import { disabled, positiveSetting, statePath } from '../hooks/lib.mjs';

try {
  if (disabled('CONTEXT')) {
    console.log('Context reminders are disabled. No fresh context estimate is being recorded.');
  } else {
    const session = process.argv[2] || process.env.CLAUDE_SESSION_ID;
    if (!session || session.includes('${')) throw new Error('Session ID unavailable');
    const state = JSON.parse(readFileSync(statePath(session), 'utf8'));
    if (!Number.isSafeInteger(state.tokens) || state.tokens < 0
      || !Number.isFinite(Date.parse(state.updatedAt))) throw new Error('Invalid snapshot');
    const limit = positiveSetting('TOKEN_SAVER_CONTEXT_LIMIT', 100000);
    console.log(`Last observed context estimate: ${state.tokens.toLocaleString('en-US')} input tokens.`);
    console.log(`Observed: ${state.updatedAt}. Reminder threshold: ${limit.toLocaleString('en-US')}.`);
    console.log(state.tokens > limit
      ? 'Next action: run /handoff, then ask the user to run /clear or /compact at the next milestone.'
      : 'Next action: continue with bounded reads and one background watcher; save a handoff at the next milestone.');
  }
} catch {
  console.log('Context estimate unavailable. Wait for a normal prompt/tool turn with assistant usage in the transcript, then retry. Do not scan old transcripts or invent a number.');
}
