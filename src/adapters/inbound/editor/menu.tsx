import { type ReactNode, useEffect, useId, useRef } from "react";
import { plainKey } from "./keys";

/** A masthead menu: a labelled button and its short list. The list takes radios, links or buttons. */
export function Menu({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  const id = useId(), button = useRef<HTMLButtonElement>(null), list = useRef<HTMLDivElement>(null), open = useRef(false);
  useEffect(() => {
    // One Esc closes the open list. It must not go on to the suggestion shortcuts and reject a proposal.
    const keep = (event: KeyboardEvent) => { if (event.key === "Escape" && open.current) event.stopPropagation(); };
    // A list left behind, by Tab or by a shortcut that moves focus, closes, so the next Esc reaches what has focus.
    const leave = (event: FocusEvent) => {
      const to = event.target as Node;
      if (open.current && !list.current?.contains(to) && !button.current?.contains(to)) list.current?.hidePopover();
    };
    window.addEventListener("keydown", keep, true);
    document.addEventListener("focusin", leave);
    return () => { window.removeEventListener("keydown", keep, true); document.removeEventListener("focusin", leave); };
  }, []);
  return <>
    <button ref={button} type="button" className={`menu-button ${className ?? ""}`} popoverTarget={id}><span>{label}</span></button>
    <div ref={list} id={id} popover="auto" className="menu"
      onBeforeToggle={event => { open.current = event.newState === "open"; }}
      onToggle={event => {
        const items = event.currentTarget;
        // Open on the current choice, else on the first item.
        if (open.current) (items.querySelector<HTMLElement>(":checked, [aria-current]") ?? items.querySelector<HTMLElement>("a, button, input"))?.focus();
      }}
      // Enter on a choice keeps it and closes the list; focus goes back to the button, which must not take the same key.
      onKeyDown={event => {
        if (event.key !== "Enter" || !plainKey(event) || event.nativeEvent.isComposing || event.keyCode === 229 || (event.target as HTMLInputElement).type !== "radio") return;
        event.preventDefault();
        event.currentTarget.hidePopover();
      }}>
      {children}
    </div>
  </>;
}
