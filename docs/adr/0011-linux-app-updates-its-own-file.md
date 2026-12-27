# ADR-0011: The Linux app updates its own file

Status: Accepted

## Decision

A released Linux app downloads newer versions by itself and replaces its own AppImage. The new version runs from the next launch. It only accepts a file that is signed with the key of the Mac app's updates, that starts on this computer, and that is the version the website offers.

Installed apps learn of a version from haoly.app, not from GitHub's releases.

## Why

- An AppImage has no package manager behind it. Without this, people stay on old versions, as the Mac app's do not (ADR 0006).
- AppImageUpdate and zsync download only what changed, but they are one more program to ship, and their check of signatures is optional. The whole file is 123 MB.
- The signature protects learners if someone else can publish a release or change the website. OpenSSL, which checks it, is already on every system that the app supports.
- One key instead of two leaves less to lose and nothing new to set up. A leaked key would affect both apps in either case, because both are kept in the same place.
- With the website as the source, a release can be tried before anyone gets it.

## Consequences

- Losing the key ends updates for both apps.
- Each update downloads the whole app, also on a metered connection.
- An app in a folder that the learner cannot write to, such as `/opt`, stays as it is.
- Versions up to 0.1.2 cannot do this and have to be replaced by hand once.

## Verification

`AppUpdateTests` covers what gets downloaded. `linux/app/tests/windowtests.cpp` checks that forged, unsigned and older files are refused, and that no other app's AppImage is touched. `tests/linuxApp.test.ts` checks that releases are signed and that the website publishes what the app reads.
