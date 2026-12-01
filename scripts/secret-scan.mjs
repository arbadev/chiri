import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync, lstatSync, readdirSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';

export const archive = 'ai-sessions';
const marker = '[MASKED-SECRET]';
const skBoundary = /(?<![A-Za-z0-9_-])|\\[bfnrt]|\\u[\da-fA-F]{4}|%[\da-fA-F]{2}/;
// At the first slash of a run, check at most three preceding octal bytes; JSON nesting doubles their slashes.
const shellCsi = /(?<!\\)(?<!\\3(?:0[3-7]|[1-3][0-7])|\\3[45][0-7]\\+2[0-7]{2}|\\36[0-4](?:\\+2[0-7]{2}){2})\\+233/;
const csiStart = /(?:\x1b|\\(?:u001[bB]|x1[bB]|0?33|[eE]))\[|\\u009[bB]|(?<![\xc3-\xdf]|[\xe0-\xef][\x80-\xbf]|[\xf0-\xf4][\x80-\xbf]{2})\x9b/;
const csi = `(?:${csiStart.source}|${shellCsi.source})[0-?]*[ -/]*[@-~]`;
const patterns = [
  ['Anthropic key', /(sk-ant-[A-Za-z0-9_-]{16,})/g],
  ['OpenRouter key', /(sk-or-v1-[A-Za-z0-9_-]{16,})/g],
  // Only the generic prefix needs a boundary. Escape bytes are consumed, but never captured for masking.
  ['sk token', new RegExp(`(?:${skBoundary.source}|${csi})(sk-(?!ant-|or-v1-)[A-Za-z0-9_-]{32,})`, 'g')],
  ['GitHub token', /gh[pousr]_[A-Za-z0-9]{36,}/g],
  ['GitHub fine-grained token', /github_pat_[A-Za-z0-9_]{22,}/g],
  ['AWS access key ID', /AKIA[0-9A-Z]{16}/g],
  ['Slack token', /xox[abposr]-[A-Za-z0-9-]{10,}/g],
  ['Google API key', /AIza[0-9A-Za-z_-]{35}/g],
  ['Authorization bearer', /Authorization(?:\\*["'])?\s*[:=]\s*(?:\\*["'`])?Bearer[ \t]+([^\s"'`,;\\}]+)/gi],
  ['API key assignment', /(?:ANTHROPIC|OPENROUTER)_API_KEY(?:\\*["'])?[ \t]*[:=][ \t]*(?:\\+"(.*?)\\+"|\\+'(.*?)\\+'|"((?:\\.|[^"\\])*)"|'([^']*)'|(\$\{\w+\}|[^\s"'`,;#}\\]+))/g],
];
const placeholder = /^(?:\[MASKED-SECRET\]|<[^>]+>|\$\{?[A-Z_][A-Z_0-9]*\}?|(?:your[-_])?(?:(?:anthropic|openrouter)[-_])?(?:api[-_])?key[-_]here|your[-_](?:(?:anthropic|openrouter)[-_])?(?:api[-_])?key|placeholder|changeme|example|redacted|undefined|null)$/i;
const beginPem = /-----BEGIN (PGP PRIVATE KEY BLOCK|(?:[A-Z0-9]+ )*PRIVATE KEY)-----/;

// Refuse rather than follow links or silently omit a protected file.
export function regular(path, directory = false) {
  const name = basename(path);
  // Paths are Unicode, not the Latin-1 byte view used to distinguish raw CSI from UTF-8 tails.
  const scanPath = path.replaceAll('\u009b', '\x1b[');
  if (redact(scanPath, () => {}) !== scanPath) throw new Error('Credential-shaped filename; refusing to print or copy it');
  if (((name.startsWith('.env') || name.endsWith('.env')) && name !== '.env.example') || /[\r\n\\]/.test(name)) {
    throw new Error('Refusing protected or unsupported filename');
  }
  const stat = lstatSync(path);
  if (directory === 'either') directory = stat.isDirectory();
  if (directory ? !stat.isDirectory() : !stat.isFile()) throw new Error(`Not a regular ${directory ? 'directory' : 'file'}: ${path}`);
  return stat;
}

export function* files(dir, exclude) {
  regular(dir, true);
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (path === exclude && entry.isDirectory()) { console.log(`Excluded by SOURCES.md: ${path}`); continue; }
    if (entry.isDirectory()) yield* files(path, exclude);
    else { regular(path); yield path; }
  }
}

export async function sha256(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export async function atomicWrite(path, data) {
  const tmp = join(dirname(path), `.qa-${randomUUID()}`);
  try {
    await writeFile(tmp, data, { flag: 'wx', mode: 0o600 });
    renameSync(tmp, path); // Replace the entry; never write through a hard link.
  } finally { rmSync(tmp, { force: true }); }
}

// Latin-1 maps each input byte to exactly one code unit, even for invalid UTF-8.
async function* lines(path) {
  let tail = '';
  for await (const chunk of createReadStream(path, { encoding: 'latin1' })) {
    const parts = chunk.split('\n');
    if (parts.length === 1) { tail += chunk; continue; }
    parts[0] = tail + parts[0];
    tail = parts.pop();
    for (const line of parts) yield line + '\n';
  }
  if (tail) yield tail;
}

function redact(text, hit) {
  const spans = [];
  for (const [name, regex] of patterns) {
    for (const m of text.matchAll(regex)) {
      const value = m.slice(1).find(v => v !== undefined) ?? m[0];
      if (m.length > 1 && (!/^[A-Za-z0-9._-]{20,}$/.test(value) || placeholder.test(value))) continue;
      const start = m.index + m[0].lastIndexOf(value);
      spans.push([start, start + value.length]);
      hit(name);
    }
  }
  let result = '', end = 0;
  for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) {
    if (a >= end) result += text.slice(end, a) + marker;
    end = Math.max(end, b);
  }
  return result + text.slice(end);
}

function isJson(line) {
  try { JSON.parse(line); return true; } catch { return false; }
}

async function* inspect(path, report) {
  let closing = '', number = 0;
  for await (let line of lines(path)) {
    const record = line;
    number++;
    const hit = name => report(number, name);
    let result = '';
    while (line) {
      if (closing) {
        const i = line.indexOf(closing);
        // Never join fields or records (including nested JSON) to manufacture one armored block.
        const quote = line.indexOf('"');
        if (quote >= 0 && (i < 0 || quote < i) && isJson(record)) throw new Error(`Ambiguous private key block in JSON: ${path}:${number}`);
        if (i < 0) break;
        line = line.slice(i + closing.length);
        closing = '';
      } else {
        const pem = beginPem.exec(line);
        if (!pem) { result += redact(line, hit); break; }
        result += redact(line.slice(0, pem.index), hit) + marker;
        hit('private key block');
        closing = `-----END ${pem[1]}-----`;
        line = line.slice(pem.index + pem[0].length);
      }
    }
    yield Buffer.from(result, 'latin1');
  }
  if (closing) throw new Error(`Unterminated private key block: ${path}`);
}

export async function scan(mask = false) {
  const paths = new Set(!mask && !lstatSync(archive, { throwIfNoEntry: false }) ? [] : files(archive));
  if (!mask) {
    const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    for (const path of tracked.split('\0').filter(Boolean)) paths.add(path);
  }
  const audit = join(archive, 'MASKED.md'), sums = join(archive, 'CHECKSUMS.txt');
  let count = 0;
  for (const path of paths) {
    regular(path);
    if (realpathSync(path) !== resolve(path)) throw new Error(`Refusing linked path: ${path}`);
    const names = new Set();
    for await (const chunk of inspect(path, (line, name) => {
      count++;
      console.log(`${path}:${line}: ${name}`);
      names.add(name);
    })) { void chunk; }
    if (!mask || !names.size) continue;
    await atomicWrite(path, inspect(path, () => {}));
    const log = existsSync(audit) ? await readFile(audit) : Buffer.alloc(0);
    await atomicWrite(audit, Buffer.concat([log, Buffer.from([...names].map(n => `${path}: ${n}\n`).join(''))]));
    if (existsSync(sums) && path !== sums) {
      const suffix = `  ${relative(archive, path)}`;
      const hash = await sha256(path);
      const manifest = await readFile(sums, 'utf8');
      const updated = manifest.split('\n').map(l => l.slice(64) === suffix ? hash + suffix : l).join('\n');
      if (updated !== manifest) await atomicWrite(sums, updated);
    }
  }
  console.log(`Secret scan: ${count} ${mask ? 'hit(s) masked' : 'hit(s)'}.`);
  return count;
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2);
    const mask = args.length === 2 && args[0] === '--mask' && args[1] === archive;
    if (args.length && !mask) throw new Error('Usage: secret-scan.mjs [--mask ai-sessions]');
    if (await scan(mask) && !mask) process.exitCode = 1;
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
