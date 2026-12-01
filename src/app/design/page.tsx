import { notFound } from "next/navigation";

const colours = [
  "surface", "surface-raised", "text", "text-muted", "border", "control-border",
  "accent", "accent-contrast", "focus-ring", "diff-insert-bg", "diff-insert-text",
  "diff-delete-bg", "diff-delete-text", "diff-target-bg", "diff-stale-text", "danger", "warning",
];

export default function Design() {
  if (process.env.NODE_ENV !== "development") notFound();

  return (
    <>
      <header><span className="wordmark">Chiri</span><span className="caption">Design system</span></header>
      <main className="specimen">
        <h1>Writing surface</h1>
        <section>
          <h2>Revision marks</h2>
          <p>The <mark>co-author</mark> <del>changes</del> <ins>suggests edits to</ins> the selected text. A stale suggestion keeps its marks: <span className="stale"><del>changes</del> <ins>suggests edits to</ins></span>.</p>
        </section>
        <section>
          <h2>Colour roles</h2>
          <ul className="swatches">
            {colours.map((role) => <li key={role}><span className="swatch" style={{ backgroundColor: `var(--${role})` }} /><code>--{role}</code></li>)}
          </ul>
        </section>
        <section>
          <h2>Type scale</h2>
          <div className="type-sample">
            <h3>Subheading</h3>
            <p>Document prose</p>
            <span className="caption">Interface label</span>
            <code>Markdown source</code>
          </div>
        </section>
        <section>
          <h2>Controls</h2>
          {(["Rest", "Hover", "Focus", "Disabled"] as const).map((state) => {
            const preview = state.toLowerCase();
            const disabled = state === "Disabled";
            return (
              <div className="state-sample" key={state}>
                <h3 className="state-name">{state}</h3>
                <div className="control-pair">
                  <button type="button" data-preview={preview} disabled={disabled}>Ask</button>
                  <input aria-label={`Instruction (${state})`} placeholder="What should change?" data-preview={preview} disabled={disabled} />
                </div>
                <div className="action-bar" role="group" aria-label={`Suggestion actions (${state})`}>
                  <button className="primary" type="button" data-preview={preview} disabled={disabled}>Accept</button>
                  <button type="button" disabled={disabled}>Reject</button>
                  <input aria-label={`Refine (${state})`} placeholder="Refine: shorter, more formal…" disabled={disabled} />
                </div>
              </div>
            );
          })}
        </section>
      </main>
    </>
  );
}
