# Session sources

One directory, file or glob per line. The `-Users-and3-src-firstmate` folder is shared with other projects, so its sessions are listed file by file. Each Claude project's top-level `memory/` folder is excluded: it is project memory, not a session. All other files in each team directory are included, including nested subagent transcripts.

```text
~/.claude/projects/-Users-and3-And3-working-chiri
~/.claude/projects/-Users-and3--treehouse-chiri-8e776d-*-chiri
~/.pi/agent/sessions/--Users-and3-.treehouse-chiri-8e776d-*-chiri--
~/.claude/projects/-Users-and3-src-firstmate/cf82c198-5317-444b-a43d-793ebadab64d.jsonl
~/.claude/projects/-Users-and3-src-firstmate/d3570354-5f2e-499d-bfa0-b4caf4cddbc8.jsonl
~/.claude/projects/-Users-and3-src-firstmate/94383d98-610c-4024-8419-e5b5c2b25e97.jsonl
```

## Project folders

This project's folders in the home folder: the lead's folder, the worker copies, the orchestrator's code and its folder for this project, and that folder's checkout. Masking keeps a home path inside one of them or inside a session source above, and a path that starts with a tool's folder named after one of them, such as a scratch folder; every other home path in a collected file becomes `[MASKED-PATH]`.

```text
~/And3/working/chiri
~/.treehouse/chiri-8e776d/*/chiri
~/src/firstmate
~/.firstmate-projects/8e776d9a503bd6e79c15f04a833fac9f38923fc13bc3990d8569e2592a32477b
~/.firstmate-projects/8e776d9a503bd6e79c15f04a833fac9f38923fc13bc3990d8569e2592a32477b/projects/chiri
```
