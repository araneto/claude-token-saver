---
name: token-saver
description: Keep long coding sessions lean with restorable handoffs, bounded reads, summary-only delegation, and a single background watcher.
---

# Token saver

Apply these habits during long coding sessions. Context is sent again on each
turn, so unnecessary output also makes later turns more expensive.

## Finish milestones with a handoff

- Follow the loop: work -> context reminder -> `/handoff` -> user runs `/clear`
  -> automatic handoff restore -> continue working.
- At a natural milestone, run `/handoff` to rewrite `.claude/handoff.md`, or the
  path configured by `TOKEN_SAVER_HANDOFF_FILE`. Keep it at about 60 lines.
- Keep the goal, key decisions, changed files, validation, open issues, next
  step, and running watcher/job IDs. Include the state file path in your reply.
- Ask the user to run `/clear`, or `/compact` when continuity is useful, and
  resume from the automatically restored note. Do not clear mid-step.
- Keep secrets out of the handoff. Use the project's established location and
  ignore rules; the plugin does not change them or commit the state file.
- Rewrite the file instead of appending a growing diary. A handoff should save
  context, not reproduce the conversation.
- SessionStart restores handoffs after clear, compact, or resume. Defaults:
  less than 72 hours old and at most 8 KiB of injected text. A missing or expired
  note means no restoration; do not invent prior state. Read more only as needed.
- Before compaction, update the handoff if the advisory says it is missing or
  older than 30 minutes. The advisory never blocks compaction or writes the file.

## Watch once

- Start one background command using `run_in_background`, or one watcher with
  a timeout that exits when its condition is met. Prefer a native watch command.
- Do not spend successive tool calls sleeping and checking CI, agents, or jobs.
- Retrieve a completion result once. Keep a reference to the watcher or job.
- On resume, stop leftover watchers before starting replacements. Cancel only
  watchers belonging to this task; do not terminate unrelated work.

## Read only what changes the decision

- Search for a symbol or error first, then read a small offset/limit range.
- For logs, use a targeted grep and a short tail. Avoid dumping complete logs.
- If a whole file is large, delegate its reading to an available cheaper helper
  model or subagent and request a brief summary with relevant file/line pointers.
- Ask agents for a verdict, evidence, changed paths, and next steps. Do not ask
  them to return their full transcripts, raw files, or repeated progress logs.
- Reuse the findings already available. Re-read only after relevant changes or
  when evidence is missing.

## Use the hooks as reminders

- Context reminders are usage estimates: run `/handoff`, then ask for `/clear`
  at the next milestone. The restored note preserves the next step.
- A polling denial means choose one bounded watcher rather than repeating calls.
- A large-read warning means narrow the range or delegate a summary. It permits
  the call by default; block mode requires choosing a narrower read instead.
- Run `/token-check` for the last observed context estimate and a next action.
  Treat an unavailable estimate as unknown, never as zero.
