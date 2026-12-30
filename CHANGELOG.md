# Changelog

## [2.1.5](https://github.com/tbaur/homebridge-bluos/compare/v2.1.4...v2.1.5) (2026-12-30)


### Bug Fixes

* say in the settings that a scene can reboot a player ([#109](https://github.com/tbaur/homebridge-bluos/issues/109)) ([e6f769b](https://github.com/tbaur/homebridge-bluos/commit/e6f769b2da0c0e020a46c41a80ed9c0f9d0d9c3e))

## [2.1.4](https://github.com/tbaur/homebridge-bluos/compare/v2.1.3...v2.1.4) (2026-12-29)


### Miscellaneous Chores

* release 2.1.4 ([#102](https://github.com/tbaur/homebridge-bluos/issues/102)) ([e1f2d56](https://github.com/tbaur/homebridge-bluos/commit/e1f2d5646f445f06ede636efb6cbd2a719dc91a0))

## [2.1.3](https://github.com/tbaur/homebridge-bluos/compare/v2.1.2...v2.1.3) (2026-12-20)


### Bug Fixes

* keep lint and test tools away from the published package ([7aceb09](https://github.com/tbaur/homebridge-bluos/commit/7aceb099f92c95601aac2fd4e17613113ada897c))

## [2.1.2](https://github.com/tbaur/homebridge-bluos/compare/v2.1.1...v2.1.2) (2026-12-09)


### Bug Fixes

* bump @homebridge/plugin-ui-utils from 2.3.0 to 2.3.1 ([#78](https://github.com/tbaur/homebridge-bluos/issues/78)) ([7d896cf](https://github.com/tbaur/homebridge-bluos/commit/7d896cf4bac74ad0699d13704ee9de93a9e13eef))

## [2.1.1](https://github.com/tbaur/homebridge-bluos/compare/v2.1.0...v2.1.1) (2026-12-08)


### Bug Fixes

* stop a tile springing back to its old level after a HomeKit write ([#84](https://github.com/tbaur/homebridge-bluos/issues/84)) ([0c51f4c](https://github.com/tbaur/homebridge-bluos/commit/0c51f4c5b11ead6867aec1cf00de844a5e408080))

## [2.1.0](https://github.com/tbaur/homebridge-bluos/compare/v2.0.6...v2.1.0) (2026-12-08)


### Features

* log a clearer startup and each change made outside HomeKit ([#80](https://github.com/tbaur/homebridge-bluos/issues/80)) ([9776ac4](https://github.com/tbaur/homebridge-bluos/commit/9776ac4d8ab752c571f7e9112cd78b63a8e8f812))

## [2.0.6](https://github.com/tbaur/homebridge-bluos/compare/v2.0.5...v2.0.6) (2026-11-29)


### Bug Fixes

* keep a player's accessories when its config entry has a typo ([#73](https://github.com/tbaur/homebridge-bluos/issues/73)) ([adf7a31](https://github.com/tbaur/homebridge-bluos/commit/adf7a3147886f0b4a9227b927c1469dfb76b0949))

## [2.0.5](https://github.com/tbaur/homebridge-bluos/compare/v2.0.4...v2.0.5) (2026-11-27)


### Bug Fixes

* bump @homebridge/plugin-ui-utils from 2.2.7 to 2.3.0 ([#70](https://github.com/tbaur/homebridge-bluos/issues/70)) ([c663061](https://github.com/tbaur/homebridge-bluos/commit/c663061eb06a5d16f9c2134c9daff4c1b313e763))

## [2.0.4](https://github.com/tbaur/homebridge-bluos/compare/v2.0.3...v2.0.4) (2026-11-07)


### Bug Fixes

* bump @homebridge/plugin-ui-utils from 2.2.6 to 2.2.7 ([#64](https://github.com/tbaur/homebridge-bluos/issues/64)) ([a7466e3](https://github.com/tbaur/homebridge-bluos/commit/a7466e34b47192d043d82b3621ed003e5c30f9d9))

## [2.0.3](https://github.com/tbaur/homebridge-bluos/compare/v2.0.2...v2.0.3) (2026-09-13)


### Bug Fixes

* skip public and loopback addresses in mDNS discovery ([#46](https://github.com/tbaur/homebridge-bluos/issues/46)) ([9010b86](https://github.com/tbaur/homebridge-bluos/commit/9010b861a95f8d11e450c7c3d877f1f243c2f01d))

## [2.0.2](https://github.com/tbaur/homebridge-bluos/compare/v2.0.1...v2.0.2) (2026-09-10)


### Bug Fixes

* stop one reboot press from becoming several reboot waves ([#44](https://github.com/tbaur/homebridge-bluos/issues/44)) ([13661ec](https://github.com/tbaur/homebridge-bluos/commit/13661ecbc837366baebfd1bfee6489609dab986c))

## [2.0.1](https://github.com/tbaur/homebridge-bluos/compare/v2.0.0...v2.0.1) (2026-09-05)


### Bug Fixes

* Bump @homebridge/plugin-ui-utils from 2.2.5 to 2.2.6 ([#38](https://github.com/tbaur/homebridge-bluos/issues/38)) ([6091c79](https://github.com/tbaur/homebridge-bluos/commit/6091c794bf00a472f7ef7c9f0ffb38f5375da20d))

## [2.0.0](https://github.com/tbaur/homebridge-bluos/compare/v1.1.6...v2.0.0) (2026-09-05)


### ⚠ BREAKING CHANGES

* requires Homebridge 2.0 or newer and Node 22, 24 or 26. Homebridge 1.x and Node 20 are no longer supported.

### Features

* require Homebridge 2 and Node 22+, and fix cached-context persistence ([#39](https://github.com/tbaur/homebridge-bluos/issues/39)) ([72fdbf8](https://github.com/tbaur/homebridge-bluos/commit/72fdbf80de22183ca79b5da4c3cdda575e4ef8d1))

## [1.1.6](https://github.com/tbaur/homebridge-bluos/compare/v1.1.5...v1.1.6) (2026-08-31)


### Bug Fixes

* announce discovery with a toast while the spinner runs ([#35](https://github.com/tbaur/homebridge-bluos/issues/35)) ([99582c9](https://github.com/tbaur/homebridge-bluos/commit/99582c92d710f7e5c7aade520faf76a431a0a477))

## [1.1.5](https://github.com/tbaur/homebridge-bluos/compare/v1.1.4...v1.1.5) (2026-08-31)


### Bug Fixes

* keep discover progress in view and leave volume opt-in ([#33](https://github.com/tbaur/homebridge-bluos/issues/33)) ([1dec836](https://github.com/tbaur/homebridge-bluos/commit/1dec8361f2a82d2a1c355f74c4258078bcb945d2))

## [1.1.4](https://github.com/tbaur/homebridge-bluos/compare/v1.1.3...v1.1.4) (2026-08-31)


### Bug Fixes

* put the reboot switch on its own line ([#31](https://github.com/tbaur/homebridge-bluos/issues/31)) ([d721851](https://github.com/tbaur/homebridge-bluos/commit/d721851480d1d2e243b90ccfb1105087aed8aaa1))

## [1.1.3](https://github.com/tbaur/homebridge-bluos/compare/v1.1.2...v1.1.3) (2026-08-30)


### Bug Fixes

* host battery on the volume or mute tile ([#29](https://github.com/tbaur/homebridge-bluos/issues/29)) ([beee853](https://github.com/tbaur/homebridge-bluos/commit/beee8532ca39af8c2b97a7c7412b4c5b82c66621))

## [1.1.2](https://github.com/tbaur/homebridge-bluos/compare/v1.1.1...v1.1.2) (2026-08-30)


### Bug Fixes

* do not end the reboot quiet window on a last-gasp poll ([#26](https://github.com/tbaur/homebridge-bluos/issues/26)) ([91651a4](https://github.com/tbaur/homebridge-bluos/commit/91651a4c4b114c8a8e7bfba0cc7c4d6148375b7d))

## [1.1.1](https://github.com/tbaur/homebridge-bluos/compare/v1.1.0...v1.1.1) (2026-08-30)


### Bug Fixes

* keep accessories quiet while a rebooted player comes back ([#24](https://github.com/tbaur/homebridge-bluos/issues/24)) ([dc4f792](https://github.com/tbaur/homebridge-bluos/commit/dc4f7921cb584697e5e49f92ec0207642d88a541))

## [1.1.0](https://github.com/tbaur/homebridge-bluos/compare/v1.0.3...v1.1.0) (2026-08-30)


### Features

* add per-player and whole-install reboot switches ([#21](https://github.com/tbaur/homebridge-bluos/issues/21)) ([55270a4](https://github.com/tbaur/homebridge-bluos/commit/55270a428ca8dc02d9af04814c8496dc6d8bdda2))

## [1.0.3](https://github.com/tbaur/homebridge-bluos/compare/v1.0.2...v1.0.3) (2026-08-18)


### Miscellaneous Chores

* release 1.0.3 ([c069e0f](https://github.com/tbaur/homebridge-bluos/commit/c069e0fab32b2d4615d70d0651c348026db479b0))

## [1.0.2](https://github.com/tbaur/homebridge-bluos/compare/v1.0.1...v1.0.2) (2026-08-18)


### Bug Fixes

* log when a player answers again after an outage ([7e26d9d](https://github.com/tbaur/homebridge-bluos/commit/7e26d9d449d36282d2aeb829cb436380520e3882))

## [1.0.1](https://github.com/tbaur/homebridge-bluos/compare/v1.0.0...v1.0.1) (2026-08-18)


### Bug Fixes

* **deps:** hold @types/node at the Node 20 floor and ship the pending UI utils bump ([b2f4be3](https://github.com/tbaur/homebridge-bluos/commit/b2f4be3e9caa5d6fa8736c4ee2c5cd9a42cfeb1a))

## [1.0.0](https://github.com/tbaur/homebridge-bluos/compare/v0.1.1...v1.0.0) (2026-08-18)

First stable release. Volume, mute, volume presets, and battery for each discovered BluOS player, keyed to the player's MAC address so a new DHCP lease keeps the accessory — and with it the room and automations you attached to it. See [README.md](README.md) for what each accessory does and [docs/FEATURES.md](docs/FEATURES.md) for what is planned next.

### Miscellaneous Chores

* release 1.0.0 ([97a2273](https://github.com/tbaur/homebridge-bluos/commit/97a2273c3d4aabd5f9b6246856ebf5c7ad4d4d27))

## [0.1.1](https://github.com/tbaur/homebridge-bluos/compare/v0.1.0...v0.1.1) (2026-08-18)


### Features

* BluOS players in HomeKit, verified against real hardware ([643e029](https://github.com/tbaur/homebridge-bluos/commit/643e0298c127e9df92dc42841896c5844162f1ec))

## 0.1.0 (2026-08-18)

Published by hand to create the package name so an npm trusted publisher could be attached to it; see [RELEASING.md](RELEASING.md). Functionally identical to 0.1.1, which is the first version the release workflow published.
