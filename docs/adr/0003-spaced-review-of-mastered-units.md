# ADR-0003: Spaced review of mastered units

Status: Accepted

## Context

Once a learner marked a Study Unit known it only reappeared if they opened Mastered themselves. Mastered vocabulary decays without retrieval practice, and the learner had no signal for which mastered units were fading.

The established schedulers differ mainly in what they ask of the learner. SM-2 (classic Anki) and FSRS (Anki's current default) both expect a graded answer such as Again, Hard, Good, or Easy, and FSRS also fits per-user memory parameters from a long review history. A Leitner system only needs a pass or fail: each pass moves a card to a box reviewed less often, and a fail sends it back to the start. Haoly asks one binary question after each reveal, so a Leitner-style ladder of expanding intervals matches the interface without adding rating buttons or model fitting.

## Decision

- A known unit becomes due when the interval for its review stage has passed since it was last marked known. The ladder lives in `REVIEW_INTERVAL_DAYS` in `src/lib/study.ts`; the last rung repeats.
- Units mastered from Study, and all mastery saved before this change, start at stage 0.
- Each new Study session sprinkles due units into the shuffled queue: one review after every `REVIEW_SPACING` regular cards, at least one in a non-empty session, at most `MAX_REVIEWS_PER_SESSION`. Most overdue units, relative to their interval, come first. When nothing else is left to study, a session of reviews alone is offered. Reviews that do not fit stay due.
- A review card is labelled as a review and answers like Mastered: the primary choice (Space) keeps it known and climbs one stage; the secondary choice moves it back to Study and resets its stage. Confirming a unit from Mastered before it is due keeps its stage. Skipping changes nothing.
- The Study count, the Pack-Opening Threshold, and the Mastered view are unchanged: due units remain known.

## Storage and compatibility

Progress gains one optional field, `reviewStage`, a positive integer stored only on known units. Stage 0 is stored by leaving the field out, so a first mastery writes exactly the document it wrote before, and existing local and Firebase progress keeps its meaning. `firestore.rules` accepts the field only on known units and within a bounded range; the rules must be deployed before the client that writes it. Older clients ignore the field when reading.
