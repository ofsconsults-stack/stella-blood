# Testing and release

## How each part is tested

| Part | Tool | Where it runs |
|---|---|---|
| Blood core | `blood test` | Every push |
| Engine on Windows and Linux | Interface test and benchmark | Every push |
| Engine on Android | The same two, on Google's Android emulator | Every push |
| Skills and price feeds | Node's test runner | Every push |
| Desktop app | [Playwright](https://playwright.dev), connected to the app's web view on Windows | Once there is a window |
| Mobile app | [Maestro](https://maestro.dev) on the Android emulator | Once there is a screen |
| Web pages inside the mobile app | Playwright's Android support, which is experimental | If needed |

**Why not Playwright for the whole mobile app?** On Android it can only control Chrome and web views. React Native draws the
phone's own buttons and text, which Playwright can't see. Maestro can: it taps, types, waits and takes screenshots.

Each mobile test run will keep its screenshots, a recording and the system log, so that a failure can be looked at.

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
- [ ] Updating from the old Stella keeps the user's data, and going back is possible.
- [ ] Licences of all parts are listed in the app.
- [ ] The owner has approved the push.

The push also removes `skills-disabled/` there. Its history stays.
