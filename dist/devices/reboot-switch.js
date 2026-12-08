"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.RebootSwitch = void 0;
const settings_1 = require("../settings");
const utils_1 = require("../utils");
const base_accessory_1 = require("./base-accessory");
/** A momentary switch whose press restarts one or more players. */
class RebootSwitch extends base_accessory_1.BaseAccessory {
    service;
    resetTimer;
    /** True from a press until the tile springs back. @see writeOn */
    pressed = false;
    constructor(init) {
        super(init);
        const { Characteristic: Char, Service: HapService } = this.host.hap;
        this.service = this.requireService(HapService.Switch);
        this.service.setCharacteristic(Char.Name, this.displayName);
        this.service
            .getCharacteristic(Char.On)
            .onGet(() => this.pressed)
            .onSet(async (value) => this.writeOn(value));
    }
    async writeOn(value) {
        if (value !== true) {
            return;
        }
        if (this.pressed) {
            // A duplicate, not a second instruction: the box can only restart once.
            this.host.log.info(`${(0, utils_1.forLog)(this.displayName)}: a restart is already under way; ignoring this press`);
            return;
        }
        this.pressed = true;
        await this.completeWithinBudget(this.pressLabel, async () => {
            try {
                await this.press();
            }
            finally {
                // Inside the work rather than around the budget, so the tile springs
                // back when the press is actually done instead of when HomeKit stopped
                // waiting for it. A failed press resets too: a tile left on would
                // suggest something is still happening.
                this.scheduleReset();
            }
        }, { changesState: false });
    }
    /**
     * Spring the tile back to off, the way a real button returns.
     *
     * Clearing {@link pressed} here rather than when the work finishes keeps the
     * reported value and the pushed value in step: HomeKit is told off at the same
     * moment a read would start answering off.
     */
    scheduleReset() {
        if (this.resetTimer !== undefined) {
            clearTimeout(this.resetTimer);
        }
        this.resetTimer = setTimeout(() => {
            this.resetTimer = undefined;
            this.pressed = false;
            this.service.updateCharacteristic(this.host.hap.Characteristic.On, false);
        }, settings_1.MOMENTARY_RESET_MS);
        // Nothing is waiting on this, so it must not hold Homebridge open at shutdown.
        this.resetTimer.unref?.();
    }
    /** Nothing to apply: a button has no reading to refresh. */
    updateFromObservation(_observation, _reason) {
        // Intentionally empty. See the file header.
    }
    /** Stays available even when the player is not answering. See the file header. */
    markUnavailable() {
        // Intentionally empty. See the file header.
    }
}
exports.RebootSwitch = RebootSwitch;
