# ADR-0009: The Linux app brings its own Chinese voice

Status: Accepted

## Decision

The Linux app speaks with a neural Mandarin voice inside the AppImage, a [Matcha-TTS model](https://modelscope.cn/models/dengcunqin/matcha_tts_zh_en_20251010) under the Apache License 2.0, run by ONNX Runtime. It no longer uses Speech Dispatcher, and there is no other voice to choose.

The app gives it pinyin instead of characters.

## Why

- On Linux, Chinese speech means eSpeak unless someone sets up another voice by hand. A voice that misses tones is worse than none in an app that teaches them.
- Two speech recognizers listened to the cards, and we counted the syllables that they heard with the right tone. They cannot say how pleasant a voice is.

  | | eSpeak | This voice |
  | --- | --- | --- |
  | Words | 77% | 99% |
  | Single characters | 31% | 79% |
  | Example sentences | 92% | 98% |

- Kokoro was as accurate with words but took over a second for each. MeloTTS and Piper's *chaowen* lost short words. Piper's *xiao_ya* and the Baker voice are for non-commercial use only.
- sherpa-onnx can run this voice, but it contains eSpeak's GPL code and works out readings from characters. The cards and Léi already come with their pinyin.
- Recordings made beforehand would cover the cards but not Léi.

## Consequences

- The AppImage grows from 49 to 123 MB, and the app takes about 150 MB more memory.
- The web and the Mac app keep using the voices of the system.

## Verification

`linux/app/tests/windowtests.cpp` compares the syllables that the voice gets with the readings of every card, and checks that it makes sound, and slower sound when asked.
