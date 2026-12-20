# HSK 1–2 vocabulary

Haoly's class-note cards (FC001–FC246) are followed by cards for every word of the
HSK 3.0 level 1 and level 2 lists, in the syllabus used from 2026, that the notes do not
already teach (FC247–FC622, packs CP012–CP027). Each of these cards is tagged `hsk1` or
`hsk2`, so learners can also find them with the search box. The extra pack CP028
(FC623–FC638) then keeps the HSK 2.0 words that the 2026 lists dropped; its cards carry
no HSK tag.

## Source

- Word lists and pinyin readings: [complete-hsk-vocabulary](https://github.com/drkameleon/complete-hsk-vocabulary)
  by Yanis Zafirópulos, file `complete.json` at commit `7ac65bf1a6387d35f1ade478906172a19311c7f9`:
  - entries whose `level` contains `newest-1` or `newest-2` (294 and 197 words) for the HSK packs.
    The repository added these levels in commit `4dfd0dd` ("Add new HSK3.0 levels, matching 2026
    syllabus", merged as its pull request 24);
  - entries whose `level` contains `old-1` or `old-2` for the HSK 2.0 words of the extra pack.
    Those lists come from [clem109/hsk-vocabulary](https://github.com/clem109/hsk-vocabulary) (MIT).
  - Readings and definitions in the file come from [CC-CEDICT](https://www.mdbg.net/chinese/dictionary?page=cc-cedict) (CC BY-SA 4.0).
- Haoly uses only the word lists and the readings. Pinyin is written in Haoly's style:
  syllables of one word joined, tone changes of 一 and 不 marked (一起 `yìqǐ`, 不客气 `bú kèqi`),
  and directional verbs with full tones (出来 `chūlái`, 回去 `huíqù`).
- Spanish and English meanings, explanations, and examples were written for Haoly, using the
  English definitions only as a cross-check. They are not copied from CC-CEDICT and, like the
  class notes, are not an authoritative reference.

`tests/hskVocabulary.test.ts` holds both 2026 lists and the 26 dropped HSK 2.0 words. It fails if
any listed word loses its card, if an HSK card's tag is not the lowest level of the words it
teaches, if two word or phrase cards share a Hanzi, or if a card is filed in a pack of the wrong
level.

## Choices

- **The 2026 HSK 3.0 lists.** HSK 3.0 replaced HSK 2.0, and the syllabus used from 2026 brings
  levels 1 and 2 back to about 300 and 200 new words. The 2021 version had about 1,270 words for
  the same two levels, which would have outgrown the three-digit `FC` identifiers and the
  2,000-unit limit of Léi's progress payload. With the 2026 lists the deck has 1,248 study units.
- **Dropped HSK 2.0 words stay.** Of the 26 HSK 2.0 level 1–2 words that the 2026 lists dropped,
  six share a card with their 2026 form (红色／红, 白色／白, 黑色／黑, 公交车／公共汽车, 没有／没,
  往／向) and four are the cards through which a 2026 word is taught (唱歌, 第一, 打篮球, 为什么).
  The other sixteen form the extra pack.
- **Presentation forms.** Some list entries are taught in the form a beginner meets them:
  唱 as 唱歌, 睡 as 睡觉, 第 as 第一, 面条儿 as 面条, 踢 and 足球 as 踢足球, and 篮球 as 打篮球.
  Words with two readings get one card for the common reading and mention the other in the
  explanation (还 hái/huán, 长 cháng/zhǎng, 得 de/děi, 只 zhǐ/zhī, 地 de/dì, 教 jiāo/jiào).
- **Equivalent forms share a card**, as 哪里／哪儿 does in the class notes: 这里／这儿, 那里／那儿,
  汉语／中文, 星期／周, 事情／事, 一些／些, 有的／有些, 里／里面, 外面／外边／外, 左边／左,
  右边／右, and 但是／但. A learner asked for «aquí» then has one right answer.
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
