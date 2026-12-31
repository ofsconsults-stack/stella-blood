---
name: smart_home
description: Finds and controls lights, plugs, switches and fans at home. Use for requests such as "turn off the bedroom lights", "set the fan to 3" or "connect my Hue bridge".
keywords: [lights, light, lamp, plug, fan, switch on, switch off, turn on, turn off, bulb, dim]
hosts: [api.developer.atomberg-iot.com]
needs: [lan, secrets, store]
platforms: [desktop, mobile]
version: 1.0.0
operations:
  brands: Lists supported brands and the credentials each one needs.
  connect: Signs in to a brand and saves its devices. Takes `brand` and `credentials`.
  devices: Lists saved devices.
  command: Carries out a request in plain words. Takes `text`.
  rename: Renames a device or moves it to a room. Takes `id`, and `name` or `room`.
  forget: Removes a device. Takes `id`.
---

# Smart home

| Brand | How it connects | Works with |
|---|---|---|
| Atomberg | Atomberg's developer cloud | Fans |
| Philips Hue | The bridge, on the local network | Lights and plugs |
| TP-Link Kasa | Directly, on the local network | Older plugs, switches and bulbs that use port 9999 |

Newer Kasa and all Tapo devices use an encrypted protocol that is not supported yet.

If a request matches no device, or could mean several, ask the user which one. Don't guess.
