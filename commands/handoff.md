---
description: Rewrite a lean project handoff before clearing or compacting context.
allowed-tools: Read, Write, Bash(node *)
---

Resolved handoff destination for this project:

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/handoff-info.mjs"`

Write or overwrite the destination above. The default is `.claude/handoff.md` in
the current project; `TOKEN_SAVER_HANDOFF_FILE` overrides it, with relative paths
resolved against the project directory. Create the parent directory if needed.

Keep the entire file at about 60 lines or fewer. Rewrite it rather than append.
Use these headings and brief, concrete entries:

```markdown
# Goal
# Done
# Next steps
# Open questions/decisions
# Key files/IDs
# Watchers/background jobs running
```

Preserve only what another session needs to continue: the current objective,
short completed milestones and validation results, next actions, unresolved
questions and decisions, relevant paths/IDs, and task-owned watcher/job IDs with
their stop or completion conditions. Write `None` when no watchers are running.
Do not copy transcripts, raw logs, secrets, or a growing history. Keep earlier
handoff details only if still relevant. Do not start or stop jobs just to save it.

After writing, tell the user the saved path and that they can run `/clear`
(or `/compact`). Explain briefly that the plugin restores a recent handoff on
clear, compact, or resume, subject to its age/size settings. Never clear the
conversation yourself. If writing fails, say so and do not claim it was saved.
