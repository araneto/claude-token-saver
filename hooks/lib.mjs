import { createHash } from 'node:crypto';
import { openSync, readSync, closeSync, fstatSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const TRANSCRIPT_TAIL_BYTES = 256 * 1024;

export function disabled(name) {
  return process.env.TOKEN_SAVER_DISABLE === '1'
    || process.env[`TOKEN_SAVER_DISABLE_${name}`] === '1';
}

export function positiveSetting(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function additionalContext(event, message) {
  return { hookSpecificOutput: { hookEventName: event, additionalContext: message } };
}

export function deny(reason) {
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  };
}

// All hook failures are silent, including bad input and filesystem errors.
export async function runHook(name, handler) {
  try {
    if (disabled(name)) return;
    const chunks = [];
    let length = 0;
    for await (const chunk of process.stdin) {
      length += chunk.length;
      if (length > 1024 * 1024) return;
      chunks.push(chunk);
    }
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!input || typeof input !== 'object' || Array.isArray(input)) return;
    const output = await handler(input);
    if (output) process.stdout.write(`${typeof output === 'string' ? output : JSON.stringify(output)}\n`);
  } catch {
    // Hooks must never fail a session because of an estimate or a heuristic.
  }
}

export function statePath(sessionId) {
  const key = createHash('sha256').update(sessionId).digest('hex');
  return join(tmpdir(), 'token-saver', `context-${key}.json`);
}

export function estimateContext(transcriptPath) {
  const fd = openSync(transcriptPath, 'r');
  try {
    const size = fstatSync(fd).size;
    const start = Math.max(0, size - TRANSCRIPT_TAIL_BYTES);
    const buffer = Buffer.alloc(size - start);
    let offset = 0;
    while (offset < buffer.length) {
      const count = readSync(fd, buffer, offset, buffer.length - offset, start + offset);
      if (!count) break;
      offset += count;
    }
    const lines = buffer.subarray(0, offset).toString('utf8').split('\n');
    if (start > 0) lines.shift(); // The first line may start halfway through JSON.
    for (let index = lines.length - 1; index >= 0; index--) {
      let entry;
      try { entry = JSON.parse(lines[index]); } catch { continue; }
      if (entry?.type !== 'assistant' && entry?.role !== 'assistant') continue;
      const usage = entry.message?.usage;
      if (!usage || typeof usage.input_tokens !== 'number') continue;
      const counts = [usage.input_tokens, usage.cache_read_input_tokens ?? 0,
        usage.cache_creation_input_tokens ?? 0];
      if (counts.some(value => !Number.isSafeInteger(value) || value < 0)) continue;
      const tokens = counts.reduce((total, value) => total + value, 0);
      if (Number.isSafeInteger(tokens)) return tokens;
    }
  } finally {
    closeSync(fd);
  }
  return undefined;
}

// A small shell lexer, not a shell interpreter. Quoted data stays a single word.
export function shellTokens(command, powershell = false) {
  if (typeof command !== 'string' || command.length > 65536) return [];
  const tokens = [];
  let word = '';
  let quoted = false;
  let active = false;
  const flush = () => {
    if (active) tokens.push({ value: word, quoted, kind: 'word' });
    word = ''; quoted = false; active = false;
  };
  for (let i = 0; i < command.length; i++) {
    const char = command[i];
    // Literal bodies can contain lines that look like commands. Do not parse them.
    if (char === '<' && command[i + 1] === '<') return [];
    if (powershell && char === '@' && /['"]/.test(command[i + 1] ?? '')
      && /[\r\n]/.test(command[i + 2] ?? '')) return [];
    if ((char === '\\' && !powershell) || (char === '`' && powershell)) {
      const next = command[i + 1];
      if (next === '\n' || (next === '\r' && command[i + 2] === '\n')) {
        i += next === '\r' ? 2 : 1;
      } else if (next !== undefined) {
        word += next; active = true; i++;
      }
    } else if (char === '"' || char === "'") {
      const quote = char;
      quoted = true; active = true;
      let closed = false;
      while (++i < command.length) {
        if (command[i] === quote) {
          if (powershell && quote === "'" && command[i + 1] === quote) {
            word += quote; i++; continue;
          }
          closed = true; break;
        }
        if (quote === '"' && ((command[i] === '\\' && !powershell
          && /[$`"\\\n]/.test(command[i + 1] ?? ''))
          || (command[i] === '`' && powershell)) && i + 1 < command.length) {
          const next = command[++i];
          if (next !== '\n') word += next;
        } else word += command[i];
      }
      if (!closed) return [];
    } else if (char === '#' && !active) {
      while (i < command.length && command[i] !== '\n') i++;
      flush(); tokens.push({ value: '\n', kind: 'operator' });
    } else if (';\n|&(){}'.includes(char)) {
      flush();
      let value = char;
      if ((char === '&' || char === '|') && command[i + 1] === char) value += command[++i];
      tokens.push({ value, kind: 'operator' });
    } else if (/\s/.test(char)) flush();
    else { word += char; active = true; }
  }
  flush();
  return tokens;
}

export function shellStatements(tokens) {
  const statements = [];
  let words = [];
  let start = 0;
  const flush = end => {
    if (words.length) statements.push({ words, start, end });
    words = [];
  };
  tokens.forEach((token, index) => {
    if (token.kind === 'operator') flush(index);
    else {
      if (!words.length) start = index;
      words.push(token);
    }
  });
  flush(tokens.length);
  return statements;
}

export function executableWords(statement) {
  const words = [...statement.words];
  while (words[0] && !words[0].quoted
    && /^(?:if|then|elif|else|do|while|until|!)$/i.test(words[0].value)) words.shift();
  return words;
}

export function isShell(toolName) {
  return /^(?:bash|powershell)$/i.test(toolName ?? '');
}
