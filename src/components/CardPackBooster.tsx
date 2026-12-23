import { useEffect, useState, type ReactElement } from "react";

import type { CardPack } from "../types";
import { PackEnvelope, type PackEnvelopeState } from "./PackEnvelope";

type PackArt = Record<string, ReactElement>;

let packArt: PackArt | undefined;
let loading: Promise<PackArt> | undefined;

// The drawings live in their own chunk so they never weigh on the eager study bundle.
// A failed load (offline before the chunk was cached) is forgotten so a later pack retries;
// until then the envelope shows its color and seal.
function loadPackArt(): Promise<PackArt> {
  loading ??= import("./packArt").then(
    (module) => (packArt = module.packArt),
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}

interface CardPackBoosterProps {
  pack: CardPack;
  state?: PackEnvelopeState;
  compact?: boolean;
}

export function CardPackBooster({ pack, state, compact }: CardPackBoosterProps) {
  const [loaded, setLoaded] = useState(packArt);

  useEffect(() => {
    if (loaded) return;
    let active = true;
    loadPackArt().then(
      (result) => active && setLoaded(result),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [loaded]);

  return <PackEnvelope pack={pack} art={loaded?.[pack.id]} state={state} compact={compact} />;
}
