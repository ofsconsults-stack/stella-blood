# Device link

Connects your own devices, PC to PC, PC to phone and phone to phone. No Stella account and no Stella server.

| What | How |
|---|---|
| Memory and context | Records are copied to each device. The newest change wins, also after days offline |
| Chats, files, clipboard | The same connection. Each kind has its own switch, per device |
| Deferred tasks | A task goes to the device that suits it best, or waits until one is available |
| Keys, passwords, wallets | **Never sent**, whatever the settings say |

## Pairing

1. One device shows a QR code with its public key and a code that works once, for two minutes.
2. The other scans it, or you type the code in.
3. Both show the same short number. You confirm it on both.

After that, each device accepts only the keys it has paired with. Unlinking a device takes effect at once. It can't
erase what that device already copied, and the app says so.

## Who does what

- **`core/link.blood`** holds the rules: which copy wins, what may be shared, which device does a task, and who holds it. Tested.
- **A Rust library**, the same on desktop and mobile, will find devices and encrypt the connection, using an existing
  implementation of the Noise protocol. Blood's own cryptography is unaudited, so it isn't used. Not started.

## Connections

- **Same network:** direct. Devices find each other by mDNS. This comes first.
- **Different networks:** most home routers block direct connections, so this can need a relay that passes on encrypted
  data. That is the one thing here that can't work without someone's server. It will be off until you switch it on.
- **Phones:** Android and iOS stop apps in the background. A phone syncs when Stella is open, and otherwise when the
  system allows it. An always-on PC makes the best home for deferred tasks.

## Rules for tasks

- A device takes a task for a limited time. If it goes offline, another one can take over.
- Late results from an earlier attempt are ignored, so nothing is done twice in the records. Tasks that act on the
  outside world, such as sending a message, still need to be safe to repeat or ask first.
- Heavy work needs a charger or half a battery. Large transfers wait for a network without a data limit.
- A task from another device has only the permissions of the device that runs it. Approvals show up on both.
- Live trading orders are never deferred to another device.
