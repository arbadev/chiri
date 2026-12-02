# Raw AI sessions

The raw session files are published as one file, `ai-sessions.tar.gz`, attached to this repository's GitHub release. The lead session alone is over 40 MB and the whole set over 500 MB, too much to clone. Extracted, it is this folder with one subfolder per source directory in [SOURCES.md](SOURCES.md), with the same name and file layout; individually listed files sit under their parent folder's name without their siblings. These are the files the tools saved, not a reconstructed log, and masking is the only change to their contents.

This folder in the repository keeps what a reader needs to trust and navigate them:

- `GUIDE.md`: where to start, the owner's own messages by line, and every session in order with its task and the commits its own `git commit` commands made, matched by subject; the guide names any it credits by time instead, such as merges.
- `CHECKSUMS.txt`: the SHA-256 of every archived file, after masking.
- `MASKED.md`: each masked file with the kinds and numbers of matches masked, never the text.
- `ai-sessions.tar.gz.sha256`: the release file's own SHA-256.
- [SOURCES.md](SOURCES.md): what was collected, and this project's own folders.

## Verify

With `ai-sessions.tar.gz` downloaded to the repository root:

```sh
shasum -a 256 -c ai-sessions/ai-sessions.tar.gz.sha256
tar -xzf ai-sessions.tar.gz
git diff --exit-code -- ai-sessions/CHECKSUMS.txt
(cd ai-sessions && shasum -a 256 -c CHECKSUMS.txt)
```

On Linux, use `sha256sum -c` in place of `shasum -a 256 -c`. Extracting writes the pack's copies of these notes over them; `git diff` shows that its `CHECKSUMS.txt` is the committed one, and git ignores the session files. Do not judge the archive by running `npm run secret-scan` on another machine: its path rules use that machine's home folder, so it would report this project's `~/` paths.

## What masking replaced

- `[MASKED-SECRET]`: credentials and private keys, real or look-alike. Every reported match is masked and listed, including key-shaped chance matches in opaque model data and made-up values in the scanner's own test output. A private key block without a footer is masked through the end of its JSON string, or in plain text through the last body line before unrelated text or the end of the file. On a line read as JSON, a private key after a malformed string (a raw control character or an invalid escape) can keep its body; the tools that wrote these sessions write no such string.
- `[MASKED-PATH]`: a path in the home folder outside this project's folders listed in SOURCES.md, whether written in full, with `~` or `$HOME`, or as the folder name a tool derives from it (`-Users-…`); also any top-level home folder whose name contains a space, by name.
- `[MASKED-ID]`: the account and organization UUIDs that Claude Code records in every session, wherever they appear.
- `[MASKED-PRIVATE]`: each line of the project lead's private list, which holds the account's email and the names of its connected services, as Claude Code sessions record them, and other names that must not be published.

## Project lead: at the end, in this order

After every session has ended, from the repository root:

```sh
npm run collect-sessions
npm run secret-scan
node scripts/secret-scan.mjs --mask ai-sessions
npm run guide-sessions
npm run pack-sessions
shasum -a 256 -c ai-sessions/ai-sessions.tar.gz.sha256
```

1. **Collect** expands `~` and `*`, copies files including nested transcripts, compares the SHA-256 of each copy with its source, writes `CHECKSUMS.txt`, then runs the scan, which fails until step 3. It never deletes sources or overwrites a differing copy. A missing source, unreadable or protected file, unsupported link, or differing copy is an error, not a successful collection.
2. **Scan** reports file, line and kind, never the matched text, and fails until the archive is masked. Path and identifier hits run to thousands of lines; `npm run secret-scan | grep -v -e 'home path' -e 'account identifier' -e 'private name'` shows the rest. Review the hits locally and never quote a credential in an issue.
3. **Mask.** First write to `ai-sessions.private` at the repository root, one per line, the account's email, each connected service's full label as the sessions record it (its bare name can be an ordinary word), and the names of other projects, people, accounts and services that must not be published. Matching is exact and case-sensitive, so list each spelling. A path ends at whitespace, a double quote, a backtick or a backslash, and a space continues it only when escaped or when a `/` follows, so also list any file or folder name that holds a space at the end of a path. Git ignores that file and the scan fails if it is ever committed. Masking lists each affected file in `MASKED.md`, updates `CHECKSUMS.txt` and removes any guide and pack built earlier; sources are untouched. Do not recollect over masked copies; to start over, delete the collected folders, `CHECKSUMS.txt` and `MASKED.md`. Start over the same way if masking was interrupted, since a second run finds identifiers only in fields it has not masked yet. The scan knows the email and the labels only as the list spells them, so then count each in the masked folder, ignoring case and also with `%40` for `@`, printing numbers only: every count must be zero.
4. **Guide** builds `GUIDE.md` from the masked files and refuses while the scan finds anything. Read it; if an excerpt shows something private, add it to the private list and repeat from step 3. If it refuses right after masking, mask once more: a listed name inside a project path can leave the rest of that path for a second pass.
5. **Pack** refuses unless the scan is clean, the guide exists and every file matches `CHECKSUMS.txt`. It writes `ai-sessions.tar.gz`, extracts it into a temporary folder, checks every file there against `CHECKSUMS.txt` or the list of these notes, and records its SHA-256.
6. **Verify** the pack against that record. Then commit these notes, not the collected files, which git ignores, and attach `ai-sessions.tar.gz` to the release.

For findings outside the archive, fix the tracked file separately. No session is created or rewritten after the fact.
