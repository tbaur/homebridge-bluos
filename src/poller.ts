/**
 * Copyright (c) 2026 tbaur
 *
 * Licensed under the Apache License, Version 2.0
 * See LICENSE file for full license text
 *
 * @fileoverview One long-poll loop per player zone.
 *
 * The loop holds a `/SyncStatus?timeout=100&etag=…` request open and is woken by
 * the player the moment that zone's state changes. Verified against firmware
 * 4.16.6: with a current etag the request holds for exactly the requested window,
 * with a stale etag it answers in 44 ms, and the etag is per-zone — a sibling zone
 * on the same chassis changing volume does not wake this poll. That last point is
 * why one loop per zone is correct rather than wasteful.
 *
 * The set/poll race is handled with a generation counter. A response that was
 * computed before a local write cannot be distinguished from a fresh one by its
 * contents, so any response that arrives across a write is discarded and replaced
 * by an immediate re-read. That costs one cheap request — a stale etag answers
 * immediately — and removes the class of bug where a HomeKit slider springs back
 * to its old position a moment after being moved.
 */

import type { Endpoint } from './api/client'
import { BluOSClient } from './api/client'
import { formatEndpoint } from './api/identity'
import type { VolumeResult } from './api/sync-status'
import {
  FAILURES_BEFORE_REDISCOVERY,
  PLAIN_POLL_INTERVAL_MS,
  POLL_FAILURES_BEFORE_UNKNOWN,
  POLL_BACKOFF_BASE_MS,
  POLL_BACKOFF_MAX_MS,
  REDISCOVERY_MIN_INTERVAL_MS,
} from './settings'
import type { PlayerObservation, PluginLogger, RefreshReason } from './types'
import { describeError, forLog, interruptibleSleep, monotonicNow } from './utils'

/** Collaborators and callbacks for one poller. */
export interface DevicePollerOptions {
  log: PluginLogger
  client: BluOSClient
  deviceId: string
  displayName: string
  endpoint: Endpoint
  /** Called with every accepted observation. */
  onObservation: (observation: PlayerObservation, reason: RefreshReason) => void
  /** Called when the player could not be reached often enough to matter. */
  onUnreachable: (error: unknown) => void
  /**
   * Ask the platform to find this player's current address.
   *
   * Invoked after repeated failures, which is the signature of a DHCP lease
   * change, and rate-limited so a genuinely absent player does not cause
   * continuous multicast traffic.
   */
  resolveEndpoint: (deviceId: string) => Promise<Endpoint | undefined>
  /** Called when an address changes, so it can be persisted. */
  onEndpointChanged?: (endpoint: Endpoint) => void
}

/**
 * Marks a read that this plugin cancelled on purpose.
 *
 * A write, a refresh request or an address change drops the poll in flight, and
 * the resulting rejection is indistinguishable from a network failure by its
 * type. Counting it as one would be actively harmful: three writes in a row
 * would trip the unreachable threshold and show every accessory for that player
 * as No Response, and each write would pay a backoff delay before the state it
 * just changed could be read back.
 */
class PollInterrupted extends Error {
  constructor() {
    super('poll interrupted')
    this.name = 'PollInterrupted'
  }
}

/** Drives one player zone. */
export class DevicePoller {
  private readonly options: DevicePollerOptions

  private currentEndpoint: Endpoint

  private observation: PlayerObservation | undefined

  /** Opaque long-poll token. Cleared to force a plain read next time round. */
  private etag: string | undefined

  /** Incremented by every local write, to invalidate responses that predate it. */
  private generation = 0

  /** HomeKit writes to this zone that have started and not yet settled. @see beginWrite */
  private writesInFlight = 0

  private consecutiveFailures = 0

  /**
   * When the last address lookup started, on the monotonic clock. Minus
   * infinity means never: that clock starts near zero when the process does, so
   * a zero here would hold back the first lookup for a minute after launch.
   */
  private lastRediscoveryAt = Number.NEGATIVE_INFINITY

  private stopped = false

  private loop: Promise<void> | undefined

  private abort: AbortController | undefined

  /** Resolves the current backoff sleep early when a refresh is requested. */
  private wake: (() => void) | undefined

  constructor(options: DevicePollerOptions) {
    this.options = options
    this.currentEndpoint = options.endpoint
  }

  get endpoint(): Endpoint {
    return this.currentEndpoint
  }

  get lastObservation(): PlayerObservation | undefined {
    return this.observation
  }

  /** Point this poller at a new address, dropping any request in flight. */
  setEndpoint(endpoint: Endpoint): void {
    if (endpoint.host === this.currentEndpoint.host && endpoint.port === this.currentEndpoint.port) {
      return
    }
    this.options.log.info(
      `${forLog(this.options.displayName)} moved `
      + `${formatEndpoint(this.currentEndpoint.host, this.currentEndpoint.port)} → `
      + formatEndpoint(endpoint.host, endpoint.port),
    )
    this.currentEndpoint = endpoint
    this.etag = undefined
    this.options.onEndpointChanged?.(endpoint)
    this.interrupt()
  }

  /** Begin polling. Safe to call more than once. */
  start(): void {
    if (this.loop !== undefined) {
      return
    }
    this.stopped = false
    // The loop is deliberately not awaited by its caller, so its promise needs a
    // rejection handler of its own. Without one, an unexpected throw anywhere in
    // the loop becomes an unhandled rejection, which on Node 20+ terminates the
    // process — taking Homebridge and every other plugin down with it.
    this.loop = this.run().catch((error: unknown) => {
      this.options.log.error(
        `${this.label()} polling stopped after an unexpected error, so its state will `
        + `no longer update until Homebridge restarts: ${describeError(error)}`,
      )
    })
  }

  /** Stop polling and drop any request in flight. */
  async stop(): Promise<void> {
    this.stopped = true
    this.interrupt()
    const loop = this.loop
    this.loop = undefined
    if (loop !== undefined) {
      await loop
    }
  }

  /**
   * Adopt the state a write reported, and invalidate anything in flight.
   *
   * The player's answer to a write is authoritative — it clamps the level into
   * its own configured range — so this is both the fastest and the most accurate
   * update available.
   */
  adoptWriteResult(result: VolumeResult): void {
    this.generation += 1
    const previous = this.observation
    const merged: PlayerObservation = {
      ...(previous ?? {
        name: this.options.displayName,
        fixedVolume: false,
        muted: false,
        syncRole: 'standalone',
      }),
      fixedVolume: result.fixedVolume,
      muted: result.muted,
    }
    if (result.level !== undefined) {
      merged.volume = result.level
    }
    if (result.muteVolume !== undefined) {
      merged.muteVolume = result.muteVolume
    } else if (!result.muted) {
      // The firmware only publishes muteVolume while muted, so carrying the old
      // one forward past an unmute would let a stale pre-mute level win the
      // restore decision in restoreLevelFrom and jump the room loud.
      delete merged.muteVolume
    }
    if (result.db !== undefined) {
      merged.db = result.db
    }
    // The etag from a /Volume response is not a /SyncStatus etag, so the next
    // poll starts from a plain read rather than a token from the wrong resource.
    this.etag = undefined
    this.observation = merged
    this.options.onObservation(merged, 'post-set')
    this.interrupt()
  }

  /**
   * Note that a HomeKit write to this zone has started. Call what it returns when
   * the write settles, whether it succeeded or not.
   *
   * Readings that arrive in between are reported as `post-set` rather than
   * `poll`. The player often applies a write before its answer reaches us, so
   * such a reading already shows the new state, and reported as `poll` it would
   * be logged as a change made outside HomeKit.
   */
  beginWrite(): () => void {
    this.writesInFlight += 1
    let ended = false
    return () => {
      if (!ended) {
        ended = true
        this.writesInFlight -= 1
      }
    }
  }

  /**
   * Drop the request in flight and start a plain read.
   *
   * Used after a reboot: the long-poll is aimed at a box that is already going
   * down, and waiting it out only delays the first reading of whatever state the
   * player comes back in.
   */
  refreshNow(): void {
    this.etag = undefined
    this.interrupt()
  }

  /** Cancel the request in flight and wake any backoff sleep. */
  private interrupt(): void {
    this.abort?.abort()
    this.abort = undefined
    this.wake?.()
    this.wake = undefined
  }

  private async run(): Promise<void> {
    let first = true
    while (!this.stopped) {
      const generation = this.generation
      try {
        const observation = await this.readOnce()
        if (this.stopped) {
          return
        }
        if (this.generation !== generation) {
          // A write landed while this was in flight, so the response may describe
          // the state before it. Discard and re-read rather than risk showing the
          // user their change being undone.
          this.options.log.debug(
            `${forLog(this.options.displayName)} discarding a poll response that crossed a write`,
          )
          this.etag = undefined
          continue
        }
        this.consecutiveFailures = 0
        this.etag = observation.etag
        this.observation = observation
        this.options.onObservation(observation, this.reasonFor(first))
        first = false
        if (observation.etag === undefined) {
          // Nothing to long-poll with, so the next read would be another plain
          // one, a second later and forever. The API allows one every 30 s. A
          // write or a refresh still wakes this early.
          await this.sleepInterruptibly(PLAIN_POLL_INTERVAL_MS)
        }
      } catch (error) {
        if (this.stopped) {
          return
        }
        if (error instanceof PollInterrupted) {
          // Our own doing, so it is not a failure: start a fresh read at once.
          this.etag = undefined
          continue
        }
        await this.handleFailure(error)
      }
    }
  }

  /** Why an accepted reading arrived. @see RefreshReason */
  private reasonFor(first: boolean): RefreshReason {
    if (first) {
      return 'startup'
    }
    return this.writesInFlight > 0 ? 'post-set' : 'poll'
  }

  /**
   * Read this zone once, long-polling when there is a token to poll with.
   *
   * Both reads are abortable, not just the long poll. A plain read is the path an
   * unreachable player takes — a failure clears the etag — and it can sit for the
   * whole status timeout, which a shutdown would otherwise wait out per player.
   */
  private async readOnce(): Promise<PlayerObservation> {
    const etag = this.etag
    const abort = new AbortController()
    this.abort = abort
    try {
      return etag === undefined
        ? await this.options.client.readSyncStatus(this.currentEndpoint, abort.signal)
        : await this.options.client.pollSyncStatus(this.currentEndpoint, etag, abort.signal)
    } catch (error) {
      throw abort.signal.aborted ? new PollInterrupted() : error
    } finally {
      if (this.abort === abort) {
        this.abort = undefined
      }
    }
  }

  private async handleFailure(error: unknown): Promise<void> {
    this.consecutiveFailures += 1
    // A failed long-poll leaves the token untrustworthy; the next attempt starts
    // from a plain read so a stale etag cannot mask a recovered player.
    this.etag = undefined

    if (this.consecutiveFailures === 1) {
      this.options.log.debug(`${this.label()} poll failed: ${describeError(error)}`)
    }
    // Two separate policies, deliberately read from two constants: how long
    // before HomeKit is told the truth, and how long before we go looking for a
    // new address.
    if (this.consecutiveFailures >= POLL_FAILURES_BEFORE_UNKNOWN) {
      this.options.onUnreachable(error)
    }
    if (this.consecutiveFailures >= FAILURES_BEFORE_REDISCOVERY) {
      const moved = await this.tryRediscovery()
      if (moved) {
        // The address is known to have changed, so there is nothing to wait for:
        // sleeping out a backoff that may already be at its one-minute ceiling
        // would delay recovery for no reason.
        this.consecutiveFailures = 0
        return
      }
    }
    if (this.stopped) {
      return
    }

    const exponent = Math.min(this.consecutiveFailures - 1, 10)
    const ceiling = Math.min(POLL_BACKOFF_MAX_MS, POLL_BACKOFF_BASE_MS * 2 ** exponent)
    // Full jitter, so a rebooting fleet does not synchronise its retries into a
    // burst against the network.
    const delay = Math.round(ceiling * (0.5 + Math.random() * 0.5))
    await this.sleepInterruptibly(delay)
  }

  /**
   * Look for a new address for this player. True when the address changed.
   *
   * Rate-limited: a player that is switched off would otherwise trigger a
   * multicast sweep on every backoff cycle.
   */
  private async tryRediscovery(): Promise<boolean> {
    const now = monotonicNow()
    if (this.stopped || now - this.lastRediscoveryAt < REDISCOVERY_MIN_INTERVAL_MS) {
      return false
    }
    this.lastRediscoveryAt = now
    try {
      const found = await this.options.resolveEndpoint(this.options.deviceId)
      // A sweep can outlive a shutdown request, and re-pointing a stopping poller
      // would persist an address change nobody asked for.
      if (this.stopped || found === undefined) {
        return false
      }
      const moved = found.host !== this.currentEndpoint.host
        || found.port !== this.currentEndpoint.port
      this.setEndpoint(found)
      return moved
    } catch (error) {
      this.options.log.debug(`${this.label()} address lookup failed: ${describeError(error)}`)
      return false
    }
  }

  /**
   * Name plus stable id, for a log line someone has to act on.
   *
   * Two players can share a display name — the configuration validator warns
   * about it rather than refusing it — so a failure line naming only the name
   * cannot be traced back to a player.
   */
  private label(): string {
    return `${forLog(this.options.displayName)} [${forLog(this.options.deviceId)}]`
  }

  /**
   * Sleep, but return early if a write, refresh or shutdown arrives.
   *
   * The timer is cleared rather than left to expire, so stopping the plugin does
   * not have to wait out a backoff delay that no longer matters.
   */
  private async sleepInterruptibly(ms: number): Promise<void> {
    const pending = interruptibleSleep(ms)
    this.wake = () => pending.interrupt()
    try {
      await pending.promise
    } finally {
      this.wake = undefined
    }
  }
}
