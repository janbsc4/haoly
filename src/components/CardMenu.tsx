import { useCallback, useRef } from "react";

import { useMenu } from "../hooks/useMenu";
import { AppIcon } from "./AppIcon";

export interface CardAction {
  label: string;
  /** The key that does the same. */
  shortcut: string;
  perform: () => void;
}

interface CardMenuProps {
  label: string;
  /** Which card this is, for whoever wants to look it up. */
  reference: string;
  actions: CardAction[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** What one can do with a card besides answering it. */
export function CardMenu({ label, reference, actions, open, onOpenChange }: CardMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  useMenu(open, useCallback(() => onOpenChange(false), [onOpenChange]), ref);

  return (
    <div className="card-menu-wrap" ref={ref}>
      <button
        type="button"
        className="card-menu-button"
        aria-label={label}
        aria-haspopup={actions.length > 0 ? "menu" : undefined}
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
      >
        <AppIcon name="more" />
      </button>
      {open ? (
        <div className="card-menu">
          <p className="card-reference">{reference}</p>
          {actions.length > 0 ? (
            <div role="menu" aria-label={label}>
              {actions.map((action) => (
                <button
                  key={action.shortcut}
                  type="button"
                  role="menuitem"
                  aria-keyshortcuts={action.shortcut}
                  onClick={() => {
                    onOpenChange(false);
                    action.perform();
                  }}
                >
                  {action.label} <kbd>{action.shortcut}</kbd>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
