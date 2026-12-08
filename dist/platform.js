"use strict";
/**
 * Copyright (c) 2026 tbaur
 *
 * Licensed under the Apache License, Version 2.0
 * See LICENSE file for full license text
 *
 * @fileoverview The platform: configuration, accessory lifecycle, orchestration.
 *
 * Two policies here matter more than the mechanics.
 *
 * Accessories are adopted, never replaced. Identity is derived from the player's
 * MAC and zone port and never from its address, so a DHCP lease change leaves
 * every UUID untouched. When a cached accessory carries the right identity in its
 * context but a different UUID — the situation an identity-scheme change would
 * create — it is adopted rather than orphaned, because losing an accessory takes
 * the user's rooms, scenes and automations with it.
 *
 * A broken configuration disables the platform instead of deleting anything. The
 * accessories stay registered and report No Response, which is recoverable; a
 * plugin that unregisters accessories when it cannot parse its own settings
 * destroys work the user cannot get back.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.BluOSPlatform = void 0;
const client_1 = require("./api/client");
const discovery_1 = require("./api/discovery");
const identity_1 = require("./api/identity");
const devices_1 = require("./devices");
const poller_1 = require("./poller");
const settings_1 = require("./settings");
const utils_1 = require("./utils");
/** Delay between starting successive pollers, so a fleet does not start as a burst. */
const POLLER_STAGGER_MS = 120;
/**
 * What an accessory does and which address it drives, for a startup line.
 *
 * The kind rather than the identity key: the key carries the player's MAC, and
 * these lines are the ones people paste into bug reports.
 */
function describeAccessory(accessory, device) {
    let kind;
    switch (accessory.kind) {
        case 'volumePreset':
            kind = `preset ${accessory.volume ?? 0}`;
            break;
        case 'rebootAll':
            kind = 'reboot all';
            break;
        default:
            kind = accessory.kind;
    }
    // The platform's own switch has no device: it finds its targets when pressed.
    return device === undefined
        ? `(${kind})`
        : `(${kind}) at ${(0, identity_1.formatEndpoint)(device.host, device.port)}`;
}
/** The BluOS dynamic platform. */
class BluOSPlatform {
    log;
    client;
    pluginVersion;
    api;
    config;
    discovery;
    /** Accessories restored from disk, by UUID. */
    restored = new Map();
    /** Live accessories, by UUID. */
    active = new Map();
    /** Accessory handlers grouped by the player they belong to. */
    handlers = new Map();
    pollers = new Map();
    devices = [];
    discoveryTimeoutSec;
    /** True when configuration could not be used; nothing is polled. */
    disabled = false;
    shuttingDown = false;
    /** Warnings raised while resolving options in the constructor, logged at start. */
    discoveryWarnings = [];
    /** Pending poller starts, tracked so a shutdown can clear them. */
    staggerTimers = new Set();
    /** The launch address sweep, tracked so a shutdown can wait for it to end. */
    launchSweep;
    /** Addresses we have just asked to reboot, while silence from them is expected. */
    rebootGrace = new utils_1.RebootGrace(settings_1.REBOOT_GRACE_MS);
    /**
     * The most recent network sweep, shared by every player looking for its address.
     *
     * Without it each silent player ran its own browse and checked every zone on
     * the network, every minute, for as long as it stayed silent.
     */
    latestSweep;
    /** When each player last asked for its address. @see findPlayer */
    lastAddressLookup = new Map();
    /** Accessories whose context changed since the cache was last written. */
    unsavedContext = new Set();
    /** Pending cache write. @see persistContext */
    persistTimer;
    constructor(log, config, api) {
        this.log = log;
        this.config = config;
        this.api = api;
        this.pluginVersion = (0, settings_1.readPluginVersion)(log);
        this.client = new client_1.BluOSClient({ log });
        this.discovery = new discovery_1.BluOSDiscovery({ log, client: this.client });
        // Warnings are collected and logged at launch, beside the other configuration
        // warnings, so every complaint about the configuration is in one place. A
        // clamped or unreadable value the user never hears about is a support call.
        this.discoveryTimeoutSec = (0, utils_1.resolveDiscoveryTimeoutSec)(config.options?.discoveryTimeoutSec, this.discoveryWarnings);
        this.log.info(`Initializing ${(0, utils_1.forLog)(this.platformName())} platform`);
        this.api.on('didFinishLaunching', () => {
            // Startup is synchronous up to the point where polling begins, so a
            // configuration problem is reported before Homebridge finishes launching.
            // Anything slower — address correction, the poll loops themselves — is
            // started in the background from within.
            try {
                this.start();
            }
            catch (error) {
                this.log.error(`BluOS failed to start: ${(0, utils_1.describeError)(error)}`);
                // The stack only at debug level: a startup fault this unexpected is a bug
                // in the plugin, and the report is useless without one.
                this.log.debug((0, utils_1.describeErrorStack)(error));
            }
        });
        this.api.on('shutdown', () => {
            void this.stop();
        });
    }
    get hap() {
        return this.api.hap;
    }
    /** Homebridge hands back every accessory it restored from disk. */
    configureAccessory(accessory) {
        this.log.info(`Loading cached accessory: ${(0, utils_1.forLog)(accessory.displayName)}`);
        this.restored.set(accessory.UUID, accessory);
    }
    /**
     * The name this platform instance goes by in its own log lines.
     *
     * Falls back to the platform alias, which is what the Homebridge form
     * pre-fills, so a hand-written config that omitted `name` still reads sensibly.
     */
    platformName() {
        const name = this.config.name;
        return typeof name === 'string' && name.trim().length > 0 ? name.trim() : settings_1.PLATFORM_NAME;
    }
    // --- AccessoryHost --------------------------------------------------------
    endpointFor(deviceId) {
        return this.pollers.get(deviceId)?.endpoint;
    }
    observationFor(deviceId) {
        return this.pollers.get(deviceId)?.lastObservation;
    }
    adoptWriteResult(deviceId, result) {
        this.pollers.get(deviceId)?.adoptWriteResult(result);
    }
    async trackWrite(deviceId, work) {
        const ends = this.pollersMovedBy(deviceId).map((poller) => poller.beginWrite());
        try {
            await work();
        }
        finally {
            for (const end of ends) {
                end();
            }
        }
    }
    /**
     * The pollers whose zones a write to this one can move.
     *
     * Its own, and while it leads a group, every zone last seen following one. A
     * write to a leader carries its group with it, and without this the members'
     * readings would be logged as changes made outside HomeKit. Which group a
     * member follows is not recorded, so the members of another group are marked
     * too. That only keeps their own changes out of the log while this write runs.
     */
    pollersMovedBy(deviceId) {
        const own = this.pollers.get(deviceId);
        if (own === undefined) {
            return [];
        }
        if (own.lastObservation?.syncRole !== 'primary') {
            return [own];
        }
        const members = [...this.pollers.values()].filter((poller) => poller !== own
            && poller.lastObservation?.syncRole === 'secondary');
        return [own, ...members];
    }
    /**
     * Mark accessory context as changed, to be written to the Homebridge cache.
     *
     * Deferred by {@link CONTEXT_PERSIST_DELAY_MS} and coalesced. Homebridge
     * rewrites its whole cache file, synchronously, on every
     * `updatePlatformAccessories` call however few accessories it names, so the
     * saving comes from making fewer calls, not smaller ones. A front-panel knob
     * turned through twenty steps becomes one write instead of twenty.
     */
    persistContext(accessory) {
        const changed = accessory === undefined ? [...this.active.values()] : [accessory];
        if (changed.length === 0) {
            return;
        }
        for (const entry of changed) {
            this.unsavedContext.add(entry);
        }
        if (this.shuttingDown) {
            // Nothing will be around to fire a timer, so write now.
            this.flushContext();
            return;
        }
        if (this.persistTimer === undefined) {
            this.persistTimer = setTimeout(() => {
                this.persistTimer = undefined;
                this.flushContext();
            }, settings_1.CONTEXT_PERSIST_DELAY_MS);
            // Never what keeps Homebridge alive: shutdown writes anything pending.
            this.persistTimer.unref?.();
        }
    }
    /** Write every changed context to the cache in one call. */
    flushContext() {
        if (this.persistTimer !== undefined) {
            clearTimeout(this.persistTimer);
            this.persistTimer = undefined;
        }
        if (this.unsavedContext.size === 0) {
            return;
        }
        const accessories = [...this.unsavedContext];
        this.unsavedContext.clear();
        try {
            this.api.updatePlatformAccessories(accessories);
        }
        catch (error) {
            // From a timer, so a throw here would be an uncaught exception. Losing a
            // remembered level is a much smaller problem than that.
            this.log.warn(`could not save accessory state to the cache: ${(0, utils_1.describeError)(error)}`);
        }
    }
    /**
     * Every address the global reboot switch should restart.
     *
     * Keyed on host alone, not host and port. Reboot is served on port 80, which is
     * one server per chassis, so the two zones of a CI S2 are one target: sending
     * twice would only aim a second request at a box already going down. Each
     * target carries every player behind it so the log can name what is really
     * about to stop.
     *
     * The union of what is configured and what mDNS answers for. Both halves are
     * needed: discovery alone does nothing on a network that filters multicast,
     * which is the case the manual-address fallback exists for, and the configured
     * list alone would miss the players this switch is advertised as reaching.
     *
     * Configured players are added first so their names win. A user who called a
     * player "Zone One" in the plugin settings should read "Zone One" in the log, not
     * whatever it is called in the BluOS app.
     *
     * A failed sweep degrades to the configured list rather than failing the press,
     * because rebooting the boxes we are sure of beats rebooting none of them.
     */
    async rebootTargets() {
        const byHost = new Map();
        const add = (host, name) => {
            const names = byHost.get(host);
            if (names === undefined) {
                byHost.set(host, [name]);
            }
            else if (!names.includes(name)) {
                names.push(name);
            }
        };
        const configured = new Set();
        for (const device of this.devices) {
            configured.add(device.id);
            // The poller's address when there is one: it tracks re-addressing, so it
            // is fresher than what configuration last recorded.
            add(this.endpointFor(device.id)?.host ?? device.host, device.name);
        }
        try {
            // Always a fresh, complete sweep: this switch reaches players that are not
            // configured, so a sweep that stopped at the configured ones would miss them.
            for (const player of await this.startSweep({ complete: true })) {
                // Skipped by identity rather than by address: a configured player is
                // usually called something else in the BluOS app, and matching on the
                // address alone would list the same player twice under both names.
                if (!configured.has(player.id)) {
                    add(player.host, player.name);
                }
            }
        }
        catch (error) {
            this.log.warn('reboot all could not sweep the network for players: '
                + `${(0, utils_1.describeError)(error)}. Rebooting the configured players only`);
        }
        return [...byHost].map(([host, names]) => ({ host, names }));
    }
    /**
     * Other configured players that share an address with this one.
     *
     * They will go down with it, because reboot cannot be aimed at one zone of a
     * chassis. Configured players only: a zone the user never exposed still
     * restarts, but naming it would mean reporting on equipment this plugin was
     * not asked to manage.
     */
    playersSharingAddress(deviceId) {
        const subject = this.devices.find((device) => device.id === deviceId);
        if (subject === undefined) {
            return [];
        }
        const host = this.endpointFor(deviceId)?.host ?? subject.host;
        return this.devices
            .filter((device) => device.id !== deviceId
            && (this.endpointFor(device.id)?.host ?? device.host) === host)
            .map((device) => device.name);
    }
    /**
     * A reboot request has reached this address.
     *
     * In-flight long-polls are dropped so the next reading is of the player after
     * it comes back, not of the request that died with the box. Failures during
     * the grace window do not mark accessories unreachable.
     */
    expectReboot(host) {
        this.rebootGrace.expect(host);
        for (const [deviceId, poller] of this.pollers) {
            if (this.hostOf(deviceId) === host) {
                poller.refreshNow();
            }
        }
    }
    /**
     * True while a reboot of this address is still expected to be in progress.
     *
     * The same window the pollers use to keep quiet, read by the reboot switches so
     * they decline to send a second request to a box already on its way down.
     */
    isRebooting(host) {
        return this.rebootGrace.isExpected(host);
    }
    /**
     * Browse the network and check what answers, recording it for reuse.
     *
     * A sweep that is not `complete` stops once every configured player has
     * answered. That is enough for any configured player looking up its address,
     * which is the only use a recorded sweep is put to.
     */
    startSweep(options) {
        const wanted = options.complete ? undefined : new Set(this.devices.map((device) => device.id));
        const players = this.discovery.discover(this.discoveryTimeoutSec, wanted === undefined ? {} : { wanted });
        this.latestSweep = { startedAt: (0, utils_1.monotonicNow)(), players };
        return players;
    }
    /**
     * Find a configured player's current address, sharing sweeps between players.
     *
     * A player is handed the latest sweep when it started after this player last
     * asked, or within the last {@link REDISCOVERY_MIN_INTERVAL_MS} on a first ask,
     * and joins it if it is still running. Otherwise it starts one, which the
     * others then share. However many players are silent, the network sees about
     * one sweep per interval, and no player is handed a sweep it has already seen.
     */
    async findPlayer(deviceId) {
        const now = (0, utils_1.monotonicNow)();
        const previous = this.lastAddressLookup.get(deviceId);
        this.lastAddressLookup.set(deviceId, now);
        const freshAfter = previous ?? now - settings_1.REDISCOVERY_MIN_INTERVAL_MS;
        const latest = this.latestSweep;
        const players = latest !== undefined && latest.startedAt > freshAfter
            ? await latest.players
            : await this.startSweep({ complete: false });
        const match = players.find((player) => player.id === deviceId);
        return match === undefined ? undefined : { host: match.host, port: match.port };
    }
    /** Current address of a player, preferring the poller when it has one. */
    hostOf(deviceId) {
        return this.endpointFor(deviceId)?.host
            ?? this.devices.find((device) => device.id === deviceId)?.host;
    }
    // --- Lifecycle ------------------------------------------------------------
    start() {
        const result = (0, utils_1.validateConfig)(this.config);
        for (const warning of result.warnings) {
            this.log.warn(warning);
        }
        for (const warning of this.discoveryWarnings) {
            this.log.warn(warning);
        }
        if (result.errors.length > 0) {
            this.disabled = true;
            for (const error of result.errors) {
                this.log.error(error);
            }
            this.log.error('BluOS is disabled until its configuration is fixed. Cached accessories are kept '
                + 'and will show as No Response, so rooms and automations are not lost.');
            this.reportEverythingUnavailable();
            return;
        }
        this.devices = result.devices;
        const accessoryWarnings = [];
        const wanted = (0, utils_1.resolveAccessories)(this.devices, accessoryWarnings, {
            rebootAll: result.options.rebootAll,
            rebootAllName: result.options.rebootAllName,
            // Named rather than blank on a hand-written config that omitted `name`.
            name: this.platformName(),
        });
        for (const warning of accessoryWarnings) {
            this.log.warn(warning);
        }
        this.logPlan(wanted);
        this.syncAccessories(wanted, { keepUnmatched: result.rejectedDevices > 0 });
        this.startPollers();
        // Address correction runs alongside polling rather than before it: a player
        // that has not moved should not have startup delayed by a multicast sweep.
        // The promise is kept so a shutdown can wait for it instead of leaving a
        // bound multicast socket behind.
        this.launchSweep = this.correctAddresses();
        // Each zone's first reading arrives after this, as an `(initial)` line per
        // accessory, because the pollers and the sweep run in the background.
        this.log.info('Platform ready');
    }
    /**
     * Which build is running and what it was asked to drive, one zone per line.
     *
     * The lines a bug report needs most. Addresses are the configured ones; a
     * player found somewhere else is logged again when it moves.
     */
    logPlan(wanted) {
        this.log.info(`${settings_1.PLUGIN_NAME} v${this.pluginVersion} → ${this.devices.length} zone(s), `
            + `${wanted.length} accessory(s)`);
        for (const device of this.devices) {
            const hardware = [device.brand, device.model]
                .filter((part) => part !== undefined && part.length > 0)
                .join(' ');
            const suffix = hardware.length > 0 ? ` (${(0, utils_1.forLog)(hardware)})` : '';
            this.log.info(`${(0, utils_1.forLog)(device.name)} → ${(0, identity_1.formatEndpoint)(device.host, device.port)}${suffix}`);
        }
    }
    async stop() {
        this.shuttingDown = true;
        // First, and synchronously: Homebridge does not wait for this method, and
        // it accepts a cache write from a shutdown listener.
        this.flushContext();
        for (const timer of this.staggerTimers) {
            clearTimeout(timer);
        }
        this.staggerTimers.clear();
        // Cancelled before the pollers are awaited: a poller inside an address
        // re-resolution is waiting on a browse window that nothing else can end, so
        // without this the process cannot exit until the window elapses — up to 30 s
        // for every player that happened to be unreachable.
        this.discovery.cancelAll();
        const pollers = [...this.pollers.values()];
        this.pollers.clear();
        const sweep = this.launchSweep;
        this.launchSweep = undefined;
        await Promise.all([
            ...pollers.map(async (poller) => poller.stop()),
            sweep ?? Promise.resolve(),
        ]);
        this.log.debug('BluOS polling stopped');
    }
    /**
     * Bring the registered accessory set in line with configuration.
     *
     * Creates what is missing, adopts what matches by identity, and unregisters
     * only what configuration no longer asks for.
     *
     * With `keepUnmatched`, nothing is unregistered. That is the case when a
     * `devices[]` entry had to be skipped: its accessories are among the unmatched
     * ones, and removing them would turn a typo into lost rooms, scenes and
     * automations. They are kept and shown as No Response until every entry is
     * usable again, and only then can a launch tell "removed" from "unreadable".
     */
    syncAccessories(wanted, options) {
        const claimed = new Set();
        const byId = new Map(this.devices.map((device) => [device.id, device]));
        const created = [];
        const adopted = [];
        for (const accessory of wanted) {
            const uuid = this.uuidFor(accessory);
            // Every wanted accessory was expanded from one of these devices, so a miss
            // is impossible rather than merely unlikely; the map exists to keep startup
            // linear in accessory count. The exception is the platform's own reboot
            // switch, which has no device behind it; anything else missing a device is
            // a bug, and skipping it beats registering something nothing can drive.
            const device = byId.get(accessory.deviceId);
            if (device === undefined && accessory.deviceId !== settings_1.PLATFORM_DEVICE_ID) {
                continue;
            }
            const existing = this.restored.get(uuid) ?? this.findByIdentity(accessory, claimed);
            // One at a time: registration is batched below, so an escaping throw here
            // would keep every accessory built before it out of HomeKit too.
            try {
                if (existing === undefined) {
                    created.push(this.createAccessory(uuid, accessory, device));
                    continue;
                }
                // Claimed before the attempt, so a cached accessory that fails to set up
                // is kept as No Response rather than unregistered below.
                claimed.add(existing.UUID);
                adopted.push(this.adoptAccessory(existing, uuid, accessory, device));
            }
            catch (error) {
                this.log.warn(`could not set up ${(0, utils_1.forLog)(accessory.name)}: ${(0, utils_1.describeError)(error)}`);
                this.log.debug((0, utils_1.describeErrorStack)(error));
                if (existing !== undefined) {
                    this.markAccessoryUnavailable(existing);
                }
            }
        }
        // One call each rather than one per accessory: Homebridge rewrites its whole
        // cache file on every call. See persistContext.
        if (created.length > 0) {
            this.api.registerPlatformAccessories(settings_1.PLUGIN_NAME, settings_1.PLATFORM_NAME, created);
        }
        if (adopted.length > 0) {
            this.api.updatePlatformAccessories(adopted);
        }
        const unmatched = [...this.restored]
            .filter(([uuid]) => !claimed.has(uuid) && !this.active.has(uuid))
            .map(([, accessory]) => accessory);
        if (unmatched.length === 0) {
            return;
        }
        if (options.keepUnmatched) {
            this.log.warn(`keeping ${unmatched.length} cached accessory(s) that the configuration does not `
                + 'match, because a devices[] entry could not be used (see the warnings above). '
                + 'They show as No Response until the configuration is fixed: '
                + unmatched.map((accessory) => (0, utils_1.forLog)(accessory.displayName)).join(', '));
            for (const accessory of unmatched) {
                this.markAccessoryUnavailable(accessory);
            }
            return;
        }
        for (const accessory of unmatched) {
            this.log.info(`Removing accessory "${(0, utils_1.forLog)(accessory.displayName)}", no longer in the configuration`);
        }
        this.api.unregisterPlatformAccessories(settings_1.PLUGIN_NAME, settings_1.PLATFORM_NAME, unmatched);
    }
    uuidFor(accessory) {
        return this.api.hap.uuid.generate(`${settings_1.UUID_PREFIX}${(0, identity_1.accessoryIdentityKey)(accessory)}`);
    }
    /**
     * Find a cached accessory that describes this one but under a different UUID.
     *
     * The safety net for an identity-scheme change: matching on the persisted
     * context lets the accessory be adopted instead of being replaced by a fresh
     * one, which would silently drop it out of every scene it belongs to.
     */
    findByIdentity(accessory, claimed) {
        for (const [uuid, candidate] of this.restored) {
            if (claimed.has(uuid)) {
                continue;
            }
            const context = candidate.context;
            if ((0, identity_1.hasAccessoryIdentity)(context, accessory)) {
                return candidate;
            }
        }
        return undefined;
    }
    /** Build a new accessory. The caller registers it, batched with the others. */
    createAccessory(uuid, accessory, device) {
        // Ongoing rather than done, as Concert words it: the accessory is registered
        // after this, batched with the others, and setting it up can still fail.
        this.log.info(`Registering accessory "${(0, utils_1.forLog)(accessory.name)}" ${describeAccessory(accessory, device)}`);
        const platformAccessory = new this.api.platformAccessory(accessory.name, uuid);
        platformAccessory.context = this.buildContext({
            accessory,
            device,
            serialNumber: (0, utils_1.newAccessorySerialNumber)(),
            adoptedLegacyUuid: false,
            // Nothing to carry over: this path is taken only when no cached accessory
            // answered to this identity.
            previous: undefined,
        });
        this.attachHandler(platformAccessory);
        this.active.set(uuid, platformAccessory);
        return platformAccessory;
    }
    /** Take over a cached accessory. The caller writes it back, batched with the others. */
    adoptAccessory(existing, expectedUuid, accessory, device) {
        const adopted = existing.UUID !== expectedUuid;
        const alreadyAdopted = existing.context.adoptedLegacyUuid === true;
        // A HAP UUID is immutable, so an adopted accessory keeps its old one and takes
        // this path on every launch. The flag is what makes the notice a migration
        // notice rather than a line the user reads forever.
        if (adopted && !alreadyAdopted) {
            this.log.info(`adopting cached accessory ${(0, utils_1.forLog)(existing.displayName)} by identity; `
                + 'its rooms and automations are preserved');
        }
        // The serial number is carried over rather than regenerated: HomeKit treats a
        // changed serial as a different piece of hardware.
        const serialNumber = (0, utils_1.ensureAccessorySerialNumber)(existing);
        existing.context = this.buildContext({
            accessory,
            device,
            serialNumber,
            adoptedLegacyUuid: adopted || alreadyAdopted,
            // Read off the accessory being adopted rather than looked up by the UUID
            // this identity produces now. An adopted accessory is cached under its old
            // UUID, so that lookup misses on exactly the path this branch exists for,
            // and the level the user last set would be dropped by the migration.
            previous: existing.context,
        });
        if (existing.displayName !== accessory.name) {
            this.log.info(`Renamed accessory "${(0, utils_1.forLog)(existing.displayName)}" → "${(0, utils_1.forLog)(accessory.name)}"`);
            existing.displayName = accessory.name;
        }
        // Before the handler, as `Registering accessory` is, so a warning from setting
        // it up reads as following from this line. A cached accessory stays in
        // HomeKit even when that fails, so `Restored` is still true.
        this.log.info(`Restored accessory "${(0, utils_1.forLog)(accessory.name)}" ${describeAccessory(accessory, device)}`);
        this.attachHandler(existing);
        this.active.set(existing.UUID, existing);
        return existing;
    }
    buildContext(input) {
        const { accessory, device, serialNumber, adoptedLegacyUuid, previous } = input;
        // The platform's own switch has no device, and so no address: its host and
        // port are placeholders that nothing reads, because it resolves its targets
        // when it is pressed rather than holding one endpoint.
        const context = {
            kind: accessory.kind,
            deviceId: accessory.deviceId,
            host: device?.host ?? '',
            port: device?.port ?? settings_1.DEFAULT_BLUOS_PORT,
            brand: device?.brand ?? settings_1.DEFAULT_BRAND,
            model: device?.model ?? settings_1.DEFAULT_MODEL,
            serialNumber,
            adoptedLegacyUuid,
            sliderService: accessory.sliderService,
        };
        if (accessory.volume !== undefined) {
            context.volume = accessory.volume;
        }
        if (Number.isInteger(previous?.lastNonZeroVolume)) {
            context.lastNonZeroVolume = previous?.lastNonZeroVolume;
        }
        if (accessory.hostsBattery === true) {
            context.hostsBattery = true;
        }
        return context;
    }
    /**
     * Build the handler for an accessory from its persisted context.
     *
     * Driven by context rather than configuration so that the same path works when
     * the platform is disabled and there is no valid configuration to consult.
     *
     * The validated context becomes the accessory's own, so the handler and the
     * Homebridge cache hold one object. Anything a handler remembers is then in
     * the object `persistContext` serialises. See {@link bindAccessoryContext}.
     */
    attachHandler(accessory) {
        let context;
        try {
            context = (0, utils_1.bindAccessoryContext)(accessory);
        }
        catch (error) {
            this.log.warn(`${(0, utils_1.forLog)(accessory.displayName)} cannot be driven: ${(0, utils_1.describeError)(error)}. `
                + 'It is left registered and shown as No Response rather than deleted, so its rooms '
                + 'and automations survive. Remove it in the Homebridge UI if it is no longer wanted');
            // Without this the tile keeps whatever HomeKit last cached and reports it
            // forever, since no handler exists to correct it. No Response is the honest
            // state for an accessory nothing is driving.
            this.markAccessoryUnavailable(accessory);
            return;
        }
        const init = { host: this, accessory, context };
        let handler;
        switch (context.kind) {
            case 'volume':
                handler = new devices_1.VolumeAccessory(init);
                break;
            case 'mute':
                handler = new devices_1.MuteAccessory(init);
                break;
            case 'volumePreset':
                handler = new devices_1.VolumePresetAccessory(init);
                break;
            case 'battery':
                handler = new devices_1.BatteryAccessory(init);
                break;
            case 'reboot':
                handler = new devices_1.RebootAccessory(init);
                break;
            case 'rebootAll':
                handler = new devices_1.RebootAllAccessory(init);
                break;
        }
        const group = this.handlers.get(context.deviceId) ?? [];
        group.push(handler);
        this.handlers.set(context.deviceId, group);
    }
    startPollers() {
        let index = 0;
        for (const device of this.devices) {
            if ((this.handlers.get(device.id) ?? []).length === 0) {
                this.log.debug(`${(0, utils_1.forLog)(device.name)} has no accessories; not polling it`);
                continue;
            }
            const poller = new poller_1.DevicePoller({
                log: this.log,
                client: this.client,
                deviceId: device.id,
                displayName: device.name,
                endpoint: { host: device.host, port: device.port },
                onObservation: (observation, reason) => {
                    this.publish(device.id, observation, reason);
                },
                onUnreachable: (error) => {
                    this.reportUnavailable(device.id, error);
                },
                resolveEndpoint: async (deviceId) => this.findPlayer(deviceId),
                onEndpointChanged: (endpoint) => {
                    this.rememberEndpoint(device.id, endpoint);
                },
            });
            this.pollers.set(device.id, poller);
            const delay = index * POLLER_STAGGER_MS;
            index += 1;
            const timer = setTimeout(() => {
                this.staggerTimers.delete(timer);
                if (!this.shuttingDown) {
                    poller.start();
                }
            }, delay);
            timer.unref?.();
            this.staggerTimers.add(timer);
        }
        this.log.info(`Watching ${this.pollers.size} zone(s) for changes (long-poll)`);
    }
    /** Correct addresses once at launch, so a DHCP change needs no user action. */
    async correctAddresses() {
        if (this.pollers.size === 0) {
            return;
        }
        try {
            const players = await this.startSweep({ complete: false });
            if (this.shuttingDown) {
                return;
            }
            for (const player of players) {
                const poller = this.pollers.get(player.id);
                poller?.setEndpoint({ host: player.host, port: player.port });
            }
        }
        catch (error) {
            this.log.debug(`launch discovery failed: ${(0, utils_1.describeError)(error)}`);
        }
    }
    /** Record a new address in accessory context so it survives a restart. */
    rememberEndpoint(deviceId, endpoint) {
        let changed = false;
        for (const accessory of this.active.values()) {
            const context = accessory.context;
            if (context.deviceId !== deviceId) {
                continue;
            }
            if (context.host !== endpoint.host || context.port !== endpoint.port) {
                context.host = endpoint.host;
                context.port = endpoint.port;
                changed = true;
            }
        }
        if (changed) {
            this.persistContext();
        }
    }
    publish(deviceId, observation, reason) {
        // Ends the window only after the box has already gone quiet. A last-gasp
        // reading while the ports are still up must not cancel it, or the real
        // outage that follows is logged as a surprise.
        this.rebootGrace.clearIfRecovered(this.hostOf(deviceId));
        for (const handler of this.handlers.get(deviceId) ?? []) {
            try {
                handler.applyObservation(observation, reason);
            }
            catch (error) {
                this.log.debug(`${(0, utils_1.forLog)(handler.displayName)} could not apply an observation: ${(0, utils_1.describeError)(error)}`);
            }
        }
    }
    reportUnavailable(deviceId, error) {
        const host = this.hostOf(deviceId);
        if (this.rebootGrace.isExpected(host)) {
            this.rebootGrace.noteSilence(host);
            return;
        }
        this.noteUnreachable(this.handlers.get(deviceId) ?? [], error);
    }
    /**
     * Put every cached accessory into No Response.
     *
     * Used when configuration is unusable. Handlers are attached first so that the
     * characteristics exist to be marked, which also means HomeKit sees a
     * well-formed accessory that happens to be unreachable rather than a
     * half-registered one.
     */
    reportEverythingUnavailable() {
        for (const accessory of this.restored.values()) {
            this.attachHandler(accessory);
            this.active.set(accessory.UUID, accessory);
        }
        const reason = new Error('the plugin configuration is not usable');
        for (const handlers of this.handlers.values()) {
            this.noteUnreachable(handlers, reason);
        }
    }
    /**
     * Tell each handler its player is unreachable, one at a time.
     *
     * Guarded per handler. A throw from one, such as a characteristic missing from
     * a hand-edited cached accessory or a service another plugin removed, must not
     * stop the rest being marked. From inside the poll loop it would also escape
     * as an unhandled rejection and end the Homebridge process.
     */
    noteUnreachable(handlers, error) {
        for (const handler of handlers) {
            try {
                handler.noteUnreachable(error);
            }
            catch (failure) {
                this.log.debug(`${(0, utils_1.forLog)(handler.displayName)} could not be marked unavailable: `
                    + (0, utils_1.describeError)(failure));
            }
        }
    }
    /**
     * Push No Response onto an accessory that has no handler.
     *
     * Generic rather than per accessory kind, because the reason it is needed is
     * that the context which would have told us the kind could not be read.
     * Accessory Information is left alone so the tile keeps its name and model.
     */
    markAccessoryUnavailable(accessory) {
        const failure = new this.hap.HapStatusError(settings_1.HAP_SERVICE_COMMUNICATION_FAILURE);
        for (const service of accessory.services) {
            if (service.UUID === this.hap.Service.AccessoryInformation.UUID) {
                continue;
            }
            for (const characteristic of service.characteristics) {
                try {
                    characteristic.updateValue(failure);
                }
                catch (error) {
                    this.log.debug(`${(0, utils_1.forLog)(accessory.displayName)} could not be marked unavailable: `
                        + (0, utils_1.describeError)(error));
                }
            }
        }
    }
    /** True when the platform gave up on its configuration. Exposed for tests. */
    get isDisabled() {
        return this.disabled;
    }
}
exports.BluOSPlatform = BluOSPlatform;
