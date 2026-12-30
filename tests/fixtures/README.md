# Recorded BluOS responses

Every `.xml` file here is a real response from a physical player with BluOS firmware 4.16.6, captured over HTTP on the LAN. They're here so that the parser is tested with what the hardware really sends, not with what the specification suggests. The two differ in ways that matter, most of all for mute.

`responses.ts` loads those files, and adds a few bodies that were written by hand for cases that no player produced during the captures. Only the `.xml` files are recordings.

## What was changed

The addresses, MAC addresses and player names were replaced before these files were committed, in the same way everywhere. Otherwise the recordings would describe a private network and the rooms of a house. Nothing else was changed: attribute order, spacing, element nesting, etag values and every number are as the player sent them.

| Recorded | Committed |
| --- | --- |
| LAN addresses | `192.168.1.0/24`. The recordings use `.10`–`.15`, and the hand-written bodies in `responses.ts` and the tests use other hosts in the same range |
| MAC addresses | `90:56:82:00:00:0n`, which keeps the real Bluesound OUI |
| Player names | `Amplifier`, `Zone One`–`Zone Four`, `Soundbar`, `Paired Speaker`, `Portable Speaker` |

To add a case, or to record one again, use the maintenance scripts and don't do it by hand. They capture into a directory that git ignores, and `pseudonymise.js` fails if a real value from your map is still there afterwards:

```bash
node scripts/capture-fixture.js --host <address>[:port] --label <state>
node scripts/pseudonymise.js --map <your-map.json>
```

See [`scripts/README.md`](../../scripts/README.md).

## The cases

| File | Why it is here |
| --- | --- |
| `nad-c658.*` | A standalone streamer. `/Volume` reports `source="Endpoint"` |
| `nad-ci-s2-zone-one.*` | A multi-zone chassis on port 11000. The MAC has no suffix |
| `nad-ci-s2-zone-two.*` | The same chassis and network card on port 11010. The zone's port comes after the MAC as a seventh field |
| `nad-ci-s2-zone-two-muted.*` | Muted: `volume="0" db="-100" muteVolume="60" muteDb="-32.1"`, and no `mute` attribute in `/SyncStatus` |
| `nad-ci-s2-zone-two-level-zero.*` | Silent but not muted: the same `volume="0" db="-100"`, with no `muteVolume` |
| `nad-ci-s2-group-leader.syncstatus.xml` | The leader of a live group: one `<slave>` child for each follower, plus a `group` attribute that's only for display |
| `nad-ci-s2-group-follower.syncstatus.xml` | The follower from that same group, at the same moment: `<master port="11000">`, and it still reports its own volume |
| `bluesound-p430-soundbar.syncstatus.xml` | Nested `<zoneOptions>`, with several other children next to it |
| `bluesound-p125-zone-options.syncstatus.xml` | `zoneMaster="true"` inside `<zoneOptions>`: a stereo-pairing option that must not be read as grouping |
| `bluesound-p125-battery.syncstatus.xml` | `<battery level="91" charging="false">` |

The `*-muted` and `*-level-zero` pair shows why the plugin can't work out mute from `volume` or `db`: both are the same when a player is muted and when its level is zero. Only the level from before the mute tells the two apart, and the firmware only sends that while the player is muted.
