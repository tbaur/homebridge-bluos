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

import { lookup as dnsLookup } from 'node:dns/promises'

import { PROBE_LOOKUP_TIMEOUT_MS } from '../settings'
import { raceTimeout, TIMED_OUT } from './timing'
import { isIpv4, isNonPrivateIpv4, isProbeableHost } from './validators'

/**
 * Resolves a hostname to its IPv4 addresses. Injectable so tests need no DNS.
 *
 * IPv4 only, because the plugin is: the validator rejects IPv6 literals and
 * discovery uses A records. A name with only an IPv6 answer is `unresolved`.
 */
export type HostLookup = (host: string) => Promise<readonly string[]>

/** Why a probe target was refused. */
export type ProbeTargetProblem = 'not-local' | 'unresolved' | 'resolves-outside'

const systemLookup: HostLookup = async (host) => {
  const entries = await dnsLookup(host, { all: true, family: 4 })
  return entries.map((entry) => entry.address)
}

/**
 * Check a probe target, resolving it when it is a name.
 *
 * Returns undefined when the probe may go ahead, or the reason it may not.
 */
export async function checkProbeTarget(
  host: string,
  options: { lookup?: HostLookup; timeoutMs?: number } = {},
): Promise<ProbeTargetProblem | undefined> {
  if (!isProbeableHost(host)) {
    return 'not-local'
  }
  const name = host.trim()
  if (isIpv4(name)) {
    // A literal is the address that gets dialled, and isProbeableHost already
    // checked it.
    return undefined
  }

  const pending = (options.lookup ?? systemLookup)(name)
  // The lookup cannot be cancelled. If the deadline wins, it may still reject
  // later, with nothing awaiting it.
  pending.catch(() => undefined)
  let addresses: readonly string[]
  try {
    const outcome = await raceTimeout(pending, options.timeoutMs ?? PROBE_LOOKUP_TIMEOUT_MS)
    if (outcome === TIMED_OUT) {
      return 'unresolved'
    }
    addresses = outcome
  } catch {
    // Not found, or no resolver. Either way there is nothing to probe, and the
    // HTTP request would fail on the same lookup.
    return 'unresolved'
  }
  if (addresses.length === 0) {
    return 'unresolved'
  }
  return addresses.every((address) => isIpv4(address) && !isNonPrivateIpv4(address))
    ? undefined
    : 'resolves-outside'
}
