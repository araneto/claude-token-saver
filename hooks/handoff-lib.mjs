import { closeSync, openSync, readSync } from 'node:fs';
import { resolve } from 'node:path';
import { positiveSetting } from './lib.mjs';

export function handoffPath(cwd = process.cwd()) {
  const configured = process.env.TOKEN_SAVER_HANDOFF_FILE || '.claude/handoff.md';
  return { configured, absolute: resolve(cwd, configured) };
}

export function ageLabel(ageMs) {
  if (ageMs < 60000) return 'less than 1m old';
  if (ageMs < 3600000) return `${Math.floor(ageMs / 60000)}m old`;
  return `${(ageMs / 3600000).toFixed(1)}h old`;
}

export function handoffLimitBytes() {
  // A hard ceiling prevents accidental multi-gigabyte allocations from configuration.
  return Math.min(1024 * 1024, Math.floor(positiveSetting('TOKEN_SAVER_HANDOFF_MAX_KB', 8) * 1024));
}

export function readPrefix(file, bytes) {
  const fd = openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(bytes);
    let offset = 0;
    while (offset < bytes) {
      const count = readSync(fd, buffer, offset, bytes - offset, offset);
      if (!count) break;
      offset += count;
    }
    // Streaming decoding omits a trailing partial UTF-8 character when truncated.
    return new TextDecoder('utf-8').decode(buffer.subarray(0, offset), { stream: true });
  } finally {
    closeSync(fd);
  }
}
