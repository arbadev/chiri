# Design: Chiri

A proofreader’s desk. The manuscript is the object; the co-author can mark a passage, attach a note and leave. Editorial app screen, restrained posture. No permanent toolbar, sidebar, illustration or UI copy inside the draft.

## System

`src/design/tokens.css` defines the roles for natural paper on a stone desk and warm ink on a dark slate desk. `src/design/base.css` applies the common type, focus, marks and controls; `src/app/globals.css` imports both. In development, `/design` is the specimen.

| Role | Treatment and reason (DSN-P1) |
|---|---|
| Desk / surface / raised | One square-edged, unshadowed proof sheet separates the draft from the window. Only temporary slips lift above the paper. At phone widths the sheet occupies the window; margins are more useful than a frame. |
| Masthead / headrule | One local insertion-caret mark identifies the app and its tab. The italic wordmark leads; the document title follows. Provider and save state sit apart from the prose. On a phone the title gets its own line; save warnings can wrap. A short ink stroke on the headrule aligns the first baseline with the margins. |
| Ink / muted / boundaries | Ink for the text, softer ink for metadata; quiet seams separate surfaces, stronger rules identify fields. Rules, borders and the scrollbar share the same warm grey family. |
| Pen blue | Primary action, target wash, focus and an ink-preserving selection. The blue attachment bracket ties the change slip to its passage. Blue never means insert or delete. |
| Insert / delete | Underline and low green wash keep new words on the draft’s baseline. A strike crosses old words on clay. Whole insertions have a double margin line, deletions a single one. Stale ink returns to the paper with dotted decorations; no blanket opacity on readable text. |
| Danger / warning | Failure and save warnings use the danger ink; a stale notice uses warning ink. The words, disabled Accept and changed actions convey the state without colour. Reject is neutral. |

## Measure and rhythm

- The writing column remains 70ch **inside** its 24–64px sheet margins, bounded on wide displays. At 360px the writing width is 312px. A short dashed first line gives a blank sheet a place to start without a placeholder or new document content.
- Charter → Georgia → local serif, 18px at 1.6. The title is a larger, lighter roman, not another bold UI label: H1 38–52px, H2 28px, H3 22px, line height 1.12. System sans for 14px controls, 16px fields, 13px metadata; system mono for literal source and keys. Sizes are root-relative. No font requests.
- Eight space steps: 4, 8, 12, 16, 24, 32, 48, 64px. Close related controls, give paragraphs space and headings more. Neither changed words nor the action bar change the surrounding prose scale.

## Controls and states

- A filled pen-blue Ask or Accept is the decision. Quick actions are paper keys; Cancel and Reject are quiet text buttons. Hover inks the edge or deepens the primary fill; pressing seats a button by 1px. Controls are at least 34px high on a fine pointer, 44px on a coarse pointer. Corners: 5px on a key, 10px on a slip, none on the manuscript.
- The nearby action bar has a pen-blue spine. Field and submit share a row; quick actions follow. The rationale reads as an italic marginal note. On a phone the top edge of a bottom dock replaces the spine. All keyboard order, labels and live announcements are unchanged.
- Controls keep an immediate 2px focus ring offset by 3px. The editable text itself uses its caret, not a rectangle. Disabled controls have a dashed boundary as well as muted ink.
- Proof paint arrives in 140ms, ease-out. On departure the passage bracket fades back into the margin and the slip’s short ink edge (the dock’s bottom edge on a phone) fades with it. Removed content and controls are removed immediately, never left as ghost text or clickable during a fade. No looping or arrival animation on the page; reduced motion disables animation, transitions and press displacement entirely.
