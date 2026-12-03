import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

const scripts = resolve(import.meta.dirname, '../../scripts');
let root, repo;
function put(path, data) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, data); }
function run(script, ...args) {
  // A script that hangs fails its test: a synchronous spawn would otherwise hold the gate.
  const r = spawnSync(process.execPath, [join(scripts, script + '.mjs'), ...args], {
    cwd: repo, encoding: 'utf8', env: { HOME: root, PATH: '/usr/bin:/bin' }, timeout: 60_000,
  });
  if (r.error) throw r.error;
  return { code: r.status, output: r.stdout + r.stderr };
}
const scan = (...args) => run('secret-scan', ...args);
const collect = () => run('collect-ai-sessions');
const keyName = 'OPENROUTER_' + 'API_KEY';
const value = 'non' + '-placeholder-' + 'material';
const mask = '[MASKED-SECRET]';
const sk = 's' + 'k-';
const session = () => join(repo, 'ai-sessions');
const sources = (...paths) => put(join(session(), 'SOURCES.md'), ['```text', ...paths, '```', ''].join('\n'));

beforeEach(() => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'qa3-'));
  repo = join(root, 'repo');
  mkdirSync(session(), { recursive: true });
  execFileSync('git', ['init', '-q', repo]);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test('a clean tree passes; placeholders and untracked files outside the archive do not trigger it', () => {
  put(join(repo, '.env.example'), [keyName + '=', keyName + '=your-api-key', keyName + '=\'\'', keyName + '=\"\"', keyName + '=' + mask].join('\n'));
  execFileSync('git', ['-C', repo, 'add', '.env.example']);
  put(join(repo, 'scratch'), sk + 'a'.repeat(48));
  expect(scan().code).toBe(0);
});

test('scan and mask leave prose, folder names, short tokens and format strings untouched', () => {
  const text = Buffer.from([
    'see the task-management-and-dispatch notes',
    'task-workspaces-home-eda0d5b12d9c0eac1fa1b873c5aae0c95171be6a',
    'printf ANTHROPIC_API_KEY=%s', 'prints ANTHROPIC_API_KEY: set/missing',
    'Authorization: Bearer token', 'Authorization: Bearer $TOKEN',
    'Authorization: Bearer ' + 'x'.repeat(20) + '/docs', keyName + '=' + 'x'.repeat(19),
    keyName + '=your-openrouter-api-key-here', sk + 'x'.repeat(31),
    ...['a', '0', '_', '-'].map(prefix => prefix + sk + 'x'.repeat(48)),
  ].join('\r\n'));
  const file = join(session(), 'notes.jsonl');
  put(file, text);
  expect(scan().code).toBe(0);
  expect(scan('--mask', 'ai-sessions').code).toBe(0);
  expect(readFileSync(file)).toEqual(text);
  expect(existsSync(join(session(), 'MASKED.md'))).toBe(false);
});

test('detects each credential class in tracked and untracked session files; never echoes values', () => {
  const stem = 'aB1_'.repeat(12);
  const tracked = [sk + 'ant-api03-' + stem, sk + 'or-v1-' + stem, sk + stem];
  put(join(repo, 'tracked'), tracked.join('\r\n'));
  execFileSync('git', ['-C', repo, 'add', 'tracked']);
  const header = 'Authorization' + ': Bearer ';
  const pem = ['-----BEGIN ' + 'RSA PRIVATE KEY-----', stem, '-----END ' + 'RSA PRIVATE KEY-----'];
  put(join(session(), 'nested/raw'), [header + value, keyName + '=' + value, 'ANTHROPIC_' + 'API_KEY=\"' + value + '\"', ...pem].join('\n'));
  const r = scan();
  expect(r.code).toBe(1);
  for (const [i, name] of ['Anthropic key', 'OpenRouter key', 'sk token'].entries()) expect(r.output).toContain(`tracked:${i + 1}: ${name}`);
  for (const [i, name] of ['Authorization bearer', 'API key assignment', 'API key assignment', 'private key block'].entries()) expect(r.output).toContain(`ai-sessions/nested/raw:${i + 1}: ${name}`);
  for (const token of [...tracked, stem, value]) expect(r.output).not.toContain(token);
});

test('session scan detects common cloud, chat and source-control credentials without printing them', () => {
  const values = ['ghp_' + 'a'.repeat(36), 'github_pat_' + 'b'.repeat(22), 'AKIA' + 'A'.repeat(16), 'xoxb-' + '2'.repeat(10), 'AIza' + 'c'.repeat(35)];
  put(join(session(), 'session.jsonl'), values.join('\n'));
  const r = scan();
  expect(r.code).toBe(1);
  expect(r.output).toContain('5 hit(s)');
  for (const value of values) expect(r.output).not.toContain(value);
  expect(scan('--mask', 'ai-sessions').code).toBe(0);
  expect(readFileSync(join(session(), 'session.jsonl'), 'utf8')).toBe(values.map(() => mask).join('\n'));
});

for (const [kind, token] of [
  ['Anthropic key', sk + 'ant-' + 'x'.repeat(48)], ['OpenRouter key', sk + 'or-v1-' + 'x'.repeat(48)],
  ['sk token', sk + 'x'.repeat(40)], ['GitHub token', 'ghp_' + 'x'.repeat(36)],
  ['GitHub fine-grained token', 'github_pat_' + 'x'.repeat(22)], ['AWS access key ID', 'AKIA' + 'X'.repeat(16)],
  ['Slack token', 'xoxb-' + 'x'.repeat(10)], ['Google API key', 'AIza' + 'x'.repeat(35)],
]) {
  test(`${kind}: scan and mask respect raw and serialized output boundaries`, () => {
    const jsonRows = ['', '\\n', '\\r\\n', '\\t', 'NAME=', '\\u001b[32m', '\\u002D', '\\r', '\\b', '\\f',
      '\\u001B[38;2;12;34;56m', '\\u001b[2K', '\\u001b[?25h', '\\u009b32m', '\u009b32m', '\\u0061',
      'https://example.invalid/?q=%26token%3D', '\\\\x1b[32m', '\\\\033[32m', '\\\\33[32m', '\\\\e[32m',
      '\\\\23332m', '\\\\302\\\\23332m',
    ].map(prefix => v => `{ "text" : "${prefix}${v}", "keep" : "☃\\u0061" }`);
    const nested = prefix => v => JSON.stringify({ text: JSON.stringify({ stdout: prefix + v }) });
    jsonRows.push(nested('\n'), nested('\\23332m'), nested('\\302\\23332m'));
    const fixtures = [
      ['output.jsonl', jsonRows],
      ['output.txt', [v => v, v => '\x1b[32m' + v + '\x1b[0m', v => "$'\\23332m" + v + "'"]],
      ['c1.raw', [v => '\x9b32m' + v], true, 'latin1'],
      ['nested-lookalike.jsonl', [nested('\\342\\230\\23332m')], kind !== 'sk token'],
      // Each non-ASCII lookalike ends in byte 0x9B in UTF-8, but none is a CSI.
      ['lookalikes.txt', ['a', '0', '_', '-', 'u002D', '[32m', '\\u00xz', '%3Z', 'C:\\notes\\logn', 'Û32m', '☛32m', '🚛32m',
        '\\303\\23332m', '\\\\342\\\\230\\\\23332m', '\\360\\237\\232\\23332m',
      ].map(prefix => v => prefix + v), kind !== 'sk token'],
    ];
    const hits = [];
    for (const [name, rows, shouldHit = true, encoding] of fixtures) {
      put(join(session(), name), Buffer.from(rows.map(row => row(token)).join('\r\n'), encoding));
      if (shouldHit) rows.forEach((_, i) => hits.push(`ai-sessions/${name}:${i + 1}: ${kind}`));
    }
    for (const masking of [false, true]) {
      const result = masking ? scan('--mask', 'ai-sessions') : scan();
      expect(result.code).toBe(masking ? 0 : 1);
      const lines = result.output.trimEnd().split('\n');
      const expected = [...hits, `Secret scan: ${hits.length} hit(s)${masking ? ' masked' : ''}.`];
      // Compare only safe diagnostics and counts; never print the actual output on failure.
      expect(expected.filter(line => !lines.includes(line))).toEqual([]);
      expect(lines.length).toBe(expected.length);
    }
    for (const [name, rows, shouldHit = true, encoding] of fixtures) {
      const bytes = readFileSync(join(session(), name));
      const expected = rows.map(row => row(shouldHit ? mask : token)).join('\r\n');
      expect(bytes.equals(Buffer.from(expected, encoding)), name).toBe(true);
      if (name.endsWith('.jsonl')) bytes.toString().split('\r\n').forEach((line, i) => {
        const before = JSON.parse(rows[i](token));
        expect(JSON.parse(line)).toEqual({ ...before, text: shouldHit ? before.text.replace(token, mask) : before.text });
      });
    }
  });
}

test('armored PGP private keys are reported and only the matching block is masked', () => {
  const label = 'PGP PRIVATE KEY BLOCK';
  const block = `-----BEGIN ${label}-----\r\nnot a private key\r\n-----END ${label}-----`;
  const file = join(session(), 'armor.asc');
  const lookalike = '-----BEGIN ' + 'EXAMPLE PRIVATE KEY BLOCK-----';
  const wrap = text => `before\r\n${text} after\r\n${lookalike}`;
  put(file, wrap(block));
  for (const masking of [false, true]) {
    const result = masking ? scan('--mask', 'ai-sessions') : scan();
    expect(result.code).toBe(masking ? 0 : 1);
    expect(result.output === `ai-sessions/armor.asc:2: private key block\nSecret scan: 1 hit(s)${masking ? ' masked' : ''}.\n`).toBe(true);
  }
  expect(readFileSync(file, 'utf8') === wrap(mask)).toBe(true);
  const row = body => JSON.stringify({ text: body, keep: '☃' });
  put(file, row(block));
  expect(scan('--mask', 'ai-sessions').code).toBe(0);
  expect(readFileSync(file, 'utf8') === row(mask)).toBe(true);
});

test('private armor stops at its JSON string, plain body boundary or EOF; subsequent hits and checksums are preserved', () => {
  const label = 'PGP PRIVATE KEY BLOCK';
  const begin = `-----BEGIN ${label}-----`, end = `-----END ${label}-----`;
  const nl = '\r\n', note = 'the scan looks for ', tail = ' at the "start" of a block.';
  const data = ['one', 'two', 'three'].map(s => Buffer.from('not a credential: ' + s).toString('base64'));
  const block = [begin, 'Version: example', '', ...data].join(nl);
  const row = text => JSON.stringify({ text, keep: '☃' });
  const around = text => [row('before'), text, row('after')].join(nl);
  const fields = first => JSON.stringify({ first, nested: { last: end } });
  const pretty = first => ['{', `  "first": ${JSON.stringify(first)}, "keep": 17, "last": ${JSON.stringify(end)}`, '}'].join(nl);
  const truncated = first => JSON.stringify({ items: { value: first }, keep: 17 }, null, 2);
  // In a JSON-like file, a key's base64 can start on the header's line and run on to the footer below.
  const glued = ['{', `  "key": "${begin}${data[0]}`, data[1], data[2], `${end}"`, '}'].join(nl);
  const fixtures = [
    ['mention.jsonl', around(row(note + begin + tail)), around(row(note + mask)), [2]],
    ['mention.txt', around(note + begin + tail), around(note + mask + tail), [2]],
    ['truncated.jsonl', around(row(block)), around(row(mask)), [2]],
    ['truncated.txt', [block, 'Not body!', 'after'].join(nl), [mask, 'Not body!', 'after'].join(nl), [1]],
    ['eof.txt', block, mask, [1]],
    ['complete.jsonl', row(block + nl + end + tail), row(mask + tail), [1]],
    ['complete.txt', block + nl + end + tail, mask + tail, [1]],
    ['twice.jsonl', [row(begin), row(begin)].join(nl), [row(mask), row(mask)].join(nl), [1, 2]],
    ['fields.jsonl', fields(begin), fields(mask), [1]],
    ['nested.jsonl', row(fields(begin)), row(fields(mask)), [1]],
    ['records.jsonl', [row(begin), row('keep'), row(end)].join(nl), [row(mask), row('keep'), row(end)].join(nl), [1]],
    ['siblings.jsonl', JSON.stringify([begin, begin]), JSON.stringify([mask, mask]), [1, 1]],
    ['pretty.json', pretty(begin + tail), pretty(mask), [2]],
    ['pretty-truncated.json', truncated(begin + tail), truncated(mask), [3]],
    ['glued.json', glued, ['{', `  "key": "${mask}"`, '}'].join(nl), [2]],
    ['mixed.txt', block + nl + pretty('untouched'), mask + nl + pretty('untouched'), [1]],
  ];
  const manifest = column => fixtures.map(f => `${createHash('sha256').update(f[column]).digest('hex')}  ${f[0]}\n`).join('');
  for (const [name, input] of fixtures) put(join(session(), name), input);
  put(join(session(), 'CHECKSUMS.txt'), manifest(1));
  const hits = fixtures.flatMap(([name, , , numbers]) => numbers.map(n => `ai-sessions/${name}:${n}: private key block`)).sort();
  for (const masking of [false, true]) {
    const result = masking ? scan('--mask', 'ai-sessions') : scan();
    expect(result.code).toBe(masking ? 0 : 1);
    const lines = result.output.trimEnd().split('\n');
    expect(lines.pop() === `Secret scan: ${hits.length} hit(s)${masking ? ' masked' : ''}.`).toBe(true);
    expect(lines.sort().join('\n') === hits.join('\n')).toBe(true);
  }
  expect(fixtures.filter(([name, , expected]) => !readFileSync(join(session(), name)).equals(Buffer.from(expected))).map(([name]) => name)).toEqual([]);
  expect(readFileSync(join(session(), 'CHECKSUMS.txt'), 'utf8') === manifest(2)).toBe(true);
  expect(readFileSync(join(session(), 'MASKED.md'), 'utf8').trimEnd().split('\n').sort()).toEqual(fixtures.map(([name, , , numbers]) => `ai-sessions/${name}: private key block (${numbers.length})`).sort());
  expect(scan().code).toBe(0);
});

test('an incomplete PEM block does not hide another token later in the record or prose line', () => {
  const begin = '-----BEGIN ' + 'RSA PRIVATE KEY-----', token = sk + 'x'.repeat(40);
  const json = (text, key) => `{ "note" : ${JSON.stringify(text)}, "keep" : "\\u2603", "next" : "${key}" }`;
  const plain = (text, key) => `☃ ${text} in a sentence: ${key}`;
  const file = join(session(), 'notes');
  put(file, json(begin + ' mentions a "quote" and a backslash \\', token) + '\r\n' + plain(begin, token));
  const hits = [1, 2].flatMap(n => ['private key block', 'sk token'].map(kind => `ai-sessions/notes:${n}: ${kind}`));
  for (const masking of [false, true]) {
    const result = masking ? scan('--mask', 'ai-sessions') : scan();
    expect(result.code).toBe(masking ? 0 : 1);
    expect(result.output === [...hits, `Secret scan: 4 hit(s)${masking ? ' masked' : ''}.`, ''].join('\n')).toBe(true);
  }
  expect(readFileSync(file, 'utf8') === json(mask, mask) + '\r\n' + plain(mask, mask)).toBe(true);
});

test('one record over 8 MiB holding a private-key header, whole or cut off inside its string, is reported and masked in time', () => {
  // Session-like prose, JSON-escaped: a quote or a line end every few characters, all in one string.
  const prose = 'He said "keep the seed packets dry" and left.\n'.repeat(270_000), begin = '-----BEGIN ' + 'RSA PRIVATE KEY-----';
  const row = text => JSON.stringify({ text, keep: '☃' });
  // A copy of a session still being written can stop before the string closes; the key then runs to the record's end.
  const cut = `{"text":${JSON.stringify(prose + begin + ' and more').slice(0, -1)}`;
  const file = join(session(), 'long.jsonl');
  for (const [record, masked] of [[row(prose + begin + ' and more'), row(prose + mask)], [cut, cut.slice(0, cut.indexOf(begin)) + mask]]) {
    put(file, record);
    expect(statSync(file).size).toBeGreaterThan(12 * 2 ** 20);
    for (const masking of [false, true]) {
      expect(masking ? scan('--mask', 'ai-sessions') : scan()).toEqual({
        code: masking ? 0 : 1, output: `ai-sessions/long.jsonl:1: private key block\nSecret scan: 1 hit(s)${masking ? ' masked' : ''}.\n`,
      });
    }
    expect(readFileSync(file, 'utf8') === masked).toBe(true);
  }
}, 20_000); // Four scans of 12.8 MiB take one to two seconds; a slow machine keeps room, and the runner's 60 s still stops a hang.

test('masking preserves every surrounding byte, stream boundaries, CRLF and missing final newline', () => {
  const pem = '-----BEGIN ' + 'PRIVATE KEY-----\r\nZm9v\r\n-----END ' + 'PRIVATE KEY-----';
  const token = sk + 'ant-' + 'x'.repeat(32);
  const suffix = Buffer.from([255, 0, 128]);
  const prefix = Buffer.alloc(65534, 46);
  const bytes = (k, p) => Buffer.concat([prefix, Buffer.from(k + '\r\n' + p + ' end\r\n☃'), suffix]);
  const file = join(session(), 'raw');
  put(file, bytes(token, pem));
  put(join(repo, 'outside'), token);
  expect(scan('--mask', '..').code).toBe(1);
  expect(scan('--mask', 'ai-sessions').code).toBe(0);
  expect(readFileSync(file)).toEqual(bytes(mask, mask));
  expect(readFileSync(join(repo, 'outside'), 'utf8')).toBe(token);
  const audit = readFileSync(join(session(), 'MASKED.md'), 'utf8');
  expect(audit).toContain('ai-sessions/raw: Anthropic key');
  expect(audit).toContain('ai-sessions/raw: private key block');
  expect(scan().code).toBe(0);
  expect(scan('--mask', 'ai-sessions').code).toBe(0);
  expect(readFileSync(join(session(), 'MASKED.md'), 'utf8')).toBe(audit);
});

test('collection expands both sources, preserves hidden and nested bytes, verifies checksums and repeats without writes', () => {
  const lead = '.claude/projects/-Users-and3-And3-working-chiri';
  sources('~/' + lead, '~/agents/team-*');
  const rows = [[lead, 'lead.jsonl'], ['agents/team-2', 'subs/tool/child.jsonl'], ['agents/team-17', '.hidden']];
  put(join(root, lead, 'memory/skip.md'), 'not a session');
  const bytes = Buffer.from([0xff, 0x00, 0x01, 0x0a, 0x0d, 0x80]);
  for (const [dir, name] of rows) put(join(root, dir, name), bytes);
  const r = collect();
  expect(r.code).toBe(0);
  expect(r.output).toContain('Excluded by SOURCES.md');
  expect(r.output).toContain('Secret scan: 0 hit(s)');
  expect(existsSync(join(session(), '-Users-and3-And3-working-chiri/memory'))).toBe(false);
  const sums = join(session(), 'CHECKSUMS.txt');
  const expected = rows.map(([dir, name]) => join(dir.split('/').at(-1), name)).sort();
  const hash = createHash('sha256').update(bytes).digest('hex');
  expect(readFileSync(sums, 'utf8')).toBe(expected.map(path => `${hash}  ${path}\n`).join(''));
  const times = () => [sums, ...expected.map(p => join(session(), p))].map(p => statSync(p).mtimeMs);
  const before = times();
  expect(collect().code).toBe(0);
  expect(times()).toEqual(before);
  for (const path of expected) expect(readFileSync(join(session(), path))).toEqual(bytes);
  rmSync(join(root, 'agents/team-17/.hidden'));
  expect(collect().code).toBe(1);
  expect(readFileSync(join(session(), 'team-17/.hidden'))).toEqual(bytes);
  expect(times()).toEqual(before);
});

test('worker Claude projects exclude top-level memory but keep nested transcripts', () => {
  const name = '-Users-and3--treehouse-chiri-8e776d-8-chiri', worker = `.claude/projects/${name}`;
  sources('~/.claude/projects/-Users-and3--treehouse-chiri-8e776d-*-chiri');
  put(join(root, worker, 'memory/notes.md'), 'project memory');
  put(join(root, worker, 'subagents/session.jsonl'), 'transcript');
  expect(collect().code).toBe(0);
  expect(existsSync(join(session(), name, 'memory'))).toBe(false);
  expect(readFileSync(join(session(), name, 'subagents/session.jsonl'), 'utf8')).toBe('transcript');
});

test('file sources select only named and matching files, checksum once, and repeat without writes', () => {
  sources('~/shared/one', '~/shared/two', '~/shared/t*');
  const names = ['one', 'three', 'two'];
  for (const name of [...names, 'other']) put(join(root, 'shared', name), name);
  symlinkSync(join(root, 'absent'), join(root, 'shared/unrelated-link'));
  expect(collect().code).toBe(0);
  expect(existsSync(join(session(), 'shared/other'))).toBe(false);
  const sums = join(session(), 'CHECKSUMS.txt');
  const expected = names.map(name => `${createHash('sha256').update(name).digest('hex')}  shared/${name}\n`).join('');
  expect(readFileSync(sums, 'utf8')).toBe(expected);
  const copies = names.map(name => join(session(), 'shared', name));
  expect(copies.map(path => readFileSync(path, 'utf8'))).toEqual(names);
  const times = () => [sums, ...copies].map(path => statSync(path).mtimeMs);
  const before = times();
  expect(collect().code).toBe(0);
  expect(times()).toEqual(before);
  put(join(root, 'shared/one'), 'changed');
  expect(collect().code).toBe(1);
  expect(readFileSync(copies[0], 'utf8')).toBe('one');
});

test('a named Claude session brings only its own saved tool results and subagents', () => {
  const shared = '.claude/projects/-shared';
  sources(`~/${shared}/ours.jsonl`);
  for (const path of ['ours.jsonl', 'ours/subagents/agent.jsonl', 'ours/tool-results/result.txt', 'theirs.jsonl', 'theirs/tool-results/unrelated.txt']) {
    put(join(root, shared, path), path);
  }
  expect(collect().code).toBe(0);
  const paths = readFileSync(join(session(), 'CHECKSUMS.txt'), 'utf8').trimEnd().split('\n').map(line => line.slice(66));
  expect(paths).toEqual(['-shared/ours.jsonl', '-shared/ours/subagents/agent.jsonl', '-shared/ours/tool-results/result.txt']);
  expect(existsSync(join(session(), '-shared/theirs.jsonl'))).toBe(false);
  expect(existsSync(join(session(), '-shared/theirs'))).toBe(false);
});

test('collection names every file over 50 MiB and refuses a file over 100 MiB before copying', () => {
  sources('~/lane');
  put(join(root, 'lane/alpha.jsonl'), 'small');
  for (const [name, bytes] of [['at-warning', 50 * 1024 ** 2], ['warn', 50 * 1024 ** 2 + 1], ['at-max', 100 * 1024 ** 2], ['too-large', 100 * 1024 ** 2 + 1]]) {
    const file = join(root, 'lane', `${name}.jsonl`);
    put(file, '');
    truncateSync(file, bytes);
  }
  const r = collect();
  expect(r.code).toBe(1);
  expect(r.output.split('\n').filter(line => line.startsWith('Over 50 MiB:')).sort()).toEqual([
    'Over 50 MiB: ai-sessions/lane/at-max.jsonl (104857600 bytes)',
    'Over 50 MiB: ai-sessions/lane/too-large.jsonl (104857601 bytes)',
    'Over 50 MiB: ai-sessions/lane/warn.jsonl (52428801 bytes)',
  ]);
  expect(r.output).toContain('100 MiB limit; no files were copied');
  expect(existsSync(join(session(), 'lane'))).toBe(false);
  expect(existsSync(join(session(), 'CHECKSUMS.txt'))).toBe(false);
});

test('directory sources with brackets still select their literal folder', () => {
  sources('~/team[1]');
  put(join(root, 'team[1]/raw'), 'wanted');
  put(join(root, 'team1/raw'), 'unrelated');
  expect(collect().code).toBe(0);
  expect(readFileSync(join(session(), 'team[1]/raw'), 'utf8')).toBe('wanted');
  expect(existsSync(join(session(), 'team1'))).toBe(false);
});

test('file sources reject links, linked ancestors, credentials and the archive itself', () => {
  put(join(root, 'shared/file'), 'safe');
  symlinkSync(join(root, 'shared/file'), join(root, 'link'));
  symlinkSync(join(root, 'shared'), join(root, 'alias'));
  const protectedName = sk + 'x'.repeat(48);
  put(join(root, 'shared', protectedName), 'safe');
  for (const path of ['~/link', '~/alias/file', '~/shared/' + protectedName, '~/' + protectedName + '*', 'ai-sessions/SOURCES.md']) {
    sources(path);
    const result = collect();
    expect(result.code).toBe(1);
    expect(result.output).not.toContain(protectedName);
    expect(existsSync(join(session(), 'CHECKSUMS.txt'))).toBe(false);
  }
});

test('a folder reached through a linked ancestor is not collected', () => {
  put(join(root, 'shared/nested/file'), 'safe');
  symlinkSync(join(root, 'shared'), join(root, 'alias'));
  sources('~/alias/nested');
  expect(collect().code).toBe(1);
  expect(existsSync(join(session(), 'nested'))).toBe(false);
});

test('a Unicode filename containing a color control before a credential is refused without disclosure', () => {
  put(join(session(), '×\u009b32m' + sk + 'x'.repeat(40)), 'harmless');
  for (const args of [[], ['--mask', 'ai-sessions']]) {
    const result = scan(...args);
    expect(result.code).toBe(1);
    expect(result.output === 'Credential-shaped filename; refusing to print or copy it\n').toBe(true);
  }
  expect(existsSync(join(session(), 'MASKED.md'))).toBe(false);
});

test('a missing child of a credential-shaped folder does not disclose the parent name', () => {
  const name = keyName + '=' + value;
  mkdirSync(join(root, name));
  sources('~/' + name + '/missing');
  const result = collect();
  expect(result.code).toBe(1);
  expect(result.output).not.toContain(value);
});

test('a file source cannot turn the masking audit into a directory', () => {
  put(join(root, 'MASKED.md/log'), 'safe');
  sources('~/MASKED.md/log');
  expect(collect().code).toBe(1);
  expect(existsSync(join(session(), 'MASKED.md'))).toBe(false);
});

test('a copied secret fails collection; masking changes only its value and matching checksum', () => {
  sources('~/lane');
  const message = v => JSON.stringify({ text: JSON.stringify({ [keyName]: v }) + '\n' + 'Authorization' + ': Bearer ' + v });
  const original = message(value);
  const src = join(root, 'lane/log.jsonl'), dest = join(session(), 'lane/log.jsonl');
  put(src, original);
  const r = collect();
  expect(r.code).toBe(1);
  expect(r.output).not.toContain(value);
  expect(readFileSync(dest, 'utf8')).toBe(original);
  expect(scan('--mask', 'ai-sessions').code).toBe(0);
  expect(readFileSync(dest, 'utf8')).toBe(message(mask));
  expect(readFileSync(src, 'utf8')).toBe(original);
  const hash = createHash('sha256').update(message(mask)).digest('hex');
  expect(readFileSync(join(session(), 'CHECKSUMS.txt'), 'utf8')).toBe(`${hash}  lane/log.jsonl\n`);
  expect(scan().code).toBe(0);
  expect(collect().code).toBe(1);
  expect(readFileSync(dest, 'utf8')).toBe(message(mask));
});

test('a missing glob, forbidden env file or linked directory fails closed', () => {
  sources('~/missing-*');
  expect(collect().code).toBe(1);
  sources('~/lane');
  put(join(root, 'lane/sub/raw'), 'safe');
  mkdirSync(join(session(), 'lane'));
  const outside = join(root, 'outside');
  mkdirSync(outside);
  symlinkSync(outside, join(session(), 'lane/sub'));
  expect(collect().code).toBe(1);
  expect(existsSync(join(outside, 'raw'))).toBe(false);
  expect(scan('--mask', 'ai-sessions').code).toBe(1);
  rmSync(join(session(), 'lane/sub'));
  // A dangling link suffices: no forbidden env file is opened or populated.
  symlinkSync(join(root, 'absent'), join(root, 'lane/.env.local'));
  expect(collect().code).toBe(1);
});
