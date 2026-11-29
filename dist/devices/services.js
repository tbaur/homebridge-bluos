"use strict";
/**
 * Copyright (c) 2026 tbaur
 *
 * Licensed under the Apache License, Version 2.0
 * See LICENSE file for full license text
 *
 * @fileoverview Finding a service on a restored accessory, or adding it.
 *
 * One implementation for every accessory and for the battery that rides on
 * them, because reusing the restored service, rather than replacing it, is what
 * keeps the user's room, name and automations attached across a restart.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireService = requireService;
/**
 * The service of this type on the accessory, created if necessary.
 *
 * Matched by UUID against the restored service list rather than through
 * `getService`, whose generic signature does not admit a concrete service
 * subclass without a cast.
 */
function requireService(accessory, type, displayName) {
    const existing = accessory.services.find((service) => service.UUID === type.UUID);
    return existing ?? accessory.addService(new type(displayName));
}
