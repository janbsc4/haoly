# ADR-0007: Study Days record progress over time

Status: Accepted

## Decision

The stats screen shows how a learner's cards, answers and memory change over up to six months. Progress only keeps each Study Unit's latest state, so every answer now also updates a Study Day: one small record per device and calendar day, with the number of answers, misses and recalls, and the known and learning totals after the last answer.

In Firestore they are `users/{uid}/studyDays/{day}_{source}`. `source` is a random name each browser or Mac makes up. Because no two devices write the same record, sync stays "the newer version of a record wins", and counts from two devices simply add up. For the totals of a day, the record written last counts. The name is renewed after signing out, starting over or deleting the account, so a day that starts again from zero cannot overwrite counts already sent.

The past is estimated once, right before the first answer that is recorded, from when each unit last changed and the review intervals it must have passed. Those points are saved with the source `estimate`; the screen says that they are an estimate, says "about" when it compares with one, and ignores them from the first recorded day on. Answers and the share remembered are never estimated: those graphs start empty.

The screen encourages: it only says how much was gained, never that something went down, and there are no streaks or goals, as the landing page promises.

## Why

- A log with one entry per answer would show more, but a diligent learner writes a hundred a day, and every device would have to read them all. A year of Study Days is at most 365 small documents per device.
- One shared record per day would need transactions or increments, which do not work offline.
- Computing the curve from progress every time, without records, gets worse as units are reviewed: each review erases when the unit was first mastered.

## Consequences

- `firestore.rules` must be deployed for Study Days to reach the account. Until then the web app keeps them on the device, retries quietly, and everything else syncs as before. The Mac app reads them together with the rest, so deploy the rules before releasing it.
- A Mac app from before this change deletes an account without deleting its Study Days. They hold only counts under a user ID that no longer exists.
- Undoing an answer on the Mac takes it out of its day, so a day's counts can go down; the rules only require a newer timestamp.
- The numbers are ported to Swift like the study rules (ADR 0006), so change both sides together.

## Verification

`tests/studyDays.test.ts`, `tests/stats.test.ts` and `tests/useStudyDays.test.tsx` cover recording, the numbers and sync; `tests/StatsScreen.test.tsx` drives the screen in the app; `tests/firestore.rules.test.ts` covers the rules. `StatsTests` in Swift reproduces the web's answers, and `npm run test:mac-sync` syncs days between two devices with the real rules.
