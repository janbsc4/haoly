# The Linux app

A native app for x86-64 desktops, in one AppImage. It has the web app's study queue, packs, drills, graphs, accounts and Léi, with the look of the desktop it runs on.

## How it is put together

* `mac/Sources/HaolyCore/` is the Mac app's core, used as it is: `linux/Sources/HaolyCore` is a link to it, and so are its tests. A change to the study rules is made on the web and in that core, not a third time (ADR 0008).
* `linux/Sources/HaolyBridge/` offers the core's models (the learner, their session, account and chat) to C++ as four functions that exchange JSON (`linux/app/haoly.h`). `Bridge.swift` lists the commands. It adds only the undo history, which macOS keeps by itself.
* `linux/app/` is the interface, in C++ with Qt 6 Widgets. `Core` runs the commands and looks up the copy; each page draws itself from the state it gets back.
* `scripts/build_mac_data.mjs` exports the cards, copy and pictures for both apps. An installed app downloads newer cards from `/mac-app/` as the Mac app does, and uses them from its next launch.

## Looking native

There are no style sheets. Widgets, fonts, colors, icons, dialogs and shortcuts are the desktop's. The app only paints what Qt has no widget for, on the desktop's own colors: the card, pinyin over characters, envelopes, graphs and the stamp of a mastered card. Haoly's raspberry takes the place of the desktop's highlight color, for selections, progress and the button that goes on (`Look::useAccent`); the light or dark palette stays the desktop's. `tests/linuxApp.test.ts` rejects style sheets, and `linux/app/look.h` holds the little that is added.

The menus are behind the first button of the toolbar, or F10, instead of in a menu bar. Their shortcuts belong to the window, because Qt ignores those of a menu that is not in a menu bar; a window test checks that none is forgotten.

A desktop's style only loads into the Qt it was built for. So `linux/package/AppRun` starts the app with the system's Qt when that is 6.8 or later, and otherwise with the Qt 6.8 inside the AppImage, which looks plainer. `HAOLY_QT=bundled` forces the second.

## What it uses from the system

| Need | Choice |
| --- | --- |
| Sound | PulseAudio's library, which PipeWire desktops have as well. The voice itself comes with the app. |
| Keeping the sign-in | The desktop's keyring through libsecret. Without one, a file that only the user can read. |
| Google | The user's browser, with the OAuth client of the Mac app (`PUBLIC_MAC_GOOGLE_CLIENT_ID`). Its answer comes back through an address that belongs to the app only while it waits (`linux/app/google.cpp`). |
| HTTPS | The system's curl, for its certificates and security updates. |
| Chinese text | A system font, or the characters of Noto that come with the app. |

Settings are in `~/.config/haoly/`, progress in `~/.local/share/haoly/`.

## The voice

Linux desktops only bring eSpeak, whose Mandarin is robotic and gets tones wrong, so the app has a neural voice of its own (ADR 0009). It needs no connection and takes about 50 ms for a word.

ONNX Runtime, which runs it, reports its use to Microsoft unless told not to. `voice.cpp` turns that off before it starts, and a window test fails when it leaves its device ID behind.

It reads pinyin, not characters: `linux/app/voice.cpp` turns the pinyin of a card or of Léi's reply into syllables with tones, so the reading heard is always the one shown. Third tones in a row change as they do in speech. 谁 is always said *shuí*, and Latin names are only approximated, because the voice has no better.

`linux/package/voice.py` makes it from two published models: it joins them, halves their size and adds the slow speed that the drills use.

## Updates

From 0.1.3 on, a released app updates itself (ADR 0011). Five seconds after it opens, it reads `https://haoly.app/linux-app/version.json`, which the website publishes from `LINUX_VERSION`. `AppUpdate.swift` downloads a newer AppImage in pieces to a hidden file next to the one in use, and goes on from there if the app is closed. `linux/app/updater.cpp` then checks its signature, starts it once with `--version`, and puts it in the place of the old file. The app that is open stays as it is and its status bar says that the new version opens next time.

Nothing happens when the app cannot write to its file, when the disk is nearly full, or in a build without `LINUX_UPDATE_KEY`, which only releases have. A version that is refused is not downloaded again; delete `refusedUpdate` from `~/.config/haoly/haoly.conf` to retry it.

## Building and checking

```sh
npm ci
linux/build.sh --test
```

It needs Podman or Docker, and leaves `linux/build/Haoly-x86_64.AppImage`. The container is Ubuntu 22.04, so the app needs glibc 2.35 or later. Without the `PUBLIC_…` settings of `.env.example`, it has no accounts and no Léi. `--test` runs the core's tests and `linux/app/tests/windowtests.cpp`, which uses the real window from the keyboard.

`Haoly-x86_64.AppImage --tour <folder>` saves a picture of each screen in both languages, without touching the learner's data. The "Linux app" workflow does all of this and keeps the AppImage as an artifact.

## Releasing

Run the **Release the Linux app** workflow from `main` with a version number higher than the last. It builds and checks the app as above, signs the AppImage with the key of the Mac app's updates (`docs/mac-app.md`), and publishes both as `linux-v<version>`. Then set `LINUX_VERSION` in `src/lib/linuxMessages.ts`. Deploying that offers the version on the landing page and to every installed app, so try the release first.

Mac downloads and installed Mac apps read the repository's latest release, so a Linux one is always a pre-release, which GitHub never takes for the latest. `tests/linuxApp.test.ts` enforces it. Versions below 1.0 are called beta.

`linux/package/licenses.txt` lists what the AppImage contains of others. When you add something to it, add its license there and in `linux/package/appimage.sh`.

## What the Mac app has and this one does not

* Reminders, dragging cards, swiping them, and several windows.
