import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { archive, atomicWrite, files, metadata, scan, sha256 } from './secret-scan.mjs';

const pack = 'ai-sessions.tar.gz', record = join(archive, `${pack}.sha256`);

try {
  if (!existsSync(join(archive, 'GUIDE.md'))) throw new Error('Run npm run guide-sessions before packing');
  if (await scan()) throw new Error('Mask the archive before packing; nothing was packed');
  rmSync(record, { force: true }); // The record of the pack's hash is never inside the pack.
  const lines = readFileSync(join(archive, 'CHECKSUMS.txt'), 'utf8').split('\n').filter(Boolean);
  const manifest = new Map(lines.map(line => [line.slice(66), line.slice(0, 64)]));
  rmSync(pack, { force: true }); // Never write through a link left at the pack's path.
  const copy = mkdtempSync(join(tmpdir(), 'ai-sessions-')), root = join(copy, archive);
  try {
    // System tar, no dependency. Plain ustar headers hold no extended attributes or macOS ._ metadata, which
    // only pax carries; a path too long for ustar is left out by bsdtar, so the check below refuses the pack.
    execFileSync('tar', ['--format=ustar', '-czf', pack, archive]);
    execFileSync('tar', ['-xzf', pack, '-C', copy]);
    const packed = new Map();
    for (const file of files(root)) packed.set(relative(root, file), await sha256(file));
    for (const [path, hash] of manifest) if (packed.get(path) !== hash) throw new Error(`Not as recorded in CHECKSUMS.txt: ${path}`);
    for (const path of packed.keys()) if (!manifest.has(path) && !metadata.includes(path)) throw new Error(`Not in CHECKSUMS.txt: ${path}`);
    console.log(`Packed ${packed.size} file(s) into ${pack}; every one matches CHECKSUMS.txt or is a note of this folder.`);
  } catch (e) { rmSync(pack, { force: true }); throw e; } finally { rmSync(copy, { recursive: true, force: true }); }
  await atomicWrite(record, `${await sha256(pack)}  ${pack}\n`);
} catch (e) { console.error(e.message); process.exitCode = 1; }
