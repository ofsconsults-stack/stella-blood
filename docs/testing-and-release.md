# Testing and release

## How each part is tested

| Part | Tool | Where it runs |
|---|---|---|
| Blood core | `blood test` | Every push |
| Engine on Windows and Linux | Interface test and benchmark | Every push |
| Engine on Android | The same two, on Google's Android emulator | Every push |
| Skills and price feeds | Node's test runner | Every push |
| Screens of both apps | [Playwright](https://playwright.dev) with a pretend model, in all sizes from a small phone to an ultrawide screen, light and dark | Every push |
| Desktop app | Playwright, connected to the installed app on Windows, with a real model. On macOS and Linux the installed app answers a question, and its window must open | Every push |
| Mobile app | Playwright's Android driver, which taps and types in the installed app on Google's emulator | Every push |

The Android driver of Playwright is experimental, but it does see the buttons and texts of React Native. The emulator is free and
open source. 64-bit ARM apps only run well on its newer images, so Android 14 tests the real app. For Android 7 and 11 the app is built for x86 and
without the engine, which tests everything but local models, voice chats and the device link on those versions.

The pictures of the last run on each emulator are on the branches `ci-pictures-24`, `-30` and `-34`.

## What an emulator can't show

- **Speed and memory use.** It runs on a server's processor and translates the app's ARM code.
- **Battery, heat and being stopped in the background** by the makers of real phones.
- **Microphone, echo and Bluetooth**, which voice depends on.
- **Linking two devices** over real Wi-Fi.

So a real phone is needed before release, but not to build the app. The emulator runs in the cloud because the development PC has
3.7 GB of memory.

## Release to the original repo

Nothing goes to `Emma-Keaton/stella` before all of this is true. Until then all work stays in this repo.

- [ ] Desktop app: Windows, macOS and Linux installers are built, signed and tested on each system.
- [ ] Mobile app: a signed Android build is tested on the emulator and on at least two real phones. iOS is tested on an iPhone.
- [ ] Every skill in the index has a passing test, and none returns invented data.
- [ ] Voice, device link, memory, agents and both engines are tested on real devices.
- [ ] Security review of keys, pairing, approvals and the trading rules, with no serious finding open.
- [ ] Trading: every market kind that ships has finished its four weeks on paper. Kinds that haven't ship on paper only.
- [ ] Crash-free for two weeks of daily use on desktop and on mobile.
- [ ] Updating from the old Stella keeps the user's data, and going back is possible. On a computer, the page Memory brings memories and chats
  over and leaves the old files as they are. It was tested with files in the old form, not yet with a real user's. The old phone app has another
  id, so both can be installed, but Android lets no app read the other's chats. Settings and keys must be entered again.
- [ ] Licences of all parts are listed in the app.
- [ ] The owner has approved the push.

The push also removes `skills-disabled/` there. Its history stays.
