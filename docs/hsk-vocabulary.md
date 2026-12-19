# HSK 1–2 vocabulary

Haoly's class-note cards (FC001–FC246) are followed by cards for every word of
the HSK 2.0 level 1 and level 2 lists that the notes do not already teach
(FC247–FC464), grouped into the packs CP012–CP021. Each of these cards is tagged
`hsk1` or `hsk2`, so learners can also find them with the search box.

## Source

- Word list and pinyin readings: [complete-hsk-vocabulary](https://github.com/drkameleon/complete-hsk-vocabulary)
  by Yanis Zafirópulos, file `complete.json` at commit `7ac65bf1a6387d35f1ade478906172a19311c7f9`,
  entries whose `level` contains `old-1` or `old-2` (150 and 147 words).
  Its HSK 2.0 lists come from [clem109/hsk-vocabulary](https://github.com/clem109/hsk-vocabulary) (MIT),
  and its readings and definitions from [CC-CEDICT](https://www.mdbg.net/chinese/dictionary?page=cc-cedict) (CC BY-SA 4.0).
- Haoly uses only the word list and the readings. Pinyin is written in Haoly's style:
  syllables of one word joined, and tone changes of 一 and 不 marked (一起 `yìqǐ`, 不客气 `bú kèqi`).
- Spanish and English meanings, explanations, and examples were written for Haoly, using the
  English definitions only as a cross-check. They are not copied from CC-CEDICT and, like the
  class notes, are not an authoritative reference.

`tests/hskVocabulary.test.ts` holds the two word lists and fails if any listed word loses its
card, if an HSK card repeats a word the class notes already teach, or if a card is filed in a
pack of the wrong level.

## Choices

- **HSK 2.0, not HSK 3.0.** The 2021 HSK 3.0 levels 1–2 add up to about 1,270 words, which would
  outgrow the three-digit `FC` identifiers and the 2,000-unit limit of Léi's progress payload.
  The 300-word HSK 2.0 lists are the levels most courses still call HSK 1 and HSK 2.
- **Presentation forms.** Two list entries are taught in the form a beginner meets them:
  为 as 为什么 and 踢 as 踢足球. Words with two readings get one card for the HSK reading
  and mention the other in the explanation (还 hái/huán, 长 cháng/zhǎng, 得 de/děi).
- **Already taught.** A word counts as taught when a word or phrase card has it as its Hanzi.
  离 only appeared in the gift-taboo concept 梨／离, so it got its own card.

## Licence notice

complete-hsk-vocabulary is distributed under the MIT License:

> MIT License
>
> Copyright (c) 2026 Yanis Zafirópulos
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.
