"use strict";
/**
 * Copyright (c) 2026 tbaur
 *
 * Licensed under the Apache License, Version 2.0
 * See LICENSE file for full license text
 *
 * @fileoverview Where a settings-page probe would really connect.
 *
 * {@link isProbeableHost} judges a hostname by its name: a single label or a
 * local suffix such as `.local` passes. A name is not an address, though. A
 * single-label name can pick up a DNS search domain and resolve to a public
 * address, and the probe would then connect off the network, which is what
 * the name check exists to prevent. So a hostname is also resolved, and every
 * address it gives has to be local.
 *
 * The HTTP request that follows resolves the name again, so a resolver that
 * answers differently the second time is not caught. The probe is something an
 * authenticated Homebridge administrator asks for, on four BluOS ports, so this
 * check closes the accidental case. It is not built to stop a hostile resolver.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.checkProbeTarget = checkProbeTarget;
const promises_1 = require("node:dns/promises");
const settings_1 = require("../settings");
const timing_1 = require("./timing");
const validators_1 = require("./validators");
const systemLookup = async (host) => {
    const entries = await (0, promises_1.lookup)(host, { all: true, family: 4 });
    return entries.map((entry) => entry.address);
};
/**
 * Check a probe target, resolving it when it is a name.
 *
 * Returns undefined when the probe may go ahead, or the reason it may not.
 */
async function checkProbeTarget(host, options = {}) {
    if (!(0, validators_1.isProbeableHost)(host)) {
        return 'not-local';
    }
    const name = host.trim();
    if ((0, validators_1.isIpv4)(name)) {
        // A literal is the address that gets dialled, and isProbeableHost already
        // checked it.
        return undefined;
    }
    const pending = (options.lookup ?? systemLookup)(name);
    // The lookup cannot be cancelled. If the deadline wins, it may still reject
    // later, with nothing awaiting it.
    pending.catch(() => undefined);
    let addresses;
    try {
        const outcome = await (0, timing_1.raceTimeout)(pending, options.timeoutMs ?? settings_1.PROBE_LOOKUP_TIMEOUT_MS);
        if (outcome === timing_1.TIMED_OUT) {
            return 'unresolved';
        }
        addresses = outcome;
    }
    catch {
        // Not found, or no resolver. Either way there is nothing to probe, and the
        // HTTP request would fail on the same lookup.
        return 'unresolved';
    }
    if (addresses.length === 0) {
        return 'unresolved';
    }
    return addresses.every((address) => (0, validators_1.isIpv4)(address) && !(0, validators_1.isNonPrivateIpv4)(address))
        ? undefined
        : 'resolves-outside';
}
