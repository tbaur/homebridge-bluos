/**
 * Copyright (c) 2026 tbaur
 *
 * Licensed under the Apache License, Version 2.0
 * See LICENSE file for full license text
 *
 * These helpers exist because of a real bug: rate-limit waits built on
 * `unref()`ed timers let Node exit while an awaited operation was still pending,
 * so a request that was supposed to hold for a hundred seconds returned nothing
 * and the process ended. The reference semantics are the behaviour under test.
 */

import {
  interruptibleSleep,
  monotonicNow,
  raceTimeout,
  sleep,
  sleepUnlessAborted,
  TIMED_OUT,
} from '../../src/utils/timing'

describe('sleep', () => {
  it('resolves after the delay', async () => {
    const started = Date.now()

    await sleep(30)

    expect(Date.now() - started).toBeGreaterThanOrEqual(20)
  })

  it('treats a negative delay as immediate', async () => {
    await expect(sleep(-100)).resolves.toBeUndefined()
  })

  it('keeps a reference on the event loop while it waits', () => {
    // The bug this module was written for: an unreferenced timer lets the
    // process exit under an awaited operation.
    const before = process.getActiveResourcesInfo().filter((kind) => kind === 'Timeout').length
    const pending = sleep(50)
    const during = process.getActiveResourcesInfo().filter((kind) => kind === 'Timeout').length

    expect(during).toBeGreaterThan(before)
    return pending
  })
})

describe('interruptibleSleep', () => {
  it('resolves on its own when not interrupted', async () => {
    await expect(interruptibleSleep(10).promise).resolves.toBeUndefined()
  })

  it('resolves early when interrupted', async () => {
    const started = Date.now()
    const pending = interruptibleSleep(5_000)

    pending.interrupt()
    await pending.promise

    expect(Date.now() - started).toBeLessThan(1_000)
  })

  it('clears the timer, so an interrupted wait does not hold the loop open', async () => {
    const pending = interruptibleSleep(60_000)
    const during = process.getActiveResourcesInfo().filter((kind) => kind === 'Timeout').length

    pending.interrupt()
    await pending.promise
    const after = process.getActiveResourcesInfo().filter((kind) => kind === 'Timeout').length

    expect(after).toBeLessThan(during)
  })

  it('tolerates being interrupted twice', async () => {
    const pending = interruptibleSleep(1_000)

    pending.interrupt()
    pending.interrupt()

    await expect(pending.promise).resolves.toBeUndefined()
  })
})

describe('raceTimeout', () => {
  it('returns the work when it finishes first', async () => {
    await expect(raceTimeout(Promise.resolve('done'), 1_000)).resolves.toBe('done')
  })

  it('reports the timeout when the deadline comes first', async () => {
    const slow = sleep(200).then(() => 'late')

    await expect(raceTimeout(slow, 20)).resolves.toBe(TIMED_OUT)

    // Awaited so the abandoned work does not outlive the test worker.
    await expect(slow).resolves.toBe('late')
  })

  it('propagates a rejection from the work', async () => {
    await expect(raceTimeout(Promise.reject(new Error('nope')), 1_000)).rejects.toThrow('nope')
  })

  it('does not leave its deadline timer behind after the work wins', async () => {
    const before = process.getActiveResourcesInfo().filter((kind) => kind === 'Timeout').length

    await raceTimeout(Promise.resolve('done'), 60_000)
    const after = process.getActiveResourcesInfo().filter((kind) => kind === 'Timeout').length

    expect(after).toBeLessThanOrEqual(before)
  })
})

describe('monotonicNow', () => {
  it('does not follow the wall clock backwards', () => {
    // NTP can step Date.now() back. A slot recorded before the step would then
    // sit in the future and stall every request waiting for it.
    const before = monotonicNow()
    const wall = jest.spyOn(Date, 'now').mockReturnValue(0)

    const after = monotonicNow()
    wall.mockRestore()

    expect(after).toBeGreaterThanOrEqual(before)
  })
})

describe('sleepUnlessAborted', () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('waits the full time when nothing aborts it', async () => {
    let done = false
    const pending = sleepUnlessAborted(1_000, new AbortController().signal).then(() => {
      done = true
    })

    await jest.advanceTimersByTimeAsync(999)
    expect(done).toBe(false)
    await jest.advanceTimersByTimeAsync(1)
    await pending
    expect(done).toBe(true)
  })

  it('returns as soon as the signal aborts, leaving no timer behind', async () => {
    const abort = new AbortController()
    const pending = sleepUnlessAborted(60_000, abort.signal)

    abort.abort()
    await pending

    expect(jest.getTimerCount()).toBe(0)
  })

  it('returns at once for a signal that has already aborted', async () => {
    const abort = new AbortController()
    abort.abort()

    await sleepUnlessAborted(60_000, abort.signal)

    expect(jest.getTimerCount()).toBe(0)
  })

  it('is a plain sleep without a signal', async () => {
    let done = false
    const pending = sleepUnlessAborted(500).then(() => {
      done = true
    })

    await jest.advanceTimersByTimeAsync(500)
    await pending
    expect(done).toBe(true)
  })
})
