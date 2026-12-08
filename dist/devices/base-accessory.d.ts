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
import type { PlatformAccessory, Service } from 'homebridge';
import type { WriteScope } from '../api/client';
import type { VolumeResult } from '../api/sync-status';
import type { AccessoryContext, PlayerObservation, RefreshReason, RefreshableAccessory } from '../types';
import type { AccessoryHost } from './host';
import { type ServiceConstructor } from './services';
export type { ServiceConstructor } from './services';
/**
 * One accessory's state, as its log lines show it.
 *
 * Rendered as `{name}: {value} ({detail…}, {cause})`, for example
 * `Zone One Volume: 0 (muted, level 42, initial)`.
 */
export interface LoggedState {
    /** The state itself, such as `35` or `ON`. */
    value: string;
    /** Context shown before the cause, such as `muted` or `level 30`. */
    detail: readonly string[];
    /**
     * What a change is judged on, when that is not the value.
     *
     * A battery's level falls a point at a time while it plays, and a line per
     * point would bury everything else, so a battery is judged on its charging
     * and low state instead.
     */
    changeKey?: string;
}
/**
 * How a zone's grouping reads in a state line, or undefined when it stands alone.
 *
 * Shown because a member's volume moves when its group's leader does, which
 * would otherwise read as a change with no cause.
 */
export declare function describeSyncRole(observation: PlayerObservation): string | undefined;
/**
 * Set a level after an unmute, publishing the unmute only if the level fails.
 *
 * Unmuting restores the level the player remembered. Publishing that would show
 * it in HomeKit for a moment before the level that was asked for. If the level
 * write fails, the unmute still happened, so HomeKit has to hear about it.
 */
export declare function setVolumeAfterUnmute(host: AccessoryHost, deviceId: string, unmuted: VolumeResult | undefined, setVolume: () => Promise<VolumeResult>): Promise<VolumeResult>;
/** Everything an accessory needs to attach itself to a restored accessory. */
export interface AccessoryInit {
    host: AccessoryHost;
    accessory: PlatformAccessory;
    context: AccessoryContext;
}
/** Base class for every accessory this plugin exposes. */
export declare abstract class BaseAccessory implements RefreshableAccessory {
    protected readonly host: AccessoryHost;
    protected readonly accessory: PlatformAccessory;
    protected readonly context: AccessoryContext;
    /** True once a real observation has been applied. */
    private observed;
    /** True while the player is not answering. */
    private offline;
    /** Throttles repeated warnings about the same persistent failure. */
    /** On the monotonic clock. Minus infinity means never warned. */
    private lastWarningAt;
    /** Ensures a one-time explanation is logged only once. */
    private readonly warnedOnce;
    /** True once this accessory's first reading has been logged. */
    private announced;
    /** What the last applied state was judged on. @see LoggedState.changeKey */
    private lastStateKey;
    /**
     * Write failures already logged.
     *
     * Two HomeKit writes can share one piece of work: a slider leaving zero sends
     * `Active` and a level, and both wait on the same coalesced write. They see the
     * same rejection, and it is one failure, so it gets one warning.
     */
    private readonly reportedFailures;
    constructor(init: AccessoryInit);
    get deviceId(): string;
    get displayName(): string;
    /** Apply a fresh observation, and remember that state is now known. */
    applyObservation(observation: PlayerObservation, reason: RefreshReason): void;
    /**
     * One info line for this accessory's first reading, and one per change made
     * outside HomeKit after that.
     *
     * A write's own result is not logged here: the write already logged itself,
     * and a second line for the same change would read as two changes. Its state
     * is still recorded, so the reading that confirms it is not taken for a change.
     */
    private logState;
    /**
     * The state this accessory logs for an observation, or undefined for none.
     *
     * Undefined by default, for accessories that hold no state of their own, such
     * as a reboot switch.
     */
    protected describeState(_observation: PlayerObservation): LoggedState | undefined;
    /**
     * Report that the player could not be reached.
     *
     * Characteristic values are left untouched rather than zeroed: HomeKit is told
     * the accessory is unreachable, and inventing a value on the way out would
     * defeat that.
     */
    noteUnreachable(error: unknown): void;
    /** Apply an observation to this accessory's characteristics. */
    protected abstract updateFromObservation(observation: PlayerObservation, reason: RefreshReason): void;
    /** Push an unreachable state to HomeKit. */
    protected abstract markUnavailable(): void;
    /** True once this accessory has seen a real reading. */
    protected hasObservedState(): boolean;
    /**
     * The error to return from a read when the true value is unknown.
     *
     * `SERVICE_COMMUNICATION_FAILURE` is what makes the Home app render No
     * Response, which is the honest answer before the first successful poll.
     */
    protected communicationFailure(): Error;
    /** Throw if this accessory has no observed state to report. */
    protected requireObservedState(): void;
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
    protected writeScope(): WriteScope;
    /** One info line after a HomeKit write reached the player. */
    protected logAction(action: string, scope: WriteScope): void;
    /** Log an explanation the first time a condition is met, then stay quiet. */
    protected warnOnce(key: string, message: string): void;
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
    protected completeWithinBudget(label: string, work: () => Promise<void>, options?: {
        changesState?: boolean;
    }): Promise<void>;
    /** Warn about a failed write, once per failure however many writes shared it. */
    private reportWriteFailure;
    /**
     * The service this accessory's state lives on, created if necessary.
     *
     * Reusing a restored service rather than replacing it is what preserves the
     * user's HomeKit room assignment, name and automations across a restart.
     */
    protected requireService(type: ServiceConstructor): Service;
    /**
     * Remove a service this accessory no longer represents.
     *
     * Needed when a setting changes which service carries the state, since the
     * accessory itself is adopted rather than recreated and would otherwise keep
     * both — one of them unbound to any handler.
     */
    protected dropService(type: ServiceConstructor): void;
    /**
     * Publish identity to HomeKit.
     *
     * SerialNumber is the opaque generated value rather than the player's MAC: the
     * Home app displays it, so it ends up in screenshots and bug reports, and on a
     * multi-zone chassis a MAC is shared between zones anyway.
     */
    private configureAccessoryInformation;
    /** Update identity from a live reading, when the player knows better. */
    private refreshAccessoryInformation;
}
