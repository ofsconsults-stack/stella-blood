# This version and the old one

Compared with `Emma-Keaton/stella` and `Emma-Keaton/stella-mobile`, as they were on 2026-12-31. The numbers of this version were measured in
the builds of this repo. The old apps were read, not run, so their speed and memory are not known.

| | Old | This version |
|---|---|---|
| Processes | A Python server, a Next.js server, llama.cpp as a third one | One app. The model runs inside of it |
| Open ports | 8000 and 3000, more for models and devices | None. The device link opens one, only if you turn it on |
| What a user installs | Python 3.11+, Node, 42 Python and 19 npm packages, or an installer that bundles the Python server | One installer: Windows 9.6 MB, macOS 12.2 MB, Linux 15.4 MB, Android 17.9 MB to download |
| Code | 152,000 lines in two repos | About 23,000 lines in one repo, shared by all apps |
| Largest file of a screen | 1,817 lines | Under 300 lines |
| Skills | 306 in both apps, with many twice. 16 never loaded, and some returned invented data | 109, each once. Every old one has a home or a stated reason why it was left out |
| Skill index | Written by hand in Markdown | Made and checked by `npm run skills`, one for each platform |
| Limits of skills | Full access to the computer | Each skill names the addresses and parts it needs. All else is blocked |
| Tests | Not run by any build | Unit tests, screens in 12 sizes and 2 themes, and the installed apps on Windows, macOS, Linux and Android emulators |
| Cloud providers | 7 kinds | 34, and your own server. Keys stay in the key store of the system |
| Local models | Started as a server | Found, downloaded, paused, loaded, unloaded and deleted in the app |
| Android | 7 and newer, 64-bit ARM | The same |

## Better in the old version

- It could move the mouse and type into other programs. This version opens and closes programs, and runs commands that you have read.
- It could connect to an exchange and trade with real money. This version only trades with simulated money.
- It had five color themes. This version has a light and a dark one.
- It looked at the screen by itself. Here you paste a screenshot, and only cloud models can see it.

## Not proven yet

See the open points in [testing and release](testing-and-release.md): real phones, real voices, two real devices linked, providers with real keys,
signed installers, and weeks of daily use.
