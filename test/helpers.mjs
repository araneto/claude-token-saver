import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const local = join(root, '.local');
mkdirSync(local, { recursive: true });

export function fixture() {
  const dir = mkdtempSync(join(local, 'test-'));
  const temp = join(dir, 'temp');
  mkdirSync(temp);
  const env = { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp };
  for (const key of Object.keys(env)) {
    if (key.startsWith('TOKEN_SAVER_')) delete env[key];
  }
  return {
    dir,
    env,
    file(name, contents) {
      const file = join(dir, name);
      writeFileSync(file, contents);
      return file;
    },
    cleanup() {
      const target = resolve(dir);
      const inside = relative(resolve(local), target);
      if (!inside || inside.startsWith('..') || isAbsolute(inside)) throw new Error('Unsafe cleanup path');
      rmSync(target, { recursive: true, force: true });
    },
  };
}

export function run(script, input, env = {}, args = []) {
  return spawnSync(process.execPath, [join(root, script), ...args], {
    cwd: root,
    env,
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
    timeout: 5000,
    windowsHide: true,
  });
}

export function runAsync(script, input, env) {
  return new Promise((resolveResult, reject) => {
    const child = spawn(process.execPath, [join(root, script)], {
      cwd: root, env, windowsHide: true, timeout: 5000,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', status => resolveResult({ status, stdout, stderr }));
    child.stdin.end(JSON.stringify(input));
  });
}

export function usage(tokens, extra = {}) {
  return `${JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: tokens, ...extra } } })}\n`;
}
