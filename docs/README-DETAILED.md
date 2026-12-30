# homebridge-bluos: detailed documentation

This page is the full reference behind the [README](../README.md). It explains every accessory and every setting, the log lines you'll see, and what to do when something looks wrong.

## Table of Contents

- [Scope](#scope)
- [Accessories in detail](#accessories-in-detail)
- [Reliability in detail](#reliability-in-detail)
- [Full configuration reference](#full-configuration-reference)
- [Accessory identity](#accessory-identity)
- [Reading the log](#reading-the-log)
- [Apple Shortcuts](#apple-shortcuts)
- [Roadmap](#roadmap)
- [Troubleshooting](#troubleshooting)
- [Security](#security)
- [Quality](#quality)

---

## Scope

The goal is to cover everything about a BluOS player that HomeKit can express well. The accessories are built one at a time, and each one is tested on real hardware before it's released.

Some things stay in the BluOS app, because HomeKit has no way to express them: browsing, search, building a queue, artwork, and setting up a player in the first place. HomeKit can't show a library, and you can't tell it to "play the third album by that artist". Anything this plugin offered there would be a worse version of an app you already have.

HomeKit is better at tiles, scenes, automations and voice commands, so those are what this plugin adds.

## Accessories in detail

### Per zone

**Volume slider.** 0–100, the same scale as the BluOS app. It's a fan by default, or a lightbulb if you prefer. See [why is my volume a fan](#why-is-my-volume-a-fan).

**Mute switch.** It's on when the player is muted. When you unmute, you get back the level the player remembered. For BluOS, muting isn't the same as setting the level to zero: only mute remembers the level to come back to.

**Volume preset switches.** One switch for each level, for example "Zone One Evening" at 15. Siri can use them by name, and in an automation they're much safer than a slider. Turning one on sets the level. Turning it off does nothing.

**Battery.** The charge level, whether it's charging, and a low-battery warning, for players with a battery pack (PULSE FLEX with BP100, PULSE M). The Home app can't show a Battery accessory by itself, so the battery goes on the volume tile, or on the mute tile if there's no slider. If a player has neither of those, the battery still gets its own tile, but the Home app keeps saying Not Supported for that one.

**Reboot switch.** Turning it on reboots the player, also when a scene or an automation turns it on. Turning it off does nothing, so "turn everything off", or a scene that turns it off, can't reboot your stereo. You can still press it while the player shows No Response, which is exactly when you need it.

The tile stays on while the plugin sends the request, then goes off again. If you press it while a restart is still going on, the plugin ignores the press and doesn't send a second request. Nothing serves the reboot page while a box starts up, so that request could only fail, and the log would say that the reboot didn't work.

On a multi-zone chassis, it reboots every zone. The box's own web server handles the reboot, not the zone's control port, so "Zone One Reboot" on a CI S2 also takes down the other room. There's no way to avoid this. At startup, the plugin logs a warning that names the other rooms in your configuration that go down too.

**Grouping awareness.** If a zone leads a BluOS group, its tile moves the whole group, just as its slider does in the BluOS app. Every other zone moves alone. The plugin says which of the two it wants in every write, and never leaves that to the firmware's default.

**Accessory Information.** The brand and model that the player reports, the plugin version as the firmware revision, and a random serial number that stays the same.

### For the whole install

**Reboot all.** Off by default. One switch that reboots **every BluOS player it can find on the network**, not only the ones in your configuration. It looks for players with mDNS and adds the ones you've configured, so it still reaches those if your network filters multicast. A scene or an automation that turns it on reboots all of them too. Turning it off does nothing.

The info log shows a count (`found 2 device(s), 3 player(s)`), then `2 of 2 device(s) rebooted`. Before the plugin sends anything, the debug log names every box and the players on it. One press sends one reboot to each box, so a multi-zone chassis reboots once and takes all of its zones with it. If a box can't be reached, you see a warning (`could not reboot`), and the others still reboot.

One press starts one wave of reboots. The sweep can take longer than HomeKit waits for a write, so the tile stays on until the wave is done, and the plugin ignores a press during that time. It skips boxes that are already restarting and logs how many (`skipping 1 device(s) already restarting`). The total only counts the boxes that it sent a reboot to.

You choose its name with `options.rebootAllName`. It's the only accessory that doesn't belong to a room, so you decide where it goes in the Home app.

## Reliability in detail

**Discovery in the settings page.** The settings page finds zones with mDNS and writes the configuration for you, including the identity that the plugin uses to recognise each player. It only checks local IPv4 addresses (private, CGNAT/Tailscale, link-local), and skips public and loopback ones. If your network filters multicast, you can enter an address yourself. A loopback address is allowed there, because you typed it.

**Long-polling, not polling.** The plugin requests `/SyncStatus?timeout=100` with an `etag`, and the player answers as soon as something changes. So a change at the front panel, on the remote or in the BluOS app reaches HomeKit in about a second, without flooding the player with requests. Each zone has its own poll loop, because the etag belongs to the zone, not to the chassis.

**Follows the API's rate rules.** As the BluOS specification requires, the plugin leaves at least one second between two requests for the same resource. Writes to one chassis go one at a time, and different chassis don't wait for each other. Every request gets its own connection, so a long poll that's waiting can't hold up a write.

**Survives a DHCP lease change.** An accessory's identity is the player's MAC and zone port, never its address. If a player moves, the plugin finds its new address by itself. After a restart, it begins with the address in your configuration again, and a sweep at startup corrects it. Players that stop answering share one network sweep a minute instead of each running their own, and a sweep stops checking zones once every configured player has answered.

**Backs off when a player is off.** The plugin waits longer between tries, up to a minute, instead of trying a missing player every second. A single failure only shows in the debug log. After three failed polls in a row, the player's accessories show No Response, and each one logs a warning. The warning repeats at most once an hour while the player stays away, and you see a line when it answers again.

**Answers HomeKit promptly.** The plugin answers a write before HomeKit gives up on it. Anything slower is finished in the background, and the result still reaches HomeKit with the next poll.

**No volume jumps.** When a slider leaves zero, HomeKit sends two writes, and the plugin turns them into one command. A slider also doesn't spring back after you set it. The plugin throws away a poll that was already waiting when you made the change, and holds back readings that arrive while the change is being sent. Then it waits for the player to report the change, because a plain read right after it can still return the old level.

**Honest state.** An accessory shows No Response until the plugin has read the player, and again once the player stops answering. It never shows a made-up value.

**Never loses your rooms.** If the configuration is broken, the plugin turns itself off, and every accessory stays registered and shows No Response. The plugin recognises the accessories in the cache by their identity and keeps using them. It never replaces them.

If one player's entry is bad, the plugin skips it with a warning, and the other players keep working. While any entry is skipped, the plugin doesn't remove anything. The skipped player's accessories stay registered and show No Response until you fix the entry.

**Light on the SD card.** Homebridge rewrites its whole accessory cache file every time a plugin saves to it. This plugin saves at most every 30 seconds, and once at shutdown. If you turn the volume knob on the front panel through twenty steps, that's one write, not twenty.

**No volume ceiling of its own.** The player maps 0–100 onto the range it's set to, and brings anything above that range down to its limit. The limit you set on the player is the only one, and the hardware enforces it for every controller.

## Full configuration reference

You can only have one `BluOS` platform block (`singular` in the schema), but it can hold as many players as you like.

### Platform options

| Option | Required | Description |
|---|:-:|---|
| `name` | ✓ (UI) | The name you see in the Homebridge log. If you edit `config.json` by hand and leave it out, the log uses the platform alias, `BluOS` |
| `devices` | ✓ | The list of players. If it's empty, the plugin still starts, but logs a warning. If it's missing or isn't a list, that's an error |
| `options.sliderService` | | `fan` (default) or `lightbulb`, for every slider |
| `options.discoveryTimeoutSec` | | How long to listen for players with mDNS, 1–30 seconds (default 5) |
| `options.rebootAll` | | Adds one switch that reboots **every BluOS player on the network** (default false), not only the ones in `devices[]` |
| `options.rebootAllName` | | What that switch is called in the Home app, so you can keep it in the room you want. If you leave it out, it's the plugin's `name` followed by `Reboot All` |

### `devices[]` entries

| Field | Required | Description |
|---|:-:|---|
| `id` | ✓ | The player's identity, normally `MAC:port`. Discovery fills it in. **If you change it, the accessories lose their HomeKit rooms and automations** |
| `name` | ✓ | The room's name. The accessories get their names from it: `Zone One Volume`, `Zone One Mute`, `Zone One Battery` and `Zone One Reboot`. Each preset has its own name |
| `host` | ✓ | IP address or hostname |
| `port` | | Control port (default 11000). The extra zones of a multi-zone chassis use 11010, 11020 and 11030 |
| `volumeSlider` | | Adds the slider (default true) |
| `sliderService` | | The slider style for this player, if it should be different from the platform setting. Empty means "use the platform setting". If you change it, the plugin removes the old control from the accessory, so you don't end up with both |
| `mute` | | Adds a mute switch (default false) |
| `battery` | | Adds a battery sensor (default false). It's only useful if the player has a battery pack |
| `reboot` | | Adds a switch that reboots this player (default false). Rebooting interrupts playback, and on a multi-zone chassis it reboots every zone on that box |
| `volumePresets[]` | | `{ "name": "...", "volume": 0-100 }`. If one player has the same level twice, the plugin skips the second one with a warning |

### A complete example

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
          "reboot": true,
          "volumePresets": [
            { "name": "Zone One Quiet", "volume": 15 },
            { "name": "Zone One Loud", "volume": 70 }
          ]
        },
        {
          "id": "90:56:82:00:00:02:11010",
          "name": "Zone Two",
          "host": "192.168.1.11",
          "port": 11010,
          "volumeSlider": true
        }
      ],
      "options": {
        "sliderService": "fan",
        "discoveryTimeoutSec": 5,
        "rebootAll": true,
        "rebootAllName": "Restart All Speakers"
      }
    }
  ]
}
```

## Accessory identity

An accessory's identity is the player's `id` plus the kind of accessory, and for a preset, its level. It doesn't include the address, so you can change `host` or `port` and keep your accessories.

If you rename a player, its accessories stay the same and get the new name. If you change a preset's `volume`, you get a **new** accessory. The plugin removes the old one, and its room, scenes and automations go with it. So rename as often as you like, but only change a preset's level when you're ready to set it up again in the Home app.

The serial numbers in Accessory Information are random. The plugin makes one for each accessory and keeps it in the Homebridge accessory cache. If you clear that cache, the accessories get new ones.

## Reading the log

Startup:

```text
[BluOS] Initializing BluOS platform
[BluOS] Loading cached accessory: Zone One Volume
[BluOS] Loading cached accessory: Zone One Mute
[BluOS] Loading cached accessory: Zone Two Volume
[BluOS] homebridge-bluos v2.1.0 → 2 zone(s), 4 accessory(s)
[BluOS] Zone One → 192.168.1.11:11000 (NAD CI S2)
[BluOS] Zone Two → 192.168.1.11:11010 (NAD CI S2)
[BluOS] Restored accessory "Zone One Volume" (volume) at 192.168.1.11:11000
[BluOS] Restored accessory "Zone One Mute" (mute) at 192.168.1.11:11000
[BluOS] Registering accessory "Zone One Quiet" (preset 15) at 192.168.1.11:11000
[BluOS] Restored accessory "Zone Two Volume" (volume) at 192.168.1.11:11010
[BluOS] Watching 2 zone(s) for changes (long-poll)
[BluOS] Platform ready
[BluOS] Zone One Volume: 0 (muted, level 42, initial)
[BluOS] Zone One Mute: ON (initial)
[BluOS] Zone One Quiet: OFF (muted, initial)
[BluOS] Zone Two Volume: 30 (group member, initial)
```

If you report a bug, the version line and the zone lines are the most useful ones. A zone line shows the address in the configuration. If the player has moved, you see a `moved` line once the plugin has found it.

`Restored` means that the accessory came from the Homebridge cache, with its room and automations. `Registering` means it's new. The part in brackets says what the accessory does. `preset 15` is a preset switch for level 15.

`Platform ready` means that setup is finished. The `(initial)` lines come after it, one for each accessory, when its player answers the first poll. If a player is switched off, you see `is not responding` instead, and its `(initial)` lines come when it's back. Reboot switches have no state, so they don't have an `(initial)` line.

When a player has moved to a new address:

```text
[BluOS] Zone Two Volume [90:56:82:00:00:02:11010] is not responding: connect ETIMEDOUT 192.168.1.11:11010
[BluOS] Zone Two moved 192.168.1.11:11010 → 192.168.1.23:11010
```

The identity in brackets is the player's `id`, so you can tell two rooms apart even if they have the same name.

When a HomeKit write has reached the player:

```text
[BluOS] Zone One Volume: SET 35
[BluOS] Zone One Mute: ON
[BluOS] Zone One Quiet: SET 15
[BluOS] Zone One Volume: SET 40 (group)
```

For a mute switch, `ON` means muted. `(group)` means that the zone leads a BluOS group, so the write changed its followers too.

When something changes outside HomeKit, such as in the BluOS app, at the front panel or with a remote:

```text
[BluOS] Zone One Volume: 48 (external)
[BluOS] Zone One Volume: 0 (muted, level 48, external)
[BluOS] Zone One Mute: ON (external)
[BluOS] Zone Two Volume: 25 (group member, external)
```

This is what each kind of change logs:

- A HomeKit volume write logs one `SET` line. When the player then reports the new level, the plugin doesn't log it again as `(external)`, even if that report comes before the player has answered the write.
- A volume knob logs a line for each step that the player reports.
- A preset switch only logs when it turns on or off: once when the level reaches its preset, and once when the level moves away from it, not at every step.
- A HomeKit write to a zone that leads a group logs one `SET … (group)` line. The plugin doesn't log what the members report while that write runs. If a member has its own line, marked `group member`, the change reached it some other way, such as the BluOS app moving the whole group.
- A battery logs when it starts or stops charging, and when it becomes low or stops being low, not at every percent.

When you press Reboot All, the info log shows the count and the result, and the debug log names every box:

```text
[BluOS] BluOS Reboot All: found 2 device(s), 3 player(s)
[BluOS] BluOS Reboot All: rebooting 2 box(es) carrying 3 player(s): 192.168.1.11 (Zone One, Zone Two); 192.168.1.12 (Zone Three)
[BluOS] BluOS Reboot All: 2 of 2 device(s) rebooted
```

You only see the middle line in the debug log. If a box didn't take the request, you see a warning:

```text
[BluOS] BluOS Reboot All: could not reboot 192.168.1.11 (Zone One, Zone Two): connect EHOSTUNREACH
[BluOS] BluOS Reboot All: 1 of 2 device(s) rebooted
```

If a box is already restarting, the plugin skips it without a warning. The total only counts the boxes that it sent a reboot to:

```text
[BluOS] BluOS Reboot All: found 2 device(s), 3 player(s)
[BluOS] BluOS Reboot All: skipping 1 device(s) already restarting: 192.168.1.11
[BluOS] BluOS Reboot All: 1 of 1 device(s) rebooted
```

At startup, if a player with its own reboot switch shares a chassis with other players in your configuration:

```text
[BluOS] Zone One Reboot: will also reboot Zone Two: they are zones of one chassis, and BluOS reboots the whole box
```

After a reboot, the player's other accessories stay quiet. The plugin expects the player to stop answering, so you don't see `is not responding` or `is responding again`. The control ports often answer once more after the reboot is sent, before the box goes down, and the plugin doesn't take that as the end of the restart. The first poll that works after the silence gives HomeKit the player's real state. If the player is still silent after 90 seconds, you see `is not responding` as usual.

When the plugin can't use the configuration:

```text
[BluOS] devices[0] has no usable id (re-run discovery in the plugin settings); skipping devices[0]
[BluOS] all 1 configured device(s) were rejected; see the warnings above
[BluOS] BluOS is disabled until its configuration is fixed. Cached accessories are kept and will show as No Response, so rooms and automations are not lost.
```

The plugin only turns itself off if it had to reject *every* player, or if `devices` is missing or isn't a list. If one entry among several is bad, you see the first line, and the other players carry on. The plugin keeps the skipped player's accessories, and says so in the log:

```text
[BluOS] devices[1] host 192.168.1.300 is not a valid address or hostname; skipping Zone Two
[BluOS] keeping 2 cached accessory(s) that the configuration does not match, because a devices[] entry could not be used (see the warnings above). They show as No Response until the configuration is fixed: Zone Two Volume, Zone Two Mute
```

While any entry is skipped, the plugin doesn't remove anything, not even an accessory you meant to delete. It waits until it can read every entry, because the skipped one might be the one that still asks for that accessory.

## Apple Shortcuts

This "settle in" shortcut uses preset switches instead of the slider, so the levels are exact:

1. Turn **Zone One Quiet** On
2. Turn **Zone Two Quiet** On
3. Start your playlist in the BluOS app or with AirPlay

If you want quiet right now, one **Mute** switch is faster than any slider.

## Roadmap

The order depends on how well HomeKit can express each feature, not on how much work it takes. Each one is only released after it's been tested on real hardware, and what the test shows about the protocol goes into [PROTOCOL.md](PROTOCOL.md). [FEATURES.md](FEATURES.md) lists the endpoint that each one needs.

**Next:**

- Group scenes: one switch that forms or breaks a named group. You can do that by hand in the BluOS app, but the app can't put it into an automation.
- A chime (`/Doorbell`), so a HomeKit doorbell or door sensor can sound on your speakers.
- Transport: play and pause as a switch that a scene or a voice command can use, with skip and back.
- Station preset switches that start a saved BluOS preset by name, also with Siri.

**Likely:**

- Input switches, for players that have physical inputs.
- A playback sensor, so "when music starts here" can trigger other accessories.
- Small volume steps in dB, for automations with physical buttons.
- Shuffle and repeat.

**Needs verification first:** a sleep timer. `/Status` reports the minutes that are left, but v1.7 doesn't document a way to set it. So the endpoint has to be confirmed on real hardware before anything is built on it.

**Being weighed:** one media tile for each player, with HomeKit's `SmartSpeaker` or `Television` service instead of separate switches. When it works, it reads better in the Home app. But how the Home app shows it depends on the iOS version, and that needs checking before anyone's rooms depend on it.

**Not planned:** browsing, search, queue editing, artwork and now-playing metadata, and player setup. HomeKit can't show a library or a queue, and you can't tell it to "play the third album by that artist". The BluOS app does these things properly, so this plugin won't try to.

## Troubleshooting

1. **Nothing found by Discover Players.** mDNS often doesn't get across VLANs, or through some access points. Enter the address in the plugin settings, or add the player by hand in `config.json`
2. **Everything shows No Response right after a restart.** That's normal until the first read is done. Until the plugin knows the state, it says so instead of guessing
3. **Everything shows No Response and stays that way.** Look in the log for `BluOS is disabled until its configuration is fixed`. The plugin does nothing, and deletes nothing, until you fix the problem that the log reports
4. **A player has no slider.** It reports a fixed output level (`volume="-1"`), so the plugin can't set a level on it, and **Discover Players** doesn't offer a slider. If the slider is on in your configuration anyway, it shows No Response, and the log tells you once to turn it off
5. **The mute switch doesn't follow volume zero.** It's meant to work that way. For BluOS, muting isn't the same as setting the level to zero, and only mute remembers the level to come back to
6. **A zone on a multi-zone chassis is missing.** Check the port. Zone two is 11010, not 11000
7. **The volume moved but the slider didn't, for a second.** A change made on the player has to come back through the long poll first. A change made in HomeKit shows right away
8. **One zone's slider moved several rooms.** That zone leads a BluOS group at the moment, so its followers move with it, just as they do with its slider in the BluOS app. If you ungroup it in the BluOS app, it moves alone again
9. **The reboot switch turns itself off.** It's meant to. It's a button: it stays on while the plugin sends the request, then goes off again. Turning it off yourself does nothing, so "turn everything off", or a scene that turns it off, can't reboot your stereo. A scene or an automation that turns it on does reboot the player
10. **Reboot All rebooted a player you didn't configure.** It's meant to, and that's why it's off by default. It sweeps the network as well as using `devices[]`. The info log shows a count (`found … device(s), … player(s)`), and the debug log lists every player by name and address
11. **A reboot switch rebooted the room next door.** That's normal on a multi-zone chassis such as a CI S2. The box's own web server serves `/reboot`, not the zone's control port, so there's no way to reboot one zone of a shared box. At startup, the plugin logs a warning that names the other rooms
12. **A reboot press seems to be ignored.** Look for `a restart is already under way` or `is already restarting`. The plugin doesn't repeat a restart that's still going on. Nothing serves `/reboot` while a box starts up, so a second request could only fail, and the log would say that the reboot didn't work. The switch sends again after 90 seconds, or sooner if the player has gone quiet and answered again
13. **100 is louder than you ever want.** Set a limit on the player, in its settings in the BluOS app. What it's called depends on the model: a volume limit on Bluesound players, a maximum volume on NAD amplifiers. The plugin has no limit of its own, on purpose. The hardware enforces the player's limit for every controller, so no HomeKit automation or misheard Siri phrase can go above it, and a second limit here could only disagree with the first
14. **A player's tiles went to No Response after you edited its entry.** Look in the log for `skipping` and `keeping … cached accessory(s)`. The plugin couldn't use one of that player's fields, so it skipped the player and kept its accessories. Fix the field that the warning names, and restart Homebridge. Nothing was removed, so your rooms and automations come back as they were
15. If you edit `config.json` by hand, restart Homebridge afterwards

### Why is my volume a fan?

HomeKit has no speaker volume control that the Home app can show, so every plugin borrows another type of accessory. This one uses a **fan** and its rotation speed. It looks like a slider, and "Hey Siri, turn off all the lights" doesn't touch it. If it were a lightbulb, a command for the lights could silence your speakers, or set them to maximum. You can still choose a lightbulb if you prefer it.

## Security

The plugin talks to the players in your configuration, and to the ones it finds on your network with mDNS. There's no cloud, no account and no password to store. But the BluOS API has no authentication at all, so anyone who can reach a player on your network can already control it. What you need to protect is your network, not the plugin.

The plugin reads responses with its own XML reader, which limits size, depth and the number of elements, instead of a general-purpose parser. It cleans up any outside text before it goes into a log line. When you add a player by address in the settings page, the plugin checks the address before it contacts it, and if you entered a hostname, it also checks what the name resolves to. See [SECURITY.md](../SECURITY.md).

## Quality

- **Strict TypeScript:** `strict`, plus `noUncheckedIndexedAccess` and type-aware lint
- **Tested:** the Jest tests check how the plugin behaves and cover over 95% of statements. They use XML fixtures recorded from real hardware (NAD C658, CI S2, Bluesound P430, portable player), and also test the settings page that writes your configuration
- **CI:** build, lint (warnings are failures), type-check and test on Node 22/24/26, a job with Homebridge 2.0.0 (the oldest supported), a check that the committed `dist` matches the source, an audit of the runtime dependencies that also has to pass before every npm publish, and OSV scanning
- **No analytics:** no tracking, no cloud, no accounts

## More

- [Features](FEATURES.md): everything that's built, and what's planned
- [Protocol reference](PROTOCOL.md): how BluOS behaves, checked on real hardware
- [Development](../DEVELOPMENT.md): how to build, test and add a capability
