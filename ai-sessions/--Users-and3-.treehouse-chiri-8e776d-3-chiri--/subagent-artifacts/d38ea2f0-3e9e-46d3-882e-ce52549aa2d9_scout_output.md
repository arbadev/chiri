# Code Context

## Files Retrieved
- `package.json:6–19,25–34`, `.nvmrc:1`, `package-lock.json:5952–5953`, `next.config.ts:1–3` — Node 24 baseline, Next.js **16.4.6**, `next build` and `next start`; standalone is not enabled.
- `src/app/layout.tsx:1–21`, `src/app/page.tsx:1–11`, `src/app/d/[documentId]/page.tsx:1–2`, `src/app/api/suggestions/route.ts:1`, `src/app/design/page.tsx:10` — App Router entrypoints. `/d/<id>` re-exports `/`; `/design` is development-only.
- `src/composition/server.ts:1–21`, `src/adapters/outbound/suggestion/claude.ts:76`, `src/adapters/outbound/suggestion/openrouter.ts:116` — provider selection and real-provider configuration are server-side runtime reads.
- `src/app/globals.css:1–4`, `src/design/tokens.css:3–5`, `src/app/icon.svg` — bundled CSS, system font stacks, App Router icon. No tracked `public/` assets or font files.
- `src/domain/request.ts:6–17`, `src/adapters/inbound/http/handler.ts:14–32,39–58`, `src/adapters/inbound/http/contract.ts:5–16`, `tests/fixtures/eng-2.ts:4–14`, `tests/adapters/http/suggestions.test.ts:10–27` — existing POST contract and successful fake-provider fixture.
- `src/composition/browser.ts:23–49,121–142`, `e2e/documents.spec.ts:6–12,32–36,63–97`, `playwright.config.ts:11–19` — browser storage and deep-link behavior; current E2E starts the dev server, not the deployment artifact.

## Key Code
- `src/app/page.tsx:8–10` awaits `connection()` before reading `join(process.cwd(), "src/content/starter.md")` and passing the selected provider name to `BrowserEditor`. Both editor URLs therefore need that file at runtime relative to the server’s working directory.
- `src/composition/server.ts:12–21` reads `SUGGESTION_PROVIDER` on each call: unset defaults to `fake`; blank or unknown values do not. The badge receives only a recognized name or `null`; the POST handler selects the provider after validating the request. No provider key is needed at build time or for fake mode.

## Architecture and Recommendations
1. **Standalone:** launch the generated `server.js` with Node, not the existing `npm start` (`next start`). Put `.next/static` alongside the standalone output at `.next/static`; copy `public/` only if it exists. Verify tracing includes `src/content/starter.md` at the expected relative path, or copy it explicitly. No font fetch or font directory is needed.
2. **API smoke:** run the production artifact with `SUGGESTION_PROVIDER=fake`. POST the `request` from `tests/fixtures/eng-2.ts:12–14` as `application/json` to `/api/suggestions`. Expect `200`, a `{ suggestion }` envelope, matching document ID/revision/target/original, and `replacement: "Deadlines are important."` from the filler rule (`src/adapters/outbound/suggestion/fake.ts:27,141–145`). Don’t snapshot the generated UUID (`src/application/request-suggestion.ts:15`). The fixture contains an emoji; preserve its JS-computed offsets rather than counting bytes.
3. **Deep-link smoke:** in a fresh browser context, open `/`, wait for `[data-testid="editor"]` to report `data-save-state="saved"` and the URL to become `/d/<uuid>`. Capture that URL, then navigate directly to it in another page in the **same** context and origin. Assert a successful response, the editor heading `A shelf for spare seeds`, and saved state. This exercises the real deep-link request and client assets. A curl to an arbitrary UUID tests only the shell: documents live in browser storage, and missing records render a client-side missing-document view.

## Start Here
Open `src/app/page.tsx:7–10`: its runtime starter-file read is the app-specific packaging requirement shared by both editor routes.

Read-only inspection at `6f7a2c63fd5f53072cb5b6f537d0337814e3cf11`. No build or smoke run; standalone file tracing and asset serving remain to be verified.