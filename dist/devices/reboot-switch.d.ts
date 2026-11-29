/**
 * Copyright (c) 2026 tbaur
 *
 * Licensed under the Apache License, Version 2.0
 * See LICENSE file for full license text
 *
 * @fileoverview What the two reboot switches share: a momentary HomeKit switch.
 *
 * Turning it on runs a press and turning it off does nothing, so "turn
 * everything off" and a scene that sets switches off can never restart a
 * player. `On` reads true only while a press is being carried out, which is a
 * fact about the switch rather than a reading off a player, and the tile springs
 * back once the press is done. A press that arrives while one is under way is
 * ignored, since a box can only be restarted once.
 *
 * Neither switch reports a reading, so neither ever shows No Response: a
 * player that has stopped answering is exactly the one worth restarting. See
 * RebootAccessory for the full argument.
 */
import type { Service } from 'homebridge';
import type { PlayerObservation, RefreshReason } from '../types';
import { BaseAccessory, type AccessoryInit } from './base-accessory';
/** A momentary switch whose press restarts one or more players. */
export declare abstract class RebootSwitch extends BaseAccessory {
    protected readonly service: Service;
    private resetTimer;
    /** True from a press until the tile springs back. @see writeOn */
    private pressed;
    constructor(init: AccessoryInit);
    /** Names the press in a log line about its failure, such as `reboot`. */
    protected abstract readonly pressLabel: string;
    /**
     * Carry out one press.
     *
     * The tile stays on until this settles, however long that takes. A HomeKit
     * write has to answer within its budget while a reboot can take longer, and a
     * tile that springs back before anything is logged looks like a press that
     * did nothing, so it gets pressed again.
     */
    protected abstract press(): Promise<void>;
    private writeOn;
    /**
     * Spring the tile back to off, the way a real button returns.
     *
     * Clearing {@link pressed} here rather than when the work finishes keeps the
     * reported value and the pushed value in step: HomeKit is told off at the same
     * moment a read would start answering off.
     */
    private scheduleReset;
    /** Nothing to apply: a button has no reading to refresh. */
    protected updateFromObservation(_observation: PlayerObservation, _reason: RefreshReason): void;
    /** Stays available even when the player is not answering. See the file header. */
    protected markUnavailable(): void;
}
