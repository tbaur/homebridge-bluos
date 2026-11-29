/**
 * Copyright (c) 2026 tbaur
 *
 * Licensed under the Apache License, Version 2.0
 * See LICENSE file for full license text
 *
 * @fileoverview A momentary switch that restarts one player.
 *
 * Two departures from how every other accessory here behaves, both deliberate.
 *
 * It is momentary, never stateful. Turning it on fires the reboot, the tile
 * springs back once the request has been sent, and turning it off does nothing.
 * There is no such thing as an un-reboot, so an off has nothing to mean. This is
 * also what makes the switch safe to leave in a house full of scenes: "turn
 * everything off" and a scene that sets switches off both write false, and false
 * does nothing here. A stateful reboot switch would restart the stereo every time
 * someone said goodnight.
 *
 * `On` reads true only while a press this switch started is still being sent.
 * That is a fact about this switch rather than a reading off the player, so it
 * does not break the rule against inventing state. It matters because a HomeKit
 * write must answer inside the write budget while the reboot itself can take
 * longer: a tile that springs back before anything is logged looks like a press
 * that did nothing, and gets pressed again.
 *
 * It stays pressable when the player is unreachable, which breaks the plugin's
 * "unknown is No Response" rule. That rule exists so automations cannot fire
 * against invented *readings*, and this switch reports no reading: false is the
 * state of a button, and a button that has not been pressed is honestly not
 * pressed whether or not the player is answering. Enforcing the rule here would
 * grey out the tile in exactly the situation it is for — a player wedged badly
 * enough to have stopped answering is a player you want to restart.
 *
 * One thing this switch cannot do, which its name implies it can: restart a
 * single zone of a multi-zone chassis. Reboot is served on port 80, and port 80
 * is one server per box, so "Zone One Reboot" on a CI S2 also takes down
 * the other zone. The constructor says so once at startup, naming the rooms,
 * because the alternative is finding out by silencing one.
 */
import type { AccessoryInit } from './base-accessory';
import { RebootSwitch } from './reboot-switch';
/** A restart button for one player. */
export declare class RebootAccessory extends RebootSwitch {
    protected readonly pressLabel = "reboot";
    constructor(init: AccessoryInit);
    /** Send the reboot, unless this box is already on its way down. */
    protected press(): Promise<void>;
}
