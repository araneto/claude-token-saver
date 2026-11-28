import {
  deny, executableWords, isShell, positiveSetting, runHook, shellStatements, shellTokens,
} from './lib.mjs';

function duration(words, powershell) {
  if (!words[0] || words[0].quoted || !/^(?:sleep|start-sleep)$/i.test(words[0].value)) return;
  const args = words.slice(1).map(word => word.value);
  if (powershell || /^start-sleep$/i.test(words[0].value)) {
    if (args.length === 1 && /^\d+(?:\.\d+)?$/.test(args[0])) return Number(args[0]);
    if (args.length === 2 && /^-(?:seconds|s|milliseconds|m)$/i.test(args[0])
      && /^\d+(?:\.\d+)?$/.test(args[1])) {
      return Number(args[1]) / (/^-(?:milliseconds|m)$/i.test(args[0]) ? 1000 : 1);
    }
    return;
  }
  if (!args.length) return;
  let total = 0;
  for (const arg of args) {
    const match = /^(\d+(?:\.\d+)?)([smhd]?)$/.exec(arg);
    if (!match) return;
    total += Number(match[1]) * ({ '': 1, s: 1, m: 60, h: 3600, d: 86400 }[match[2]]);
  }
  return Number.isFinite(total) ? total : undefined;
}

function loopRanges(tokens, statements, powershell) {
  const statementStarts = new Set(statements.map(statement => statement.start));
  const starts = new Map(statements.filter(statement => !statement.words[0].quoted
    && /^(?:while|until|for|foreach)$/i.test(statement.words[0].value))
    .map(statement => [statement.start, statement]));
  const ranges = [];
  for (const start of starts.keys()) {
    let depth = 1;
    let opened = false;
    for (let i = start + 1; i < tokens.length; i++) {
      const token = tokens[i];
      if (powershell) {
        if (token.kind === 'operator' && token.value === '{') {
          if (opened) depth++;
          opened = true;
        } else if (opened && token.kind === 'operator' && token.value === '}' && --depth === 0) {
          ranges.push([start, i]); break;
        }
      } else {
        if (starts.has(i)) depth++;
        if (!token.quoted && token.value === 'done' && token.kind === 'word'
          && statementStarts.has(i) && --depth === 0) {
          ranges.push([start, i]); break;
        }
      }
    }
  }
  return ranges;
}

function isStatusCheck(statement) {
  const words = executableWords(statement);
  if (!words[0] || words[0].quoted) return false;
  if (/^(?:gh|curl|wget|pgrep|kubectl|docker|test|\[|test-path|test-connection|invoke-webrequest|get-process)$/i
    .test(words[0].value)) return true;
  return words.some(word => !word.quoted
    && /(?:^|[-_$])(?:status|checks?|health|ready|completed?|finished)(?:$|[-_])/i.test(word.value));
}

await runHook('POLLING', input => {
  if (input.hook_event_name !== 'PreToolUse' || !isShell(input.tool_name)) return;
  // A background watcher is the recommended pattern: it waits without re-reading context.
  if (input.tool_input?.run_in_background === true) return;
  const powershell = /^powershell$/i.test(input.tool_name);
  const tokens = shellTokens(input.tool_input?.command, powershell);
  const statements = shellStatements(tokens);
  const sleeps = statements.map(statement => ({ statement, seconds: duration(executableWords(statement), powershell) }))
    .filter(item => item.seconds !== undefined);
  const max = positiveSetting('TOKEN_SAVER_MAX_SLEEP', 30);
  const longSleep = sleeps.some(item => item.seconds >= max);
  const pollingLoop = loopRanges(tokens, statements, powershell).some(([start, end]) =>
    sleeps.some(item => item.statement.start >= start && item.statement.end <= end)
      && statements.some(statement => statement.start >= start && statement.end <= end && isStatusCheck(statement)));
  if (longSleep || pollingLoop) {
    return deny('Polling guard: '
      + (longSleep ? `a sleep reaches the ${max}-second limit. ` : 'a loop combines a status check with sleep. ')
      + 'Use one background command (run_in_background), or a single watcher with a timeout '
      + 'that exits when the condition is met. Avoid repeated tool calls to check status.');
  }
});
