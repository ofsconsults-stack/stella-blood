# Device link

Connects your own devices, PC to PC, PC to phone and phone to phone. No Stella account and no Stella server. It is off
until you turn it on under **Devices**.

| What | How |
|---|---|
| Memory and chats | Copied to each device. The newest change wins, also after days offline. A chat that went on in two places keeps the questions of both |
| Tasks for agents | You choose a device, or let Stella take the best one. A task waits until a device is there |
| Files and texts | Sent from the Devices page. Files arrive in the folder `Received` |
| Keys and passwords | **Never sent**, whatever the settings say |

The first three have a switch for each device. Something is only exchanged if both sides have it switched on.

## Linking

1. One device shows a code of ten letters and digits. It works once, for two minutes, and for five wrong tries at most.
2. You enter it on the other one. If that one can't find the first, you also enter the address shown with the code.

The code is mixed into the encryption, so it proves both sides to each other. After that, each device accepts only the
keys it knows. Unlinking takes effect at once, but can't erase what the other device already copied. The app says so.

## Who does what

- `core/link.blood`: what may be shared, which device does a task, and who holds it.
- `rust/store/src/journal.rs`: which copy of a record wins.
- `rust/link`: finding devices and encryption, with the Noise protocol of the library [snow](https://github.com/mcginty/snow).
- `rust/app/src/link.rs`: conversations between devices. `shared/link/link.ts`: what the apps show.

## Limits

- **Only in the same network.** Other networks would need a relay server.
- **Only while Stella is open** on both devices. Phones stop apps in the background.
- Some phones don't hear searches from others. The address helps there.
- Stopping a task here doesn't stop it on the device that does it. Its answer is then ignored.
- A task has the permissions of the device that does it, and questions about it appear there.
- Nobody outside has checked this code for security yet.
