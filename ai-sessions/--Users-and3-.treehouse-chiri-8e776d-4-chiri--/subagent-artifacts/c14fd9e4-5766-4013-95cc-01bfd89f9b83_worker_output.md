What this change does: The session index now matches reported hashes and subjects per commit. It falls back to a unique literal subject only when the tool call has no recognizable Git result.

**Verdict: Both attribution findings are resolved. No remaining blocker in round 3.** The fixture verifies that two commits with the same subject are both credited by hash and that a conflicting hash cannot fall back to a subject match.

Four independent in-memory assertions passed, along with syntax and diff checks. The parent reported 34/34 targeted tests passed. I did not rerun the suite or inspect real sessions. No files were edited or staged.