---
description: Show the last observed context size estimate and suggest the next action.
allowed-tools: Bash(node *)
---

Current session snapshot:

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/token-check.mjs" "${CLAUDE_SESSION_ID}"`

Report the snapshot's estimated input tokens, observation time, and suggested
next action in a short reply. This is the last usage recorded by the context
hook, not a live token count. Do not include output tokens in the estimate.

If the estimate is unavailable or disabled, say so clearly. Do not scan older
sessions, load a complete transcript, or invent a context size. The context hook
will update its snapshot after a normal prompt or tool turn when assistant usage
is available. If the estimate is above the configured threshold, suggest running
`/handoff`, then ask the user to run `/clear` or `/compact` at a natural milestone.
