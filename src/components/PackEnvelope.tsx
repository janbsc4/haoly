import type { ReactElement } from "react";

import type { CardPack } from "../types";

export type PackEnvelopeState = "sealed" | "opening" | "opened";

interface PackEnvelopeProps {
  pack: CardPack;
  art?: ReactElement;
  state?: PackEnvelopeState;
  compact?: boolean;
}

// A pack is a red envelope (好礼, "good gift"), like the logo: the flap is held by a gold seal with
// the pack's Hanzi, and once open the card inside shows it instead. The pack's name and size are
// always written next to it, so the drawing carries no words to translate.
export function PackEnvelope({ pack, art, state = "sealed", compact = false }: PackEnvelopeProps) {
  return (
    <span
      className={`booster-pack booster-pack--${state}${compact ? " booster-pack--compact" : ""}`}
      data-theme={pack.theme}
      aria-hidden="true"
    >
      {state === "sealed" ? null : (
        <span className="booster-pack__card" lang="zh-Hans">{pack.mark}</span>
      )}
      <svg className="booster-pack__front" viewBox="0 0 132 200" focusable="false">
        <path className="art-body" d="M0 30Q66 84 132 30V200H0z" />
        <g transform="translate(0 80)">{art}</g>
      </svg>
      {state === "opened" ? null : (
        <>
          <svg className="booster-pack__flap" viewBox="0 0 132 62" focusable="false">
            <path d="M0 0H132V34Q66 88 0 34z" />
          </svg>
          <span className="booster-pack__seal" lang="zh-Hans">{pack.mark}</span>
        </>
      )}
    </span>
  );
}
