# The Mac app

A native app for macOS 26 or later, in Swift, with everything the web app has. It shares the cards, the copy, the accounts and Léi with the web, not the code.

## How it is put together

* `mac/Sources/HaolyCore/` has no interface: study rules, saved state, drills, accounts, sync, Léi and content updates. It also builds on Linux, so most of it can be tested without a Mac.
* Four models in the core hold what an app does with those rules, for this app and the Linux one: `LearnerModel` (who is studying, and saving it), `SessionModel` (the session on screen, its filter, and what an undo goes back to), `AccountModel` (signing in and out, syncing) and `ChatModel` (the conversation with Léi). `ModelTests.swift` runs them against a pretend Firebase and a pretend Léi.
* `mac/Sources/Haoly/` is the app. The study screen is AppKit and Core Animation, because SwiftUI spent most of a frame updating the views around the card on each reveal. The other screens are SwiftUI and exist only while they are open. The graphs in `StatsView` are drawn by hand so that they look like the web's. `CardSwipe` in the core decides when a trackpad swipe over the card counts; `StudyCardView` moves the card. `MasteryMoment` flies a picture of a mastered card to the sidebar, in a window of its own over this one. `Dragging.swift` holds what can be dragged; `MainWindowController` decides what each screen in the sidebar takes.
* `Learner` adds the preferences and the voice to the core's `LearnerModel`, and every window shares it. Each window has a `StudyModel` with its own screen, undo and `SessionModel`, which hears from `LearnerModel` when the progress changed anywhere. `Windows` keeps the open windows and what they share, such as the menu bar and the conversation with Léi.
* `scripts/build_mac_data.mjs` exports cards, copy, pictures and packs from the web app's own sources, plus the web rules' answers that the Swift tests must reproduce. Nothing in the app repeats a web string.
* `npm run build` publishes the same cards and copy under `/mac-app/`. An installed app downloads them when they are newer than its own (`ContentStore.swift`) and uses them from its next launch, so new cards need no new version. It refuses content that it cannot read or that drops a card.
* Accounts and sync use Firebase's public web interfaces instead of its SDK, which keeps the app small and quick to launch. `npm run test:mac-sync` runs them against the emulators with the real `firestore.rules`.

`Haoly.app` takes two arguments for checking a change; neither touches the learner's data. `-measure <file.json>` times launch, reveal and next card on this Mac. `-tour <folder>` saves a picture of each screen in both languages, and lets a card master itself on the way. Run either with `open -n mac/build/Haoly.app --args …`.

## Without an Apple developer membership

The app is signed ad hoc, so everything here works without a paid membership:

| Need | Choice |
| --- | --- |
| Installing | macOS stops the app the first time. The download page (`/es/mac/`, `/en/mac/`) explains **Open Anyway**. |
| Keeping the sign-in | A file encrypted with a Secure Enclave key (`SealedSecret.swift`). The Keychain would ask for permission after every update, because it knows an ad-hoc signed app only by its exact build. |
| Google | The system's sign-in window with an OAuth client of the iOS type, which needs no secret and no Apple account. |
| Reminders | Local notifications. Push would need a membership. |
| Updates | [Sparkle](https://sparkle-project.org) accepts updates signed with our own key. |

With a membership, sign with a Developer ID and notarize in `mac-release.yml`, and drop the opening steps from the page. Nothing else has to change.

## Setting up releases, once

1. **Update key.** On a Mac, after `mac/build.sh`, run `mac/.build/artifacts/sparkle/Sparkle/bin/generate_keys`. It keeps the private key in the login keychain and prints the public one. Export the private key with `generate_keys -x key.txt`, save it as the repository secret `MAC_UPDATE_PRIVATE_KEY`, save the public key as the repository variable `MAC_UPDATE_PUBLIC_KEY`, and delete `key.txt`. Keep a copy somewhere safe: without this key, installed apps can never be updated again. The Linux app is signed with the same key.
2. **Google.** In the Firebase project settings, add an Apple app with bundle ID `app.haoly.mac`, and save the `CLIENT_ID` of its `GoogleService-Info.plist` as the repository variable `PUBLIC_MAC_GOOGLE_CLIENT_ID`. It is not a secret. A build without it hides the Google button, and people who only sign in with Google on the web cannot sign in on the Mac.
3. **Worker.** Deploy it (`npm run deploy:chat`), so that guests on the Mac app can talk to Léi.

## Releasing a version

Run the **Release the Mac app** workflow from `main` with a version number higher than the last. It builds the app for Apple silicon and Intel, puts it into a disk image (`mac/disk_image.sh`; the look of its window is in `mac/DiskImage/settings.py` and `src/assets/haoly-disk-image.svg`), and publishes `Haoly.dmg` and the update feed `appcast.xml` as a GitHub release marked latest. Versions below 1.0 are called beta in the release's title; the landing page and the download page say so in `src/lib/macMessages.ts`. The download page and installed apps always read the latest release, so do not mark any other release of this repository as latest.
