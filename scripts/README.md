# Maintenance scripts

CI can't talk to real BluOS hardware, so that's what these are for. They aren't in the published package (`files` in `package.json` leaves this directory out), and they aren't part of the test suite.

`smoke.js`, `grouping.js` and `capture-fixture.js` load the compiled plugin from `dist/`, so a result tells you something about the code that users really get, not about a second version of the protocol. Run `npm run build` first.

No script has an address, MAC or player name built in. You give the target on the command line, or the script finds it with mDNS. Anything a script captures goes where you tell it to, or into `tests/fixtures/raw/`.

| Script | Writes to the player? | What it is for |
| --- | --- | --- |
| `smoke.js` | No | Checks everything end to end before a release: discovery, identity, and how the long-poll etag behaves |
| `grouping.js` | No | Compares how the firmware reports grouping with the role that the plugin works out |
| `capture-fixture.js` | No | Records raw `/SyncStatus` and `/Volume` XML to use as a test fixture |
| `pseudonymise.js` | No | Replaces the real values that you list in a capture, then checks that none of them are left |
| `reboot.js` | **Yes, it reboots it** | Finds out how reboot is addressed, and whether a given form of the request does anything at all |

Every script except `reboot.js` is read-only. None of them call a control endpoint, so they can't change a volume, a mute state or a group. If you want to capture a certain state, set it in the BluOS app first.

`reboot.js` is the exception, and it's destructive: it restarts hardware and interrupts playback. It never looks for targets by itself, so you have to give it a `--host`, and it doesn't send anything without `--confirm`.

## Before a release

```bash
npm run build
node scripts/smoke.js
node scripts/grouping.js
```

Discovery should find every zone. The identities should all be different, even for the zones of one multi-zone chassis. A current etag should keep the connection open, and a stale one should return immediately. `grouping.js` needs two zones that are already grouped in the BluOS app, so skip it if you can't form a group.

## Verifying grouping

The plugin only sends `tell_slaves=1` for a zone that it thinks leads a group. It sees that from the `<slave>` children in `/SyncStatus`. Both roles are recorded as fixtures, so the parser is covered. This script checks that the same is true on firmware or models that aren't:

1. Group two zones in the BluOS app
2. `node scripts/grouping.js`
3. The leader should report `slave` elements and `role=primary`. Each follower should report a `master` and `role=secondary`. Everything else should have no grouping elements at all

The script prints two lines for each zone: what the plugin sees, and what the firmware says. If they disagree, capture the raw body and fix `readSyncRole` in `src/api/sync-status.ts`. The third case matters as much as the first two. A paired Bluesound speaker has `zoneMaster="true"` in `<zoneOptions>`, and if something reads that as a group, a single speaker's writes go to a group that doesn't exist.

## Verifying reboot

Reboot is the only BluOS command that's a POST instead of a GET, and the only one that you send without a BluOS port. What this script found out is in [docs/PROTOCOL.md](../docs/PROTOCOL.md). The script stays here so you can check it again on other models and firmware.

You can answer half of the question without a reboot. A plain `GET` shows which paths exist on which ports:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://192.168.1.14/reboot        # 200
curl -s -o /dev/null -w '%{http_code}\n' http://192.168.1.14:11010/reboot  # 404
```

Start there. Only do the destructive run to confirm that a request really restarts the box:

```bash
npm run build
node scripts/reboot.js --host 192.168.1.14:11010 --variant hard-noport --watch 11000,11010 --confirm
```

There are four variants, and you send one in each run, so it's always clear which request caused what:

| Variant | Request | On 4.16.22 |
| --- | --- | --- |
| `hard-noport` | `POST http://host/reboot` body `noheader=0&yes=1` | Reboots the box |
| `hard-port` | `POST http://host:port/reboot` body `noheader=0&yes=1` | 404, no such path on the control port |
| `soft-port` | `POST http://host:port/Reboot` body `soft=1` | 404 |
| `soft-noport` | `POST http://host/Reboot` body `soft=1` | 404, `/Reboot` doesn't exist |

The uptime decides whether it worked. The script reads it from `/diagnostics`. If a request returns 200 but the uptime keeps running, the request did nothing, and a "reboot" that does nothing must not be released. The script takes care of two details. Without them, you'd get a wrong answer that looks certain:

- It compares uptime as a number, because the uptime goes up while the script watches, and only a *decrease* is a restart.
- It retries the reading afterwards, because port 80 comes back later than the control ports. A single read would report "unknown", which isn't the same as "unchanged".

`--watch` polls `/SyncStatus` on each port you name while the box restarts. If some firmware ever rebooted only one zone, that's how you'd see the other one stay up.

Write down anything new in [docs/PROTOCOL.md](../docs/PROTOCOL.md), including a variant that turns out to do nothing. Then the next person doesn't have to find that out again.

## Capturing a fixture

```bash
# Put the player in the state you want to record first, in the BluOS app.
node scripts/capture-fixture.js --host 192.168.1.10:11010 --label muted
node scripts/pseudonymise.js --map ~/bluos.map.json
```

Captures go into `tests/fixtures/raw/`, which git ignores, because a raw body has your MAC addresses, IP addresses and room names in it. Only files whose real values have been replaced belong in `tests/fixtures/`.

### The substitution map

This is a JSON file with *your* real values, so it must never be committed. Keep it outside the repository, or name it `*.map.json` here, because git ignores that name.

```json
{
  "substitutions": [
    ["<your player's address>", "192.168.1.10"],
    ["<your player's MAC>", "90:56:82:00:00:01"],
    ["<your player's name>", "Zone One"]
  ],
  "rename": [
    ["<captured filename>.syncstatus.xml", "nad-ci-s2-zone-one.syncstatus.xml"]
  ]
}
```

The values on the left are the exact text from your own capture. The placeholders above are only there because this file is public and your values must not be.

The script replaces the longest values first, so a short value can't replace part of a longer one. Replace like with like: an address with an address, and a MAC with a MAC that has the same vendor prefix. That way, the parser is still tested with realistic data.

Afterwards, the script lists every MAC and IP address that's still in the output, and it fails if any value from your map is still there. Only you can tell whether the values that are left are made up, so read that list. Don't trust the exit code alone.

```bash
# Audit what is already committed, without rewriting anything:
node scripts/pseudonymise.js --in tests/fixtures --check
```

## Note on output

These scripts print player names, addresses and MAC addresses to the terminal. They're meant to, but it also means that their output describes your network. Remove those values before you attach the output to a public issue.
