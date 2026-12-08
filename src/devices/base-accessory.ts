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

import type { PlatformAccessory, Service } from 'homebridge'

import type { WriteScope } from '../api/client'
import type { VolumeResult } from '../api/sync-status'
import {
  HAP_SERVICE_COMMUNICATION_FAILURE,
  HOMEKIT_WRITE_BUDGET_MS,
  POLL_FAILURE_REWARN_MS,
} from '../settings'
import type {
  AccessoryContext,
  PlayerObservation,
  RefreshReason,
  RefreshableAccessory,
} from '../types'
import {
  describeError,
  forDisplay,
  forLog,
  monotonicNow,
  raceTimeout,
  TIMED_OUT,
} from '../utils'
import type { AccessoryHost } from './host'
import { requireService, type ServiceConstructor } from './services'

export type { ServiceConstructor } from './services'

/**
 * One accessory's state, as its log lines show it.
 *
 * Rendered as `{name}: {value} ({detail…}, {cause})`, for example
 * `Zone One Volume: 0 (muted, level 42, initial)`.
 */
export interface LoggedState {
  /** The state itself, such as `35` or `ON`. */
  value: string
  /** Context shown before the cause, such as `muted` or `level 30`. */
  detail: readonly string[]
  /**
   * What a change is judged on, when that is not the value.
   *
   * A battery's level falls a point at a time while it plays, and a line per
   * point would bury everything else, so a battery is judged on its charging
   * and low state instead.
   */
  changeKey?: string
}

/**
 * How a zone's grouping reads in a state line, or undefined when it stands alone.
 *
 * Shown because a member's volume moves when its group's leader does, which
 * would otherwise read as a change with no cause.
 */
export function describeSyncRole(observation: PlayerObservation): string | undefined {
  switch (observation.syncRole) {
    case 'primary':
      return 'group leader'
    case 'secondary':
      return 'group member'
    case 'standalone':
      return undefined
  }
}

/**
 * Set a level after an unmute, publishing the unmute only if the level fails.
 *
 * Unmuting restores the level the player remembered. Publishing that would show
 * it in HomeKit for a moment before the level that was asked for. If the level
 * write fails, the unmute still happened, so HomeKit has to hear about it.
 */
export async function setVolumeAfterUnmute(
  host: AccessoryHost,
  deviceId: string,
  unmuted: VolumeResult | undefined,
  setVolume: () => Promise<VolumeResult>,
): Promise<VolumeResult> {
  try {
    return await setVolume()
  } catch (error) {
    if (unmuted !== undefined) {
      host.adoptWriteResult(deviceId, unmuted)
    }
    throw error
  }
}

/** Everything an accessory needs to attach itself to a restored accessory. */
export interface AccessoryInit {
  host: AccessoryHost
  accessory: PlatformAccessory
  context: AccessoryContext
}

/** Base class for every accessory this plugin exposes. */
export abstract class BaseAccessory implements RefreshableAccessory {
  protected readonly host: AccessoryHost

  protected readonly accessory: PlatformAccessory

  protected readonly context: AccessoryContext

  /** True once a real observation has been applied. */
  private observed = false

  /** True while the player is not answering. */
  private offline = false

  /** Throttles repeated warnings about the same persistent failure. */
  /** On the monotonic clock. Minus infinity means never warned. */
  private lastWarningAt = Number.NEGATIVE_INFINITY

  /** Ensures a one-time explanation is logged only once. */
  private readonly warnedOnce = new Set<string>()

  /** True once this accessory's first reading has been logged. */
  private announced = false

  /** What the last applied state was judged on. @see LoggedState.changeKey */
  private lastStateKey: string | undefined

  /**
   * Write failures already logged.
   *
   * Two HomeKit writes can share one piece of work: a slider leaving zero sends
   * `Active` and a level, and both wait on the same coalesced write. They see the
   * same rejection, and it is one failure, so it gets one warning.
   */
  private readonly reportedFailures = new WeakSet<object>()

  constructor(init: AccessoryInit) {
    this.host = init.host
    this.accessory = init.accessory
    this.context = init.context
    this.configureAccessoryInformation()
  }

  get deviceId(): string {
    return this.context.deviceId
  }

  get displayName(): string {
    return this.accessory.displayName
  }

  /** Apply a fresh observation, and remember that state is now known. */
  applyObservation(observation: PlayerObservation, reason: RefreshReason): void {
    if (this.offline) {
      // Every outage warns on its way in, so it gets a matching line on its way
      // out: without one, a log shows a player failing and never recovering, and
      // an outage that healed reads exactly like one still in progress.
      this.host.log.info(
        `${forLog(this.displayName)} [${forLog(this.deviceId)}] is responding again`,
      )
    }
    this.offline = false
    this.observed = true
    this.lastWarningAt = Number.NEGATIVE_INFINITY
    this.refreshAccessoryInformation(observation)
    this.updateFromObservation(observation, reason)
    this.logState(observation, reason)
  }

  /**
   * One info line for this accessory's first reading, and one per change made
   * outside HomeKit after that.
   *
   * A write's own result is not logged here: the write already logged itself,
   * and a second line for the same change would read as two changes. Its state
   * is still recorded, so the reading that confirms it is not taken for a change.
   */
  private logState(observation: PlayerObservation, reason: RefreshReason): void {
    const state = this.describeState(observation)
    if (state === undefined) {
      return
    }
    const key = state.changeKey ?? state.value
    const changed = key !== this.lastStateKey
    this.lastStateKey = key
    if (reason === 'post-set') {
      return
    }
    let cause: string
    if (!this.announced) {
      cause = 'initial'
    } else if (changed) {
      cause = 'external'
    } else {
      return
    }
    this.announced = true
    const detail = [...state.detail, cause].join(', ')
    this.host.log.info(`${forLog(this.displayName)}: ${state.value} (${detail})`)
  }

  /**
   * The state this accessory logs for an observation, or undefined for none.
   *
   * Undefined by default, for accessories that hold no state of their own, such
   * as a reboot switch.
   */
  protected describeState(_observation: PlayerObservation): LoggedState | undefined {
    return undefined
  }

  /**
   * Report that the player could not be reached.
   *
   * Characteristic values are left untouched rather than zeroed: HomeKit is told
   * the accessory is unreachable, and inventing a value on the way out would
   * defeat that.
   */
  noteUnreachable(error: unknown): void {
    const wasOnline = !this.offline
    this.offline = true
    const now = monotonicNow()
    if (wasOnline || now - this.lastWarningAt > POLL_FAILURE_REWARN_MS) {
      this.lastWarningAt = now
      // The player id is included because two accessories may legitimately share a
      // display name, and this is the line a user pastes into a bug report.
      this.host.log.warn(
        `${forLog(this.displayName)} [${forLog(this.deviceId)}] is not responding: `
        + describeError(error),
      )
    } else {
      this.host.log.debug(
        `${forLog(this.displayName)} [${forLog(this.deviceId)}] still not responding: `
        + describeError(error),
      )
    }
    this.markUnavailable()
  }

  /** Apply an observation to this accessory's characteristics. */
  protected abstract updateFromObservation(
    observation: PlayerObservation,
    reason: RefreshReason,
  ): void

  /** Push an unreachable state to HomeKit. */
  protected abstract markUnavailable(): void

  /** True once this accessory has seen a real reading. */
  protected hasObservedState(): boolean {
    return this.observed && !this.offline
  }

  /**
   * The error to return from a read when the true value is unknown.
   *
   * `SERVICE_COMMUNICATION_FAILURE` is what makes the Home app render No
   * Response, which is the honest answer before the first successful poll.
   */
  protected communicationFailure(): Error {
    return new this.host.hap.HapStatusError(HAP_SERVICE_COMMUNICATION_FAILURE)
  }

  /** Throw if this accessory has no observed state to report. */
  protected requireObservedState(): void {
    if (!this.hasObservedState()) {
      throw this.communicationFailure()
    }
  }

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
  protected writeScope(): WriteScope {
    const leads = this.host.observationFor(this.deviceId)?.syncRole === 'primary'
    return { tellSlaves: leads }
  }

  /** One info line after a HomeKit write reached the player. */
  protected logAction(action: string, scope: WriteScope): void {
    const suffix = scope.tellSlaves ? ' (group)' : ''
    this.host.log.info(`${forLog(this.displayName)}: ${action}${suffix}`)
  }

  /** Log an explanation the first time a condition is met, then stay quiet. */
  protected warnOnce(key: string, message: string): void {
    if (this.warnedOnce.has(key)) {
      this.host.log.debug(message)
      return
    }
    this.warnedOnce.add(key)
    this.host.log.warn(message)
  }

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
  protected async completeWithinBudget(
    label: string,
    work: () => Promise<void>,
    options: { changesState?: boolean } = {},
  ): Promise<void> {
    let abandoned = false
    const run = options.changesState === false
      ? work()
      : this.host.trackWrite(this.deviceId, work)
    const tracked = run.catch((error: unknown) => {
      // Unconditional: once the budget has run out, HAP has stopped listening
      // and this line is the only record that the write failed.
      this.reportWriteFailure(label, error)
      if (!abandoned) {
        throw this.communicationFailure()
      }
    })

    const outcome = await raceTimeout(tracked, HOMEKIT_WRITE_BUDGET_MS)
    if (outcome === TIMED_OUT) {
      abandoned = true
      this.host.log.debug(
        `${forLog(this.displayName)} ${label} exceeded ${HOMEKIT_WRITE_BUDGET_MS}ms; `
        + 'completing in the background',
      )
      // Prevents an unhandled rejection once nothing is awaiting this any more.
      tracked.catch(() => undefined)
    }
  }

  /** Warn about a failed write, once per failure however many writes shared it. */
  private reportWriteFailure(label: string, error: unknown): void {
    const message = `${forLog(this.displayName)} ${label} failed: ${describeError(error)}`
    if (typeof error === 'object' && error !== null) {
      if (this.reportedFailures.has(error)) {
        this.host.log.debug(message)
        return
      }
      this.reportedFailures.add(error)
    }
    this.host.log.warn(message)
  }

  /**
   * The service this accessory's state lives on, created if necessary.
   *
   * Reusing a restored service rather than replacing it is what preserves the
   * user's HomeKit room assignment, name and automations across a restart.
   */
  protected requireService(type: ServiceConstructor): Service {
    return requireService(this.accessory, type, this.displayName)
  }

  /**
   * Remove a service this accessory no longer represents.
   *
   * Needed when a setting changes which service carries the state, since the
   * accessory itself is adopted rather than recreated and would otherwise keep
   * both — one of them unbound to any handler.
   */
  protected dropService(type: ServiceConstructor): void {
    const stale = this.accessory.services.find((service) => service.UUID === type.UUID)
    if (stale === undefined) {
      return
    }
    this.host.log.info(
      `${forLog(this.displayName)} changed control style; removing the previous control`,
    )
    this.accessory.removeService(stale)
  }

  /**
   * Publish identity to HomeKit.
   *
   * SerialNumber is the opaque generated value rather than the player's MAC: the
   * Home app displays it, so it ends up in screenshots and bug reports, and on a
   * multi-zone chassis a MAC is shared between zones anyway.
   */
  private configureAccessoryInformation(): void {
    const { Characteristic, Service: HapService } = this.host.hap
    const information = this.accessory.getService(HapService.AccessoryInformation)
      ?? this.accessory.addService(HapService.AccessoryInformation)

    information
      .setCharacteristic(Characteristic.Manufacturer, this.context.brand)
      .setCharacteristic(Characteristic.Model, this.context.model)
      .setCharacteristic(Characteristic.SerialNumber, this.context.serialNumber)
      .setCharacteristic(Characteristic.FirmwareRevision, this.host.pluginVersion)
      .setCharacteristic(Characteristic.Name, this.displayName)
  }

  /** Update identity from a live reading, when the player knows better. */
  private refreshAccessoryInformation(observation: PlayerObservation): void {
    const { Characteristic, Service: HapService } = this.host.hap
    const information = this.accessory.getService(HapService.AccessoryInformation)
    if (information === undefined) {
      return
    }
    // Sanitised on the way in, exactly like the same fields from configuration:
    // these come off the wire from an unauthenticated endpoint, they can be as
    // long as the whole response body, and they land in HomeKit characteristics
    // and in the on-disk accessory cache.
    const brand = observation.brand === undefined ? undefined : forDisplay(observation.brand)
    const rawModel = observation.modelName ?? observation.model
    const model = rawModel === undefined ? undefined : forDisplay(rawModel)
    if (brand !== undefined && brand !== this.context.brand) {
      this.context.brand = brand
      information.updateCharacteristic(Characteristic.Manufacturer, brand)
    }
    if (model !== undefined && model !== this.context.model) {
      this.context.model = model
      information.updateCharacteristic(Characteristic.Model, model)
    }
  }
}
