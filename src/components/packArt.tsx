import type { ReactElement } from "react";

// One scene per Card Pack, keyed by stable pack ID, on a 132×120 grid that fills the lower part
// of the envelope: ground and sky may bleed off the left, right and bottom edges.
// Flat shapes only, no outlines, in the palette of packs.css. The top 10 units sit near the seal.
// Loaded lazily by CardPackBooster so the drawings never weigh on the eager study bundle.
export const packArt: Record<string, ReactElement> = {
  // First steps: a brush writing 大 on squared paper.
  CP001: (
    <>
      <path className="art-deep" d="M0 96h132v24H0z" />
      <g transform="rotate(-6 58 74)">
        <rect className="art-cream" x="22" y="30" width="72" height="78" rx="5" />
        <path className="art-line art-pink-line art-fine" d="M58 38v62M30 69h56" />
        <path className="art-line art-ink-line art-bold" d="M38 58c14 3 26 2 40-3M58 48c1 18-4 32-18 42M59 66c5 10 11 17 20 22" />
      </g>
      <g transform="rotate(32 98 60)">
        <rect className="art-gold" x="93" y="8" width="11" height="58" rx="5.5" />
        <path className="art-deep" d="M92 58h13v9H92z" />
        <path className="art-ink" d="M92 67h13c1 12-3 18-6.5 26C95 85 91 79 92 67z" />
      </g>
    </>
  ),
  // Greetings and conversation: two speech bubbles, one smiling.
  CP002: (
    <>
      <path className="art-deep" d="M0 104q66-20 132 0v16H0z" />
      <path className="art-gold" d="M66 22h42a14 14 0 0 1 14 14v22a14 14 0 0 1-14 14h-4l2 15-17-15H66a14 14 0 0 1-14-14V36a14 14 0 0 1 14-14z" />
      <path className="art-cream" d="M24 44h46a14 14 0 0 1 14 14v24a14 14 0 0 1-14 14H46l-19 16 3-16h-6a14 14 0 0 1-14-14V58a14 14 0 0 1 14-14z" />
      <circle className="art-ink" cx="36" cy="64" r="3.5" />
      <circle className="art-ink" cx="58" cy="64" r="3.5" />
      <path className="art-line art-ink-line" d="M36 75q11 11 22 0" />
      <circle className="art-ink" cx="92" cy="42" r="3.5" />
      <circle className="art-ink" cx="102" cy="42" r="3.5" />
      <circle className="art-ink" cx="112" cy="42" r="3.5" />
    </>
  ),
  // Family and countries: a family home under a tiled roof.
  CP003: (
    <>
      <circle className="art-light" cx="66" cy="66" r="50" />
      <path className="art-deep" d="M0 102h132v18H0z" />
      <path className="art-cream" d="M32 62h68v42H32z" />
      <path className="art-raspberry" d="M12 62C28 58 36 46 40 32h52c4 14 12 26 28 30 1 5-2 8-6 8H18c-4 0-7-3-6-8z" />
      <path className="art-gold" d="M36 26h60v7H36zM42 78h14v14H42zM76 78h14v14H76z" />
      <path className="art-ink" d="M59 104V84a7 7 0 0 1 14 0v20z" />
      <circle className="art-jade" cx="14" cy="92" r="12" />
      <circle className="art-jade" cx="118" cy="92" r="12" />
    </>
  ),
  // Names and introductions: a name badge.
  CP004: (
    <>
      <path className="art-deep" d="M0 106h132v14H0z" />
      <path className="art-line art-raspberry-line art-bold" d="M46 0l20 34L86 0" />
      <rect className="art-cream" x="24" y="32" width="84" height="74" rx="10" />
      <path className="art-raspberry" d="M24 50V42a10 10 0 0 1 10-10h64a10 10 0 0 1 10 10v8z" />
      <rect className="art-cream" x="56" y="38" width="20" height="5" rx="2.5" />
      <circle className="art-ink" cx="46" cy="68" r="8" />
      <path className="art-ink" d="M32 94a14 14 0 0 1 28 0z" />
      <path className="art-line art-ink-line" d="M72 68h24M72 80h24M72 92h13" />
    </>
  ),
  // Asking about people: a question mark.
  CP005: (
    <>
      <path className="art-deep" d="M0 98q66-22 132 0v22H0z" />
      <path className="art-line art-cream-line art-huge" d="M46 46c0-26 42-26 42 0 0 17-21 16-21 33" />
      <circle className="art-gold" cx="67" cy="102" r="9.5" />
      <circle className="art-gold" cx="20" cy="50" r="6" />
      <circle className="art-gold" cx="114" cy="74" r="6" />
      <circle className="art-light" cx="24" cy="80" r="4" />
      <circle className="art-light" cx="110" cy="40" r="4" />
    </>
  ),
  // Moments of the day: day turning into night.
  CP006: (
    <>
      <path className="art-ink" d="M66-50h66v170H66z" />
      <path className="art-light" d="M0-50h66v170H0z" />
      <path className="art-gold" d="M66 32a30 30 0 0 0 0 60z" />
      <path className="art-cream" d="M66 32a30 30 0 0 1 0 60z" />
      <path className="art-line art-gold-line" d="M26 62H14M38 34l-8-8M34 84l-8 6" />
      <circle className="art-cream" cx="110" cy="34" r="2.5" />
      <circle className="art-cream" cx="118" cy="66" r="2" />
      <circle className="art-cream" cx="104" cy="82" r="2" />
      <path className="art-deep" d="M0 120V104q33-18 66-4t66-4v24z" />
    </>
  ),
  // Pronunciation and routine: the four tone marks.
  CP007: (
    <>
      <path className="art-deep" d="M0 100h132v20H0z" />
      <rect className="art-cream" x="12" y="24" width="50" height="40" rx="9" />
      <rect className="art-gold" x="70" y="24" width="50" height="40" rx="9" />
      <rect className="art-pink" x="12" y="72" width="50" height="40" rx="9" />
      <rect className="art-orange" x="70" y="72" width="50" height="40" rx="9" />
      <path className="art-line art-ink-line art-bold" d="M25 44h24M84 54l22-20M25 86l12 12 12-12M84 82l22 20" />
    </>
  ),
  // Numbers: an abacus.
  CP008: (
    <>
      <path className="art-deep" d="M0 108h132v12H0z" />
      <rect className="art-raspberry" x="12" y="26" width="108" height="84" rx="9" />
      <rect className="art-cream" x="21" y="35" width="90" height="66" rx="3" />
      <path className="art-line art-ink-line art-fine" d="M34 35v66M50 35v66M66 35v66M82 35v66M98 35v66" />
      <path className="art-raspberry" d="M21 54h90v5H21z" />
      <g className="art-ink">
        <rect x="27" y="45" width="14" height="8" rx="4" />
        <rect x="43" y="36" width="14" height="8" rx="4" />
        <rect x="59" y="45" width="14" height="8" rx="4" />
        <rect x="75" y="36" width="14" height="8" rx="4" />
        <rect x="91" y="36" width="14" height="8" rx="4" />
      </g>
      <g className="art-orange">
        <rect x="27" y="92" width="14" height="8" rx="4" />
        <rect x="27" y="83" width="14" height="8" rx="4" />
        <rect x="43" y="60" width="14" height="8" rx="4" />
        <rect x="43" y="69" width="14" height="8" rx="4" />
        <rect x="43" y="92" width="14" height="8" rx="4" />
        <rect x="59" y="60" width="14" height="8" rx="4" />
        <rect x="59" y="92" width="14" height="8" rx="4" />
        <rect x="75" y="60" width="14" height="8" rx="4" />
        <rect x="75" y="69" width="14" height="8" rx="4" />
        <rect x="75" y="78" width="14" height="8" rx="4" />
        <rect x="91" y="92" width="14" height="8" rx="4" />
        <rect x="91" y="83" width="14" height="8" rx="4" />
      </g>
    </>
  ),
  // Moving around and asking: a signpost pointing both ways.
  CP009: (
    <>
      <path className="art-deep" d="M0 92q66-26 132 0v28H0z" />
      <path className="art-light" d="M50 120q26-20 12-38h10q18 18 20 38z" />
      <rect className="art-ink" x="62" y="18" width="8" height="76" rx="4" />
      <path className="art-cream" d="M30 26h62l14 11-14 11H30a4 4 0 0 1-4-4V30a4 4 0 0 1 4-4z" />
      <path className="art-gold" d="M102 54H42L28 65l14 11h60a4 4 0 0 0 4-4V58a4 4 0 0 0-4-4z" />
      <path className="art-line art-ink-line" d="M40 37h40M52 65h40" />
    </>
  ),
  // Eating and drinking: a bowl of noodles.
  CP010: (
    <>
      <path className="art-deep" d="M0 104h132v16H0z" />
      <path className="art-line art-cream-line art-fine" d="M46 38c-7-8 7-12 0-22M64 38c-7-8 7-12 0-22" />
      <path className="art-line art-raspberry-line" d="M74 54L112 14M84 56l38-36" />
      <path className="art-gold" d="M24 58c4-16 20-14 26-10 8-8 22-6 26 0 12-4 28 0 30 10z" />
      <path className="art-line art-orange-line art-fine" d="M34 56c2-6 10-7 14-2M56 55c3-7 12-7 15-1M80 56c3-5 10-6 14-1" />
      <path className="art-cream" d="M14 58h104c0 26-16 44-34 48H48C30 102 14 84 14 58z" />
      <path className="art-raspberry" d="M17 70h98l-3 9H20z" />
    </>
  ),
  // Dates and calendar: a calendar with a day ticked off.
  CP011: (
    <>
      <path className="art-deep" d="M0 106h132v14H0z" />
      <rect className="art-cream" x="22" y="28" width="88" height="80" rx="9" />
      <path className="art-raspberry" d="M22 50V37a9 9 0 0 1 9-9h70a9 9 0 0 1 9 9v13z" />
      <path className="art-line art-gold-line" d="M44 20v16M88 20v16" />
      <g className="art-shade">
        <rect x="32" y="58" width="13" height="12" rx="3" />
        <rect x="50" y="58" width="13" height="12" rx="3" />
        <rect x="68" y="58" width="13" height="12" rx="3" />
        <rect x="86" y="58" width="13" height="12" rx="3" />
        <rect x="32" y="74" width="13" height="12" rx="3" />
        <rect x="50" y="74" width="13" height="12" rx="3" />
        <rect x="86" y="74" width="13" height="12" rx="3" />
        <rect x="32" y="90" width="13" height="12" rx="3" />
        <rect x="50" y="90" width="13" height="12" rx="3" />
        <rect x="68" y="90" width="13" height="12" rx="3" />
      </g>
      <circle className="art-gold" cx="74.5" cy="80" r="11" />
      <path className="art-line art-ink-line art-fine" d="M69.5 80l4 4 7-8" />
    </>
  ),
  // HSK 1 · People and politeness: a wrapped present.
  CP012: (
    <>
      <path className="art-deep" d="M0 106h132v14H0z" />
      <path className="art-cream" d="M26 66h80v36a6 6 0 0 1-6 6H32a6 6 0 0 1-6-6z" />
      <rect className="art-cream" x="18" y="48" width="96" height="20" rx="5" />
      <path className="art-shade" d="M26 68h80v5H26z" />
      <path className="art-raspberry" d="M58 48h16v60H58z" />
      <path className="art-raspberry" d="M66 48C40 50 26 40 32 28s28-4 34 20zM66 48c26 2 40-8 34-20s-28-4-34 20z" />
      <path className="art-body" d="M58 41c-9 0-19-3-17-8s12-1 17 8zM74 41c9 0 19-3 17-8s-12-1-17 8z" />
    </>
  ),
  // HSK 1 · School and studying: an apple on a stack of books.
  CP013: (
    <>
      <path className="art-deep" d="M0 106h132v14H0z" />
      <rect className="art-raspberry" x="16" y="88" width="100" height="20" rx="4" />
      <path className="art-cream" d="M30 92h86v12H30z" />
      <rect className="art-gold" x="24" y="68" width="88" height="20" rx="4" />
      <path className="art-cream" d="M24 72h76v12H24z" />
      <rect className="art-ink" x="20" y="48" width="84" height="20" rx="4" />
      <path className="art-cream" d="M34 52h70v12H34z" />
      <path className="art-orange" d="M64 24c8-6 20-2 20 9 0 9-7 16-12 16-3 0-5-1-8-1s-5 1-8 1c-5 0-12-7-12-16 0-11 12-15 20-9z" />
      <path className="art-line art-ink-line art-fine" d="M64 25c0-5 1-8 4-11" />
      <path className="art-light" d="M68 17c4-6 10-6 14-4-3 5-9 7-14 4z" />
    </>
  ),
  // HSK 1 · Things and shopping: a shopping bag and a coin.
  CP014: (
    <>
      <path className="art-deep" d="M0 106h132v14H0z" />
      <path className="art-line art-ink-line" d="M44 52V40a16 16 0 0 1 32 0v12" />
      <path className="art-cream" d="M24 46h72l6 58a4 4 0 0 1-4 4H22a4 4 0 0 1-4-4z" />
      <path className="art-line art-ink-line" d="M44 56q16 20 32 0" />
      <circle className="art-gold" cx="102" cy="92" r="17" />
      <circle className="art-line art-coin-line art-fine" cx="102" cy="92" r="11.5" />
      <path className="art-ink" d="M98 88h8v8h-8z" />
    </>
  ),
  // HSK 1 · Food, home, and fun: a cat waiting by a bowl of rice.
  CP015: (
    <>
      <path className="art-deep" d="M0 104h132v16H0z" />
      <path className="art-ink" d="M10 108c0-14 6-22 12-28V34c0-4 4-5 7-2l11 10h20l11-10c3-3 7-2 7 2v46c6 6 12 14 12 28z" />
      <circle className="art-gold" cx="38" cy="60" r="6" />
      <circle className="art-gold" cx="62" cy="60" r="6" />
      <path className="art-ink" d="M37 55h2.500v10H37zM61 55h2.500v10H61z" />
      <path className="art-pink" d="M46 69h8l-4 5z" />
      <path className="art-line art-cream-line art-hair" d="M30 72l-14-3M30 77l-13 2M70 72l14-3M70 77l12 1" />
      <path className="art-cream" d="M76 82c0-14 38-14 38 0z" />
      <path className="art-raspberry" d="M70 82h50c0 14-8 24-17 26H87c-9-2-17-12-17-26z" />
    </>
  ),
  // HSK 1 · Time and routine: an alarm clock.
  CP016: (
    <>
      <path className="art-deep" d="M0 104h132v16H0z" />
      <path className="art-line art-ink-line art-bold" d="M42 98l-9 12M90 98l9 12" />
      <path className="art-raspberry" d="M26 46a17 17 0 0 1 26-20zM106 46a17 17 0 0 0-26-20z" />
      <circle className="art-raspberry" cx="66" cy="68" r="40" />
      <circle className="art-cream" cx="66" cy="68" r="30" />
      <path className="art-line art-ink-line" d="M66 50v18l13 8" />
      <g className="art-ink">
        <circle cx="66" cy="43" r="2" />
        <circle cx="66" cy="93" r="2" />
        <circle cx="41" cy="68" r="2" />
        <circle cx="91" cy="68" r="2" />
      </g>
    </>
  ),
  // HSK 1 · Places and transport: a train arriving.
  CP017: (
    <>
      <path className="art-deep" d="M0 96h132v24H0z" />
      <path className="art-line art-light-line" d="M46 98l-22 24M86 98l22 24M36 110h60" />
      <path className="art-cream" d="M28 100V56c0-24 14-36 38-36s38 12 38 36v44a6 6 0 0 1-6 6H34a6 6 0 0 1-6-6z" />
      <path className="art-ink" d="M38 62c0-20 8-30 28-30s28 10 28 30c-18 5-38 5-56 0z" />
      <path className="art-raspberry" d="M28 78c26 7 50 7 76 0v10c-26 7-50 7-76 0z" />
      <circle className="art-gold" cx="42" cy="97" r="4.5" />
      <circle className="art-gold" cx="90" cy="97" r="4.5" />
      <path className="art-light" d="M44 56c1-10 5-16 13-18l-6 20c-3 0-5-1-7-2z" />
    </>
  ),
  // HSK 1 · Weather and key verbs: an umbrella in the rain.
  CP018: (
    <>
      <path className="art-deep" d="M0 106q66-10 132 0v14H0z" />
      <path className="art-line art-light-line" d="M14 34l-5 14M118 30l-5 14M10 76l-5 14M126 72l-5 14M28 84l-4 12M108 88l-4 12" />
      <path className="art-line art-ink-line" d="M66 24v72a9 9 0 0 0 18 0" />
      <path className="art-cream" d="M16 70a50 46 0 0 1 100 0q-8-8-16.5 0-8.5-8-17 0-8-8-16.5 0-8.5-8-17 0-8.5-8-16.5 0-8.5-8-16.5 0z" />
      <path className="art-gold" d="M49.5 70C49 48 56 32 66 24c10 8 17 24 16.5 46-8-8-16.5 0-16.5 0s-8.5-8-16.5 0z" />
    </>
  ),
  // HSK 1 · Key words: a tangram: seven pieces that build anything.
  CP019: (
    <>
      <path className="art-deep" d="M0 106h132v14H0z" />
      <g transform="translate(26 24)">
        <path className="art-gold" d="M0 0h80L40 40z" />
        <path className="art-raspberry" d="M0 0l40 40L0 80z" />
        <path className="art-cream" d="M80 0v40L60 20z" />
        <path className="art-pink" d="M60 20l20 20-20 20-20-20z" />
        <path className="art-orange" d="M40 40l20 20H20z" />
        <path className="art-jade" d="M20 60h40L40 80H0z" />
        <path className="art-ink" d="M80 40v40H40z" />
      </g>
    </>
  ),
  // HSK 2 · People and body: a raised hand.
  CP020: (
    <>
      <path className="art-deep" d="M0 108h132v12H0z" />
      <path className="art-raspberry" d="M44 96h46v24H44z" />
      <path className="art-cream" d="M40 38a6.5 6.5 0 0 1 13 0v20h2V26a6.5 6.5 0 0 1 13 0v32h2V30a6.5 6.5 0 0 1 13 0v30h2V42a6 6 0 0 1 12 0v34c0 16-10 26-26 26h-6c-10 0-15-5-20-13L31 70c-4-8 5-13 9-7z" />
      <path className="art-line art-raspberry-line art-fine" d="M56 78q12-6 24 2M58 90q4-9 14-10" />
      <path className="art-line art-cream-line" d="M22 40l-8-6M20 56H9M108 34l8-6M112 52h11" />
    </>
  ),
  // HSK 2 · Routine, home, weather: a bed at night.
  CP021: (
    <>
      <path className="art-deep" d="M0 106h132v14H0z" />
      <circle className="art-ink" cx="98" cy="36" r="22" />
      <path className="art-gold" d="M102 24a13 13 0 1 0 8 19 11 11 0 0 1-8-19z" />
      <path className="art-orange" d="M8 50a6 6 0 0 1 12 0v60H8z" />
      <path className="art-orange" d="M112 80a6 6 0 0 1 12 0v30h-12z" />
      <path className="art-orange" d="M14 92h104v10H14z" />
      <rect className="art-cream" x="20" y="66" width="36" height="22" rx="9" />
      <path className="art-raspberry" d="M44 92V82c0-8 6-12 14-12h40c9 0 14 6 14 14v8z" />
      <path className="art-pink" d="M44 92V82c0-8 6-12 14-12h6c-8 0-10 6-10 12v10z" />
    </>
  ),
  // HSK 2 · Leisure and health: a table tennis bat and ball.
  CP022: (
    <>
      <path className="art-deep" d="M0 104q66-12 132 0v16H0z" />
      <g transform="rotate(38 60 64)">
        <rect className="art-gold" x="52" y="78" width="16" height="38" rx="6" />
        <circle className="art-ink" cx="60" cy="50" r="34" />
        <path className="art-cream" d="M35 73h50c-5 7-11 10-17 11v4H52v-4c-6-1-12-4-17-11z" />
      </g>
      <circle className="art-cream" cx="108" cy="90" r="10" />
      <path className="art-line art-cream-line art-fine" d="M122 70l5-7M112 70l2-9" />
    </>
  ),
  // HSK 2 · Food, shops, and colors: red lanterns.
  CP023: (
    <>
      <path className="art-line art-ink-line" d="M0 18q66 14 132 0" />
      <path className="art-line art-ink-line art-fine" d="M66 25v10M20 21v20M112 21v20" />
      <g className="art-orange">
        <ellipse cx="20" cy="56" rx="17" ry="14" />
        <ellipse cx="112" cy="56" rx="17" ry="14" />
      </g>
      <path className="art-gold" d="M12 40h16v4H12zM12 68h16v4H12zM104 40h16v4h-16zM104 68h16v4h-16z" />
      <path className="art-line art-gold-line art-fine" d="M20 72v12M112 72v12" />
      <ellipse className="art-raspberry" cx="66" cy="64" rx="36" ry="28" />
      <ellipse className="art-line art-pink-line art-fine" cx="66" cy="64" rx="19" ry="27" />
      <path className="art-line art-pink-line art-fine" d="M66 37v54" />
      <path className="art-gold" d="M50 33h32v7H50zM50 88h32v7H50z" />
      <path className="art-line art-gold-line" d="M58 97v13M66 97v18M74 97v13" />
    </>
  ),
  // HSK 2 · Getting around town: a pin on a city map.
  CP024: (
    <>
      <path className="art-cream" d="M0 62l44-14 44 14 44-14v72H0z" />
      <path className="art-shade" d="M44 48l44 14v58H44z" />
      <path className="art-line art-orange-line art-bold" d="M0 100l44-14 44 16 44-20" />
      <path className="art-line art-light-line" d="M20 58l14 56M108 58l-10 58" />
      <path className="art-raspberry" d="M66 98C48 74 42 64 42 50a24 24 0 0 1 48 0c0 14-6 24-24 48z" />
      <circle className="art-cream" cx="66" cy="50" r="9.5" />
    </>
  ),
  // HSK 2 · Coming and going: a path through a moon gate.
  CP025: (
    <>
      <path className="art-cream" d="M0 24h132v96H0z" />
      <path className="art-ink" d="M0 18h132v9H0z" />
      <circle className="art-raspberry" cx="66" cy="74" r="42" />
      <circle className="art-light" cx="66" cy="74" r="35" />
      <circle className="art-gold" cx="80" cy="60" r="10" />
      <path className="art-jade" d="M32 82q18-20 34-6t34-2a35 35 0 0 1-68 8z" />
      <path className="art-deep" d="M0 108h132v12H0z" />
      <path className="art-gold" d="M58 90h16l18 30H40z" />
    </>
  ),
  // HSK 2 · Studying and opinions: a light bulb over an open book.
  CP026: (
    <>
      <path className="art-deep" d="M0 108h132v12H0z" />
      <path className="art-line art-gold-line" d="M24 50H12M120 50h-12M34 26l-8-8M98 26l8-8" />
      <path className="art-gold" d="M66 14a29 29 0 0 1 16 53c-3 2-4 5-4 9H54c0-4-1-7-4-9a29 29 0 0 1 16-53z" />
      <path className="art-line art-ink-line art-fine" d="M58 74V54l8 6 8-6v20" />
      <path className="art-ink" d="M54 78h24v7H54z" />
      <path className="art-cream" d="M66 96C52 84 30 84 12 90v20c18-6 40-6 54 4 14-10 36-10 54-4V90c-18-6-40-6-54 6z" />
      <path className="art-line art-ink-line art-fine" d="M66 97v16" />
    </>
  ),
  // HSK 2 · Connectors and nuance: a bridge joining two banks.
  CP027: (
    <>
      <circle className="art-gold" cx="98" cy="38" r="15" />
      <path className="art-deep" d="M0 92h132v28H0z" />
      <path className="art-cream" d="M0 96V82c26 0 34-36 66-36s40 36 66 36v14h-32a34 30 0 0 0-68 0z" />
      <path className="art-raspberry" d="M0 82c26 0 34-36 66-36s40 36 66 36v-7c-22 0-32-36-66-36S22 75 0 75z" />
      <path className="art-line art-light-line art-fine" d="M40 104h52M52 112h28M8 106h16M108 106h16" />
    </>
  ),
  // Extra · More useful words: a hand of extra cards.
  CP028: (
    <>
      <path className="art-deep" d="M0 106q66-14 132 0v14H0z" />
      <rect className="art-raspberry" x="42" y="24" width="48" height="72" rx="8" transform="rotate(-28 66 110)" />
      <rect className="art-orange" x="42" y="24" width="48" height="72" rx="8" transform="rotate(28 66 110)" />
      <rect className="art-gold" x="42" y="22" width="48" height="74" rx="8" transform="rotate(-10 66 110)" />
      <rect className="art-cream" x="42" y="26" width="48" height="78" rx="8" transform="rotate(8 66 110)" />
      <path className="art-line art-raspberry-line art-huge" d="M74 50v24M62 62h24" transform="rotate(8 74 62)" />
    </>
  ),
};
