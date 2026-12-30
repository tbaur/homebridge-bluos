---
name: Bug Report
about: Something doesn't work the way it should
title: '[Bug] '
labels: bug
assignees: ''
---

## Description
What's going wrong?

## Environment

- **Plugin version**:
- **Homebridge version**:
- **Node.js version**:
- **Operating system**:
- **Player model(s)**: e.g. NAD C658, Bluesound PULSE M, NAD CI S2 zone 2
- **BluOS firmware version**: you can find it in the BluOS app, or in a `/SyncStatus` response
- **Accessories affected**: volume slider / mute / volume preset / battery

## Steps to Reproduce

1.
2.
3.

## Expected Behavior
What did you expect to happen?

## Actual Behavior
What happened instead?

## Logs

Include the lines from startup and the ones around the problem. Paste only this plugin's lines, because Homebridge prints your HomeKit setup code when it starts. The log has the names, IP addresses and MAC addresses of your players in it, so replace those before you paste it.

<details>
<summary>Click to expand logs</summary>

```
Paste the log here
```

</details>

## Player response

For a problem with volume, mute or a missing accessory, the player's own answer usually shows what's wrong. Run this on a machine on the same network:

```bash
curl -s "http://PLAYER-IP:11000/SyncStatus"
curl -s "http://PLAYER-IP:11000/Volume"
```

Before you paste the answers, take out the IP addresses, MAC addresses and player names. Please leave the `volume`, `db`, `muteVolume`, `mute` and `etag` values as they are, because those are the ones that matter.

## Additional Context
Anything else that could help.
