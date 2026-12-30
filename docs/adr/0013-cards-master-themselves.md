# ADR-0013: Cards master themselves after three days

Status: Accepted

## Decision

A Study Unit moves to Mastered by itself with its third day of **Got it** (`MASTERY_DAYS`), with no miss in between. Recalls on one day count once. The card gets a stamp and flies to Mastered with a short chime, which is silent when pronunciation is muted.

Marking a card by hand stays for words that the learner knew before Haoly: **I already know this**, in the card's menu. It also works before the answer is shown, and then records no Recall Rating.

Nothing on screen says how far a card is. A visible count would reward pressing Got it.

## Why

- Mastering by hand asked the learner to judge their own memory on every card. What they recalled on which days says it better.
- Different days, because a recall minutes after the last one shows little about tomorrow. `streak` cannot tell the two apart, so it is not enough.
- A card that was mastered too early comes back as a Spaced Review (ADR-0003), and forgetting it there returns it to Study.

## Storage and compatibility

Progress gains an optional list, `recallDays`: the learner's local days, as `YYYY-MM-DD`, on which a learning unit was recalled since its last miss. It holds at most two, since the third masters the unit, and is left out when empty or known. `firestore.rules` checks this, and must be deployed before the client that writes it.

- Units studied before this have no days, so they start counting from their next recall.
- An app from before this drops the days when it answers a card. That only delays the card's mastery, as when two devices answer apart and the newer answer wins.

## Consequences

This replaces the **Move to Mastered** button of ADR-0004. In Study the menu also holds Skip, and in every view the card's number and pack, so that the card itself only has the star, the menu and the answers. A mastered card still offers Move to Study next to its answers.

## Verification

`tests/studySession.test.ts` and `tests/learnerState.test.ts` cover the rule, and `tests/firestore.rules.test.ts` what the database accepts. The Swift tests replay the web's answers (`StudyRulesTests`). `tests/masteryMoment.test.ts` and the Linux window tests check that the animation leaves nothing behind.
