import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { archive, atomicWrite, files, scan } from './secret-scan.mjs';

const local = time => new Date(Date.parse(time) - new Date(time).getTimezoneOffset() * 6e4).toISOString().slice(0, 16).replace('T', ' ');
// The first 80 characters, cut at a word boundary so no path is cut in half; safe inside a table cell.
const excerpt = text => {
  const s = text.replace(/\s+/g, ' ').trim();
  return (s.length > 80 ? s.slice(0, 81).replace(/\s*\S*$/, '') + '…' : s).replaceAll('|', '\\|').replaceAll('<', '&lt;');
};
// The owner's own words: a prompt typed at the terminal, or one queued while the agent worked. Tool results,
// task notifications and hook output carry no human origin; meta records and compact summaries never count.
const said = r => r.isMeta || r.isCompactSummary ? undefined
  : r.type === 'user' && r.origin?.kind === 'human' ? r.message?.content
  : r.type === 'attachment' && r.attachment?.type === 'queued_command' && r.attachment.origin?.kind === 'human' ? r.attachment.prompt
  : undefined;
const kinds = [
  [/^[^/]+\/[^/]+\.jsonl$/, 'A session, one per top-level file: Claude Code folders start with `-`, Pi folders with `--`'],
  [/\/subagents\//, 'A Claude Code helper agent (scout, reviewer or council advisor) and its settings'],
  [/\/tool-results\/hook-[^/]*-stdout\.txt$/, 'Output of a session-start hook'],
  [/\/tool-results\//, 'Tool output too long to keep inline'],
  [/\/run-\d+\/session\.jsonl$/, 'A Pi subagent run'],
  [/\/forks\//, 'A forked Pi run'],
  [/\/subagent-artifacts\//, "A Pi subagent's input, output, transcript or settings"],
  [/./, 'Other'],
];

function read(path) {
  const text = readFileSync(join(archive, path), 'utf8'), lines = text.split('\n');
  const session = { path, own: [], commits: [], committed: [], lines: lines.filter(Boolean).length };
  lines.forEach((line, i) => {
    let r; try { r = JSON.parse(line); } catch { return; }
    if (typeof r?.timestamp === 'string') { session.start ??= r.timestamp; session.end = r.timestamp; }
    // The `git commit` commands this session ran itself, from its tool calls (Claude Code's input, Pi's arguments). Text
    // that only quotes one, such as a message, a prompt or a tool's output, ran nothing.
    for (const block of Array.isArray(r?.message?.content) ? r.message.content : []) {
      const command = block?.input?.command ?? block?.arguments?.command;
      const runs = typeof command === 'string' && /(?:^|[\s;&|(])git(?:\s+-[Cc]\s+\S+)*\s+commit\b/.test(command);
      if (runs) session.committed.push(command);
    }
    const words = r && said(r);
    if (typeof words !== 'string' && !Array.isArray(words)) return;
    const message = typeof words === 'string' ? words : words.map(block => block?.text ?? '').join(' ');
    session.own.push(`| ${i + 1} | ${local(r.timestamp)} | ${excerpt(message)} |`);
  });
  session.task = text.match(/\/state\/([a-z0-9]+(?:-[a-z0-9]+)*)\.(?:status|inbox)\b/)?.[1] ?? '';
  return session;
}

try {
  if (await scan()) throw new Error('Mask the archive before building the guide; nothing was written');
  const paths = [...files(archive)].map(file => relative(archive, file)).filter(path => path.includes('/'));
  const counts = kinds.map(([, what]) => [what, 0]);
  for (const path of paths) counts[kinds.findIndex(([pattern]) => pattern.test(path))][1]++;
  const sessions = paths.filter(path => kinds[0][0].test(path)).map(read).filter(s => s.start)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.path.localeCompare(b.path));
  if (!sessions.length) throw new Error('No session with a timestamp to guide');
  const lead = sessions.reduce((best, s) => s.own.length > best.own.length ? s : best);
  // A commit goes to the session whose own `git commit` command holds its subject as a whole line of the message,
  // between quotes or line ends: a rebase keeps the subject, and parallel sessions make time windows wrong. A commit no
  // such command holds, such as a merge git wrote, goes to the last session started before its author date (rebasing
  // onto main rewrote the commit dates).
  const ends = ['"', "'", '\n'], byTime = [];
  const log = execFileSync('git', ['log', '--reverse', '--format=%h%x09%aI%x09%s'], { encoding: 'utf8' });
  for (const line of log.split('\n').filter(Boolean)) {
    const [hash, date, ...words] = line.split('\t'), subject = words.join('\t');
    const holds = command => ends.some(a => ends.some(b => command.includes(a + subject + b)));
    const ran = subject ? sessions.filter(s => s.committed.some(holds)) : [];
    if (!ran.length) byTime.push(hash);
    const among = ran.length ? ran : sessions;
    (among.findLast(s => Date.parse(s.start) <= Date.parse(date)) ?? among[0]).commits.push(hash);
  }
  const commits = c => c.length ? `${c.length} (\`${c[0]}\`${c.length > 1 ? ` … \`${c.at(-1)}\`` : ''})` : '';
  const size = (statSync(join(archive, lead.path)).size / 1e6).toFixed(1);
  await atomicWrite(join(archive, 'GUIDE.md'), [
    '# Session guide', '',
    `Generated by \`npm run guide-sessions\` from the masked archive; not written by hand. Times are local: the lead session began at ${local(lead.start)}, which is ${new Date(lead.start).toISOString().slice(0, 16).replace('T', ' ')} UTC. Line numbers count lines of the \`.jsonl\` file.`, '',
    '## Start here', '',
    `The lead session is \`${lead.path}\`: ${size} MB, ${lead.lines} lines, ${local(lead.start)} to ${local(lead.end)}. The owner's messages in it are listed below.`, '',
    '| Files | What each one is |', '| --- | --- |', ...counts.filter(([, n]) => n).map(([what, n]) => `| ${n} | ${what} |`), '',
    "## The owner's messages in the lead session", '',
    '| Line | Local time | First 80 characters |', '| --- | --- | --- |', ...lead.own, '',
    '## Sessions in order', '',
    'The task is the first status file a session names (an orchestrator session names many). A commit is listed '
      + 'under the session whose own `git commit` command holds its subject, which a rebase keeps. ' + (byTime.length
        ? `No session's command holds the subject of ${byTime.map(h => `\`${h}\``).join(', ')}, `
          + 'such as a merge git wrote; each is listed under the last session started before its author date.'
        : 'Every commit on this branch was found that way.'), '',
    '| Local start | First task named | Session | Commits |', '| --- | --- | --- | --- |',
    ...sessions.map(s => `| ${local(s.start)} | ${s === lead ? 'lead' : s.task} | \`${s.path}\` | ${commits(s.commits)} |`), '',
  ].join('\n'));
  console.log(`Wrote ${join(archive, 'GUIDE.md')}: lead session ${lead.path}, ${lead.own.length} owner message(s), ${sessions.length} session(s).`);
} catch (e) { console.error(e.message); process.exitCode = 1; }
