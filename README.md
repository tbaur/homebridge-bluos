# homebridge-bluos

[![Tests](https://github.com/tbaur/homebridge-bluos/actions/workflows/test.yml/badge.svg)](https://github.com/tbaur/homebridge-bluos/actions/workflows/test.yml) [![npm version](https://img.shields.io/npm/v/homebridge-bluos?style=flat-square)](https://www.npmjs.com/package/homebridge-bluos) [![npm downloads](https://img.shields.io/npm/dt/homebridge-bluos?label=downloads&style=flat-square)](https://www.npmjs.com/package/homebridge-bluos) [![Node.js](https://img.shields.io/badge/node-22%20%7C%7C%2024%20%7C%7C%2026-green)](https://nodejs.org) [![certified-by-homebridge](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/homebridge/plugins/latest/assets/badges/homebridge-bluos.json&style=flat)](https://github.com/homebridge/plugins/wiki/Certified-by-Homebridge) [![Homebridge](https://img.shields.io/badge/homebridge-2.x-purple)](https://homebridge.io) [![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

**BluOS players in Apple HomeKit, over your LAN.** There's no cloud and no account, and the plugin doesn't flood your speakers with requests. It's been tested with NAD and Bluesound hardware. Other BluOS brands (DALI, Monitor Audio, Roksan) run the same firmware, so they should work too, but they haven't been tested here.

Browsing, search, queues and artwork stay in the BluOS app, because HomeKit can't show them. This plugin adds tiles, scenes, automations and voice commands.

## Features

### Per zone

- **Volume slider:** 0–100, the same scale as the BluOS app. It's a fan by default, or a lightbulb if you prefer
- **Mute switch:** when you unmute, you get back the level the player remembered
- **Volume presets:** one switch for each exact level you choose. Siri can use them by name
- **Battery:** level, charging and low battery, on the volume tile, or on the mute tile if there's no slider. If a player has neither of those, the battery gets its own tile, but the Home app can't show that one
- **Reboot switch:** it turns itself off again. Turning it off yourself does nothing, so a scene that turns everything off can't reboot your stereo. But a scene or an automation that turns it on does reboot the player. You can still press it when the player has stopped answering
- **Grouping-aware:** if a zone leads a BluOS group, its tile moves the whole group, just as in the BluOS app
- **Multi-zone chassis:** each zone of a NAD CI S2 or CI 580 is its own player, on its own port

### For the whole install

- **Reboot all:** off by default. One switch that reboots every BluOS player it can find on the network, even the ones that aren't in your configuration. The info log shows a count (`found 2 device(s), 3 player(s)`), and the debug log names each box

### Reliability

- **Discovery in the settings page.** If your network filters multicast, you can enter an address yourself
- **Long-polling, not polling,** so a change at the front panel reaches HomeKit in about a second
- **Follows the API's rate rules.** Writes to one chassis go one at a time, and different chassis don't wait for each other
- **Survives a DHCP lease change:** the plugin knows a player by its MAC and port, never by its address. If players stop answering, it looks for their new addresses, with one network sweep a minute for all of them together
- **Backs off when a player is off:** it waits longer between tries, up to a minute, instead of trying every second
- **Honest state:** a tile shows No Response until the plugin has read the player, never a made-up value
- **Never loses your rooms:** if the config is broken, the plugin turns itself off but doesn't remove anything. If one player's entry has a typo, that player keeps its accessories until you fix it
- **Light on the SD card:** the plugin saves accessory state to the Homebridge cache at most every 30 seconds, not at every volume step

### Quality

- **Strict TypeScript,** with `noUncheckedIndexedAccess` and type-aware lint
- **Tested:** the Jest tests check how the plugin behaves and cover over 95% of statements. They use XML fixtures recorded from real hardware
- **No analytics:** no tracking, no cloud, no accounts

The [detailed documentation](docs/README-DETAILED.md) explains every accessory and every setting, and the log lines you'll see.

## Quick Start

### 1. Install

**Homebridge UI** (recommended): open Plugins, search for `homebridge-bluos`, and install it. Or run:

```bash
npm install -g homebridge-bluos
```

### 2. Prepare your players

You don't have to turn anything on, because the BluOS LAN API is always on. You don't need a static IP or a DHCP reservation either, because the plugin finds a player's new address by itself. But a fixed address makes the log easier to read.

### 3. Configure

**Homebridge UI** (recommended): open the plugin settings and press **Discover Players**. You see every zone that answers on a local IPv4 address. The plugin skips public and loopback addresses. Tick the players and accessories you want, then press the Homebridge Save button.

Or add this to `config.json`:

```json
{
  "platforms": [
    {
      "platform": "BluOS",
      "name": "BluOS",
      "devices": [
        {
          "id": "90:56:82:00:00:01:11000",
          "name": "Zone One",
          "host": "192.168.1.10",
          "port": 11000,
          "volumeSlider": true,
          "mute": true,
          "volumePresets": [{ "name": "Zone One Quiet", "volume": 15 }]
        }
      ]
    }
  ]
}
```

The [full configuration reference](docs/README-DETAILED.md#full-configuration-reference) explains every option, and has an example with more than one player.

### 4. Restart Homebridge

Your accessories appear in the Home app after the restart. They show No Response for a second or two, until the plugin has read the players for the first time.

## Supported Devices

Any BluOS player with the Custom Integration API. That's every player with BluOS 3.x or later.

| Verified against | Notes |
|---|---|
| **NAD C658** | Streamer/preamp, firmware 4.16.6 |
| **NAD CI S2** | Two independent zones on one chassis, ports 11000 and 11010 |
| **Bluesound P430** | Soundbar |
| **Bluesound PULSE-class portable** | Battery pack reporting |

If a player has a fixed output, **Discover Players** doesn't offer a slider for it, because setting a level on it does nothing.

## Configuration Options

You can only have one `BluOS` platform block, but it can hold as many players as you like.

| Option | Required | Description |
|---|:-:|---|
| `name` | ✓ (UI) | The name you see in the Homebridge log |
| `devices` | ✓ | The list of players |
| `options.sliderService` | | `fan` (default) or `lightbulb`, for every slider |
| `options.discoveryTimeoutSec` | | How long to listen for players with mDNS, 1–30 seconds (default 5) |
| `options.rebootAll` | | Adds one switch that reboots **every BluOS player on the network** (default false) |
| `options.rebootAllName` | | What that switch is called in the Home app |

Each entry in `devices[]` needs an `id`, a `name` and a `host`. You can also set `port`, `volumeSlider`, `sliderService`, `mute`, `battery`, `reboot` and `volumePresets[]`. The [detailed documentation](docs/README-DETAILED.md#devices-entries) explains each one, and tells you which changes are safe to make once everything works.

## Not Working?

1. **Nothing found by Discover Players.** mDNS often doesn't get across VLANs, or through some access points. Enter the address in the plugin settings, or add the player by hand
2. **Everything shows No Response and stays that way.** Look in the log for `BluOS is disabled until its configuration is fixed`
3. **A zone on a multi-zone chassis is missing.** Check the port. Zone two is 11010, not 11000
4. **A reboot switch rebooted the room next door.** That's normal on a multi-zone chassis. BluOS reboots the whole box, not one zone
5. **The reboot switch turns itself off.** It's meant to. It's a button, so it doesn't stay on
6. If you edit `config.json` by hand, restart Homebridge afterwards

The [full troubleshooting list](docs/README-DETAILED.md#troubleshooting) covers more problems, and explains why the volume slider is a fan.

## Security

The plugin talks to the players in your configuration, and to the ones it finds on your network with mDNS. There's no cloud, no account and no password to store. But the BluOS API has no authentication at all, so anyone who can reach a player on your network can already control it. What you need to protect is your network, not the plugin. See [SECURITY.md](SECURITY.md).

## Requirements

- Homebridge 2.x
- Node.js 22, 24 or 26, the versions that Homebridge 2.x itself supports
- One or more BluOS players that Homebridge can reach on the same network

## More Info

- [Detailed documentation](docs/README-DETAILED.md)
- [Features](docs/FEATURES.md)
- [Protocol reference](docs/PROTOCOL.md): how BluOS behaves, checked on real hardware
- [Development](DEVELOPMENT.md)
- [Report Issues](https://github.com/tbaur/homebridge-bluos/issues)
- [Changelog](CHANGELOG.md)

## Trademarks

homebridge-bluos is an independent project. It is not affiliated with or endorsed by Bluesound, NAD, or Lenbrook. BluOS, Bluesound, and NAD are trademarks of Lenbrook Industries Limited.

## License

Copyright 2026 tbaur

Licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE) file for details.
