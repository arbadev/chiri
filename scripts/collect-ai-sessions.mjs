import { constants, copyFileSync, existsSync, globSync, lstatSync, mkdirSync, readFileSync, realpathSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { archive, atomicWrite, files, regular, scan, sha256 } from './secret-scan.mjs';

async function collect() {
  regular(archive, true);
  const sources = join(archive, 'SOURCES.md');
  regular(sources);
  const blocks = [...readFileSync(sources, 'utf8').matchAll(/^```[^`\r\n]*\r?\n([\s\S]*?)^```[ \t]*\r?$/gm)];
  if (blocks.length !== 1) throw new Error('SOURCES.md must contain exactly one fenced block');
  const patterns = blocks[0][1].split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (!patterns.length) throw new Error('SOURCES.md has no source paths');
  const folders = new Map();
  const output = realpathSync(archive);
  for (const pattern of patterns) {
    const absolute = resolve(pattern.startsWith('~/') ? join(homedir(), pattern.slice(2)) : pattern);
    const matches = absolute.includes('*') ? globSync(absolute) : [absolute];
    if (!matches.length) throw new Error(`No sources match ${pattern}`);
    for (const path of matches) {
      regular(path, true);
      const root = realpathSync(path), name = basename(root);
      if (!name || root === output || root.startsWith(output + sep) || output.startsWith(root + sep)) throw new Error('Source overlaps destination');
      if (folders.has(name)) throw new Error(`Duplicate source folder name: ${name}`);
      folders.set(name, root);
    }
  }
  const manifest = new Map();
  const lead = join(realpathSync(homedir()), '.claude/projects/-Users-and3-And3-working-chiri');
  for (const [name, root] of folders) {
    const dest = join(archive, name);
    // Check each existing directory component before creating anything below it.
    mkdirSync(dest, { recursive: true });
    regular(dest, true);
    for (const file of files(root, root === lead ? join(root, 'memory') : undefined)) {
      const target = join(dest, relative(root, file));
      let dir = dest;
      for (const part of relative(dest, dirname(target)).split(sep).filter(Boolean)) {
        dir = join(dir, part);
        mkdirSync(dir, { recursive: true });
        regular(dir, true);
      }
      const hash = await sha256(file);
      let created = false;
      try {
        if (lstatSync(target, { throwIfNoEntry: false })) regular(target);
        else { copyFileSync(file, target, constants.COPYFILE_EXCL); created = true; }
        if (await sha256(target) !== hash) throw new Error(`Copy differs: ${target}; existing files are never overwritten`);
      } catch (e) { if (created) unlinkSync(target); throw e; }
      manifest.set(relative(archive, target), hash);
    }
  }
  const sums = join(archive, 'CHECKSUMS.txt');
  for (const file of files(archive)) {
    const path = relative(archive, file);
    if (!manifest.has(path) && !['README.md', 'SOURCES.md', 'CHECKSUMS.txt', 'MASKED.md'].includes(path)) {
      throw new Error(`Archived file has no source: ${path}; nothing was deleted`);
    }
  }
  const text = [...manifest.keys()].sort().map(path => `${manifest.get(path)}  ${path}\n`).join('');
  if (!existsSync(sums) || readFileSync(sums, 'utf8') !== text) await atomicWrite(sums, text);
  console.log(`Verified ${manifest.size} file(s) from ${folders.size} source folder(s).`);
  if (await scan()) process.exitCode = 1;
}

try { await collect(); } catch (e) { console.error(e.message); process.exitCode = 1; }
