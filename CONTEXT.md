# Haoly Study

Haoly turns authored Mandarin learning material into directional cards and controls which material each learner can discover and practise.

## Learning material

**Source Flashcard**:
One authored content record identified by a stable FC ID and used to generate one or more Study Units.
_Avoid_: User-facing card, Study Unit

**Study Unit**:
One user-facing directional card generated from a Source Flashcard, or the single Spanish-to-Spanish card generated for a concept.
_Avoid_: Source card, CSV row

**Card Pack**:
An editable grouping of Source Flashcards that controls which Study Units a learner can discover.
_Avoid_: Batch, deck, set

**Pack Membership**:
The single assignment of a Source Flashcard to one Card Pack.
_Avoid_: Pack tag, pack field

**Pack Catalog**:
The ordered collection of Card Pack identities and descriptions.
_Avoid_: Pack Membership, deck list

**Pack Order**:
The author-controlled order whose first Card Pack is the current default and whose remaining order prioritizes suggestions.
_Avoid_: Unlock order, required sequence

## Learner state

**Open Pack**:
A Card Pack whose unseen Study Units are available to a learner in Study.
_Avoid_: Active pack, enabled pack

**Study Queue**:
Unseen Study Units from Open Packs together with units whose saved status is learning, with occasional Spaced Reviews mixed in. Known units appear in Mastered. Existing learning units remain available even if pack membership changes.
_Avoid_: Discovery deck, new-card list

**Study Session**:
One pass through the cards of a view, from the first card to its summary: the queue, the card on screen, whether its answer is shown, and the counts so far. It lasts until the learner changes view or filters, or starts another.
_Avoid_: Study Queue, round

**Spaced Review**:
A known Study Unit whose review interval has passed, sprinkled into a Study session so mastered material is retrieved again before it fades. Confirming it lengthens the next interval; forgetting it returns it to learning.
_Avoid_: Relearning, due card

**Recall Rating**:
The learner's answer, after revealing a Study card, to whether they got it. Misses bring a unit back later in the session and earlier in future sessions; recalls in a row push it later.
_Avoid_: Ease, grade, difficulty button

**Earned Mastery**:
A learning Study Unit becoming known by itself, because it was recalled on three different days with no miss in between. The learner can also say that they already know a card.
_Avoid_: Level up, graduation, streak

**Study Day**:
What one device recorded on one calendar day: how many units were answered, missed and recalled, and how many were known and learning after the last answer. Counts from several devices add up; the totals come from the device used last. The weeks before a learner's first Study Day are estimated once from their saved progress.
_Avoid_: Streak, daily goal, activity log

**Skipped Unit**:
A Study Unit bypassed during the current Study session without changing durable progress.
_Avoid_: Skipped status, deferred card

**Pack-Opening Threshold**:
The point at which at least 80% of all Study Units in Open Packs are in Dominadas.
_Avoid_: Pack completion, exhausted pack

**Pack Suggestion**:
A card-shaped prompt that recommends an unopened Card Pack without restricting which pack the learner may choose.
_Avoid_: Unlock card, required pack

**Packs Panel**:
The interface where a learner can inspect all Card Packs and open any unopened pack.
_Avoid_: Pack settings, deck picker

**Account Reset**:
An explicit destructive action that returns a learner's study state to its new-user defaults.
_Avoid_: Close all packs, restart pack

**Reset Boundary**:
The authoritative point after which older synchronized study state must not be restored to an account. What was studied after it still counts, also as a guest or on a device that had not heard of it yet.
_Avoid_: Clear request, sign-out

**Pack-State Migration**:
The one-time inference of Open Packs for learners whose study state predates persisted pack state.
_Avoid_: Pack reset, forced opening

## Practice

**Listening Drill**:
A short session in the Listen tab where the learner hears a word or phrase from their Open Packs and names its tones, picks its pinyin among tone variants, or picks its meaning. Drills read progress to prefer material already met in Study but never change it.
_Avoid_: Listening card, audio quiz, Study Unit

**Spoken Tones**:
The tones of a word as said aloud, after third-tone sandhi (nǐ hǎo is said ní hǎo). A Listening Drill accepts either the written or the spoken tones.
_Avoid_: Real tones, corrected tones
