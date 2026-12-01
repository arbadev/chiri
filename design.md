# Design: Chiri

A writing desk, not a dashboard. The document takes the middle of the page; the co-author leaves proof marks in its lines. Chrome should disappear when the decision does.

## System
- Genre: editorial. Shape: app screen. Custom theme: a quiet paper-like writing desk.
- Axes: light paper / roman serif / cool accent. Restrained; the dark theme is warm charcoal, not an inversion.
- Pen blue belongs to the writer: action, focus and selection. It does not vote for an insertion or against a deletion.
- A slim ruled header carries the title. No permanent toolbar, sidebar, card around the draft, or decorative illustration.

## Tokens
`src/design/tokens.css` is authoritative. Change a role there, not an individual instance downstream.

| Role | Use |
|---|---|
| Surface / raised | Paper for the document; a step lighter for the nearby action bar. Only the floating control casts a small shadow. |
| Text / muted | Ink for the draft, softer ink for secondary UI. Use mono only for literal source, keys and token names. |
| Border / control border | Quiet separators versus stronger input boundaries. A border need not do both jobs. |
| Insert / delete | Green tint with an underline; brick tint with a strike. Keep the original type and line height. |
| Target / stale | Blue pencil wash for the selected passage. Stale text returns to paper, softer but still legible; underline and strike become dotted. |
| Danger / warning | Reserved for failure and caution, not for Reject. |

## Measure and rhythm
- 70ch centred in the prose face; at least 24px of breathing room on each side. Prose: 18px at 1.6. Charter → Georgia → local serif. No font requests.
- H1 / H2 / H3: 32 / 24 / 20px at 1.2. The wordmark is italic. System sans at 15px for controls; system mono at 13px for source and tokens. Sizes are root-relative.
- Eight space steps: 4, 8, 12, 16, 24, 32, 48, 64px. Use the smallest gaps inside controls, the largest around the writing column.

## Controls and motion
- Primary: pen-blue fill and contrasting ink. Secondary: ruled paper. Both at least 44px tall; 4px corners, 8px on the grouped action bar.
- Hover underlines actions and darkens the input edge; keyboard focus draws an immediate 2px ring, offset 3px. Disabled controls have dashed boundaries as well as muted text.
- Still by default. For later transient feedback, 120ms ease-out. No transition, animation or smooth scrolling under reduced motion.

## Exports
`src/design/tokens.css` and `src/design/base.css` are imported by `src/app/globals.css`. In development, `/design` shows the actual marks and controls in the system colour scheme.
