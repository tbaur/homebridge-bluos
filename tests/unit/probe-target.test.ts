/**
 * Copyright (c) 2026 tbaur
 *
 * Licensed under the Apache License, Version 2.0
 * See LICENSE file for full license text
 *
 * The settings-page probe judges a hostname by where it resolves, not by how it
 * is spelled. A name that looks local but answers with a public address would
 * otherwise send the probe off the network.
 */

import { PROBE_LOOKUP_TIMEOUT_MS } from '../../src/settings'
import { checkProbeTarget, type HostLookup } from '../../src/utils/probe-target'

/** A resolver answering from a table, recording what it was asked. */
function table(entries: Record<string, string[]>) {
  const asked: string[] = []
  const lookup: HostLookup = async (host) => {
    asked.push(host)
    const addresses = entries[host]
    if (addresses === undefined) {
      throw new Error(`getaddrinfo ENOTFOUND ${host}`)
    }
    return addresses
  }
  return { asked, lookup }
}

describe('checkProbeTarget', () => {
  it('accepts a private address without resolving anything', async () => {
    const resolver = table({})

    await expect(checkProbeTarget('192.168.1.11', resolver)).resolves.toBeUndefined()
    expect(resolver.asked).toEqual([])
  })

  it('refuses a public address without resolving anything', async () => {
    const resolver = table({})

    await expect(checkProbeTarget('203.0.113.7', resolver)).resolves.toBe('not-local')
    expect(resolver.asked).toEqual([])
  })

  it('refuses a public-looking name without resolving it', async () => {
    const resolver = table({ 'example.com': ['192.168.1.11'] })

    await expect(checkProbeTarget('example.com', resolver)).resolves.toBe('not-local')
    expect(resolver.asked).toEqual([])
  })

  it('accepts a local name that resolves to local addresses', async () => {
    const resolver = table({ 'player-1.local': ['192.168.1.11', '10.0.0.5'] })

    await expect(checkProbeTarget('  player-1.local  ', resolver)).resolves.toBeUndefined()
    expect(resolver.asked).toEqual(['player-1.local'])
  })

  it('refuses a name when any address it resolves to is public', async () => {
    const resolver = table({ player: ['192.168.1.11', '203.0.113.7'] })

    await expect(checkProbeTarget('player', resolver)).resolves.toBe('resolves-outside')
  })

  it('reports a name that does not resolve', async () => {
    await expect(checkProbeTarget('player-1.local', table({}))).resolves.toBe('unresolved')
  })

  it('reports a name that resolves to nothing', async () => {
    await expect(checkProbeTarget('player-1.local', table({ 'player-1.local': [] })))
      .resolves.toBe('unresolved')
  })

  describe('with a resolver that never answers', () => {
    beforeEach(() => {
      jest.useFakeTimers()
    })

    afterEach(() => {
      jest.useRealTimers()
    })

    it('gives up after its deadline rather than leaving the page waiting', async () => {
      const lookup: HostLookup = async () => new Promise<never>(() => undefined)

      const pending = checkProbeTarget('player-1.local', { lookup })
      await jest.advanceTimersByTimeAsync(PROBE_LOOKUP_TIMEOUT_MS)

      await expect(pending).resolves.toBe('unresolved')
    })
  })
})
