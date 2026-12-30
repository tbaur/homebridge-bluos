# Development

HomeKit talks to the platform. The platform decides which accessories exist, and starts one poller for each zone. Each poller long-polls through the client, which is the only part that talks to a player. The accessories turn the last reading into HomeKit characteristics.

```mermaid
flowchart LR
  HomeKit --> platform
  platform --> poller
  poller --> client
  client --> player["BluOS player"]
  ui["Settings page"] --> uiApi["ui-api"]
  uiApi --> client
  uiApi --> discovery
```

`src/api/` talks to the players, `src/devices/` is the HomeKit side, and `src/platform.ts` connects the two. Facts about the protocol are in [docs/PROTOCOL.md](docs/PROTOCOL.md), not here.

`dist/` is committed, so you can install the plugin straight from git. CI fails if it doesn't match `src/`, so run `npm run build` and commit `dist/` with every source change. There's no `prepare` script, because it would change files on every `npm install`. A release builds again from a clean `dist/`, and fails if the result is different from the committed one. Build with the locked dependencies (`npm ci`), because an old `node_modules` can produce different JavaScript.

The JavaScript that comes out of the build must not depend on which development typings are installed. So don't read a `const enum` from HAP-NodeJS at runtime. TypeScript copies the number of a `const enum` member into the build, and some HAP-NodeJS releases declare an enum `const` while others don't. Use a protocol constant instead, as `HAP_SERVICE_COMMUNICATION_FAILURE` in `settings.ts` does.

If an update of a development dependency still changes `dist/`, its Dependabot PR fails the `dist/` check. Run `npm run build` on that branch and push `dist/` to it.

## Invariants

If you break one of these, somebody loses their rooms, or the plugin starts guessing at the protocol.

- **Identity is `MAC:port:kind` (plus the preset level), never the address.** A DHCP change must not create new accessories. If a cached accessory matches the identity, take it over, and don't replace it. A preset with a different level *is* a new accessory.
- **A bad config turns the platform off. It doesn't unregister anything.** Rooms and automations survive a typo. If one `devices[]` entry is bad, the plugin skips it, and while any entry is skipped, it doesn't remove any accessory. The skipped player's accessories stay registered as No Response. Only a config that can't be used at all turns the platform off.
- **Unknown is No Response**, not zero. Characteristics report `SERVICE_COMMUNICATION_FAILURE` until a real `/SyncStatus` arrives, and again when the player stops answering. *There's one exception, the reboot switches:* they read `false` except while a press is being carried out, and you can always press them. The rule is there so that automations can't act on invented **readings**, and a button has no reading. `false` honestly means "not pressed", whether the player is answering or not. In the Home app you can't press a tile that shows No Response, so the reboot button would be greyed out in exactly the situation it's for. If you want to add a second exception, you need an argument that's just as good.
- **The plugin works out mute from `muteVolume` / `muteDb`.** `/SyncStatus` never sends `mute`, and `volume="0" db="-100"` is the same for a muted player and for level zero. See PROTOCOL.md.
- **`tell_slaves` is decided in one place** (`BaseAccessory.writeScope`): a group leader moves the group, and everyone else only changes their own zone. Don't make a special case for one accessory.
- **The rate rules are in `api/client.ts`.** One second between calls for the same resource, 100 ms between control calls, and one write at a time for each chassis. Make every call through the client, and don't open your own HTTP connection. *One call skips the chassis lock:* reboot. The lock protects an address from volume and mute changes that come fast and repeatedly. A reboot is one request per box per press. With the lock, a box that dies in the middle of its answer would hold up everything queued behind it for a full timeout. The one-second gap for the same resource still applies to each host.

- **Reboot goes to a host, not to an endpoint**, and it's the only call that does. The box's own web server handles it on port 80, and the control ports answer 404. So `BluOSClient.reboot` takes only a host, and there's no way to restart one zone of a multi-zone chassis. That's also why code that collects reboot targets must keep each host only once: a second request would reach a box that's already going down. See [docs/PROTOCOL.md](docs/PROTOCOL.md) for the measurements.
- **Cache writes go through `persistContext`**, which delays them and combines several into one. Don't call `updatePlatformAccessories` for each change. On every call, Homebridge rewrites its whole cache file, synchronously, no matter which accessories the call names.
- **Measure intervals with `monotonicNow()`, not `Date.now()`.** The gaps between requests, the reboot window, and the intervals for rediscovery and warnings all compare two readings, and NTP can set the normal clock back. A reading from before that would be in the future, and every request that waits on it would stall. For "never", start with `Number.NEGATIVE_INFINITY`, not zero, because the monotonic clock starts near zero with the process.
- **If the hardware and the spec disagree, the hardware wins.** Write the measurement down in PROTOCOL.md and add a fixture for it. Never commit a raw capture. [scripts/README.md](scripts/README.md) shows how to replace the real values in one, and `tests/unit/fixtures.test.ts` has a list of the addresses and MACs that are allowed in the tree.

The plugin gets a new capability if HomeKit can express it as a tile, a scene, an automation or a voice command. HomeKit can't do that with a library, a queue or artwork, so those stay in the BluOS app.

## Commands

Use Node 22, 24 or 26, the versions listed under `engines`. CI runs on all three. It also has a job with Homebridge 2.0.0, the oldest version that `engines` accepts, and it runs `npm audit` (at moderate for the runtime dependencies, and at high for all of them). The build job of the release workflow repeats the runtime audit before every release.

`@types/node` follows the newest version in that range, not the oldest. So the Node 22 job is the one that catches an API that the oldest supported Node doesn't have. Dependabot is told not to raise its major version, because the range and the types should move together.

```bash
npm install
npm run build                          # commit dist/ with the source
npm run lint                           # warnings are failures
npx tsc --noEmit -p tsconfig.test.json # src + tests
npm test                               # jest with coverage (NODE_ENV=test)
```

The tests never use the network. Before a release, run these with real players. They only read:

```bash
npm run build
node scripts/smoke.js
node scripts/grouping.js
```

The tests use fakes. `tests/helpers/hap.ts` stands in for HAP. `api/http.ts` is the only module that's tested with a real socket, on loopback. Coverage includes `homebridge-ui/` and has to be at least 80%. Use fake timers, not real sleeps. A module mock is a plain class behind a getter, because `resetMocks` removes the `mockImplementation` from a factory.

## Adding a capability

1. Check the endpoint on a real player. If it disagrees with the spec, write that down in PROTOCOL.md first.
2. Parse the answer in `src/api/sync-status.ts`, and make the call through `BluOSClient`.
3. Add a `BaseAccessory` subclass under `src/devices/`.
4. Extend `config.schema.json`, the config types, and `validateConfig` / `resolveAccessories`. The schema should only allow what the plugin accepts. `required` must be an array of property names on the object (draft-07). If you put a boolean on a field instead, the CI for Homebridge verification fails.
5. Add it to `attachHandler` in `platform.ts`. Only extend the identity key if the new accessory needs more than `kind`. An accessory that belongs to the install, not to a player, uses `PLATFORM_DEVICE_ID` and gets no poller, so it has to find whatever it needs at the moment it's used. `RebootAllAccessory` is the only example.
6. Add tests for the parser, the client method, the accessory and the config. If the response has a new shape, it needs a recorded fixture.
7. Update PROTOCOL.md and [docs/FEATURES.md](docs/FEATURES.md).
8. Run `npm run build` and commit `dist/`.

## Dependency overrides

`overrides` in `package.json` pins indirect development dependencies to patched versions. None of them are in the runtime dependencies. You can remove an override once nothing in `npm ls <name>` resolves below its version. Then check that OSV-Scanner still finds nothing.

| Override | Why |
| --- | --- |
| `deepmerge` 4.1.2 | OSV flags versions through 4.3.1 for prototype poisoning in `mergeObject` (CVE-2026-93753). jest-config asks for ^4.3.1, so this pins it below that range, to the version the other plugins use |
| `handlebars` ^4.7.10 | ts-jest used to allow 4.7.9, which is affected by CVE-2026-106444, CVE-2026-106445 and CVE-2026-106446. The ts-jest in the lockfile asks for ^4.7.10 itself |
| `glob` ^14.0.6, `minimatch` ^11.0.10 | Keeps the lockfile clear of GHSA-3g3m-2fjr-6pw4 and GHSA-g3hv-75wg-m249 |
| `js-yaml` ^4.3.1, `brace-expansion` ^5.0.12 | Both have been here since the first commit, with no reason recorded. `brace-expansion` was raised to 5.0.12 later, for CVE-2026-102277. Check `npm ls` and OSV before you remove either one |
