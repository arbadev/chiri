import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, expect, test } from 'vitest';

// Every path, identifier and name below is made up at run time inside a throwaway home folder.
const scripts = resolve(import.meta.dirname, '../../scripts');
let home, repo;
const env = () => ({ HOME: home, PATH: '/usr/bin:/bin', TZ: 'America/Bogota' });
const put = (path, data) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, data); };
const at = (...parts) => join(repo, 'ai-sessions', ...parts);
const sha = data => createHash('sha256').update(data).digest('hex');
const tree = dir => readdirSync(dir, { recursive: true, withFileTypes: true }).filter(d => d.isFile()).map(d => relative(dir, join(d.parentPath, d.name))).sort();
const claude = path => path.replace(/[^A-Za-z0-9]/g, '-'); // how Claude Code names a session folder
const pi = path => `--${path.slice(1).replaceAll('/', '-')}--`; // how Pi does
function run(script, ...args) {
  const r = spawnSync(process.execPath, [join(scripts, script + '.mjs'), ...args], { cwd: repo, encoding: 'utf8', env: env() });
  if (r.error) throw r.error;
  return { code: r.status, output: r.stdout + r.stderr };
}
const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], { encoding: 'utf8', env: env() });
const commit = (date, subject = date) => execFileSync('git', ['-C', repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '--allow-empty', '-m', subject],
  { env: { ...env(), GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
// SOURCES.md: the session sources, then this made-up project's own folders.
const sources = (...lines) => put(at('SOURCES.md'), ['```text', ...lines, '```', '', '```text', '~/work/chiri', '~/pool/*/chiri', '```', ''].join('\n'));

beforeEach(() => {
  home = mkdtempSync(join(realpathSync(tmpdir()), 'sub1-'));
  repo = join(home, 'repo');
  mkdirSync(at(), { recursive: true });
  execFileSync('git', ['init', '-q', repo], { env: env() });
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

test('masks home paths outside the project, account identifiers and listed names, byte for byte', () => {
  const [account, org] = [randomUUID(), randomUUID()];
  const listed = 'Project ' + 'Nightjar';
  put(join(repo, 'ai-sessions.private'), `\n  ${listed}  \n\ntabular\n`);
  mkdirSync(join(home, 'My Drive'));
  const hide = (masked, kind, value) => masked ? `[MASKED-${kind}]` : value;
  const session = m => [
    // Kept: the project's folders, the tools' folders named after them, and text that only resembles a home path.
    { cwd: `${home}/work/chiri`, text: `see ${home}/work/chiri/src/a.ts, ~/work/chiri/README.md and ${home}/pool/3/chiri/x.`, paren: `(see ${home}/work/chiri) or ${home}/work/chiri:12`,
      source: 'read ~/lane/s.jsonl and ~/lane/other.txt:3' },
    { tmp: `/private/tmp/t/${claude(`${home}/pool/3/chiri`)}/scratch/a.md`, pi: `${pi(`${home}/pool/3/chiri`)}/run.jsonl` },
    { text: `${home.slice(1)}/x, ${home}2/notes and ${home} itself are not home paths` },
    // Masked: every other home path, written in full, with ~, $HOME or ${HOME}, with spaces, or as a tool's folder name,
    // including one that follows a JSON escape or other text directly.
    // A path ends only at whitespace, a quote, a backtick or a backslash: a trailing comma goes with it, and a name
    // with brackets or a UTF-8 letter holding byte A0 (à) stays whole.
    { text: `compare ${hide(m, 'PATH', `${home}/other/plan.md`)} with ${hide(m, 'PATH', '~/other/x.md,')} ${hide(m, 'PATH', '$HOME/other/y')} and ${hide(m, 'PATH', '${HOME}/other/z')}`,
      link: `file://${hide(m, 'PATH', `${home}/other/f.html`)}`, list: `found:\n${hide(m, 'PATH', `${home}/other/a`)}\n~${hide(m, 'PATH', '~/other/b')}`,
      paren: `see ${hide(m, 'PATH', `${home}/Docs/Acme Corp (Legal)/contract.pdf`)} now`, accent: hide(m, 'PATH', '~/Docs/Voilà/secret-plan.md') },
    { text: `open ${hide(m, 'PATH', `${home}/My Drive/secret/plan.md`)} now; ${hide(m, 'PATH', '~/My Drive')}`, ls: `ls ${hide(m, 'PATH', 'My\\ Drive')}/` },
    { tmp: `/private/tmp/t/${hide(m, 'PATH', `${claude(`${home}/other/app`)}/scratch/spec.html`)}`, pi: `-${hide(m, 'PATH', `${pi(`${home}/other/app`).slice(1)}/run.jsonl`)}` },
    { type: 'session-owner', accountUuid: hide(m, 'ID', account), organizationUuid: hide(m, 'ID', org) },
    { type: 'session-owner', accountUuid: '<account-uuid>', organizationUuid: null },
    { text: JSON.stringify({ accountUuid: hide(m, 'ID', account) }) },
    // A listed name right after a JSON escape takes the escape's backslash with it, so the line stays valid JSON.
    { text: `the ${hide(m, 'PRIVATE', listed)} plan, not project nightjar`, tab: `a${hide(m, 'PRIVATE', '\tabular')} b ${hide(m, 'PRIVATE', 'tabular')}` },
    // A project path does not shelter a private one after it, a '..' step out of it, or a name with escaped spaces.
    { node: `node ${hide(m, 'PATH', `${home}/work/chiri/s.mjs --out=${home}/Private/taxes.pdf`)}`,
      cd: `cd ${hide(m, 'PATH', `${home}/work/chiri/app && OUT=${home}/Private/x`)} npm test`,
      tilde: `node ${hide(m, 'PATH', '~/work/chiri/s.mjs --out=~/Private/y.txt')}`,
      up: `cat ${hide(m, 'PATH', `${home}/work/chiri/../../Private/diary.md`)}`, drop: `open ${hide(m, 'PATH', '~/Downloads/Invoice\\ Northwind\\ Ltd.pdf')}`,
      ls: `ls /private/tmp/t/${hide(m, 'PATH', `${claude(`${home}/pool/3/chiri`)}/a && cat y/${claude(`${home}/Private/Acme`)}/z`)}`,
      // A private path is not kept by a project scratch folder later in the same match, nor is a sibling of a project folder.
      cp: `cp '${hide(m, 'PATH', `${home}/Private/taxes.pdf' '/private/tmp/t/${claude(`${home}/pool/3/chiri`)}/scratch/t.pdf'`)}`,
      err: `cat ${hide(m, 'PATH', `~/Private/diary.md 2>/private/tmp/t/${claude(`${home}/pool/3/chiri`)}/err.txt`)}`,
      out: `node ${hide(m, 'PATH', `${home}/Private/s.mjs --out=/private/tmp/t/${claude(`${home}/pool/3/chiri`)}/out`)}`,
      sibling: `see ${hide(m, 'PATH', '~/work/chiri.clientname/notes.md')} and ${hide(m, 'PATH', '~/work/chiri.bak')} and ${hide(m, 'PATH', '~/work/chirié')}` },
  ].map(row => JSON.stringify(row)).join('\r\n') + '\r\n';
  const other = m => `the organization ${hide(m, 'ID', org)} again, C:${hide(m, 'PRIVATE', '\\tabular')}\\plan.docx, ls ${hide(m, 'PATH', 'My\\ Drive')}/`;
  sources('~/lane');
  // With nothing collected, as in a fresh clone, the scan needs no home folder.
  const homeless = spawnSync(process.execPath, [join(scripts, 'secret-scan.mjs')], { cwd: repo, encoding: 'utf8', env: { ...env(), HOME: join(home, 'missing') } });
  expect([homeless.status, homeless.stdout + homeless.stderr]).toEqual([0, 'Secret scan: 0 hit(s).\n']);
  put(join(home, 'lane/s.jsonl'), session(false));
  put(join(home, 'lane/other.txt'), other(false));
  const values = [account, org, listed, 'My Drive', '/other/', 'Private', 'Northwind', 'Acme', 'secret-plan'];
  const hits = [
    ...[4, 4, 4, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11].map(n => `ai-sessions/lane/s.jsonl:${n}: home path`),
    ...[7, 7, 9].map(n => `ai-sessions/lane/s.jsonl:${n}: account identifier`),
    ...[10, 10, 10].map(n => `ai-sessions/lane/s.jsonl:${n}: private name`),
    ...['account identifier', 'private name', 'home path'].map(kind => `ai-sessions/lane/other.txt:1: ${kind}`),
  ].sort();
  for (const result of [run('collect-ai-sessions'), run('secret-scan')]) {
    expect(result.code).toBe(1);
    expect(values.filter(v => result.output.includes(v))).toEqual([]);
    expect(result.output.split('\n').filter(l => l.startsWith('ai-sessions/')).sort()).toEqual(hits);
  }
  const masking = run('secret-scan', '--mask', 'ai-sessions');
  expect(masking.code).toBe(0);
  expect(masking.output).toContain(`Secret scan: ${hits.length} hit(s) masked.`);
  expect(readFileSync(at('lane/s.jsonl')).equals(Buffer.from(session(true)))).toBe(true);
  expect(readFileSync(at('lane/other.txt'), 'utf8') === other(true)).toBe(true);
  for (const line of session(true).trimEnd().split('\r\n')) expect(() => JSON.parse(line)).not.toThrow();
  expect(readFileSync(at('CHECKSUMS.txt'), 'utf8')).toBe(`${sha(other(true))}  lane/other.txt\n${sha(session(true))}  lane/s.jsonl\n`);
  const audit = readFileSync(at('MASKED.md'), 'utf8');
  expect(audit.trimEnd().split('\n').sort()).toEqual([
    'ai-sessions/lane/other.txt: account identifier (1)', 'ai-sessions/lane/other.txt: home path (1)', 'ai-sessions/lane/other.txt: private name (1)',
    'ai-sessions/lane/s.jsonl: account identifier (3)', 'ai-sessions/lane/s.jsonl: home path (28)', 'ai-sessions/lane/s.jsonl: private name (3)',
  ]);
  expect(values.filter(v => audit.includes(v))).toEqual([]);
  expect(run('secret-scan')).toEqual({ code: 0, output: 'Secret scan: 0 hit(s).\n' });
  expect(readFileSync(join(home, 'lane/s.jsonl'), 'utf8') === session(false)).toBe(true);
  git('add', '-f', 'ai-sessions.private');
  expect(run('secret-scan')).toEqual({ code: 1, output: 'ai-sessions.private must never be committed\n' });
});

test('the guide lists the owner\'s typed and queued messages, not tool results or notices, and every session in order', () => {
  const t = minutes => new Date(Date.UTC(2026, 10, 30, 3, 20) + minutes * 6e4).toISOString().replace('.000', '');
  // The 81st character falls inside "reasons", so the excerpt stops before that word.
  const typed = 'Keep the plan small | use <b>bold</b> only where it helps\nand write every reasons down before any merge.';
  const lead = [
    { type: 'queue-operation', operation: 'enqueue', timestamp: t(0), content: 'queued words' },
    { type: 'user', origin: { kind: 'human' }, promptSource: 'typed', timestamp: t(1), message: { role: 'user', content: typed } },
    { type: 'user', toolUseResult: { stdout: 'x' }, timestamp: t(2), message: { role: 'user', content: [{ type: 'tool_result', content: 'tool output words' }] } },
    { type: 'user', origin: { kind: 'task-notification' }, promptSource: 'system', timestamp: t(3), message: { role: 'user', content: '<task-notification>notice words</task-notification>' } },
    { type: 'user', isMeta: true, origin: { kind: 'human' }, timestamp: t(4), message: { role: 'user', content: 'meta words' } },
    { type: 'user', isCompactSummary: true, origin: { kind: 'human' }, timestamp: t(5), message: { role: 'user', content: 'summary words' } },
    { type: 'attachment', timestamp: t(40), attachment: { type: 'queued_command', origin: { kind: 'human' }, prompt: 'Also check the pipes.' } },
    { type: 'attachment', timestamp: t(41), attachment: { type: 'queued_command', origin: { kind: 'task-notification' }, prompt: '<task-notification>queued notice</task-notification>' } },
    { type: 'attachment', timestamp: t(42), attachment: { type: 'hook_success', content: 'hook words' } },
    { type: 'assistant', timestamp: t(100), message: { role: 'assistant', content: [{ type: 'text', text: 'assistant words' }] } },
  ];
  const worker = claude(`${home}/pool/1/chiri`), team = pi(`${home}/pool/2/chiri`), piLead = `${team}/2026-11-30T05-20-00-000Z_x.jsonl`;
  const jsonl = rows => rows.map(row => JSON.stringify(row)).join('\n') + '\n';
  put(at('lead/L.jsonl'), jsonl(lead));
  put(at(worker, 'w1.jsonl'), jsonl([
    { type: 'user', origin: { kind: 'human' }, timestamp: t(160), message: { role: 'user', content: 'Read the brief.' } },
    { type: 'user', toolUseResult: {}, timestamp: t(161), message: { role: 'user', content: [{ type: 'tool_result', content: 'status: .fm/state/chiri-eng-4.status' }] } },
  ]));
  put(at(worker, 'w1/subagents/agent-a.jsonl'), '{}\n');
  put(at(worker, 'w1/tool-results/hook-1-stdout.txt'), 'hook\n');
  put(at(piLead), jsonl([{ type: 'session', timestamp: t(220), cwd: 'x' }, { type: 'message', message: { role: 'user', content: [{ type: 'text', text: 'inbox: .fm/state/chiri-qa-3e.inbox' }] } }]));
  put(at(team, '2026-11-30T05-20-00-000Z_x/abc/run-0/session.jsonl'), '{}\n');
  put(at(team, 'subagent-artifacts/abc_scout_output.md'), 'scout\n');
  for (const minutes of [30, 170, 230, 240]) commit(t(minutes));
  const [h1, h2, h3, h4] = git('log', '--reverse', '--format=%h').trim().split('\n');
  put(at('lead/stray.txt'), 'see ~/other/notes');
  expect(run('guide-ai-sessions').code).toBe(1);
  expect(existsSync(at('GUIDE.md'))).toBe(false);
  rmSync(at('lead/stray.txt'));
  expect(run('guide-ai-sessions').code).toBe(0);
  const guide = readFileSync(at('GUIDE.md'), 'utf8');
  for (const line of [
    'Times are local: the lead session began at 2026-11-29 22:20, which is 2026-11-30 03:20 UTC.',
    'The lead session is `lead/L.jsonl`: 0.0 MB, 10 lines, 2026-11-29 22:20 to 2026-11-30 00:00.',
    '| 3 | A session, one per top-level file: Claude Code folders start with `-`, Pi folders with `--` |',
    '| 1 | A Claude Code helper agent (scout, reviewer or council advisor) and its settings |',
    '| 1 | Output of a session-start hook |', '| 1 | A Pi subagent run |', "| 1 | A Pi subagent's input, output, transcript or settings |",
    '| 2 | 2026-11-29 22:21 | Keep the plan small \\| use &lt;b>bold&lt;/b> only where it helps and write every… |',
    '| 7 | 2026-11-29 23:00 | Also check the pipes. |',
    `| 2026-11-29 22:20 | lead | \`lead/L.jsonl\` | 1 (\`${h1}\`) |`,
    `| 2026-11-30 01:00 | chiri-eng-4 | \`${worker}/w1.jsonl\` | 1 (\`${h2}\`) |`,
    `| 2026-11-30 02:00 | chiri-qa-3e | \`${piLead}\` | 2 (\`${h3}\` … \`${h4}\`) |`,
  ]) expect(guide.split('\n').filter(l => l.includes(line)), line).toHaveLength(1);
  for (const word of ['queued words', 'tool output', 'notice words', 'meta words', 'summary words', 'queued notice', 'hook words', 'assistant words', 'Read the brief']) {
    expect(guide.includes(word), word).toBe(false);
  }
});

test('the guide lists each commit under the session that ran `git commit` with its subject, and by time only when none did', () => {
  const t = minutes => new Date(Date.UTC(2026, 10, 30, 3, 20) + minutes * 6e4).toISOString().replace('.000', '');
  const jsonl = rows => rows.map(row => JSON.stringify(row)).join('\n') + '\n';
  const bash = (minutes, command) => ({ type: 'assistant', timestamp: t(minutes), message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command } }] } });
  const heredoc = "git -C /x/a commit -F - <<'EOF'\nDrop the old rule\n\nWhy it went.\nEOF";
  // A and B run in parallel, B started later: by time alone, every commit A made after B started would be B's.
  put(at('-w-a/a.jsonl'), jsonl([
    { type: 'user', origin: { kind: 'human' }, timestamp: t(0), message: { role: 'user', content: 'Start.' } },
    bash(20, 'git -C /x/a commit -m "Keep the plan"'),
    // A commit on the second line of one command is run all the same.
    bash(25, 'git -C /x/a add -A\ngit -C /x/a commit -m "Stage it all"'),
    bash(40, heredoc),
  ]));
  put(at('-w-b/b.jsonl'), jsonl([
    { type: 'user', origin: { kind: 'task-notification' }, timestamp: t(10), message: { role: 'user', content: 'Begin.' } },
    // A subject that A's only starts, and words or a tool's output that quote A's commands, credit nothing to B.
    bash(30, "git commit -m 'Keep the plan small'"),
    { type: 'assistant', timestamp: t(32), message: { role: 'assistant', content: [{ type: 'text', text: 'A ran git -C /x/a commit -m "Keep the plan".' }] } },
    { type: 'user', toolUseResult: {}, timestamp: t(42), message: { role: 'user', content: [{ type: 'tool_result', content: heredoc }] } },
  ]));
  put(at('--p--/c.jsonl'), jsonl([
    { type: 'session', timestamp: t(50) },
    { type: 'message', timestamp: t(55), message: { role: 'assistant', content: [{ type: 'toolCall', name: 'bash', arguments: { command: 'git commit -m "Pi made this"' } }] } },
  ]));
  const subjects = ['Keep the plan', 'Stage it all', 'Keep the plan small', 'Drop the old rule', 'Pi made this', 'Made elsewhere'];
  for (const [i, minutes] of [21, 26, 31, 43, 56, 57].entries()) commit(t(minutes), subjects[i]);
  const [h1, , h3, h4, h5, h6] = git('log', '--reverse', '--format=%h').trim().split('\n');
  expect(run('guide-ai-sessions').code).toBe(0);
  const guide = readFileSync(at('GUIDE.md'), 'utf8');
  for (const cell of [`\`-w-a/a.jsonl\` | 3 (\`${h1}\` … \`${h4}\`) |`, `\`-w-b/b.jsonl\` | 1 (\`${h3}\`) |`, `\`--p--/c.jsonl\` | 2 (\`${h5}\` … \`${h6}\`) |`,
    `No session's command holds the subject of \`${h6}\`, such as a merge git wrote; each is listed under the last session started before its author date.`]) {
    expect(guide.split('\n').filter(l => l.includes(cell)), cell).toHaveLength(1);
  }
});

test('packs the masked, guided folder into one file that matches the manifest; git tracks only the notes', () => {
  sources('~/lane');
  put(join(home, 'lane/a.jsonl'), JSON.stringify({ type: 'session', timestamp: '2026-11-30T03:20:00.000Z', note: 'ask Nightjar' }) + '\n');
  put(join(home, 'lane/nested/b.txt'), Buffer.from([0xff, 0x00, 0x0a]));
  expect(run('collect-ai-sessions').code).toBe(0);
  commit('2026-11-30T04:00:00Z');
  expect(run('pack-ai-sessions')).toEqual({ code: 1, output: 'Run npm run guide-sessions before packing\n' });
  expect(run('guide-ai-sessions').code).toBe(0);
  const pack = join(repo, 'ai-sessions.tar.gz'), copy = join(home, 'out'), elsewhere = join(home, 'elsewhere.bin');
  put(elsewhere, 'not the pack');
  symlinkSync(elsewhere, pack);
  // On macOS a file attribute would travel as a hidden ._ entry that macOS tar neither lists nor extracts as a file.
  if (process.platform === 'darwin') execFileSync('xattr', ['-w', 'com.example.madeup', 'made-up', at('SOURCES.md')]);
  expect(run('pack-ai-sessions').code).toBe(0);
  expect([readFileSync(elsewhere, 'utf8'), lstatSync(pack).isFile()]).toEqual(['not the pack', true]);
  expect(gunzipSync(readFileSync(pack)).includes('/._')).toBe(false);
  expect(readFileSync(at('ai-sessions.tar.gz.sha256'), 'utf8')).toBe(`${sha(readFileSync(pack))}  ai-sessions.tar.gz\n`);
  mkdirSync(copy);
  execFileSync('tar', ['-xzf', pack, '-C', copy]);
  expect(tree(join(copy, 'ai-sessions'))).toEqual(['CHECKSUMS.txt', 'GUIDE.md', 'SOURCES.md', 'lane/a.jsonl', 'lane/nested/b.txt']);
  for (const path of tree(at()).filter(p => p !== 'ai-sessions.tar.gz.sha256')) {
    expect(readFileSync(join(copy, 'ai-sessions', path)).equals(readFileSync(at(path))), path).toBe(true);
  }
  for (const line of readFileSync(join(copy, 'ai-sessions/CHECKSUMS.txt'), 'utf8').trimEnd().split('\n')) {
    expect(sha(readFileSync(join(copy, 'ai-sessions', line.slice(66))))).toBe(line.slice(0, 64));
  }
  copyFileSync(resolve(import.meta.dirname, '../../.gitignore'), join(repo, '.gitignore'));
  put(join(repo, 'ai-sessions.private'), 'a private name');
  expect(git('status', '--porcelain', '--untracked-files=all').split('\n').filter(Boolean).sort()).toEqual([
    '?? .gitignore', '?? ai-sessions/CHECKSUMS.txt', '?? ai-sessions/GUIDE.md', '?? ai-sessions/SOURCES.md', '?? ai-sessions/ai-sessions.tar.gz.sha256',
  ]);
  // A name added to the private list after packing: masking removes the stale guide, pack and record until rebuilt.
  put(join(repo, 'ai-sessions.private'), 'Nightjar');
  expect(run('secret-scan', '--mask', 'ai-sessions').code).toBe(0);
  expect([existsSync(at('GUIDE.md')), existsSync(pack), existsSync(at('ai-sessions.tar.gz.sha256'))]).toEqual([false, false, false]);
  expect(run('pack-ai-sessions')).toEqual({ code: 1, output: 'Run npm run guide-sessions before packing\n' });
  expect(run('guide-ai-sessions').code).toBe(0);
  put(at('lane/extra.txt'), 'not collected');
  expect(run('pack-ai-sessions')).toEqual({ code: 1, output: 'Secret scan: 0 hit(s).\nNot in CHECKSUMS.txt: lane/extra.txt\n' });
  rmSync(at('lane/extra.txt'));
  put(at('lane/nested/b.txt'), 'changed after the manifest');
  expect(run('pack-ai-sessions')).toEqual({ code: 1, output: 'Secret scan: 0 hit(s).\nNot as recorded in CHECKSUMS.txt: lane/nested/b.txt\n' });
  expect([existsSync(pack), existsSync(at('ai-sessions.tar.gz.sha256'))]).toEqual([false, false]);
  put(at('lane/c.txt'), 'see ~/other/notes');
  const refused = run('pack-ai-sessions');
  expect(refused.code).toBe(1);
  expect(refused.output).toContain('Mask the archive before packing; nothing was packed');
  expect(refused.output).not.toContain('other/notes');
});
