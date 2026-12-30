# ADR-0004: One question to find hard cards

Status: Accepted

## Context

Study shuffled every eligible unit with the same weight, so a card the learner kept forgetting was no more likely to come up than one they found easy. "Continue" also hid whether the learner had actually recalled the answer.

Spaced repetition systems learn difficulty from the learner's answers, but they differ in how much they ask. SM-2 and FSRS use four grades (Again, Hard, Good, Easy). Anki users often grade pass/fail only, and FSRS still schedules well from that, because the miss/recall signal carries most of the information. Duolingo's half-life regression predicts forgetting from counts of correct and incorrect answers. Successive relearning research (Rawson and Dunlosky) finds that retrieving a missed item again later in the same session, then across sessions, is what makes it stick. Haoly does not need a full scheduler for learning cards: it needs hard cards to come back sooner.

## Decision

- After revealing a Study card the learner answers one question: **Missed it** (key 1), **Got it** (Space), or the existing **Move to Mastered** (key 2), which still marks it known. (ADR-0013 lets cards master themselves, and moves this into the card's menu.)
- Each unit stores `lapses` (misses, including failed reviews) and `streak` (recalls in a row since the last miss).
- A miss brings the unit back `RELEARN_GAP` cards later in the same session, or after the last card when fewer remain, at most `MAX_RELEARNS_PER_SESSION` extra times, so one hard card cannot take over a session. A unit missed on the very last card is not queued again, since it would come straight back; its lapse pulls it forward next session.
- New sessions order units by a weighted shuffle (Efraimidis and Spirakis): weight is `(1 + lapses) / 2^streak`, with both counts capped (`difficultyWeight` in `src/lib/study.ts`). Unseen units weigh 1, often-missed units come early, units recalled repeatedly drift later. Every unit can still land anywhere, so sessions stay varied.
- A sprinkled review answered with Move to Study counts as a miss and becomes an ordinary Study card for the rest of the session, asking the same question as any other. A confirmed review is counted on its own line of the Study summary. The Mastered view rates in the same way and keeps its own summary. Favorites keeps its status-only buttons and records no rating.
- Opening a pack mid-session still reshuffles the rest of the queue uniformly (ADR-0002), which drops the weighting and the relearning gap until the next session. That trade-off keeps pack opening simple.
- The count cap (`MAX_STORED_COUNT`) must equal the bound in `firestore.rules`; `tests/recallDifficulty.test.ts` checks both.

## Storage and compatibility

Progress gains two optional positive integers, `lapses` and `streak`. A count of 0 is stored by leaving the field out, so units nobody has rated keep their existing documents. `firestore.rules` bounds both counts, and must be deployed before the client that writes them, together with ADR-0003's `reviewStage`.
