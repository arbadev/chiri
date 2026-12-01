# Chiri

Chiri is a Markdown editor in which an AI co-author proposes edits for the writer to accept, reject or refine. This scaffold provides the page shell and the project checks; [SPEC.md](SPEC.md) describes the product and [KANBAN.md](KANBAN.md) tracks implementation.

With Node.js 24 LTS and npm:

```sh
npm ci
npx playwright install chromium
npm run dev
```

Run `npm run gate` for typechecking, ESLint, unit tests and a Chromium smoke test. Playwright starts and stops its own server on a per-run port with `SUGGESTION_PROVIDER=fake`. No `.env.local` or API key is needed.
