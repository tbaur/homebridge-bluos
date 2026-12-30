# BluOS Custom Integration API: what this plugin relies on

This page describes the part of the API that this plugin uses, and the places where real hardware and the published specification disagree. Everything marked **verified** was measured on physical players with BluOS firmware **4.16.6**: a NAD C658, a two-zone NAD CI S2, a Bluesound P430 soundbar and a portable with a battery. The reboot measurements came later, on a CI S2 with **4.16.22**, and the text says so where they appear. The recorded responses are in [`tests/fixtures`](../tests/fixtures), so the parser is tested with what the firmware really sends, not with what the specification suggests.

"The specification", or "spec", means **Custom Integration API v1.7**.

## Transport

| Property | Value |
| --- | --- |
| Protocol | HTTP/1.1, plain text XML, no authentication |
| Port | `11000` for a player, and `11010`, `11020`, `11030` for the extra zones of a multi-zone chassis (spec §1). Port 80 is a separate web server for the whole box. It serves `/diagnostics` and `/reboot`, and it's the only way to reach either |
| Discovery | mDNS `_musc._tcp.local` (primary) and `_musp._tcp.local` (secondary zones) |

There's no authentication of any kind. Anyone who can reach the port can change the volume. The plugin inherits that and can't improve on it, so nothing here is exposed beyond the LAN.

### Rate rules the API imposes

Spec §2 states these as requirements, not as advice:

- **At least one second** between two requests in a row for the *same resource*, "even if the first request returns in less than one second"
- **At most one request every 30 seconds** if you don't use long-polling

`api/client.ts` enforces the first rule, not the code that calls it, so no caller can break it by accident. The second rule rarely matters, because the plugin long-polls every zone. The poller only makes a plain read when it has no etag to long-poll with: at the start, and for the one cycle after an address change, a reboot or a failed poll. The one-second rule already spaces those out. If a player answers without an etag, there's nothing to long-poll with, so the poller waits 30 seconds before its next plain read.

The plugin adds two rules of its own. It leaves 100 ms between control calls to one endpoint, so a HomeKit scene that touches several tiles can't flood a player. And it sends the writes for one *chassis* one at a time, because the zones of a CI S2 are one box on one IP.

## `/SyncStatus`

This is where the plugin reads the state. Volume, mute and grouping all come from here.

This response was recorded from a NAD C658. It's complete, but the lines are wrapped here, and the player sends it as one line. The addresses and the MAC were replaced with made-up ones, as in everything in [`tests/fixtures`](../tests/fixtures):

```xml
<SyncStatus etag="9" syncStat="9" version="4.16.6" id="192.168.1.10:11000"
            db="-42" volume="41" name="Amplifier" model="C658" modelName="C658"
            class="streamer" icon="/images/players/C658_nt.png" brand="NAD"
            schemaVersion="34" initialized="true"
            mac="90:56:82:00:00:01"><bluetoothOutput></bluetoothOutput></SyncStatus>
```

| Attribute | Meaning |
| --- | --- |
| `volume` | `0`–`100`, or `-1` for a fixed-output player (spec §2.2) |
| `db` | Current output in dB. `-100` means silence |
| `muteVolume` | The level to go back to on unmute. **Only there while muted** |
| `muteDb` | The dB value to go back to on unmute. Only there while muted |
| `mac` | The MAC of the chassis. On a secondary zone, the zone's port comes after it, as a seventh field separated by a colon |
| `etag`, `syncStat` | Tokens that stand for the state. Their content doesn't tell you anything. A long poll passes back the `etag` |
| `id` | The `host:port` that the player thinks it has. `readSyncRole` compares `<master>` with it, and with the address that the request went to, so a player you reach by hostname still recognises its own `<master>` |
| `brand`, `model`, `modelName`, `version` | What the player is. HomeKit gets the brand and the model, but not this `version`. As the firmware revision, it gets the version of the plugin. The settings page shows the player's `version` |
| `<master>` | There when this zone follows another one in a group. Compare it with `id`, because a zone can name itself for a moment while it regroups |
| `<slave>` | One for each follower when this zone leads a group, with the follower's `id`, `port` and `name` |
| `group` | Text that names the group's members, e.g. `Zone Three+Zone Four`. Only the leader has it, and the plugin doesn't use it to decide anything |
| `<battery level="91" charging="false"/>` | A child element, only on players with a battery pack |

### Long-polling (verified)

`GET /SyncStatus?timeout=<seconds>&etag=<etag>` keeps the connection open until the state changes or the time is up.

- With a **current** etag, `timeout=15` held for **15.03 s** and returned the same document again
- With a **stale** etag, the same request got an answer in **44 ms**
- A poll waits **per zone, not per chassis**: changing the volume of zone one didn't wake the poll of zone two. So a multi-zone chassis needs one poll for each zone
- A control call on a separate TCP connection works normally while a poll is waiting, so a write doesn't have to interrupt a read
- Right after a change, the player can answer one more request with the state from **before** it, and with the old etag. After a volume write on a CI S2, a long poll with the old etag woke up **25 ms** later with the new level, and a plain read sent 1 ms after that still returned the old level and the old etag

After a write, the plugin reads again with a long poll from the last `/SyncStatus` etag, not with a plain read, because that poll only answers once the player reports the write. The poller only makes a plain read if it has no etag, for example after a failed poll.

Readings that arrive while a write is on its way are held back until the write is done. Then the plugin publishes the latest one, but only if no write result has replaced it. The poll after any change can run into the same old state. So if a reading brings back the etag that was just replaced, within two seconds, the plugin throws that reading away, once.

The plugin uses `timeout=100`. The specification recommends 180 s for `/SyncStatus` and forbids anything under 10 s. 100 s stays within that, and it nearly halves the longest time before the read from an unplugged player times out. That timeout is how the plugin notices a player that goes silent without ever closing the connection.

### Mute is not what the specification suggests (verified)

This finding decided how the plugin handles state. Here's the same zone in three states:

| State | `/SyncStatus` reports |
| --- | --- |
| Playing at 60 | `volume="60" db="-32.1"` |
| **Muted** | `volume="0" db="-100" muteVolume="60" muteDb="-32.1"` |
| **Level set to 0** | `volume="0" db="-100"` |

This has three consequences:

1. **`/SyncStatus` never sends a `mute` attribute at all.** It doesn't send `mute="0"` when unmuted, or `mute="1"` when muted. `/Volume` sends one, but `/SyncStatus` doesn't
2. `volume="0"` and `db="-100"` are **identical** when the zone is muted and when its level is zero, so you can't use either one to detect mute. If the plugin used `db`, the mute tile would turn on whenever somebody dragged the slider to zero
3. Only `muteVolume`/`muteDb` tell the two apart. The firmware sends them **only while muted**

So the plugin treats a zone as muted when it reports the level from before the mute. See `readMuted` in `api/sync-status.ts`. The `*-muted` and `*-level-zero` fixtures test both cases.

### Multi-zone identity (verified)

On a two-zone CI S2, both zones report the MAC of the same chassis, but the secondary one adds its own port:

| Zone | Endpoint | `mac` as reported |
| --- | --- | --- |
| One | `:11000` | `90:56:82:00:00:02` |
| Two | `:11010` | `90:56:82:00:00:02:11010` |

So the MAC alone doesn't tell you which zone it is. The plugin uses `MAC:port` as the identity (`api/identity.ts`), with the zone's own control port. That stays the same after a firmware update, and after a DHCP lease change.

## `/Volume`

This is how the plugin sets volume and mute. You can also read from it.

```
GET /Volume?level=35&tell_slaves=0     → set this zone to 35, and nothing else
GET /Volume?level=35&tell_slaves=1     → set this zone and anything grouped under it
GET /Volume?mute=1&tell_slaves=0       → mute this zone
GET /Volume                            → read
```

```xml
<volume db="-42" offsetDb="0" mute="0" etag="4f3722e3..." source="Endpoint">41</volume>
```

The level is the **text** inside the element, not an attribute. In `/SyncStatus` it's the reverse: there, the level is an attribute. Here, `mute` *is* there, whether the zone is muted or not.

### `mute=1` mutes (verified), and the spec's parameter table is wrong

The parameter table in spec §3.1 says the opposite. But sections 3.4 and 3.5, the tables of response attributes, and the hardware all agree with what the plugin does. On a real player, writing `mute=1` gave `mute="1" muteVolume="72"`, and writing `mute=0` brought the level back. The plugin follows the hardware.

### `tell_slaves` is always sent explicitly, and follows the zone's role

This parameter decides whether a change also goes to the players grouped under this one. The plugin never leaves it to the firmware's default, because the right answer depends on what the zone is at that moment:

| Zone's `syncRole` | Sent | Reasoning |
| --- | --- | --- |
| `primary` (leads a group) | `tell_slaves=1` | While the group exists, the leader's tile *is* the control for the group. The BluOS app's own slider works the same way |
| `secondary` (follows one) | `tell_slaves=0` | A tile named after one room must not change the room that leads it |
| `standalone` | `tell_slaves=0` | There's nobody to pass it on to |

The role comes from the last `/SyncStatus`. If you break up a group, the next poll picks that up, and the plugin doesn't have to keep track of anything. The same rule applies to mute and to volume presets. They all mean "put this room at this level", so it would make no sense if one of them reached the group and another didn't.

### Grouping as reported (verified)

These were recorded from two zones of one CI S2 while they were grouped, on firmware 4.16.6. The leader lists one `<slave>` for each follower, and gets a `group` attribute that's only for display:

```xml
<SyncStatus etag="101" id="192.168.1.14:11000" volume="60"
            name="Zone Three" group="Zone Three+Zone Four" mac="90:56:82:00:00:05">
  <slave id="192.168.1.14" port="11010" name="Zone Four" model="CI-S2" icon="…"></slave>
  <pairWithSub></pairWithSub>
</SyncStatus>
```

The follower names its leader. The port is an attribute here, not part of the text:

```xml
<SyncStatus etag="108" id="192.168.1.14:11010" volume="60"
            name="Zone Four" mac="90:56:82:00:00:05:11010">
  <master port="11000">192.168.1.14</master>
</SyncStatus>
```

Both are fixtures. Two details matter:

- Grouping is per zone, not per chassis. These two zones share a network card and a MAC, and one leads the other. So the MAC alone can't tell you which zone it is, or how far a write goes.
- The follower keeps reporting **its own** volume while it's grouped (60 here, independent of the leader's). `/Status` doesn't do that.

### `zoneMaster="true"` is not grouping

A Bluesound player lists its stereo-pairing options as children:

```xml
<zoneOptions>
  <option zoneMaster="true">left</option>
  <option zoneMaster="true">right</option>
</zoneOptions>
```

This is about pairing, and says nothing about groups. If a lookup for `master` ignores case, or matches part of a name, it also finds `zoneMaster`, and then every paired speaker looks like a group follower. A fixture checks that such a player reads as `standalone`. A regex in `scripts/grouping.js` made exactly this mistake, and that's how the problem was found.

### The player's answer is authoritative

A player moves the level you ask for into its own configured dB range, so the answer can be different from the request. The plugin uses what the answer says. It never shows the level it asked for before the player has confirmed it.

This is also why the plugin has no maximum volume of its own. Level 100 isn't a fixed loudness. It's the top of the range that the player is set to, and you set that range for each player in the BluOS app. The player itself enforces the limit, for every controller including this one, so a HomeKit automation or a Siri phrase can't get past it. A second limit here could only say something wrong about the first.

## `/reboot`: the one command that is not a GET

This restarts a player. It's the only write in the whole API that uses POST, the only one that answers with HTML instead of XML, and the only one that you send without a BluOS port. That's why `api/http.ts` has a second method just for it, and why `BluOSClient.reboot` takes a host instead of an endpoint.

```
POST http://192.168.1.14/reboot
Content-Type: application/x-www-form-urlencoded

noheader=0&yes=1
```

### Served on port 80, so reboot is per box (verified)

The box's own web server handles reboot, together with `/diagnostics`. The control API of each zone doesn't. Each path below was tried with a plain `GET` on a CI S2 with firmware **4.16.22**. That shows where reboot is without restarting anything:

| Path | Port 80 | 11000 | 11010 |
| --- | --- | --- | --- |
| `/reboot` | **200**, an HTML confirmation page | 404 | 404 |
| `/Reboot` | 404 | 404 | 404 |
| `/diagnostics` | 200 | 404 | 404 |
| `/SyncStatus` | 404 | 200 | 200 |

Each chassis has one server on port 80. The two zones of a CI S2 share it, just as they share `/diagnostics`. **So a reboot restarts every zone behind an address, and you can't aim it at one of them.** This is the one place where BluOS doesn't work per zone. Grouping, volume, mute and the long-poll etag belong to each zone, on 11000/11010, while reboot belongs to the server for the whole box. Spec v1.7 and [`tbaur/bluos-controller`](https://github.com/tbaur/bluos-controller) both leave out the port, and both are right.

This has two consequences for the plugin. It sends only one reboot to each **host**, because a second request would reach a box that's already going down. And a player's reboot switch logs a warning at startup if other configured players share its address.

**There's no soft reboot.** `POST /Reboot` with `soft=1`, the second command that `bluos-controller` offers, returns 404 on every port. The path doesn't exist on this firmware, so the command can't be doing anything, whatever it seems to do. The row stays in the table above so that the next person doesn't go looking for it.

### The confirmation form is where the body comes from

`GET /reboot` on port 80 shows a page that asks "Reboot now?". The form on that page tells you what to POST:

```html
<form action="/reboot" data-ajax="false" method="POST">
  <input name="noheader" type="hidden" value="0"/>
  <button type="submit" name="yes">Yes</button>
  <button type="submit" name="no">No</button>
</form>
```

`yes` confirms the reboot and `no` cancels it, so a POST with neither does nothing. The plugin sends `noheader=0&yes=1`, which is what a browser sends when you press "Yes".

### What a reboot looks like from outside (verified)

Measured on a CI S2 with 4.16.22, sending the form above:

| Reading | Before | After |
| --- | --- | --- |
| HTTP status | | 200, in 13 ms |
| `/diagnostics` uptime | 70h56m10s | 26s |
| `:11000` | answering | down 18s, then back |
| `:11010` | answering | down 18s, then back |

The uptime started again from zero, so this was a hardware reboot, not only a restart of a service. The zones came back together, which confirms that one call covers the box.

### Re-checking it

[`scripts/reboot.js`](../scripts/reboot.js) sends one kind of request in each run, and uses the uptime to decide whether it worked. A 200 proves nothing by itself: if a request gets a clean answer but the uptime keeps counting up, the request did nothing.

```bash
node scripts/reboot.js --host 192.168.1.14:11010 --variant hard-noport --watch 11000,11010 --confirm
```

The script has to get two things right. If it gets either one wrong, you get a wrong answer that looks certain.

1. It compares uptime as a **number**. The uptime goes up while the script watches, so only a decrease means a restart.
2. It **retries** the reading afterwards. Port 80 comes back later than the control ports, so a single read can come while the web server is still starting, and then the answer is "unknown". Unknown isn't the same as unchanged.

### A rebooting player will not answer cleanly

If the plugin loses the connection after the whole request went out, it counts that as **success**. If it loses the connection before that, it counts it as a failure. This is the only call where that's safe. A player that's restarting can't finish its answer, so if the plugin insisted on a clean one, it would report a failure exactly when the command worked.

`ConnectionError.delivered` tells the two apart. It needs both a completed TCP connection and a fully written request. Node emits `finish` even for a request whose socket never connected, so `finish` alone would count a request as delivered when the player never heard anything.

The timeout is short (3 s) for the same reason: waiting longer only delays the moment when the plugin accepts a half-finished exchange. `bluos-controller` uses 2 s and prints "Sent (No Ack)".

### Reboot is not serialised per chassis

The plugin sends all its other writes to a host one at a time, because volume and mute changes come fast and repeatedly, and one HomeKit scene can touch several tiles on one IP at once. A reboot is one request per box per press, so it skips that lock. With the lock, if a box died in the middle of its answer, everything queued behind it would have to wait for the whole timeout. The one-second gap for the same resource still applies to each host, and that's what spaces out a second press.

## Discovery

The plugin uses mDNS, and looks for two service types:

| Service | Advertised by |
| --- | --- |
| `_musc._tcp.local` | Primary players |
| `_musp._tcp.local` | Secondary zones of a multi-zone chassis (spec appendix §13.1, LSDP class `0x0003`) |

The plugin can use a zone once it knows the port, from the `SRV` record, and a **local** IPv4 address. The address comes from an `A` record if there is one, and otherwise it's the address that the answer came from. The plugin ignores public IPv4 and loopback addresses, so a packet on the LAN can't make it contact Homebridge itself or a host outside the network.

`TXT` records have `model`, `version`, `mac` and `zs`, but secondary zones **leave out `mac`**. That's why the plugin always reads `/SyncStatus` to confirm a player's identity, and never trusts the advertisement alone.

**LSDP** (UDP 11430) is documented as an alternative, and was tried first. It failed repeatedly with these players, while mDNS answered reliably. So discovery only uses mDNS, and if your network filters multicast, you can enter the address yourself.

## What this plugin does not use yet

The plugin doesn't use `/Status`, `/Play`, `/Pause`, `/Skip`, `/Back`, `/Presets`, `/Browse`, `/AddSlave` or `/RemoveSlave` today. `scripts/reboot.js` reads `/diagnostics`, but the plugin doesn't. The plugin reads grouping and respects it today. Forming and breaking groups (`/AddSlave`, `/RemoveSlave`) and playback control are on the [roadmap](README-DETAILED.md#roadmap). Browsing, queue editing and artwork aren't planned, because HomeKit can't show them, and a second controller with its own idea of that state is worse than none. See the [scope note](README-DETAILED.md#scope).

## Sources

- BluOS Custom Integration API v1.7 (§1 ports, §2 polling and rate rules, §2.2 fixed volume, §3.1/3.4/3.5 `/Volume`, appendix §13.1 LSDP classes)
- Measurements on a NAD C658, a NAD CI S2 (both zones), a Bluesound P430 and a portable with a battery, on firmware 4.16.6, and of reboot on a CI S2 with 4.16.22
- Recorded responses: [`tests/fixtures`](../tests/fixtures)
