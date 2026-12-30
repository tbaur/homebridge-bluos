# Security Policy

## Supported Versions

| Version | Supported          |
| ------- | ------------------ |
| 2.x     | ✅ Active support  |
| < 2.0   | ❌ Not supported   |

## Reporting a Vulnerability

Please don't open a public issue. Use GitHub's [private vulnerability reporting](https://github.com/tbaur/homebridge-bluos/security/advisories/new) instead. Say what you found, how to reproduce it, and what someone could do with it.

## Security Measures

- **LAN only:** The plugin uses plain HTTP, and only talks to the addresses in your configuration, to the players it finds on your network with mDNS, and to an address that you enter in the settings page. The BluOS API has no authentication, and this plugin stores no credentials.
- **Input validation:** The plugin checks the config at startup. If `devices` is missing, isn't a list, or only has entries that the plugin can't use, the plugin turns itself off without unregistering any accessories. It skips a player or a preset that it can't use, for example a player with a bad host. A bad port becomes 11000, and a discovery timeout that's out of range moves to the nearest limit.
- **Log safety:** Before the plugin logs a value from outside, it replaces control characters and shortens long values.
- **Bounded I/O:** Every request has a time limit for connecting and one for the whole exchange. A response can't be larger than 128 KiB, and the XML parser limits size, depth and the number of elements.
- **Discovery:** The plugin catches mDNS errors, so they can't take Homebridge down, and it limits how many browse results it keeps. It only checks an advertised address if it's local (RFC 1918, CGNAT/Tailscale, link-local). It skips public IPv4 and loopback addresses, so an advertisement can't make Homebridge open `/SyncStatus` on itself or on the public internet. This doesn't change anything for players that are already in your configuration.
- **Settings probe:** When you add a player by address in the settings page, the address has to be private or local, and the port has to be a documented BluOS port. A hostname must also resolve only to private or local addresses, so a name that picks up a DNS search domain can't send the probe off your network. Loopback is allowed here, because an administrator asked for that probe.
- **Dependencies:** CI runs `npm audit` on every PR. It fails on a runtime advisory that's moderate or worse, and on an advisory anywhere in the dependencies that's high or worse. The build job of the release workflow repeats the runtime audit, so a runtime advisory that comes out after the merge still stops a release. OSV-Scanner covers all the dependencies.

## Best Practices for Users

1. Keep Homebridge and this plugin up to date.
2. Run Homebridge with as few privileges as possible, and don't expose it, or port 11000 of a player, to the internet.
3. The BluOS LAN API has no authentication, so anyone who can reach a player can already control it.
4. Set volume limits in the BluOS app. The plugin has none of its own, and a limit there covers every controller.
5. If you change the volume of a group leader, the volume of the whole group changes.

## Configuration Handling

Homebridge stores the platform config in plain text on its machine. Debug logs include the request URLs, which have your players' addresses in them, but no secrets. The HomeKit serial numbers are random, and aren't MAC addresses.

## Response Timeline

- **First reply**: Within 48 hours
- **Initial assessment**: Within 1 week
- **Fix timeline**: Depends on severity
  - Critical: 24-48 hours
  - High: 1 week
  - Medium: 2 weeks
  - Low: Next release
