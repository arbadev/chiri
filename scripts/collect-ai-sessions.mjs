import { constants, copyFileSync, existsSync, globSync, lstatSync, mkdirSync, readFileSync, realpathSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { archive, atomicWrite, files, metadata, regular, scan, sha256, sourceLists } from './secret-scan.mjs';

const MiB = 1024 ** 2;

// Check each ancestor before an error about a missing child could expose its name.
function checkParents(path) {
  const parent = dirname(path);
  if (parent === path) return;
  checkParents(parent);
  regular(parent, true);
}

async function collect() {
  regular(archive, true);
  const [patterns] = sourceLists();
  if (!patterns.length) throw new Error('SOURCES.md has no source paths');
  const folders = new Map();
  const output = realpathSync(archive);
  for (const pattern of patterns) {
    const absolute = resolve(pattern.startsWith('~/') ? join(homedir(), pattern.slice(2)) : pattern);
    const matches = absolute.includes('*') ? globSync(absolute) : [absolute];
    if (!matches.length) throw new Error('No sources match a SOURCES.md pattern');
    for (const path of matches) {
      checkParents(path);
      const directory = regular(path, 'either').isDirectory();
      const source = realpathSync(path);
      if (path !== source) throw new Error('Source passes through a symbolic link');
      const root = directory ? source : dirname(source), name = basename(root);
      if (!name || source === output || source.startsWith(output + sep) || output.startsWith(source + sep)) throw new Error('Source overlaps destination');
      if (metadata.some(file => file.toLowerCase() === name.toLowerCase())) throw new Error('Source folder name conflicts with archive metadata');
      const folder = folders.get(name) ?? { root, selected: new Set() };
      if (root !== folder.root || (directory && !folder.selected)) throw new Error(`Duplicate source folder name: ${name}`);
      if (directory) folder.selected = null; // Collect the whole folder rather than individual files.
      else folder.selected?.add(source);
      folders.set(name, folder);
    }
  }
  const claudeProjects = join(realpathSync(homedir()), '.claude/projects');
  const copies = [];
  let tooLarge = false;
  for (const [name, { root, selected }] of folders) {
    const claude = dirname(root) === claudeProjects;
    const paths = new Set(selected ?? files(root, claude ? join(root, 'memory') : undefined));
    if (selected && claude) for (const file of selected) {
      if (!file.endsWith('.jsonl')) continue;
      // Claude puts subagents and externalized tool results next to a session, under its ID.
      const companion = file.slice(0, -'.jsonl'.length);
      if (lstatSync(companion, { throwIfNoEntry: false })) for (const nested of files(companion)) paths.add(nested);
    }
    const dest = join(archive, name);
    for (const file of paths) {
      const target = join(dest, relative(root, file));
      const { size } = regular(file);
      if (size > 50 * MiB) console.log(`Over 50 MiB: ${target} (${size} bytes)`);
      if (size > 100 * MiB) tooLarge = true;
      copies.push({ file, dest, target });
    }
  }
  if (tooLarge) throw new Error('A session file exceeds GitHub’s 100 MiB limit; no files were copied');

  const manifest = new Map();
  for (const { file, dest, target } of copies) {
    // Check each existing directory component before creating anything below it.
    mkdirSync(dest, { recursive: true });
    regular(dest, true);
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
      if (regular(target).size > 100 * MiB) throw new Error(`Over 100 MiB: ${target}; collection stopped`);
      if (await sha256(target) !== hash) throw new Error(`Copy differs: ${target}; existing files are never overwritten`);
    } catch (e) { if (created) unlinkSync(target); throw e; }
    manifest.set(relative(archive, target), hash);
  }
  const sums = join(archive, 'CHECKSUMS.txt');
  for (const file of files(archive)) {
    const path = relative(archive, file);
    if (!manifest.has(path) && !metadata.includes(path)) {
      throw new Error(`Archived file has no source: ${path}; nothing was deleted`);
    }
  }
  const text = [...manifest.keys()].sort().map(path => `${manifest.get(path)}  ${path}\n`).join('');
  if (!existsSync(sums) || readFileSync(sums, 'utf8') !== text) await atomicWrite(sums, text);
  console.log(`Verified ${manifest.size} file(s) from ${folders.size} source folder(s).`);
  if (await scan()) process.exitCode = 1;
}

try { await collect(); } catch (e) { console.error(e.message); process.exitCode = 1; }
