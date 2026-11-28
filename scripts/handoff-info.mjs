import { handoffPath } from '../hooks/handoff-lib.mjs';

try {
  console.log(JSON.stringify({ path: handoffPath().absolute, maxLines: 60 }));
} catch {
  console.log('Handoff path unavailable. Resolve TOKEN_SAVER_HANDOFF_FILE against the project directory, or use .claude/handoff.md by default.');
}
