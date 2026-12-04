import { type ReactNode, useEffect, useId, useRef } from "react";
import { plainKey } from "./keys";

/** A masthead menu: a labelled button and its short list. The list takes radios, links or buttons. */
export function Menu({ label, className, describedBy, disabled, children }: {
  label: string; className?: string; describedBy?: string | undefined; disabled?: boolean; children: ReactNode;
}) {
  const id = useId(), list = useRef<HTMLDivElement>(null), open = useRef(false);
  useEffect(() => {
    // One Esc closes the open list. It must not go on to the suggestion shortcuts and reject a proposal.
    const keep = (event: KeyboardEvent) => { if (event.key === "Escape" && open.current) event.stopPropagation(); };
    const close = () => { if (open.current) list.current?.hidePopover(); };
    const leave = (event: FocusEvent) => { if (!list.current?.contains(event.target as Node)) close(); };
    window.addEventListener("keydown", keep, true);
    window.addEventListener("blur", close);
    document.addEventListener("focusin", leave);
    return () => {
      window.removeEventListener("keydown", keep, true);
      window.removeEventListener("blur", close);
      document.removeEventListener("focusin", leave);
    };
  }, []);
  return <>
    <button type="button" className={`menu-button ${className ?? ""}`} popoverTarget={id} aria-describedby={describedBy} disabled={disabled}
      // A second tap toggles the list natively; moving focus first would close it before the click.
      onPointerDown={event => { if (open.current) event.preventDefault(); }}><span>{label}</span></button>
    <div ref={list} id={id} popover="auto" className="menu"
      onBeforeToggle={event => {
        open.current = event.newState === "open";
        if (!open.current) return;
        const items = event.currentTarget;
        // The popover's native opening focus must run before the writer's first arrow.
        items.querySelector("[autofocus]")?.removeAttribute("autofocus");
        (items.querySelector(":checked, [aria-current]") ?? items.querySelector("a, button, input"))?.setAttribute("autofocus", "");
      }}
      // Enter on a choice keeps it and closes the list; focus goes back to the button, which must not take the same key.
      onKeyDown={event => {
        // Buttons step with the arrows too, as radios do natively.
        const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0, buttons = [...event.currentTarget.querySelectorAll("button")];
        const at = buttons.indexOf(event.target as HTMLButtonElement);
        if (step && at >= 0 && plainKey(event)) {
          event.preventDefault();
          buttons[(at + step + buttons.length) % buttons.length]!.focus();
          return;
        }
        if (event.key !== "Enter" || !plainKey(event) || event.nativeEvent.isComposing || event.keyCode === 229 || (event.target as HTMLInputElement).type !== "radio") return;
        event.preventDefault();
        event.currentTarget.hidePopover();
      }}>
      {children}
    </div>
  </>;
}
