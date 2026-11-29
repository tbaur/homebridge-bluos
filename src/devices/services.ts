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

import type { PlatformAccessory, Service } from 'homebridge'

/** A concrete HAP service class, such as `Service.Fanv2`. */
export type ServiceConstructor = {
  UUID: string
  new (displayName?: string, subtype?: string): Service
}

/**
 * The service of this type on the accessory, created if necessary.
 *
 * Matched by UUID against the restored service list rather than through
 * `getService`, whose generic signature does not admit a concrete service
 * subclass without a cast.
 */
export function requireService(
  accessory: PlatformAccessory,
  type: ServiceConstructor,
  displayName: string,
): Service {
  const existing = accessory.services.find((service) => service.UUID === type.UUID)
  return existing ?? accessory.addService(new type(displayName))
}
