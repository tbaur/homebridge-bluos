"use strict";
/**
 * Copyright (c) 2026 tbaur
 *
 * Licensed under the Apache License, Version 2.0
 * See LICENSE file for full license text
 *
 * @fileoverview Plugin-wide constants and the plugin version reader.
 *
 * Numbers that came from the BluOS Custom Integration API v1.7 specification or
 * from measurements against real players cite their source, so a future reader
 * can tell a vendor requirement apart from a judgement call.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.REDISCOVERY_MIN_INTERVAL_MS = exports.FAILURES_BEFORE_REDISCOVERY = exports.PROBE_LOOKUP_TIMEOUT_MS = exports.MAX_DISCOVERY_TIMEOUT_SEC = exports.MIN_DISCOVERY_TIMEOUT_SEC = exports.DEFAULT_DISCOVERY_TIMEOUT_SEC = exports.MDNS_SERVICE_SECONDARY = exports.MDNS_SERVICE_PRIMARY = exports.MAX_XML_ATTRIBUTES = exports.MAX_XML_ELEMENTS = exports.MAX_XML_DEPTH = exports.MAX_XML_BYTES = exports.MUTED_DB_SENTINEL = exports.FIXED_VOLUME_SENTINEL = exports.VOLUME_MAX = exports.VOLUME_MIN = exports.MOMENTARY_RESET_MS = exports.SLIDER_COALESCE_MS = exports.DEFAULT_RESTORE_VOLUME = exports.HOMEKIT_WRITE_BUDGET_MS = exports.HAP_SERVICE_COMMUNICATION_FAILURE = exports.POLL_FAILURE_REWARN_MS = exports.POLL_FAILURES_BEFORE_UNKNOWN = exports.CONTEXT_PERSIST_DELAY_MS = exports.POLL_BACKOFF_MAX_MS = exports.POLL_BACKOFF_BASE_MS = exports.CONTROL_RATE_LIMIT_MS = exports.REBOOT_GRACE_MS = exports.REBOOT_FORM = exports.REBOOT_RESOURCE = exports.REBOOT_TIMEOUT_MS = exports.STATUS_TIMEOUT_MS = exports.CONTROL_TIMEOUT_MS = exports.CONNECT_TIMEOUT_MS = exports.STALE_SNAPSHOT_WINDOW_MS = exports.PLAIN_POLL_INTERVAL_MS = exports.SAME_RESOURCE_MIN_GAP_MS = exports.LONG_POLL_READ_SLACK_MS = exports.LONG_POLL_SEC = exports.MAX_PORT = exports.MIN_PORT = exports.DOCUMENTED_BLUOS_PORTS = exports.DEFAULT_BLUOS_PORT = exports.DEFAULT_MODEL = exports.DEFAULT_BRAND = exports.UNKNOWN_PLUGIN_VERSION = exports.PLATFORM_DEVICE_ID = exports.UUID_PREFIX = exports.PLATFORM_NAME = exports.PLUGIN_NAME = void 0;
exports.MAX_NAME_LENGTH = exports.MAX_LOG_FIELD_LENGTH = exports.DISCOVERY_VERIFY_CONCURRENCY = exports.MAX_DISCOVERY_CANDIDATES = exports.MAX_DISCOVERY_RECORDS = void 0;
exports.readPluginVersion = readPluginVersion;
/** npm package name. Must match `package.json` `name` for Homebridge to load us. */
exports.PLUGIN_NAME = 'homebridge-bluos';
/** Platform alias used in `config.json` and `config.schema.json`. */
exports.PLATFORM_NAME = 'BluOS';
/**
 * Namespace for generated accessory UUIDs.
 *
 * Deliberately does not include a host or port: seeding accessory identity with
 * an address means a DHCP lease change re-creates every accessory and destroys
 * the rooms, scenes and automations the user built on top of them.
 */
exports.UUID_PREFIX = 'homebridge-bluos:';
/**
 * Stands in for a player id on the accessories that belong to the platform.
 *
 * Only the "reboot everything" switch uses it. Accessory identity is built from
 * a device id, and that switch has no device, so it needs a value that is stable
 * for the life of the install and can never collide with a real player. A real
 * id is a MAC and port or a `gen-` UUID; neither can look like this.
 */
exports.PLATFORM_DEVICE_ID = 'platform:all';
/** Reported when `package.json` cannot be read. */
exports.UNKNOWN_PLUGIN_VERSION = '0.0.0';
/** Manufacturer shown when `/SyncStatus` does not report a brand. */
exports.DEFAULT_BRAND = 'BluOS';
/** Model shown when `/SyncStatus` does not report one. */
exports.DEFAULT_MODEL = 'BluOS Player';
// --- Endpoints -------------------------------------------------------------
/** Control port for a primary player (API v1.7 section 1). */
exports.DEFAULT_BLUOS_PORT = 11_000;
/**
 * Ports the specification documents for multi-zone chassis.
 *
 * API v1.7 section 1: the CI 580 exposes four streamer nodes on one IP, using
 * 11000, 11010, 11020 and 11030. The CI S2 uses 11000 and 11010. Ports outside
 * this set are accepted but warned about, because mDNS SRV records are the
 * authority on which port a zone actually listens to.
 */
exports.DOCUMENTED_BLUOS_PORTS = [11_000, 11_010, 11_020, 11_030];
/** Lowest port number accepted anywhere in configuration. */
exports.MIN_PORT = 1;
/** Highest port number accepted anywhere in configuration. */
exports.MAX_PORT = 65_535;
// --- Polling ---------------------------------------------------------------
/**
 * Duration passed as `/SyncStatus?timeout=`.
 *
 * The specification recommends 180 s for `/SyncStatus`, and forbids anything
 * faster than 10 s. 100 s is inside that envelope and halves the worst-case
 * delay before an unplugged player's socket read times out, which is how a
 * silent disappearance (as opposed to a connection reset) gets noticed.
 */
exports.LONG_POLL_SEC = 100;
/** Read headroom beyond the player's own long-poll timeout. */
exports.LONG_POLL_READ_SLACK_MS = 5_000;
/**
 * Minimum gap between two consecutive requests for the same resource.
 *
 * API v1.7 section 2 makes this a requirement, not a suggestion: "a client must
 * not make two consecutive requests for the same resource less than one second
 * apart, even if the first request returns in less than one second".
 */
exports.SAME_RESOURCE_MIN_GAP_MS = 1_000;
/**
 * Shortest interval between plain reads of a player that gives no etag.
 *
 * API v1.7 section 2 allows a client that is not long-polling at most one
 * request every 30 seconds. Every BluOS player measured so far sends an etag,
 * so this only applies to firmware that does not, which would otherwise be read
 * once a second for as long as the plugin runs.
 */
exports.PLAIN_POLL_INTERVAL_MS = 30_000;
/**
 * How long a reading that comes back with the etag it was just replaced by is
 * taken for a stale snapshot instead of a change.
 *
 * Right after its state changes, a player can answer one more request with the
 * state it had before, etag included. Measured on a NAD CI S2: after a volume
 * write, a long poll woke with the new level 25 ms later, and a plain read sent
 * 1 ms after that still returned the old level and the old etag. The poller
 * sends its next long poll as soon as a reading arrives, so the same snapshot
 * can follow any change, not only a write. The window covers that next request
 * with room to spare.
 */
exports.STALE_SNAPSHOT_WINDOW_MS = 2_000;
/** Connect timeout. Short so a powered-off player cannot stall startup. */
exports.CONNECT_TIMEOUT_MS = 2_500;
/** Total timeout for a control call (`/Volume?level=`, `/Volume?mute=`). */
exports.CONTROL_TIMEOUT_MS = 5_000;
/** Total timeout for a plain, non-long-poll status read. */
exports.STATUS_TIMEOUT_MS = 6_000;
/**
 * Total timeout for a reboot request.
 *
 * Short on purpose. A player that is restarting cannot finish answering, so
 * waiting longer only delays the point at which we accept a half-finished
 * exchange as success. The sibling `bluos-controller` project uses 2 s against
 * the same fleet; this leaves a little more room for a busy player.
 */
exports.REBOOT_TIMEOUT_MS = 3_000;
/**
 * The reboot resource, and the parameters that arm it.
 *
 * The one command in the API that is POST rather than GET, and the only one
 * addressed without a BluOS port: `/reboot` is served on port 80 and answers 404
 * on the control ports. The body mirrors the confirmation form that page serves,
 * whose submit button is named `yes`. See the reboot section of
 * docs/PROTOCOL.md.
 */
exports.REBOOT_RESOURCE = 'reboot';
/** @see REBOOT_RESOURCE */
exports.REBOOT_FORM = { noheader: '0', yes: '1' };
/**
 * How long after a reboot request we treat silence as the player coming back.
 *
 * A reboot takes the control ports down with the box. Polls fail, and without
 * this window every accessory on that box would warn "is not responding" and
 * then info "is responding again" — which is exactly what a reboot looks like.
 * After this window a still-silent player is logged the usual way.
 */
exports.REBOOT_GRACE_MS = 90_000;
/** Minimum spacing between control calls to one endpoint. */
exports.CONTROL_RATE_LIMIT_MS = 100;
/** First reconnect delay after a failed poll. Doubles up to the ceiling. */
exports.POLL_BACKOFF_BASE_MS = 2_000;
/** Ceiling for poll backoff. */
exports.POLL_BACKOFF_MAX_MS = 60_000;
/**
 * Longest a context change waits before it is written to the accessory cache.
 *
 * Every `updatePlatformAccessories` call makes Homebridge serialise every cached
 * accessory on the bridge, from every plugin, and write the file synchronously,
 * however few accessories the call names. A front-panel knob produces a reading
 * per step, so a write per reading blocks the event loop and wears the SD card
 * of a typical host. What gets persisted (the slider's last level, an address
 * that moved) is a fallback for the next launch, so a write that lands this
 * late costs nothing. Anything still pending is written at shutdown.
 */
exports.CONTEXT_PERSIST_DELAY_MS = 30_000;
/** Consecutive poll failures before an accessory reports No Response. */
exports.POLL_FAILURES_BEFORE_UNKNOWN = 3;
/** How long before a still-failing player is warned about again. */
exports.POLL_FAILURE_REWARN_MS = 3_600_000;
// --- HomeKit ---------------------------------------------------------------
/**
 * HAP status `SERVICE_COMMUNICATION_FAILURE`, which the Home app shows as No
 * Response.
 *
 * A protocol constant written out rather than read from `hap.HAPStatus`. Some
 * HAP-NodeJS releases declare that enum `const`, and TypeScript then copies the
 * number into the build while others leave a property read. The emitted
 * JavaScript would change with whichever HAP-NodeJS typings happen to be
 * installed, and `dist/` is committed and drift-checked. The value is fixed by
 * the HomeKit Accessory Protocol, so writing it here changes nothing at runtime.
 */
exports.HAP_SERVICE_COMMUNICATION_FAILURE = -70402;
/**
 * How long a HomeKit write may block before HAP gives up on it.
 *
 * HAP-NodeJS warns at `Accessory.TIMEOUT_WARNING` (3 s) and abandons the write
 * at 9 s total, returning `OPERATION_TIMED_OUT` and discarding whatever the
 * handler eventually returns. A set therefore has to answer well inside that
 * window and finish any slower work in the background.
 */
exports.HOMEKIT_WRITE_BUDGET_MS = 2_500;
/** Level restored when the slider is switched on and no previous level is known. */
exports.DEFAULT_RESTORE_VOLUME = 20;
/**
 * Window for coalescing the pair of writes HomeKit sends when a slider moves
 * from off.
 *
 * Dragging a Fanv2 up from zero produces an `Active` write immediately followed
 * by a `RotationSpeed` write. Acting on both would set the restore level and then
 * the requested level, which the user hears as a jump. Waiting briefly lets the
 * second write supersede the first, so one value reaches the player. Short enough
 * to be imperceptible next to the LAN round trip.
 */
exports.SLIDER_COALESCE_MS = 150;
/**
 * How long a momentary switch stays on after its work has finished.
 *
 * A floor on how long a press is visible, not the whole duration: the tile is
 * held on while the reboot is actually being sent, which outlasts
 * {@link HOMEKIT_WRITE_BUDGET_MS} and can outlast this. It matters for a press
 * that finishes almost at once, such as a sweep that found nothing, where
 * springing back immediately would look like a tap that never registered.
 */
exports.MOMENTARY_RESET_MS = 1_000;
// --- Volume ----------------------------------------------------------------
/** Lowest BluOS volume level. */
exports.VOLUME_MIN = 0;
/** Highest BluOS volume level. */
exports.VOLUME_MAX = 100;
/**
 * `volume="-1"` means the player's output level is fixed.
 *
 * API v1.7 section 2.2: "-1 means fixed volume". Such a player must not be
 * given a volume slider; writing a level to it is meaningless.
 */
exports.FIXED_VOLUME_SENTINEL = -1;
/**
 * `db="-100"` means silence, and is not a real output level.
 *
 * Measured on firmware 4.16.6: muting reports `volume="0" db="-100"` alongside
 * `muteVolume` and `muteDb` carrying the pre-mute values. Note that writing
 * `level=0` reports the same `db="-100"` with no `muteVolume`, so this value
 * cannot be used to detect mute — see `readMuted` in `api/sync-status.ts`.
 */
exports.MUTED_DB_SENTINEL = -100;
// --- XML parsing -----------------------------------------------------------
/**
 * Largest `/SyncStatus` body accepted.
 *
 * Real responses measure a few hundred bytes; a fully grouped CI 580 is still
 * far under a kilobyte. 128 KiB is generous while keeping a hostile or
 * malfunctioning endpoint from growing the heap.
 */
exports.MAX_XML_BYTES = 131_072;
/** Deepest element nesting accepted. */
exports.MAX_XML_DEPTH = 16;
/** Most elements accepted in one document. */
exports.MAX_XML_ELEMENTS = 2_000;
/** Most attributes accepted on one element. */
exports.MAX_XML_ATTRIBUTES = 64;
// --- Discovery -------------------------------------------------------------
/** mDNS service type advertised by primary players. */
exports.MDNS_SERVICE_PRIMARY = '_musc._tcp.local';
/**
 * mDNS service type advertised by secondary zones of a multi-zone chassis.
 *
 * API v1.7 appendix 13.1 maps this to LSDP class 0x0003, "BluOS Player
 * (secondary in multi-zone players such as the CI580)".
 */
exports.MDNS_SERVICE_SECONDARY = '_musp._tcp.local';
/** Default discovery window, in seconds. */
exports.DEFAULT_DISCOVERY_TIMEOUT_SEC = 5;
/** Shortest configurable discovery window. */
exports.MIN_DISCOVERY_TIMEOUT_SEC = 1;
/** Longest configurable discovery window. */
exports.MAX_DISCOVERY_TIMEOUT_SEC = 30;
/**
 * How long the settings-page probe waits to resolve a hostname.
 *
 * The system resolver has no timeout of its own that Node exposes, and a name
 * that cannot be resolved should fail the probe in seconds, not leave the page
 * waiting.
 */
exports.PROBE_LOOKUP_TIMEOUT_MS = 3_000;
/** Consecutive poll failures before the platform tries to re-resolve an address. */
exports.FAILURES_BEFORE_REDISCOVERY = 3;
/** Minimum gap between address re-resolution attempts. */
exports.REDISCOVERY_MIN_INTERVAL_MS = 60_000;
/**
 * Most records of one kind kept from a browse window.
 *
 * Anything on the segment can answer a multicast query, and a browse window can
 * be as long as 30 s, so the maps that accumulate advertisements need a ceiling
 * they cannot be talked past. A household fleet uses a handful of entries.
 */
exports.MAX_DISCOVERY_RECORDS = 256;
/**
 * Most candidate endpoints verified from one browse.
 *
 * Verification opens a real connection per candidate, so the count of
 * advertisements must not decide how many sockets this plugin opens.
 */
exports.MAX_DISCOVERY_CANDIDATES = 64;
/** Candidate endpoints verified at once. Bounds concurrent sockets during a sweep. */
exports.DISCOVERY_VERIFY_CONCURRENCY = 6;
// --- Logging ---------------------------------------------------------------
/** Longest untrusted string interpolated into a log line. */
exports.MAX_LOG_FIELD_LENGTH = 100;
/** Longest accepted HomeKit display name. */
exports.MAX_NAME_LENGTH = 64;
let cachedVersion;
/**
 * Read this plugin's version from `package.json`.
 *
 * Reported to HomeKit as FirmwareRevision, which makes the version visible in
 * the Home app and therefore in bug reports.
 */
function readPluginVersion(log) {
    if (cachedVersion !== undefined) {
        return cachedVersion;
    }
    try {
        const pkg = require('../package.json');
        cachedVersion = typeof pkg.version === 'string' && pkg.version.length > 0
            ? pkg.version
            : exports.UNKNOWN_PLUGIN_VERSION;
    }
    catch (error) {
        log?.debug(`could not read plugin version: ${String(error)}`);
        cachedVersion = exports.UNKNOWN_PLUGIN_VERSION;
    }
    return cachedVersion;
}
