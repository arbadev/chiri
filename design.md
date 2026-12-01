# Design: Chiri

A proofreader’s desk. The manuscript is the object; the co-author can mark a passage, attach a note and leave. Editorial app screen, restrained posture. No permanent toolbar, sidebar, illustration or UI copy inside the draft.

## System

`src/design/tokens.css` defines the roles for natural paper on a stone desk and warm ink on a dark slate desk. `src/design/base.css` applies the common type, focus, marks and controls; `src/app/globals.css` imports both. In development, `/design` is the specimen.

| Role | Treatment and reason |
|---|---|
| Desk / surface / raised | One square-edged, unshadowed proof sheet separates the draft from the window. Only the floating Ask casts a shadow: it sits over words, while the attached action bar sits in the page. At phone widths the sheet occupies the window; margins are more useful than a frame. |
| Masthead / headrule | One local insertion-caret mark identifies the app and its tab. The sticky masthead keeps the draft title and save warnings in sight while reading. Its italic wordmark is not a heading; the manuscript owns the H1. A blue badge denotes provider mode; a check, plain text or an alert denotes save state. On a phone the title gets its own line; save warnings can wrap. A short ink stroke on the headrule aligns the first baseline with the margins. |
| Ink / muted / boundaries | Ink for the text, softer ink for metadata; quiet seams separate surfaces, stronger rules identify fields. Rules, borders and the scrollbar share the same warm grey family. |
| Pen blue | Primary action, target wash and focus. On ordinary prose the blue selection contrasts with its ground by at least 3:1 and its ink by at least 4.5:1. On a live insertion or deletion, one fifth of that wash lets green or clay show through. The changed words keep their own ink and decoration. Dimmed proof keeps the ordinary selection on its transparent ground. The blue attachment bracket ties the change slip to its passage. Blue never means insert or delete. |
| Insert / delete | A full green wash and underline mark new words; a clay wash and strike mark old ones. Each tint differs from paper by at least 1.2:1, with at least 7:1 for its ink, also under selection. Whole blocks carry the wash and passage bracket from first line to last. Insertions have a double margin line, deletions a single one. List rails sit in the margin without moving bullets. Stale ink uses dotted decorations on a transparent ground so the target wash survives refinement; no blanket opacity on readable text. |
| Danger / warning | Failure and save warnings use the danger ink; a stale notice uses warning ink. The words, disabled Accept and changed actions convey the state without colour. Reject is neutral. |

## Measure and rhythm

- The column aims for 68–72 characters of running prose, not digits. 57ch **inside** the 24–64px sheet margins replaces 70ch, which yielded 83–90 actual characters on a line. At 360px the writing width is 312px. A short dashed first line gives a blank sheet a place to start without a placeholder or new document content.
- Charter → Georgia → local serif, 18px at 1.6. The title is a larger, lighter roman, not another bold UI label: H1 38–52px, H2 28px, H3 22px, line height 1.12. System sans for 14px controls, 16px fields, 13px metadata; system mono for literal source and keys. Sizes are root-relative. No font requests.
- Eight space steps: 4, 8, 12, 16, 24, 32, 48, 64px. Close related controls, give paragraphs space and headings more. Neither changed words nor the action bar change the surrounding prose scale.

## Controls and states

- A filled pen-blue Ask or Accept is the decision. Quick actions are paper keys; Cancel and Reject are quiet text buttons. Hover inks the edge or deepens the primary fill; pressing seats a button by 1px. Controls are at least 34px high on a fine pointer, 44px on a coarse pointer. Corners: 5px on a key, 10px on a slip, none on the manuscript.
- The nearby action bar has a pen-blue spine. Above phone width it stays within reach at the foot of a long passage, then rests below the last block. Prompt and submit share a row; quick actions follow. Working reserves the same two-row space. Refine has a full row. Beneath it a short italic reason sits beside Accept and Reject; a longer sentence gets the full measure, with both decisions together at the right on the row below. On a phone the top edge of a bottom dock replaces the spine. Mono shortcut hints accompany buttons on a fine pointer only; the names and shortcuts do not change. This is the Chiri control group: Accept and Refine reference the reason. The tab order stays the same.
- Controls keep an immediate 2px focus ring offset by 3px. In prose the caret marks focus, echoed by the sheet’s headrule rather than a rectangle around the draft. Disabled controls have a dashed boundary as well as muted ink.
- Proof paint arrives in 140ms, ease-out. On departure the passage bracket fades back into the margin and the slip’s short ink edge (the dock’s bottom edge on a phone) fades with it. Removed content and controls are removed immediately, never left as ghost text or clickable during a fade. Only a live request loops: one 1.4s underline breath beneath the working label signals that the wait is ongoing. No page arrival animation; reduced motion disables animation, transitions and press displacement entirely.
