"use strict";
/**
 * Copyright (c) 2026 tbaur
 *
 * Licensed under the Apache License, Version 2.0
 * See LICENSE file for full license text
 *
 * @fileoverview Shared accessory behaviour: honesty about unknown state, and
 * writes that answer HomeKit inside its patience.
 *
 * Two rules are implemented once, here, because getting either wrong produces
 * bugs that are very hard to diagnose from a user's description.
 *
 * Never guess a characteristic value. Until a player has actually been read, and
 * whenever it has stopped answering, reads fail with
 * `SERVICE_COMMUNICATION_FAILURE` so the Home app shows No Response. A plausible
 * default is worse than no answer: it makes automations fire against fiction.
 *
 * Never let a write outlive HomeKit's patience. HAP-NodeJS warns at three
 * seconds and abandons a write at nine, discarding the eventual result. A set
 * handler therefore returns within {@link HOMEKIT_WRITE_BUDGET_MS} and finishes
 * anything slower in the background, where its outcome still reaches HomeKit
 * through the normal update path.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.BaseAccessory = void 0;
exports.describeSyncRole = describeSyncRole;
exports.setVolumeAfterUnmute = setVolumeAfterUnmute;
const settings_1 = require("../settings");
const utils_1 = require("../utils");
const services_1 = require("./services");
/**
 * How a zone's grouping reads in a state line, or undefined when it stands alone.
 *
 * Shown because a member's volume moves when its group's leader does, which
 * would otherwise read as a change with no cause.
 */
function describeSyncRole(observation) {
    switch (observation.syncRole) {
        case 'primary':
            return 'group leader';
        case 'secondary':
            return 'group member';
        case 'standalone':
            return undefined;
    }
}
/**
 * Set a level after an unmute, publishing the unmute only if the level fails.
 *
 * Unmuting restores the level the player remembered. Publishing that would show
 * it in HomeKit for a moment before the level that was asked for. If the level
 * write fails, the unmute still happened, so HomeKit has to hear about it.
 */
async function setVolumeAfterUnmute(host, deviceId, unmuted, setVolume) {
    try {
        return await setVolume();
    }
    catch (error) {
        if (unmuted !== undefined) {
            host.adoptWriteResult(deviceId, unmuted);
        }
        throw error;
    }
}
/** Base class for every accessory this plugin exposes. */
class BaseAccessory {
    host;
    accessory;
    context;
    /** True once a real observation has been applied. */
    observed = false;
    /** True while the player is not answering. */
    offline = false;
    /** Throttles repeated warnings about the same persistent failure. */
    /** On the monotonic clock. Minus infinity means never warned. */
    lastWarningAt = Number.NEGATIVE_INFINITY;
    /** Ensures a one-time explanation is logged only once. */
    warnedOnce = new Set();
    /** True once this accessory's first reading has been logged. */
    announced = false;
    /** What the last applied state was judged on. @see LoggedState.changeKey */
    lastStateKey;
    /**
     * Write failures already logged.
     *
     * Two HomeKit writes can share one piece of work: a slider leaving zero sends
     * `Active` and a level, and both wait on the same coalesced write. They see the
     * same rejection, and it is one failure, so it gets one warning.
     */
    reportedFailures = new WeakSet();
    constructor(init) {
        this.host = init.host;
        this.accessory = init.accessory;
        this.context = init.context;
        this.configureAccessoryInformation();
    }
    get deviceId() {
        return this.context.deviceId;
    }
    get displayName() {
        return this.accessory.displayName;
    }
    /** Apply a fresh observation, and remember that state is now known. */
    applyObservation(observation, reason) {
        if (this.offline) {
            // Every outage warns on its way in, so it gets a matching line on its way
            // out: without one, a log shows a player failing and never recovering, and
            // an outage that healed reads exactly like one still in progress.
            this.host.log.info(`${(0, utils_1.forLog)(this.displayName)} [${(0, utils_1.forLog)(this.deviceId)}] is responding again`);
        }
        this.offline = false;
        this.observed = true;
        this.lastWarningAt = Number.NEGATIVE_INFINITY;
        this.refreshAccessoryInformation(observation);
        this.updateFromObservation(observation, reason);
        this.logState(observation, reason);
    }
    /**
     * One info line for this accessory's first reading, and one per change made
     * outside HomeKit after that.
     *
     * A write's own result is not logged here: the write already logged itself,
     * and a second line for the same change would read as two changes. Its state
     * is still recorded, so the reading that confirms it is not taken for a change.
     */
    logState(observation, reason) {
        const state = this.describeState(observation);
        if (state === undefined) {
            return;
        }
        const key = state.changeKey ?? state.value;
        const changed = key !== this.lastStateKey;
        this.lastStateKey = key;
        if (reason === 'post-set') {
            return;
        }
        let cause;
        if (!this.announced) {
            cause = 'initial';
        }
        else if (changed) {
            cause = 'external';
        }
        else {
            return;
        }
        this.announced = true;
        const detail = [...state.detail, cause].join(', ');
        this.host.log.info(`${(0, utils_1.forLog)(this.displayName)}: ${state.value} (${detail})`);
    }
    /**
     * The state this accessory logs for an observation, or undefined for none.
     *
     * Undefined by default, for accessories that hold no state of their own, such
     * as a reboot switch.
     */
    describeState(_observation) {
        return undefined;
    }
    /**
     * Report that the player could not be reached.
     *
     * Characteristic values are left untouched rather than zeroed: HomeKit is told
     * the accessory is unreachable, and inventing a value on the way out would
     * defeat that.
     */
    noteUnreachable(error) {
        const wasOnline = !this.offline;
        this.offline = true;
        const now = (0, utils_1.monotonicNow)();
        if (wasOnline || now - this.lastWarningAt > settings_1.POLL_FAILURE_REWARN_MS) {
            this.lastWarningAt = now;
            // The player id is included because two accessories may legitimately share a
            // display name, and this is the line a user pastes into a bug report.
            this.host.log.warn(`${(0, utils_1.forLog)(this.displayName)} [${(0, utils_1.forLog)(this.deviceId)}] is not responding: `
                + (0, utils_1.describeError)(error));
        }
        else {
            this.host.log.debug(`${(0, utils_1.forLog)(this.displayName)} [${(0, utils_1.forLog)(this.deviceId)}] still not responding: `
                + (0, utils_1.describeError)(error));
        }
        this.markUnavailable();
    }
    /** True once this accessory has seen a real reading. */
    hasObservedState() {
        return this.observed && !this.offline;
    }
    /**
     * The error to return from a read when the true value is unknown.
     *
     * `SERVICE_COMMUNICATION_FAILURE` is what makes the Home app render No
     * Response, which is the honest answer before the first successful poll.
     */
    communicationFailure() {
        return new this.host.hap.HapStatusError(settings_1.HAP_SERVICE_COMMUNICATION_FAILURE);
    }
    /** Throw if this accessory has no observed state to report. */
    requireObservedState() {
        if (!this.hasObservedState()) {
            throw this.communicationFailure();
        }
    }
    /**
     * How far this accessory's volume writes should reach.
     *
     * A zone that leads a group carries its followers with it, matching what the
     * BluOS app does when you move a leader's slider: the tile is the group's
     * control while the group exists. Every other zone — standalone, or a follower
     * addressed directly — moves alone, because a tile labelled one room must not
     * quietly change another.
     *
     * Derived from the last observation rather than remembered, so ungrouping takes
     * effect on the next poll without any bookkeeping here. When a player reports
     * no grouping at all the answer is false, which is the pre-grouping behaviour.
     */
    writeScope() {
        const leads = this.host.observationFor(this.deviceId)?.syncRole === 'primary';
        return { tellSlaves: leads };
    }
    /** One info line after a HomeKit write reached the player. */
    logAction(action, scope) {
        const suffix = scope.tellSlaves ? ' (group)' : '';
        this.host.log.info(`${(0, utils_1.forLog)(this.displayName)}: ${action}${suffix}`);
    }
    /** Log an explanation the first time a condition is met, then stay quiet. */
    warnOnce(key, message) {
        if (this.warnedOnce.has(key)) {
            this.host.log.debug(message);
            return;
        }
        this.warnedOnce.add(key);
        this.host.log.warn(message);
    }
    /**
     * Run a HomeKit write, returning once it finishes or the budget expires.
     *
     * Slow work is not cancelled when the budget runs out, only stopped being
     * waited on: the player will still apply the change, and the resulting state
     * reaches HomeKit through the poll that our own write triggers.
     *
     * A failure inside the budget is reported to HomeKit as
     * `SERVICE_COMMUNICATION_FAILURE`, never as the error itself. HAP-NodeJS treats
     * any other thrown value as a crash in the plugin, and Homebridge logs it at
     * error level as "This plugin threw an error", which is the wrong message for
     * a player that is switched off. The cause goes to the log here instead.
     *
     * A write that changes the player's state is marked in flight for as long as
     * it runs, not only for the budget, because the player can still answer after
     * HomeKit has stopped waiting. Pass `changesState: false` for one that does
     * not, such as a reboot, so readings during it are judged as usual.
     */
    async completeWithinBudget(label, work, options = {}) {
        let abandoned = false;
        const run = options.changesState === false
            ? work()
            : this.host.trackWrite(this.deviceId, work);
        const tracked = run.catch((error) => {
            // Unconditional: once the budget has run out, HAP has stopped listening
            // and this line is the only record that the write failed.
            this.reportWriteFailure(label, error);
            if (!abandoned) {
                throw this.communicationFailure();
            }
        });
        const outcome = await (0, utils_1.raceTimeout)(tracked, settings_1.HOMEKIT_WRITE_BUDGET_MS);
        if (outcome === utils_1.TIMED_OUT) {
            abandoned = true;
            this.host.log.debug(`${(0, utils_1.forLog)(this.displayName)} ${label} exceeded ${settings_1.HOMEKIT_WRITE_BUDGET_MS}ms; `
                + 'completing in the background');
            // Prevents an unhandled rejection once nothing is awaiting this any more.
            tracked.catch(() => undefined);
        }
    }
    /** Warn about a failed write, once per failure however many writes shared it. */
    reportWriteFailure(label, error) {
        const message = `${(0, utils_1.forLog)(this.displayName)} ${label} failed: ${(0, utils_1.describeError)(error)}`;
        if (typeof error === 'object' && error !== null) {
            if (this.reportedFailures.has(error)) {
                this.host.log.debug(message);
                return;
            }
            this.reportedFailures.add(error);
        }
        this.host.log.warn(message);
    }
    /**
     * The service this accessory's state lives on, created if necessary.
     *
     * Reusing a restored service rather than replacing it is what preserves the
     * user's HomeKit room assignment, name and automations across a restart.
     */
    requireService(type) {
        return (0, services_1.requireService)(this.accessory, type, this.displayName);
    }
    /**
     * Remove a service this accessory no longer represents.
     *
     * Needed when a setting changes which service carries the state, since the
     * accessory itself is adopted rather than recreated and would otherwise keep
     * both — one of them unbound to any handler.
     */
    dropService(type) {
        const stale = this.accessory.services.find((service) => service.UUID === type.UUID);
        if (stale === undefined) {
            return;
        }
        this.host.log.info(`${(0, utils_1.forLog)(this.displayName)} changed control style; removing the previous control`);
        this.accessory.removeService(stale);
    }
    /**
     * Publish identity to HomeKit.
     *
     * SerialNumber is the opaque generated value rather than the player's MAC: the
     * Home app displays it, so it ends up in screenshots and bug reports, and on a
     * multi-zone chassis a MAC is shared between zones anyway.
     */
    configureAccessoryInformation() {
        const { Characteristic, Service: HapService } = this.host.hap;
        const information = this.accessory.getService(HapService.AccessoryInformation)
            ?? this.accessory.addService(HapService.AccessoryInformation);
        information
            .setCharacteristic(Characteristic.Manufacturer, this.context.brand)
            .setCharacteristic(Characteristic.Model, this.context.model)
            .setCharacteristic(Characteristic.SerialNumber, this.context.serialNumber)
            .setCharacteristic(Characteristic.FirmwareRevision, this.host.pluginVersion)
            .setCharacteristic(Characteristic.Name, this.displayName);
    }
    /** Update identity from a live reading, when the player knows better. */
    refreshAccessoryInformation(observation) {
        const { Characteristic, Service: HapService } = this.host.hap;
        const information = this.accessory.getService(HapService.AccessoryInformation);
        if (information === undefined) {
            return;
        }
        // Sanitised on the way in, exactly like the same fields from configuration:
        // these come off the wire from an unauthenticated endpoint, they can be as
        // long as the whole response body, and they land in HomeKit characteristics
        // and in the on-disk accessory cache.
        const brand = observation.brand === undefined ? undefined : (0, utils_1.forDisplay)(observation.brand);
        const rawModel = observation.modelName ?? observation.model;
        const model = rawModel === undefined ? undefined : (0, utils_1.forDisplay)(rawModel);
        if (brand !== undefined && brand !== this.context.brand) {
            this.context.brand = brand;
            information.updateCharacteristic(Characteristic.Manufacturer, brand);
        }
        if (model !== undefined && model !== this.context.model) {
            this.context.model = model;
            information.updateCharacteristic(Characteristic.Model, model);
        }
    }
}
exports.BaseAccessory = BaseAccessory;
