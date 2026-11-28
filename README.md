# token-saver

A small Claude Code plugin that helps keep long coding sessions from spending
most of their tokens on accumulated context. It adds context reminders, a polling
guard, large-read warnings, automatic handoff restoration, a short skill,
`/handoff`, and `/token-check`. The hooks use Node.js built-ins, with no packages
to install and no network requests.

Each turn sends the accumulated conversation context again. Caching can reduce
its price, but verbose reads and repeated tool calls still increase the context
that later turns process. This plugin makes those patterns easier to notice and
encourages a small handoff file at each milestone.

## What the hooks do

| Hook | Events/tools | Behavior |
| --- | --- | --- |
| Context reminder | `UserPromptSubmit`, `PostToolUse` | Estimates context from the latest assistant usage in the transcript tail. Above 100,000 input tokens, suggests `/handoff`, then `/clear` or `/compact`. Reminds again after 25,000 tokens of growth. |
| Polling guard | `PreToolUse`: `Bash`, `PowerShell`, `powershell` | Denies literal sleeps of 30 seconds or longer, and recognizable status-check loops containing sleeps. |
| Large read guard | `PreToolUse`: `Read` and the shell tools above | Warns before an unbounded read of a file larger than 200 KiB. Optional block mode denies it instead. |
| Handoff restore | `SessionStart`: `clear`, `compact`, `resume` | Injects the project handoff if less than 72 hours old, with an 8 KiB cap on restored text. |
| Handoff freshness reminder | `PreCompact` | Prints an advisory if the handoff is missing, empty, or older than 30 minutes. Always permits compaction. |

Example context message:

> Context is large (approximately 125,000 input tokens; threshold 100,000).
> At the next natural milestone, run /handoff, then /clear. Ask the user to
> run /clear; a recent handoff is restored automatically.

Example polling denial:

> Polling guard: a sleep reaches the 30-second limit. Use one background command
> (run_in_background), or a single watcher with a timeout that exits when the
> condition is met. Avoid repeated tool calls to check status.

Commands started with `run_in_background: true` are never blocked: a single
background watcher is the pattern the guard recommends.

Example large-read warning:

> Large read guard: this file is 401 KiB (limit 200 KiB). Use Read with
> offset/limit, a targeted grep or short tail, or delegate a summary to a cheaper
> subagent. Return only the relevant findings.

Short standalone sleeps such as `sleep 5` are allowed. A check loop such as
`until gh run view 123 --json status; do sleep 20; done` is denied. Quoted text
such as `echo 'sleep 60'` and filenames such as `sleep-notes.txt` are allowed.
Prefer a native watch command, started once in the background with a timeout,
instead of repeatedly asking a tool for status.

`Read` with a positive `limit` is allowed. The shell read check covers simple
single-file `cat`, `type`, and `Get-Content` commands, including quoted paths and
common options such as `cat -n` and `Get-Content -Raw -Path`/`-LiteralPath`.
It skips pipelines, expansions, and complex
commands where it cannot reliably determine the output or target. Relative paths
resolve against the hook's `cwd`.

Example restoration message:

> Restored handoff from .claude/handoff.md (5m old)
>
> # Goal
> Finish the parser.

Example pre-compaction advisory:

> Handoff reminder: .claude/handoff.md is 45m old. Run /handoff to rewrite a lean
> state file before compaction when possible. Compaction may continue; this
> reminder never blocks it.

## Expected results

One team's measured session of 994 tool calls spent about 75% of its cost
re-reading conversation context rather than writing code. About 300 full-file or
log reads (`cat`, `sed`, and broad `grep` output) and 170 wait/poll calls inflated
the context. Sessions with more than 200 calls reached roughly 300,000-360,000
tokens of context and cost about twice as much per call in that team's sample.

After clearing context per milestone, using one background watcher instead of
polling, requesting summaries only, and delegating long reads to a cheaper helper,
the team recorded this comparison:

| Measurement | Before | After |
| --- | ---: | ---: |
| Tool calls | 187 | 98 |
| Average context | 154,000 tokens | 111,000 tokens |
| Total re-read tokens | 28.4 million | 10.8 million |

That is approximately **62% fewer re-read tokens** in a comparable session.
These are one team's measurements of the combined workflow changes, not a
controlled benchmark of this plugin or a guarantee of savings. Tasks, models,
cache pricing, and working habits affect the outcome.

## Install

Prerequisites: Claude Code with plugin support, and Node.js 18 or newer available
as `node` on the PATH used by Claude Code. The scripts use portable Node APIs for
Windows, macOS, and Linux; no platform-specific shell utilities are required by
the hooks.

In Claude Code:

```text
/plugin marketplace add araneto/claude-token-saver
/plugin install token-saver@token-saver
```

For an existing local clone, start Claude Code in the clone's root and run:

```text
/plugin marketplace add .
/plugin install token-saver@token-saver
```

For a temporary local development session, start Claude Code with
`claude --plugin-dir .` from the clone. Restart the session after changing hook
scripts or registrations if the host has cached them.

The marketplace commands require the repository to be available remotely. A
local clone works without publishing. This repository contains no publication
automation.

## Usage

The hooks run automatically after installation. Ask Claude Code to use the
`token-saver` skill during long tasks, or invoke `/token-saver:token-saver`.
Commands may appear with the plugin namespace: `/token-saver:token-check` and
`/token-saver:handoff` correspond to `/token-check` and `/handoff` below.

`/token-check` shows the last recorded context estimate, its observation time,
and a suggested next action. It uses the current session's temporary snapshot.
Before an assistant usage entry exists, after temporary-state cleanup, when
context recording is disabled, or if session substitution is unavailable, it
reports that an estimate is unavailable. It never searches other sessions.

### Preserve state across clear and compact

Follow this loop: **work -> reminder -> `/handoff` -> `/clear` -> automatic
restore -> continue**. `/compact` and resuming a session also trigger restoration.

1. At a natural milestone, run `/handoff`. The command instructs Claude to
   overwrite `.claude/handoff.md` in the current project, or the path in
   `TOKEN_SAVER_HANDOFF_FILE`. Relative overrides resolve against the project.
2. Keep the note at about 60 lines with **Goal**, **Done**, **Next steps**,
   **Open questions/decisions**, **Key files/IDs**, and **Watchers/background jobs
   running**. Include concise validation evidence. Rewrite rather than append.
3. Once the file is saved, the command tells the user they can run `/clear`
   or `/compact`. It does not clear the conversation itself.
4. On clear, compact, or resume, `SessionStart` injects a recent handoff with a
   `Restored handoff from <path> (<age>)` header. Notes 72 hours old or older
   are skipped. Restored text, including header and any truncation note, is
   capped at 8 KiB by default; the hook reads only the required file prefix.
5. On resume, stop leftover task-owned watchers before starting replacements.
   Ask helpers for verdicts and summaries rather than full transcripts.

Before compaction, `PreCompact` prints a reminder if the handoff is missing,
empty, or older than 30 minutes. This is advisory stdout; how prominently it is
shown depends on the host, and it may appear only in verbose hook output. It
never blocks compaction, runs `/handoff`, or writes the file automatically.

A handoff is a concise project note, not a backup of the conversation. Keep
secrets out of it and choose the project's ignore/sharing policy; the plugin does
not edit `.gitignore`. A missing, expired, or unreadable note produces no restore.

## Configuration

Set environment variables through Claude Code's `settings.json` `env` object:

```json
{
  "env": {
    "TOKEN_SAVER_CONTEXT_LIMIT": "100000",
    "TOKEN_SAVER_REMIND_EVERY": "25000",
    "TOKEN_SAVER_MAX_SLEEP": "30",
    "TOKEN_SAVER_MAX_READ_KB": "200",
    "TOKEN_SAVER_READ_MODE": "warn",
    "TOKEN_SAVER_HANDOFF_FILE": ".claude/handoff.md",
    "TOKEN_SAVER_HANDOFF_MAX_AGE_H": "72",
    "TOKEN_SAVER_HANDOFF_MAX_KB": "8",
    "TOKEN_SAVER_HANDOFF_STALE_MIN": "30"
  }
}
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `TOKEN_SAVER_CONTEXT_LIMIT` | `100000` | Remind when the estimated input context exceeds this many tokens. |
| `TOKEN_SAVER_REMIND_EVERY` | `25000` | Minimum token growth between reminders in the same session. |
| `TOKEN_SAVER_MAX_SLEEP` | `30` | Deny literal sleeps at or above this duration in seconds. |
| `TOKEN_SAVER_MAX_READ_KB` | `200` | Warn/block for files exceeding this size in KiB (1,024 bytes). |
| `TOKEN_SAVER_READ_MODE` | `warn` | `warn` adds context while allowing the read; `block` denies it. |
| `TOKEN_SAVER_HANDOFF_FILE` | `.claude/handoff.md` | Project handoff path, absolute or relative to project `cwd`; shared by `/handoff` and both handoff hooks. |
| `TOKEN_SAVER_HANDOFF_MAX_AGE_H` | `72` | Restore only handoffs younger than this many hours. |
| `TOKEN_SAVER_HANDOFF_MAX_KB` | `8` | Maximum restored text size in KiB, including the header and truncation note; hard ceiling 1 MiB. |
| `TOKEN_SAVER_HANDOFF_STALE_MIN` | `30` | Print a pre-compaction advisory when the note is older than this many minutes. |
| `TOKEN_SAVER_DISABLE` | unset | Set to `1` to disable all five hooks and context snapshots. |
| `TOKEN_SAVER_DISABLE_CONTEXT` | unset | Set to `1` to disable context reminders and snapshots. |
| `TOKEN_SAVER_DISABLE_POLLING` | unset | Set to `1` to disable the polling guard. |
| `TOKEN_SAVER_DISABLE_READ` | unset | Set to `1` to disable the large-read guard. |
| `TOKEN_SAVER_DISABLE_RESTORE` | unset | Set to `1` to disable automatic handoff restoration. |
| `TOKEN_SAVER_DISABLE_COMPACT` | unset | Set to `1` to disable the pre-compaction advisory. |

Numeric settings must be finite positive numbers; invalid, zero, or negative
values use the defaults. Kill switches require the exact value `1`. Only the
exact read mode `block` enables denial; other values use warnings.

## Uninstall or disable

For a reversible pause, set `TOKEN_SAVER_DISABLE` to `"1"` in `settings.json`.
Use a per-hook switch to disable just one guard. To remove the installed plugin:

```text
/plugin uninstall token-saver@token-saver
/plugin marketplace remove token-saver
```

Temporary snapshots can remain until the operating system cleans its temp
directory. They live under `token-saver` in Node's `os.tmpdir()` and contain only
token counts, a timestamp, and the reminder baseline. Session IDs are hashed in
filenames; conversation text and project paths are not stored.

## Limitations

- Context is an estimate: `input_tokens + cache_read_input_tokens +
  cache_creation_input_tokens` from the most recent complete assistant usage
  entry available within the final 256 KiB of transcript JSONL. Output tokens
  are excluded. A missing/oversized entry or unrecognized transcript format
  produces no estimate. Usage can lag the live conversation.
- Reminders are throttled per session using temporary state and a short-lived
  lock. Observing context at or below the threshold resets the reminder baseline,
  so a later milestone can receive a new reminder. Simultaneous hooks may skip a
  snapshot while another holds the lock. A lock older than 30 seconds is stale.
- Shell checks are conservative heuristics, not a shell parser or security
  boundary. They recognize literal durations, common status commands, and Bash
  or PowerShell loop forms. Variables, wrappers, aliases, executable paths,
  embedded scripts, and unusual syntax may be missed. A recognizable check loop
  may still be intentional; adjust settings or the per-hook switch as needed.
- Large-read checks cover file size, not tokens. They skip multi-file shell
  reads, complex commands, and reads with a positive `limit`; that limit can
  itself still be large. They do not inspect file contents.
- Hooks fail open: malformed input, inaccessible paths, invalid state, and other
  errors exit successfully without output. Hook input above 1 MiB is ignored.
  Node startup and filesystem speed affect latency; hook registrations have a
  five-second timeout. No hook modifies the conversation or clears it for you.
- Savings depend on following the workflow. These hooks do not change model
  billing, automatically choose a cheaper model, or create/stop watchers.

## Development

```text
node --test test/
```

Tests run each hook in a separate Node process with JSON on stdin and check its
exit status and output. Fixtures and isolated temporary state live in `.local/`,
which is gitignored. No dependencies or network access are needed.

## License

MIT. Copyright (c) 2026 araneto. See [LICENSE](LICENSE).
