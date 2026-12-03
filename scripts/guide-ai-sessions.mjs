import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { archive, atomicWrite, files, metadata, regular, scan, sha256, sourceLists } from './secret-scan.mjs';

// The lead's human input only: no tool results, task notifications, hooks or compact summaries.
const said = r => !r.isMeta && !r.isCompactSummary && (
  (r.type === 'user' && r.origin?.kind === 'human' && (typeof r.message?.content === 'string' || Array.isArray(r.message?.content)))
  || (r.type === 'attachment' && r.attachment?.type === 'queued_command' && r.attachment.origin?.kind === 'human'
    && (typeof r.attachment.prompt === 'string' || Array.isArray(r.attachment.prompt))));

// shortcut: only standalone literal commits, optionally preceded by a simple git add. Expand the grammar only with fixtures.
const arg = String.raw`(?:'[^'\r\n]*'|"[^"$\x60\\\r\n]*"|[\w./:*+=@-]+)`;
const git = String.raw`git(?:[ \t]+-C[ \t]+${arg})*`;
const commit = String.raw`^\s*(?:${git}[ \t]+add(?:[ \t]+${arg})+[ \t]*(?:&&|\r?\n)[ \t]*)?${git}[ \t]+commit[ \t]+`;
const literalMessage = new RegExp(commit + String.raw`-m[ \t]+(?:'([^'\r\n]+)'|"([^"$\x60\\\r\n]+)")\s*$`);
const heredocStart = new RegExp(commit + String.raw`-F[ \t]+-[ \t]+<<[ \t]*(['"])(\w+)\1[ \t]*\r?\n`);
const commitCommand = /(?:^|&&|[;\n])[ \t]*git(?:[ \t]+-C[ \t]+\S+)*[ \t]+commit[ \t]/;
const commitResult = /^\[[^\]\r\n]+ ([a-f0-9]{7,40})\] ([^\r\n]+)$/gm;

function subject(command) {
  const literal = literalMessage.exec(command);
  if (literal) return literal[1] ?? literal[2];
  const heredoc = heredocStart.exec(command);
  if (!heredoc) return;
  const lines = command.slice(heredoc[0].length).split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  const end = lines.indexOf(heredoc[2]);
  if (end > 0 && end === lines.length - 1) return lines[0];
}

function commandEvidence(command) {
  const message = subject(command);
  // For compound commands, use Git's recorded result, not text inside a shell argument.
  const syntax = command.replace(/'[^']*'|"(?:[^"\\]|\\[\s\S])*"|`(?:[^`\\]|\\[\s\S])*`|\\[\s\S]/g, '_');
  const match = commitCommand.exec(syntax);
  if (message || (match && !syntax.slice(0, match.index).includes('<<'))) return { message };
}

async function index(path, lead) {
  const [folder] = path.split(sep);
  const tool = folder.startsWith('--') ? 'Pi' : 'Claude Code';
  const entry = { path, tool, start: '', end: '', own: [], subjects: new Set(), reported: [], commits: [] };
  if (!path.endsWith('.jsonl')) return entry;
  const pending = new Map();
  const finish = (id, failed, output) => {
    const evidence = pending.get(id);
    pending.delete(id);
    if (!evidence || failed) return;
    const results = typeof output === 'string' ? Array.from(output.matchAll(commitResult), ([, hash, name]) => [hash, name]) : [];
    if (results.length) entry.reported.push(...results);
    else if (evidence.message) entry.subjects.add(evidence.message);
  };
  let lineNumber = 0;
  for await (const line of createInterface({ input: createReadStream(join(archive, path)), crlfDelay: Infinity })) {
    lineNumber++;
    let r; try { r = JSON.parse(line); } catch { continue; }
    if (typeof r?.timestamp === 'string' && Number.isFinite(Date.parse(r.timestamp))) {
      entry.end = new Date(r.timestamp).toISOString();
      entry.start ||= entry.end;
    }
    if (r && folder === lead && said(r)) entry.own.push(lineNumber);
    const m = r?.message;
    if (!Array.isArray(m?.content)) continue;
    if (m.role === 'toolResult' && pending.has(m.toolCallId))
      finish(m.toolCallId, m.isError !== false, m.content.filter(block => block?.type === 'text').map(block => block.text).join('\n'));
    for (const block of m.content) {
      if (m.role === 'user' && block?.type === 'tool_result')
        finish(block.tool_use_id, block.is_error || r.toolUseResult?.interrupted, r.toolUseResult?.stdout ?? block.content);
      if (m.role !== 'assistant') continue;
      const command = block?.type === 'tool_use' && block.name === 'Bash' ? block.input?.command
        : block?.type === 'toolCall' && block.name === 'bash' ? block.arguments?.command : undefined;
      const evidence = typeof command === 'string' && command.includes('commit') && commandEvidence(command);
      if (evidence && typeof block.id === 'string') pending.set(block.id, evidence);
    }
  }
  return entry;
}

try {
  if (await scan()) throw new Error('Mask the sessions before building the index; nothing was written');
  const sums = join(archive, 'CHECKSUMS.txt');
  regular(sums);
  const manifest = new Map();
  for (const line of readFileSync(sums, 'utf8').split('\n').filter(Boolean)) {
    const match = /^([a-f0-9]{64})  (.+)$/.exec(line);
    if (!match || manifest.has(match[2])) throw new Error('Invalid CHECKSUMS.txt');
    manifest.set(match[2], match[1]);
  }
  const [[ownerSource]] = sourceLists();
  const lead = basename(ownerSource);
  const entries = [];
  for (const file of files(archive)) {
    const path = relative(archive, file);
    if (metadata.includes(path)) continue;
    const hash = manifest.get(path), { size } = regular(file);
    if (size > 100 * 1024 ** 2) throw new Error(`Over 100 MiB: ${path}; GitHub will not accept this file`);
    if (!hash) throw new Error(`Not in CHECKSUMS.txt: ${path}`);
    if (await sha256(file) !== hash) throw new Error(`Not as recorded in CHECKSUMS.txt: ${path}`);
    manifest.delete(path);
    entries.push({ ...await index(path, lead), hash, size });
  }
  if (manifest.size) throw new Error(`CHECKSUMS.txt names ${manifest.size} missing file(s)`);

  const log = execFileSync('git', ['log', '--reverse', '--format=%H%x09%s'], { encoding: 'utf8' }).trimEnd().split('\n');
  const commits = log.map(line => {
    const tab = line.indexOf('\t');
    return [line.slice(0, tab), line.slice(tab + 1)];
  });
  const subjects = new Map();
  for (const [, subject] of commits) subjects.set(subject, (subjects.get(subject) ?? 0) + 1);
  for (const [hash, subject] of commits) {
    const reported = entries.filter(entry => entry.reported.some(([prefix, name]) => name === subject && hash.startsWith(prefix)));
    const ran = reported.length || subjects.get(subject) !== 1 ? reported : entries.filter(entry => entry.subjects.has(subject));
    if (ran.length === 1) ran[0].commits.push(hash);
  }
  const cell = path => path.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('|', '&#124;');
  const text = [
    '# Session index', '',
    'This is a generated index. The files beside it are the sessions. Timestamps are in UTC; owner line numbers refer to the lead’s transcript.',
    'Commit hashes are matched to successful recorded `git commit` results or unique literal subjects. Unmatched or ambiguous commits are omitted.', '',
    '| File | Tool | First timestamp | Last timestamp | Bytes | SHA-256 | Commits | Owner lines |',
    '| --- | --- | --- | --- | ---: | --- | --- | --- |',
    ...entries.sort((a, b) => Number(!a.start) - Number(!b.start) || a.start.localeCompare(b.start) || a.path.localeCompare(b.path)).map(entry =>
      `| <code>${cell(entry.path)}</code> | ${entry.tool} | ${entry.start} | ${entry.end} | ${entry.size} | ${entry.hash} | ${entry.commits.join(', ')} | ${entry.own.join(', ')} |`), '',
  ].join('\n');
  const guide = join(archive, 'GUIDE.md');
  if (!existsSync(guide) || readFileSync(guide, 'utf8') !== text) await atomicWrite(guide, text);
  console.log(`Indexed ${entries.length} file(s) in ${guide}.`);
} catch (e) { console.error(e.message); process.exitCode = 1; }
