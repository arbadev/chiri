# Raw AI sessions

At submission, each named source directory from [SOURCES.md](SOURCES.md) has a subfolder here with the same name and file layout. These are the files the tools saved, not a reconstructed log. They are raw and unedited except for masking actual secrets.

**Project lead, after every session has ended:** run `npm run collect-sessions` from the repository root. It expands `~` and `*`, copies files including nested transcripts, compares the SHA-256 of each copy with its source, writes `CHECKSUMS.txt`, then runs `npm run secret-scan`. It never deletes sources or overwrites a differing copy. A missing source, unreadable or protected file, unsupported link, or differing copy is an error, not a successful collection.

Verify the archived bytes from this directory with `shasum -a 256 -c CHECKSUMS.txt` (Linux: `sha256sum -c CHECKSUMS.txt`). Each line names one collected file, relative to this directory.

**Masking is the only permitted edit.** A scan reports file, line and pattern, never the matched text. Review findings locally before proceeding; do not mask harmless examples or quote a credential in an issue. If the archive findings are actual secrets, explicitly run `node scripts/secret-scan.mjs --mask ai-sessions` from the repository root. It replaces only matches with `[MASKED-SECRET]`, lists affected files and pattern names in `MASKED.md`, and updates the affected manifest entries to verify the submitted bytes. Source files are untouched. Do not recollect over masked copies. For findings outside the archive, fix the tracked file separately. Rerun `npm run secret-scan` and verify the manifest before committing the files themselves. No session is created or rewritten after the fact.
