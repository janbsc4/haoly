# AGENTS.md

## What this is

Haoly turns personal Chinese class notes into flashcards. Static Astro site with a React study interface, hosted on GitHub Pages at the `haoly.app` custom domain, localized to Spanish and English. Content comes from personal class notes, completed with the HSK 3.0 level 1–2 words (2026 syllabus) they don't cover (`docs/hsk-vocabulary.md`); it is not an authoritative Mandarin reference.

## Architecture

`chino_flashcards.csv` is the dataset; `card_packs.json` and `card_pack_membership.csv` assign every card to exactly one pack. Astro validates all three at build time (`src/data/`), so malformed data fails the deploy instead of shipping.

Firestore stores learner state (progress, Study Days, favorites, Open Packs, Reset Boundary), never card content or chat transcripts. Léi runs on Cloudflare Workers, with private usage counters in a SQLite-backed Durable Object. The app works offline and as a guest without backend configuration; do not break guest mode when touching Firebase sync.

`chinese-knowledge.md` is generated from the CSV by `scripts/build_chinese_knowledge.mjs`. Never edit generated files; edit the source and rerun the generator. Tests diff committed generated files against generator output, so hand edits fail CI.

### Where things live

* Study app shell and tabs: `src/components/FlashcardApp.tsx`; card UI: `src/components/StudyCard.tsx`.
* What an answer, a skip or an opened pack does to a Study Session: `src/lib/studySession.ts`, pure and tested directly; the shell only saves the answer it returns and moves the focus. `StudySession.swift` is its port, and `StudyRulesTests` replays the walks that `scripts/build_mac_data.mjs` takes through it, so change both together.
* What a learner has studied and what their account has not received yet: `src/lib/learnerState.ts`, pure and tested directly, holds every rule for answers, favorites and packs, joining an account, and taking in other devices. `src/lib/localLearnerState.ts` saves it. `src/lib/syncEngine.ts` keeps an account and this browser in step, for progress, favorites, packs and Study Days alike, and reads only what changed since the last visit (ADR 0012). `src/lib/learnerModel.ts` holds who is studying: guests, signing in and out, starting over, deleting the account. `src/hooks/useProgressSync.ts` only connects it to React. What signing in does with a guest's study is the learner's choice (`src/lib/guestStudy.ts`, ADR 0010). `LearnerState.swift` is its Swift counterpart, not a line-by-line port; keep the outcomes the same.
* A card that masters itself (ADR 0013): the rule is `earnsMastery` in `src/lib/study.ts`; the stamp and the flight are `src/lib/masteryMoment.ts`, loaded lazily, and its sound is computed in `src/lib/chime.ts`, which `scripts/build_mac_data.mjs` also writes as a file for the apps. Theirs are `MasteryMoment.swift` and `linux/app/mastery.cpp`. Nothing on screen may count how far a card is. The card's menu, with its number and pack, is `src/components/CardMenu.tsx`.
* Léi chat UI: `src/components/Conversation.tsx` + `src/styles/conversation.css`; client and saved sessions: `src/lib/chatClient.ts`, `src/lib/conversation.ts`; request/reply schemas shared with the Worker: `shared/chat.ts`; backend: `worker/`.
* Listen tab (tone, pinyin and meaning drills): `src/components/ListeningDrills.tsx` + `src/styles/listening.css`, loaded lazily; rounds: `src/lib/listening.ts`; pinyin syllables, tone marks and sandhi: `src/lib/tones.ts`. It speaks through `src/lib/speech.ts` and stores nothing (ADR 0005).
* Reading aloud: `src/lib/speech.ts`. iPhones and iPads stay silent until the page is tapped, and a swipe does not count, so there the first tap anywhere turns the voice on and the sound button shows muted until then.
* Progress screen (graphs, opened from the study toolbar or the account menu, and from the sidebar in the Mac and Linux apps): `src/components/Stats.tsx` + `src/styles/stats.css`, loaded lazily; numbers: `src/lib/stats.ts`; copy: `src/lib/statsMessages.ts`. The Study Days behind it: rules `src/lib/studyDays.ts`, storage `src/lib/localStudyDays.ts`, sync with everything else in `src/lib/syncEngine.ts` (ADR 0007). The Mac's ports are `StudyDays.swift`, `Stats.swift` and `StatsView.swift`; `StatsTests` replays the web's answers.
* Mac app (Swift, macOS 26+): `mac/`, explained in `docs/mac-app.md`. `mac/build.sh` builds `Haoly.app`; `swift test --package-path mac` and `npm run test:mac-sync` check it. What the Mac and Linux apps do with the learner, session, account and chat is in the core's `LearnerModel`, `SessionModel`, `AccountModel` and `ChatModel`; an app adds only its interface and what its system offers. The Swift rules in `mac/Sources/HaolyCore/` are a port of the web app's: `scripts/build_mac_data.mjs` exports the cards, the copy and the web app's own answers, and the Swift tests must reproduce those answers, so change both sides together. The "Mac app" workflow (`.github/workflows/mac-app.yml`) runs all of it on a macOS runner; `.github/workflows/mac-release.yml` publishes a version. Download page and the folded section on the landing page (`src/components/NativeAppSection.astro`, shared with the Linux app): `src/lib/macMessages.ts`.
* Linux app (Qt 6 Widgets, AppImage): `linux/`, explained in `docs/linux-app.md`. It links the Mac app's `mac/Sources/HaolyCore/` through `linux/Sources/HaolyBridge/` (ADR 0008), so a change there reaches both apps. `linux/build.sh --test` builds and checks it in a container, as the "Linux app" workflow does; `.github/workflows/linux-release.yml` publishes a version, never as the latest release, and `src/lib/linuxMessages.ts` holds its section on the landing page and the version that installed apps update to (`linux/app/updater.cpp`, ADR 0011). Its Chinese voice comes with it and reads pinyin (`linux/app/voice.cpp`, ADR 0009). It leaves its look to the desktop: no style sheets, which `tests/linuxApp.test.ts` enforces along with its copy.
* Card texts by language: the study page carries only its own language, because the cards are most of what it weighs. `src/lib/cardTexts.ts` fills in the other from `/study/<locale>/cards.json`, a few seconds after the first card.
* Swiping the study card (a finger, or two on a trackpad): `src/lib/cardSwipeGestures.ts`, loaded lazily, follows the gesture and moves the card; `src/lib/cardSwipe.ts` decides when it counts, with the same rules and test cases as the Mac app's `CardSwipe.swift`, so change both together.
* Installed-app updates: `src/lib/appUpdate.ts`. A Home Screen app on iPhone resumes its old page instead of reloading, so the study page carries the build id (`src/lib/buildId.ts`, the deploy's commit) in `<meta name="haoly-build">`, `version.json` publishes the live one, and the page reloads on return when they differ. `scripts/validate_static_routes.mjs` fails the build if the two disagree. Never import `buildId.ts` from browser code: it would change every chunk hash on every deploy.
* The local preview has no Léi backend. To see chat bubbles, write a saved session (shape in `src/lib/conversation.ts`) to localStorage key `yuwenke:conversation:v1:guest:<locale>` and reload.
* Styles: color and font tokens in `src/styles/brand.css`; app styles in `src/styles/global.css` (late rules near the end override earlier ones for the same selector).
* Landing page: `src/components/NoBsLanding.astro`, rendered by `src/pages/index.astro` (`locale="both"`), `src/pages/es/index.astro`, and `src/pages/en/index.astro`; styles only in `src/styles/landing.css`. Its motion is CSS in the same file, plus `src/lib/landingMotion.ts` for scroll reveals (`data-reveal`) and sliding `<details>`; all of it stops under reduced motion.
* UI copy per locale: `src/lib/messages.ts`, `src/lib/chatMessages.ts`, `src/lib/listeningMessages.ts`, `src/lib/statsMessages.ts`.
* Pack images: every pack is a red envelope with its Hanzi on a seal (`src/components/PackEnvelope.tsx` + `src/styles/packs.css`, shared by the app and the landing page) and one scene per pack ID in `src/components/packArt.tsx`, loaded lazily. A new pack needs a scene drawn only with the `art-*` palette classes; `tests/packArt.test.tsx` enforces both.
* Logo: `src/assets/haoly-logo.svg` (the same envelope, sealed with 好) is the source; `npm run build:icons` renders the PNG icons, `favicon.ico`, the social preview `og.jpg` (from `src/assets/haoly-og.svg`) in `public/`, and the background of the Mac download's window (from `src/assets/haoly-disk-image.svg`) in `mac/DiskImage/`. All text in them is outlined, so any machine renders them alike.

## Card identity and packs

Card IDs (`FC001`, ...) and pack IDs (`CP001`, ...) are stable identifiers referenced by saved user progress. Append new cards and packs at the end; never reorder or remove existing entries. Identity changes are migrations, not edits. `scripts/build_flashcards.mjs` refuses to shrink the dataset or renumber, and requires complete English content per card.

Catalog order controls recommendation priority only; the first pack is the default.

Pinyin must split into one syllable per Chinese character, since the Listen tab's tone drills line them up; `tests/tones.test.ts` enforces it. Cards with Latin names and erhua (这儿 *zhèr*) are exempt and only get meaning rounds.

The HSK 1–2 cards (FC247–FC622, tagged `hsk1` or `hsk2`, packs CP012–CP027) follow the class-note cards, then the untagged extra pack CP028 (FC623–FC638) with the HSK 2.0 words the 2026 lists dropped. `tests/hskVocabulary.test.ts` holds the word lists and fails if a listed word loses its card, a card carries the wrong level, or two word cards share a Hanzi. New class-note cards still append at the end.

## Proper names

The `nombres_propios` CSV field holds semicolon-separated exact forms (Hanzi, pinyin, Spanish, English) that the interface renders in lilac. Keep study text plain; register every displayed form in `properNamesById` in `scripts/build_flashcards.mjs` instead of adding markup.

## Concept cards

Cards with `tipo: concepto` test the rule itself, not a translation: Spanish question in `espanol`, Spanish answer in `explicacion`, one Spanish-to-Spanish study unit, no reverse direction. Hanzi, pinyin, and examples are supporting reference.

Review every card as a complete learning unit: prompt, answer, explanation, and examples must stay natural and mutually consistent.

## Development

Node.js 22.13+ is required. Commands live in `package.json`. The husky `pre-push` hook runs lint, typecheck, and tests; CI is the unskippable layer and runs the same checks on pull requests before deploying. The hook also appends each test run, passing or failing, to the gitignored `.test-history/runs.jsonl` (`scripts/record_test_run.mjs`), a local record of which tests fail and how often.

For visual QA, build and serve the real routes, then screenshot `/` and `/study/<locale>/`. Astro moves to the next free port if 4321 is taken, so read the port from its output. Prefer `localhost` when the browser can reach it: an IP origin over plain HTTP is not a secure context, so `crypto.randomUUID` is missing and the Converse tab crashes. `--host` exposes the server for browsers that can only reach the machine by IP:

```
npm run build && npm run preview -- --host 0.0.0.0 --port 4321
```

`npm run build` ends with `scripts/validate_bundle_budget.mjs`, which caps the gzip size of the `FlashcardApp` chunk and of all JavaScript `/study/es/` loads before the first card (the island, React, and every static import; lazy `import()` chunks are excluded), and of the page itself, which is mostly the cards. It also checks that the page preloads those scripts, which `scripts/preload_study_scripts.mjs` adds at the end of the build. Keep rarely used features behind `lazy()` or `import()` rather than raising the ceiling.

Glitches that last only an animation in a phone browser need a recording. The manually triggered "Phone browser check" workflow (`.github/workflows/phone-browsers.yml`) builds the given commits and records each in Safari on an iPhone simulator (macOS runner, `scripts/ios_safari_check.mjs`) and in Chrome on an Android emulator (Linux runner, `scripts/android_chrome_check.mjs`). Both run the scenario in `scripts/phone_check.mjs`: switch through the tabs from a slightly scrolled page, at normal speed and with view transitions slowed down. Each artifact holds the video, every recorded frame (both recorders write one only when the screen changes) and contact sheets of them in order. It reports only; nothing fails on what the video shows. It also runs on pull requests that change it.

`npm test` excludes `tests/firestore.rules.test.ts` and `tests/syncEngine.rules.test.ts` (the web's sync against the real rules), which need Java 21 and the Firestore emulator; run them with `npm run test:rules`, or both suites with `npm run test:all`.

Unless otherwise stated build and ship directly on main.

## Truth is the code

The repository, not prose, is the authority on how things work. Documentation explains; executable checks adjudicate.

* Every rule that matters must be mechanically enforceable.
* When you introduce or tighten an invariant, add its guardian in the same change.
* When documentation and code disagree, the code wins. Update the documentation in the same change.
* Prefer checks that fail with expected-versus-actual messages over checks that require human judgment.
* Fix the cheapest failing check first: lint, then typecheck, then unit tests, then build and deploy gates.
* Keep changes small and single-purpose so a mistake is cheap to revert.
* Treat tests as executable examples of intended use, and name them accordingly.

## Engineering priorities

1. User experience first: fast, responsive, lightweight. Optimize perceived performance; avoid unnecessary re-renders, bundle size, and network requests.
2. A clean interface: Jan values it highly, and explanation texts keep sneaking in. Do not add text that explains the interface, how a feature works or where a number comes from. A text stays only if it does something important: learners need it to act, to know what happens to their data, or to understand an error or an empty screen. When in doubt, leave it out; if a screen needs explaining, make the screen clearer instead.
3. Readability: clear names, small focused functions, explicit logic. Comments explain why, not what.
4. Simplicity: the simplest correct solution; no speculative abstractions or dependencies. Follow YAGNI principles.

If a feature requires significant architectural complexity, stop and explain why, what alternatives exist, and the trade-offs before building it. Prefer consistency with the existing codebase; keep changes small and single-purpose so mistakes are cheap to revert.

## Agent skills

* Issues and PRDs: GitHub Issues, see `docs/agents/issue-tracker.md`.
* Domain docs: single-context layout, see `docs/agents/domain.md`.
* End commit messages with the model name that implemented the feature, like "GLM-5.3-Flash"
