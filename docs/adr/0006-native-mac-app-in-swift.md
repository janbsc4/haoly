# ADR-0006: The Mac app is native Swift, and works without an Apple developer membership

Status: Accepted

## Decision

Haoly for Mac is a separate app in Swift, in `mac/`, for macOS 26 or later. The study screen is AppKit with Core Animation; screens that change rarely are SwiftUI. It talks to Firebase and the Worker over plain HTTPS, without Firebase's SDK.

The study rules are ported, not shared. `scripts/build_mac_data.mjs` exports the web app's own answers, and the Swift tests must reproduce them.

Everything the app needs works with ad-hoc signing, because Haoly has no Apple Developer membership and may never get one. `docs/mac-app.md` lists what was chosen for each need.

## Why

- The app exists to be faster and more at home on a Mac than the website. Text, Chinese input, VoiceOver, menus and speech come from macOS; other frameworks redraw them or show the website in a browser view.
- A shared Rust core was considered. Building a session takes half a millisecond in TypeScript, so a faster language has nothing to win, and it would add a second language and a bridge. It becomes worth another look if Windows or Android apps are planned. (The Linux app shares this Swift core instead: ADR 0008.)
- Firebase's Mac SDK is a beta and brings gRPC with it. The cost of leaving it out is no live push: changes from another device arrive when the app opens, comes back to the front or saves.
- The first version of the study screen was SwiftUI. Revealing a card kept the main thread busy for 29 to 40 ms, most of it in views around the card; in AppKit it takes under 1 ms.

## Consequences

- A change to the study rules, the copy or the progress format has to be made on both sides. The "Mac app" workflow fails when only one side changes.
- Installed versions can be months old, so `firestore.rules` and the Worker must keep accepting what released versions send.
- People have to allow the app in System Settings the first time they open it.

## Verification

`swift test --package-path mac` checks the rules, saved state, drills and chat. `npm run test:mac-sync` runs accounts and sync against the emulators with the real rules. The "Mac app" workflow builds the app and runs both.
