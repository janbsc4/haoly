# ADR-0010: Choosing what signing in keeps

Status: Accepted

## Decision

Before a guest who has studied signs in, every Haoly app says that their progress will be saved to the account, and asks what to do if the account already has progress of its own:

- **Combine both**, chosen from the start. The latest answer for each Study Unit counts, and Open Packs add up.
- **Keep only the account's.** What was studied on this device is deleted.

An account without progress always receives the guest's, whatever was chosen. Creating an account therefore asks nothing.

## Why

- Signing in always combined both, but nothing said so. Someone who had let another person study on their device could not keep that apart.
- The question comes before the credentials because the learner should know what will happen before it does. The app cannot know yet whether the account has progress, so the question says "if".
- There is no "keep only this device's". It would erase what other devices studied, from a dialog that is about saving progress. An Account Reset does that on purpose, with a warning of its own.

## Consequences

- The web hears what the account has only after signing in, perhaps on a later visit. Until then it keeps the choice and the guest's study on the device (`src/lib/guestStudy.ts`), and shows only the account's.
- The Mac and Linux apps read the account before they switch to it, so they decide at once (`SyncEngine.join`).

## Verification

`tests/useProgressSync.test.tsx` and `tests/SignInDialog.test.tsx` cover the web, `ModelTests.swift` the rule that the Mac and Linux apps share, and `linux/app/tests/windowtests.cpp` the question on Linux.
