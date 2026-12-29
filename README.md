# Haoly

Haoly is a personal experiment with notes from my Chinese class. It explores how class material can become structured study data and a small, useful flashcard app.

The content combines Mandarin characters, pinyin, Spanish meanings, explanations, examples, grammar ideas, and cultural notes. It is based on personal class notes, completed with the HSK 3.0 level 1–2 words (2026 syllabus) the notes don't cover ([sources](docs/hsk-vocabulary.md)), and is not intended to be an authoritative Mandarin reference.

## The app

The site is a static Astro app with one React study interface. It can be hosted for free on GitHub Pages at:

`https://haoly.app/`

It includes:

- 638 source cards and 1,248 study units: 246 from class notes, 376 that complete the HSK 1–2 word lists, and 16 older HSK 2.0 words kept as extras;
- a combined `Estudiar` queue for new and learning cards, plus `Dominadas` and `Favoritas` modes;
- Mandarin → Spanish and Spanish → Mandarin prompts, with pinyin under Mandarin prompts unless turned off in the profile menu;
- Spanish question-and-answer prompts for concept rules;
- search by characters, pinyin, Spanish, explanations, and tags;
- topic and card-type filters;
- shuffled sessions without repetition;
- lilac highlighting for proper names across Hanzi, pinyin, and Spanish;
- an in-app guide explaining the study flow and visual conventions;
- twenty-eight editable card packs for progressive discovery: sixteen for HSK 1–2 and one of extras;
- a progress screen, opened from the study toolbar or the account menu (in the Mac and Linux apps, from the sidebar), with graphs of mastered cards, weekly answers, cards remembered, and packs;
- guest progress, daily records, favorites, and open packs in local storage;
- optional Google or email sign-in, account settings, account deletion and Firestore synchronization for study state;
- a privacy policy in Spanish and English at `/es/privacy/` and `/en/privacy/`.
- an `Escucha` tab with listening drills on the device's Chinese voice: name the tones you hear, pick the pinyin from tone variants, or pick the meaning;
- an optional Converse mode with Léi, using each learner's vocabulary and a privately hosted inference key.

The flashcard content and pack membership are compiled from repository files during the build. Firestore stores each user's progress, daily records, card-level favorites, open packs, and reset boundary. Léi runs on Cloudflare Workers with private usage counters in a SQLite-backed Durable Object. Card content and chat transcripts stay outside Firestore.

To enable conversation, follow [the backend and API key setup](docs/conversation.md). The backend is optional and deploys separately from GitHub Pages.

Native apps share the cards, accounts and Léi: [for Mac](docs/mac-app.md) and [for Linux](docs/linux-app.md).

## Project files

- `chino_flashcards.csv` — the structured dataset of class-note and HSK 1–2 cards.
- `card_packs.json` — the ordered Card Pack catalog.
- `card_pack_membership.csv` — the single Card Pack assignment for every Source Flashcard.
- `scripts/build_flashcards.mjs` — regenerates the CSV from its maintained source rows.
- `src/` — the Astro page, React interface, study logic, and persistence services.
- `firestore.rules` — owner-only validation rules for synchronized study state.
- `tests/` — CSV, study-domain, component, storage, and Firestore rules tests.
- `Notas Clase Chino Lei.pdf` — the original local notes, intentionally excluded from Git.

## Local development

Node.js 22.13 or newer is required.

```sh
npm install
npm run dev
```

Astro serves the project from the site root of `haoly.app`. Useful checks are:

```sh
npm test
npm run check
npm run build
```

Firestore rule tests additionally require Java 21:

```sh
npm run test:rules
```

## Regenerating the dataset

```sh
npm install
node scripts/build_flashcards.mjs
```

Each authored row starts with its explicit `FC` ID. The generator rejects reordered, removed, or renumbered rows because saved progress uses those IDs. Existing cards must not be reordered or removed; append new rows at the end. A deliberate identity migration should update both the data and affected progress records.

The `nombres_propios` column contains semicolon-separated literal forms that should be highlighted as proper names. The maintained annotations live in `properNamesById` inside the build script; the underlying study text stays unchanged so search and card identity remain stable.

## Optional Firebase synchronization

The app works completely as a guest when Firebase is not configured. Progress statuses, card-level favorites, and open packs use offline outboxes and synchronize after sign-in. To add account synchronization:

1. Create a Firebase project and a Web App.
2. Enable Google and Email/Password in Authentication → Sign-in method. Leave "Email link (passwordless sign-in)" off.
3. In Authentication → Templates, set the sender name and review the verification and password reset emails. The app sets each email's language to the learner's locale, so add Spanish and English templates if you customize them.
4. Add `haoly.app`, `localhost`, and `127.0.0.1` as authorized domains. Verification and reset emails link back to `/study/<locale>/`, which needs the domain to be authorized.
5. Create a Firestore database.
6. Copy `.env.example` to `.env` and fill in the public web configuration.
7. Deploy the security rules separately from GitHub Pages, and deploy the Worker (`npm run deploy:chat`), which refuses Léi to password accounts whose email is not verified:

```sh
firebase login
firebase deploy --only firestore:rules --project YOUR_PROJECT_ID
```

### Deleting accounts

Account settings can delete an account. The browser first requires a sign-in from the last few minutes, then writes `users/{uid}/state/deletion` (only a server timestamp) together with the deletion of `users/{uid}/state/cardPacks` in one batch, deletes progress, daily records and favorites, and finally deletes the Firebase user. `firestore.rules` lets the pack state be deleted only alongside that marker, never lets clients delete the marker, and refuses study writes from any session that signed in before the marker's timestamp. A device that is still signed in therefore cannot recreate the data, while the learner can sign in again and start clean if removing the Firebase user failed.

### Local Firebase emulators

To try sign-up, email verification and deletion without a Firebase project, run the Auth and Firestore emulators and point the dev server at them:

```sh
npx firebase emulators:start --project demo-yuwenke --only auth,firestore
```

In `.env`, use any non-empty placeholders for the `PUBLIC_FIREBASE_*` values and set `PUBLIC_FIREBASE_EMULATORS=true`, then run `npm run dev`. The connection exists only in the dev server: `import.meta.env.DEV` is false in production builds, which drop it. Emulator emails are not sent; read the verification and reset links from `http://127.0.0.1:9099/emulator/v1/projects/demo-yuwenke/oobCodes`.

Firebase web configuration values are public by design. Authentication and `firestore.rules` protect user data. Google authentication uses a popup because redirect helpers are not reliably available from a GitHub Pages project subpath.

## GitHub Pages deployment

The workflow in `.github/workflows/deploy.yml` tests and builds every push to `main`, then publishes `dist` with GitHub Pages.

In the GitHub repository:

1. Select **GitHub Actions** as the Pages source.
2. Add these repository variables under Settings → Secrets and variables → Actions:

   - `PUBLIC_FIREBASE_API_KEY`
   - `PUBLIC_FIREBASE_AUTH_DOMAIN`
   - `PUBLIC_FIREBASE_PROJECT_ID`
   - `PUBLIC_FIREBASE_STORAGE_BUCKET`
   - `PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
   - `PUBLIC_FIREBASE_APP_ID`

Leave them unset for a guest-only deployment.
