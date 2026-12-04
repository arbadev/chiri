**Approve DSN-P5 at `e467fda59dae41cc56717ee732a5d634da323918`.** The lower-edge focus-ring blocker is resolved.

- `src/adapters/inbound/editor/suggestion/controls.tsx:43–55` centers Ask AI on the first selected line and moves it only as far as needed to clear the masthead or viewport bottom. A wholly offscreen selection bypasses the clamp, so scrolling past it does not leave the button pinned.
- `e2e/editor-polish.spec.ts:150–175` presses Tab and confirms Ask AI has focus **before** scrolling the selected line to each edge. It checks the full ring against both boundaries and confirms the button remains reachable.
- `src/adapters/inbound/editor/suggestion/suggestion.module.css:2–4` hides the printed shortcut only on phone-width coarse pointers. `e2e/editor-polish.spec.ts:794–795,812–850` retains the 360px placement, tooltip and accessible-description checks and verifies the visible shortcut in the 1280px touch margin.

I did not rerun the browser or gate. The supplied logs record 753/753 unit tests, 255/255 browser tests (250 at baseline), and zero secret-scan hits.