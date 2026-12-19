# ADR-0005: Listening drills are a separate, session-only mode

Status: Accepted

## Decision

Add a Listen tab beside Converse. A Listening Drill plays ten words or phrases from the learner's Open Packs through the device's speech synthesis, the same voice Study uses, and asks one of three questions: which tones were heard, which pinyin was heard (the wrong options are the same syllables with one tone changed), or what it means. Cards already met in Study come first; concept cards never appear, because they test a rule rather than a sound.

Drills keep their score for the session only and write nothing to local storage or Firestore. Study progress stays the record of what a learner knows; a drill reads it to choose cards but never marks a unit learning or known.

Both the written tones and the Spoken Tones count as right, since speech synthesis applies third-tone sandhi (nǐ hǎo comes out as ní hǎo) and the learner should be graded on what they hear. The dataset already writes the tone changes of 一 and 不, so only the third-tone rule is computed. Tones and pinyin rounds use only words of up to four syllables whose pinyin splits into one syllable per character, and skip particles that start on a neutral tone (们, 吗, 呢, 的), which speech synthesis reads alone with an arbitrary full tone.

## Why

- Study only tests reading. Tones are the hardest part of Mandarin, and distinguishing them by ear is a separate skill from recalling them while reading.
- A separate mode keeps the Study queue, its directions and its progress schema unchanged, so no Firestore rules, migrations or sync changes are needed, and guest mode keeps working offline.
- Recording drill results would need a new progress field and rules; that waits until session-only drills show what is worth keeping. A likely next step is to count a missed listening round as a missed recall once recall ratings exist.

## Verification

`tests/tones.test.ts` covers syllable splitting, tone marks, sandhi, and checks that every card spoken only in Chinese characters lines up one syllable per character. `tests/listening.test.ts` covers card selection, options and grading. `tests/ListeningDrills.test.tsx` drives the tab in the app, including muted pronunciation, a browser without speech, and a device without a Chinese voice. The panel loads lazily, so the study page's eager JavaScript budget is unaffected.
