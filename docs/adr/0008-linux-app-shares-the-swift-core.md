# ADR-0008: The Linux app shares the Mac app's Swift core, under Qt Widgets

Status: Accepted

## Decision

Haoly for Linux is a Qt 6 Widgets app in C++, in `linux/`, delivered as an AppImage. It does not port the study rules: it links the Mac app's `HaolyCore`, through a small Swift layer that speaks JSON over a C interface.

It has no style sheets, and runs on the system's Qt when that is new enough. The AppImage carries a Qt for the other systems.

## Why

- ADR-0006 ported the rules once, from TypeScript to Swift, and tests hold both to the same answers. `HaolyCore` already built on Linux. A third version in C++ would be one more place for every change, and accounts, sync and Léi would have to be written again as well.
- Qt Widgets draw with the style of the desktop. Style sheets switch parts of that style off, and a Qt inside an AppImage cannot load it at all, because plugins only fit the Qt they were built for.
- A GTK app would look at home on GNOME only. Qt follows the desktop it runs on, GNOME included, through its platform themes.
- A command takes under a millisecond including its JSON, so a finer interface has nothing to win.

## Consequences

- A change to `HaolyCore` reaches both apps, and runs both workflows. The core must keep building without Apple's frameworks.
- Swift's Foundation with its Unicode data, and Qt, take most of 49 MB. (The voice of ADR 0009 came later.)
- Interface code is written twice, for the Mac and for Linux.

## Verification

`linux/build.sh --test` builds the AppImage, runs the core's tests on Linux and uses the window from the keyboard. `tests/linuxApp.test.ts` checks that every piece of copy the app names exists in both languages, and that it has no style sheets.
