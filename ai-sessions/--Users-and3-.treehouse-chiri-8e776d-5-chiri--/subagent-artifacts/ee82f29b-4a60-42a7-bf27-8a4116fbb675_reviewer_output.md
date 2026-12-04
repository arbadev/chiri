## Verdict
No release blocker found in `e2d61f2..5280934`. W1–W4 are closed on static inspection. Browser and gate results were not verified in this pass.

## Inline Annotations
- **W1 — Caret return:** `src/adapters/inbound/editor/suggestion/flow.ts:353–384` measures after Documents restores scroll and allows one bounded correction. Writers **Go** cancels it before jumping (`src/adapters/inbound/editor/collaboration/presence.tsx:169–174`).
- **W2 — Show change:** `if (!changeInView(flow.bar)) flow.show();` (`src/adapters/inbound/editor/suggestion/controls.tsx:295`) avoids scrolling a line the glide already exposed. The new case checks a trusted click during an active glide followed by immediate Tab at both widths (`e2e/audit-ui.spec.ts:87–139`).
- **W3 — Peer arrival:** Copy link hands focus to Writers only if the disappearing button held focus (`src/adapters/inbound/editor/collaboration/presence.tsx:94–99`).
- **W4 — Model menu:** The pointer-opening focus assertion is restored alongside the immediate-arrow check (`e2e/user-journey.spec.ts:1447–1457`).

## Sources
[DSN-7 launch brief](file:///Users/and3/.firstmate-projects/8e776d9a503bd6e79c15f04a833fac9f38923fc13bc3990d8569e2592a32477b/data/chiri-dsn-7/launch-brief.md)