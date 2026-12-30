# Features

**homebridge-bluos**

This is a checklist of what's built. The plugin aims to cover everything about a BluOS player that HomeKit can express well, so this list should keep growing. The [roadmap](README-DETAILED.md#roadmap) shows what's coming, and [PROTOCOL.md](PROTOCOL.md) describes the part of the API that's already mapped.

## Built

- ✅ As many BluOS zones as you like in one platform block
- ✅ A volume slider for each zone, 0–100, on the same scale as the BluOS app
- ✅ The slider is a fan (default) or a lightbulb. Siri commands for the lights don't touch the fan
- ✅ A mute switch. When you unmute, you get back the level the player remembered
- ✅ Volume preset switches, each for one exact level. Siri can use them by name. Turning one on sets the level, and turning it off does nothing
- ✅ Battery (level, charging, low battery) on the volume tile, or on the mute tile if there's no slider, for players with a battery pack. If a player has neither of those, the battery gets its own tile, but the Home app can't show that one
- ✅ A reboot switch for each player. Turning it on reboots the player, also when a scene or an automation turns it on. Turning it off does nothing, so "turn everything off", or a scene that turns it off, can't reboot the stereo. You can still press it when the player has stopped answering. On a multi-zone chassis it reboots the whole box, because BluOS has no way to avoid that, and the log warns you at startup if other rooms in your configuration go down too
- ✅ No double reboots. The tile stays on until the plugin has sent the request, and doesn't spring back while HomeKit is still waiting. The plugin ignores a press during a restart, and skips a box that's already restarting, because a request to it could only fail
- ✅ An optional "reboot all" switch that reboots every BluOS player on the network, with one request for each box, not for each zone. The info log shows a count (`found … device(s), … player(s)`), then `N of N device(s) rebooted`, and `skipping N device(s) already restarting` if some boxes are already down. The debug log names each box before the plugin sends anything. Accessories on a box that was just rebooted stay quiet until it answers again, and then show its real state. You choose the name with `options.rebootAllName`, so you can put the switch in any room of the Home app
- ✅ The plugin recognises a fixed-output player from `volume="-1"`. Discover Players doesn't offer a slider for it. If the slider is on in the configuration anyway, it shows No Response, and one log line explains why
- ✅ Multi-zone chassis (NAD CI S2, CI 580): each zone is its own player, on its own port
- ✅ mDNS discovery in the settings page. If your network filters multicast, you can enter an address yourself
- ✅ The settings page writes the configuration for you, including the identity that the plugin uses to recognise each player
- ✅ Long-polling `/SyncStatus`, so a change at the front panel, on the remote or in the BluOS app reaches HomeKit in about a second
- ✅ One poll loop for each zone, because the long-poll etag belongs to the zone, not to the chassis
- ✅ One place in the code enforces the API's rule of one second between requests for the same resource. It also limits how fast control calls go out, and sends writes to one chassis one at a time
- ✅ One time limit for connecting, another for the whole request, and a limit on the size of a response
- ✅ A new connection for each request, so a long poll that's waiting can't hold up a write
- ✅ How far a write goes depends on the zone's role in its group at that moment, and this was checked with a real group. A group leader takes its followers with it (`tell_slaves=1`), and every other zone moves alone (`tell_slaves=0`). The plugin always sends one of the two, and never leaves it to the firmware's default
- ✅ No volume limit of its own. The limit you set on the player is the only one, and the hardware enforces it for every controller
- ✅ If the player changes a level to fit its own range, the plugin shows the player's level, not the one you asked for
- ✅ When a HomeKit write reaches the player, the log shows `Name: SET n` / `ON` / `OFF`, with `(group)` if the zone leads a group
- ✅ The plugin answers a write before HomeKit gives up on it, and finishes slower work in the background
- ✅ If a write fails while HomeKit is still waiting, HomeKit shows No Response. The log has the cause once, and Homebridge doesn't report it as an error in the plugin
- ✅ When a slider leaves zero, HomeKit sends two writes, and the plugin turns them into one command
- ✅ A slider doesn't spring back after you set it. The plugin throws away a poll that was already waiting when you made the change. Then it long-polls from the last etag until the player reports the change, and drops an answer that still has the state from before it
- ✅ If the plugin cancels a poll on purpose, that doesn't count as a failure
- ✅ If a player can't be reached, the plugin waits longer between tries, up to a minute. A single failure only shows in the debug log. The warning comes with the third failed poll in a row, when the tile changes to No Response, and repeats at most once an hour. When the player answers again, the log says so
- ✅ After repeated failures, the plugin looks for the player's new address, with a limit on how often. So you don't have to do anything when a DHCP lease changes
- ✅ One network sweep a minute, shared by all the players that are silent. It checks your configured players first, and stops once they've all answered
- ✅ A sweep at every startup. The plugin begins with the address in your configuration, and corrects it if the player has moved
- ✅ The plugin saves accessory state to the Homebridge cache at most every 30 seconds, and at shutdown, not at every volume step, because each save rewrites the whole cache file
- ✅ An accessory's identity is `MAC:port:kind` (plus the preset level), never the address, so you keep your accessories when the IP changes
- ✅ The plugin recognises the accessories in the cache by their identity and never replaces them, so rooms, scenes and automations survive
- ✅ If you rename a player, its accessories stay the same and get the new name
- ✅ HomeKit shows "No Response" until the plugin has read the real state, and again once the player stops answering
- ✅ If the plugin can't use the configuration, it turns itself off and keeps every accessory registered. It deletes nothing
- ✅ The plugin checks each player's entry separately. It skips a bad one with a warning, and the others keep working. The skipped player's accessories stay, and show No Response until you fix the entry
- ✅ The settings form rejects a host that the plugin would reject, such as `192.168.01.11`, so you don't save an address that makes the plugin skip the player at startup
- ✅ The XML parser limits size, depth, elements and attributes. The plugin cleans up outside text before it goes into the log, and limits the length of the brand and model that a player reports
- ✅ Discovery has limits: how many records it keeps, how many addresses it checks, and how many it checks at once. It doesn't check public IPv4 or loopback addresses
- ✅ A clean shutdown. The plugin cancels poll loops, waiting times, mDNS searches and discovery checks instead of letting them run out, and saves any accessory state that hasn't been saved yet
- ✅ If a player sends no long-poll etag, the plugin reads it at most every 30 seconds. The API requires that from a client that doesn't long-poll
- ✅ If the plugin can't control a cached accessory, that accessory shows No Response, and the log says what to do about it. It never shows an old value forever
- ✅ A settings page in the Homebridge UI, plus a plain `config.schema.json` form
- ✅ Works with Homebridge v2.0 and later
- ✅ Works with Node.js 22, 24 and 26

## Not built yet

These are planned, in roughly this order. For each one, the protocol has to be checked on real hardware first, so none of them has a date:

- ⏳ Group scenes: one switch that forms or breaks a named group (`/AddSlave`, `/RemoveSlave`). The BluOS app can't put that into an automation
- ⏳ A chime (`/Doorbell?play=1`), so a HomeKit doorbell or door sensor can sound on your speakers
- ⏳ Transport control: play and pause as a switch that a scene or a voice command can use, with skip and back
- ⏳ Station preset switches that start a saved BluOS preset by name (`/Presets`, `/Preset?id=`)
- ⏳ Input switches, for players that have physical inputs (`/RadioBrowse?service=Capture`, `/Play?url=`)
- ⏳ A playback sensor, so "when music starts in here" can trigger other accessories
- ⏳ Small volume steps in dB (`/Volume?db=±2`), so a physical button can turn the volume up or down a step
- ⏳ Shuffle and repeat
- ⏳ A sleep timer, once it's confirmed how to set one. `/Status` reports the minutes that are left, but API v1.7 doesn't document an endpoint that sets it

Anything that reads the playback state needs a second long poll for each zone, because `/Status` has its own etag. Because of that cost, it won't always be on: you'll turn it on for each player. If a zone follows a group, the firmware also passes `/Status` and playback control on to the leader, so a follower's playback tile always acts on the whole group.

One idea is still being weighed: a single media tile for each player (`SmartSpeaker` or `Television`) instead of separate switches. How the Home app shows those depends on the iOS version.

## Not planned

HomeKit can't show a library or a queue, and you can't tell it to "play the third album by that artist". The BluOS app does these things properly, and a second controller with its own idea of the state is worse than none:

- ❌ Browsing, search and favourites
- ❌ Queue building and editing
- ❌ Now-playing metadata and artwork
- ❌ Player setup, streaming-service sign-in, firmware updates

## Accessories per player

| Configuration | HomeKit service |
| --- | --- |
| `volumeSlider` | Fanv2 (default) or Lightbulb, as a 0–100 slider |
| `mute` | Switch |
| `volumePresets[]` | Switch, one per level |
| `battery` | Battery service on the volume tile, or on the mute tile if there's no slider. A Battery accessory of its own only if both are off |
| `reboot` | Switch that turns itself off again |

## Accessories per platform

| Configuration | HomeKit service |
| --- | --- |
| `options.rebootAll` | Switch that turns itself off again. There's one for the whole install, and it reboots every box it can find. You name it with `options.rebootAllName` |

## Protocol surface

[PROTOCOL.md](PROTOCOL.md) describes the part of the BluOS Custom Integration API that this plugin uses, and the places where real hardware disagrees with the specification.

## Architecture

[DEVELOPMENT.md](../DEVELOPMENT.md) explains how to build and test the plugin, and how to add a capability.
