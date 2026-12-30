# ADR-0012: One sync engine on the web, which reads only what changed

Status: Accepted

## Decision

`src/lib/syncEngine.ts` syncs a signed-in learner's progress, favorites, open packs and Study Days on the web, as `SyncEngine.swift` does in the Mac and Linux apps. One engine lasts from signing in until signing out, and knows nothing of React. The rules for joining two devices stay in `src/lib/learnerState.ts`.

A browser remembers a cursor for each kind of entry: the newest `serverUpdatedAt` it has read. The next visit listens only from there on, less one minute, because a write can become visible a moment after a later one. Without a cursor it reads everything, as on the first visit and after signing out.

## Why

- Two syncs ran side by side, one for Study Days and one for the rest, coordinated by about a dozen flags inside React hooks. Two bugs that lost answers came from there.
- Every visit read all of a learner's records, up to 1,248 for someone who has studied everything. Each one counts against Firestore's daily quota.
- Firestore's own offline cache would save the same reads, but it adds to what a learner downloads and keeps a second copy of what this browser already saves.

## Consequences

- The cursor is saved inside the same stored text as the entries it is about. A tab that overwrites newer entries also takes the cursor back, and entries the browser had no room for are asked for again.
- What a listener leaves out is not gone. Only an entry from after the listener's start that the account lacks is sent again.
- A filtered listener does not say what was deleted before it started. Only an Account Reset deletes entries of an account that goes on, and the Reset Boundary, which is always read, drops those. Deleting entries in any other way needs a mark that stays, like a favorite set to false.
- Entries from beyond a reset this browser has not heard of are ignored and do not move the cursor.
- Entries that this version of the site cannot read are skipped for good. A version that learns to read more has to ignore the cursors saved before it.

## Verification

`tests/learnerState.test.ts` plays random study, visits and resets on two devices that read only what changed. `tests/syncEngine.test.ts` covers the cursor, storage that fails, several tabs, and Study Days. `tests/syncEngine.rules.test.ts` counts what a returning browser reads from the Firestore emulator, with the real rules.
