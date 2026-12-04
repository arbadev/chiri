# Raw AI sessions

The raw session files are committed in this folder, one subfolder per source directory in [SOURCES.md](SOURCES.md). Files keep the names and layout their tools gave them, including saved tool results and subagent transcripts. Individually named sessions sit under their parent folder's name without unrelated siblings. The only change to any file's bytes is masking.

- `GUIDE.md`: generated index of files, tools, timestamps, sizes, checksums, commits matched to recorded commands, and line numbers of the owner's messages. It is not a session log.
- `CHECKSUMS.txt`: SHA-256 of every collected file, after masking.
- `MASKED.md`: affected files with kinds and counts of matches masked, never matched text.
- [SOURCES.md](SOURCES.md): what was collected and which folders belong to this project.

## Verify

From the repository root after checkout:

```sh
(cd ai-sessions && shasum -a 256 -c CHECKSUMS.txt)
```

On Linux, use `sha256sum -c` in place of `shasum -a 256 -c`. The secret scan's privacy rules use the publishing machine's home folder and private list, so its path results on another machine may differ.

## What masking replaced

- `[MASKED-SECRET]`: credentials and private keys, real or look-alike. Every reported match is masked and listed, including key-shaped chance matches in opaque model data and made-up values in the scanner's own test output. A private key block without a footer is masked through the end of its JSON string, or in plain text through the last body line before unrelated text or the end of the file. On a line read as JSON, a private key after a malformed string (a raw control character or an invalid escape) can keep its body; the tools that wrote these sessions write no such string.
- `[MASKED-PATH]`: a path in the home folder outside this project's folders listed in SOURCES.md, whether written in full, with `~` or `$HOME`, or as the folder name a tool derives from it (`-Users-…`); also any top-level home folder whose name contains a space, by name.
- `[MASKED-ID]`: the account and organization UUIDs that Claude Code records in every session, wherever they appear.
- `[MASKED-PRIVATE]`: the owner's email, connected-service labels (also in the form tools record them, such as a tool-name prefix) and private names, including those of other projects, repositories, folders, the owner's organization and people outside the project. It also replaces whole passages a tool printed from outside this project: private folder listings, records from another project's session embedded in a saved search result, a list of connected services with their addresses, and process listings that named other applications. `MASKED.md` lists these as `private passage`. A short name that could also sit inside a longer word is masked only where it stands as a whole word; `MASKED.md` lists those as `private name` too.

## Commit identifiers the sessions quote

Sessions quote commit identifiers as they were when the session ran. On 4 December 2026 a security check found private names that the first masking had missed in the archived files. They were masked inside the commit that first archived the sessions, with the same message, author and dates, and the fifteen commits after it were rebuilt on top unchanged. That gave these sixteen commits new identifiers; every earlier commit kept its own. Where a session of 3 or 4 December names a commit in the left column, it is the commit in the right column today.

| In the sessions | Today | Commit |
|---|---|---|
| `e9e2bd6` | `8b5fccb` | Archive masked raw AI sessions with verifiable checksums |
| `9b59e4e` | `f25c98e` | Show the writers here in the header all the time |
| `4ade8f5` | `2bce39d` | Test the numbering of equal names and the full target of every mark |
| `4f9ed77` | `c0e318b` | Keep three older tests true now that writers are guests and streams hold locks |
| `8b9cd08` | `37f41d0` | Pin the stream rule's remaining branches and name the limits it leaves |
| `b7121b3` | `af80436` | Give the co-author commands by name with "/", and four tones to choose from |
| `de1cc17` | `954752f` | Name the way back after a refinement that changes nothing, the passage Ask AI edits, the gap between old and new words and one flag per spot |
| `305dc4a` | `136133b` | Group writers' carets by position, and part struck words from the words that replace them wherever they are wrapped |
| `903e590` | `3e8b80b` | Hand a folded caret's arrival to the flag that counts it, and drop the lookup Go to no longer needs |
| `aff763d` | `fdee7ec` | Show the shared flag when Go to chooses a folded writer, also when focus returns to a suggestion's field |
| `a906e78` | `15bd235` | Lead the starter with how to ask: select A number of, Ask AI, Improve, or Ctrl/⌘ K and / |
| `b42d5bc` | `ecc3e64` | Say which A number of to select, now that the starter's lead names those words too |
| `9ec6e2f` | `4062a62` | Keep HEAD out of co-editing rooms, refuse saves that skip a revision, and send browser protection headers |
| `cad007a` | `1f71ea0` | Create a document only at revision 0 where other browsers can reach the store |
| `13752e6` | `db7db3c` | Give the co-author tones that differ and honest no-changes, measured on a writing set a reviewer would try |
| `ba6d33d` | `2ee3f0a` | Link the two product videos and say plainly why the model comparison's preference is not applied |

## Project lead: at the end, in this order

Confirm the sources (including new shared-folder sessions) and work from the repository root. **Do not stage raw copies.** At the first collection, on 3 December, only the lead’s session and the collection session were still open; at the refresh, on 4 December, only the lead’s session was, which did the collection itself. Each ends in this archive at the point when its file was copied.

1. **Prepare the private list.** Write the account's email, each connected service's full label as recorded (its bare name can be an ordinary word), and other names that must not be published to `ai-sessions.private`, one per line. List each spelling; matches are case-sensitive. Include names with spaces that a path match might stop before the end of. Do not print the list or paste it into a session. Git ignores it; the scanner rejects it if force-added.
2. **Collect:** `npm run collect-sessions`. It expands `~` and `*`, checks sizes, copies each file at its original path, checks SHA-256 against the source, writes `CHECKSUMS.txt` and runs the scan. It lists files over 50 MiB and stops if any exceeds GitHub's 100 MiB limit. It never changes sources or overwrites a differing copy. Expected scan hits fail collection after the copies are verified; stop for any other error.
3. **Mask:** Run `node scripts/secret-scan.mjs --mask ai-sessions` until it masks nothing more. Then mask whole passages in a separate step kept outside the repository, because the scanner's single regular expression cannot hold them; they are matched in the text as the scanner left it. Run the scanner once more, and last mask the short names as whole words, in a second step kept outside the repository, because the scanner matches a listed name inside longer words too. Each step keeps the same record: the scanner replaces only matches, records their kinds and counts in `MASKED.md`, updates `CHECKSUMS.txt` and invalidates any previous index, and the two outside steps do the same. Run `npm run secret-scan` until it is clean; a listed name inside a project path can leave a path hit for a second mask. Separately count each email and label in the masked files ignoring case and also with `%40` for `@`, printing numbers only: every count must be zero. If masking was interrupted, restart from the original sources in a clean collection; do not recollect over masked copies, since identifier discovery relies on unmasked fields.
4. **Index and verify:** `npm run guide-sessions` refuses any scan hit, unknown file or checksum mismatch. It also checks the size limit after masking. Run the checksum check above.
5. **Stage and commit:** `git add -- ai-sessions/`, then run `npm run secret-scan` again. Verify the staged bytes in a temporary checkout before making this the last commit before publication:

   ```sh
   (
     set -e
     staged=$(mktemp -d)
     trap 'rm -rf -- "$staged"' EXIT
     git ls-files -z -- ai-sessions/ | git checkout-index -z --stdin --prefix="$staged/"
     cd "$staged/ai-sessions" && shasum -a 256 -c CHECKSUMS.txt
   )
   ```

For findings outside `ai-sessions/`, fix the tracked file separately. Never generate a replacement session log.
