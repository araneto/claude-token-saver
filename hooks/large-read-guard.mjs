import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  additionalContext, deny, isShell, positiveSetting, runHook, shellStatements, shellTokens,
} from './lib.mjs';

function shellFile(input) {
  const tokens = shellTokens(input.tool_input?.command, /^powershell$/i.test(input.tool_name));
  // Restrict matching to a single, plain read; pipelines and redirections can bound output.
  if (tokens.some(token => token.kind === 'operator' && token.value !== '\n' && token.value !== ';')) return;
  const statements = shellStatements(tokens);
  if (statements.length !== 1) return;
  const words = statements[0].words;
  if (words[0].quoted || !/^(?:cat|type|get-content)$/i.test(words[0].value)) return;
  const args = [];
  let literalArgs = false;
  for (const word of words.slice(1)) {
    if (!literalArgs && !word.quoted && word.value === '--') { literalArgs = true; continue; }
    if (!literalArgs && !word.quoted && /^-/.test(word.value)) {
      const knownOption = /^cat$/i.test(words[0].value)
        ? /^(?:-[nbsvETA]+|--number|--number-nonblank|--squeeze-blank|--show-all|--show-ends|--show-tabs|--show-nonprinting)$/
        : /^-(?:raw|path|literalpath)$/i;
      if (!knownOption.test(word.value)) return;
      continue;
    }
    args.push(word);
  }
  if (args.length !== 1) return;
  const file = args[0].value;
  // Expansion and globbing are shell-dependent: never guess the target file.
  if (!file || /[$`*?<>]/.test(file)) return;
  return file;
}

await runHook('READ', input => {
  if (input.hook_event_name !== 'PreToolUse') return;
  let file;
  if (input.tool_name === 'Read') {
    if (Number.isFinite(input.tool_input?.limit) && input.tool_input.limit > 0) return;
    file = input.tool_input?.file_path;
  } else if (isShell(input.tool_name)) file = shellFile(input);
  if (typeof file !== 'string' || !file) return;
  const info = statSync(resolve(input.cwd ?? process.cwd(), file));
  const max = positiveSetting('TOKEN_SAVER_MAX_READ_KB', 200);
  if (!info.isFile() || info.size <= max * 1024) return;
  const message = `Large read guard: this file is ${Math.ceil(info.size / 1024)} KiB `
    + `(limit ${max} KiB). Use Read with offset/limit, a targeted grep or short tail, `
    + 'or delegate a summary to a cheaper subagent. Return only the relevant findings.';
  return process.env.TOKEN_SAVER_READ_MODE === 'block'
    ? deny(message) : additionalContext('PreToolUse', message);
});
