# Session sources

One directory, file or glob per line. The first source is the lead's Claude Code folder, used for owner line numbers in the index. The `-Users-and3-src-firstmate` folder serves several projects, so only its Chiri sessions are listed, file by file, with their same-ID companion directories if present. Each Claude project's top-level `memory/` folder is excluded: it is project memory, not a session. Project-scoped folders include nested subagent transcripts and saved tool results. Folders of other projects that mention this one were examined and excluded.

```text
~/.claude/projects/-Users-and3-And3-working-chiri
~/.claude/projects/-Users-and3--treehouse-chiri-8e776d-*-chiri
~/.pi/agent/sessions/--Users-and3-.treehouse-chiri-8e776d-*-chiri--
~/.claude/projects/-Users-and3--firstmate-projects-8e776d9a503bd6e79c15f04a833fac9f38923fc13bc3990d8569e2592a32477b-projects-chiri
~/.claude/projects/-private-tmp-claude-501--Users-and3-And3-working-chiri-ad3287ac-27c4-479c-a023-7971277d29ec-scratchpad-gmail-helper
~/.claude/projects/-Users-and3-src-firstmate/0668de51-bb8c-4754-a8ee-203bd17da376.jsonl
~/.claude/projects/-Users-and3-src-firstmate/1044c70e-8d21-466a-8562-b01f5c478061.jsonl
~/.claude/projects/-Users-and3-src-firstmate/1ec21ad6-c00d-437b-9851-0a5914222d18.jsonl
~/.claude/projects/-Users-and3-src-firstmate/25c652d0-8243-47e4-ad57-e2629c046ded.jsonl
~/.claude/projects/-Users-and3-src-firstmate/40accb36-b068-40b5-8095-92fb6162e2e0.jsonl
~/.claude/projects/-Users-and3-src-firstmate/4840e850-cec5-4776-a030-1fdd74b5ffbd.jsonl
~/.claude/projects/-Users-and3-src-firstmate/71875f62-b7ed-42e4-93ac-dd4bee40026d.jsonl
~/.claude/projects/-Users-and3-src-firstmate/862d956a-ce86-4069-b422-747ec3e0cc72.jsonl
~/.claude/projects/-Users-and3-src-firstmate/8fa28ba1-bf04-47a6-bf9a-3a387ab9a6c8.jsonl
~/.claude/projects/-Users-and3-src-firstmate/94383d98-610c-4024-8419-e5b5c2b25e97.jsonl
~/.claude/projects/-Users-and3-src-firstmate/b619c96a-5307-4348-bb20-715b58bafbd6.jsonl
~/.claude/projects/-Users-and3-src-firstmate/be1fcf6a-73ea-4fa5-a3df-8c66a0df8290.jsonl
~/.claude/projects/-Users-and3-src-firstmate/c70016e1-9d09-48bc-bb6c-086b2789d2cc.jsonl
~/.claude/projects/-Users-and3-src-firstmate/c81eb0f6-5468-44fd-9720-8dee61417947.jsonl
~/.claude/projects/-Users-and3-src-firstmate/cf82c198-5317-444b-a43d-793ebadab64d.jsonl
~/.claude/projects/-Users-and3-src-firstmate/d2390eaa-e3f5-46f4-a515-33a7b41c9360.jsonl
~/.claude/projects/-Users-and3-src-firstmate/d3570354-5f2e-499d-bfa0-b4caf4cddbc8.jsonl
~/.claude/projects/-Users-and3-src-firstmate/e10fcb78-7329-4ccf-9889-b45fb2676bbf.jsonl
~/.claude/projects/-Users-and3-src-firstmate/ecdb00ff-6449-4fb1-8000-38b22cc67cfe.jsonl
~/.claude/projects/-Users-and3-src-firstmate/fa158d7d-a553-4023-b259-3e900cf33493.jsonl
~/.claude/projects/-Users-and3-src-firstmate/fc052158-8b84-4857-b9f0-e57c193c80ef.jsonl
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
