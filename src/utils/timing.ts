/**
 * Copyright (c) 2026 tbaur
 *
 * Licensed under the Apache License, Version 2.0
 * See LICENSE file for full license text
 *
 * @fileoverview Waiting primitives, in one place so the reference semantics are
 * decided once.
 *
 * The distinction matters and is easy to get wrong. A timer inside an operation
 * somebody is awaiting must keep the event loop alive: an unreferenced timer
 * there lets Node decide the process has nothing left to do and exit while a
 * caller is still waiting for an answer. That was a real defect in this plugin —
 * the API's one-second minimum gap between requests for the same resource was
 * implemented with an unreferenced timer, so a script that awaited a read could
 * exit silently mid-request instead of returning a value.
 *
 * The opposite applies to a timer nothing is waiting on, such as a retry backoff
 * inside a loop that can be cancelled. Those are always cleared rather than
 * merely unreferenced, so shutdown is immediate instead of waiting out a delay
 * that has been rendered pointless.
 */

/**
 * Wait, keeping the process alive for the duration.
 *
 * For use inside an operation a caller is awaiting.
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, Math.max(0, ms))
  })
}

/**
 * Milliseconds on a clock that only moves forward.
 *
 * For every interval this plugin measures: request spacing, the reboot quiet
 * window, rediscovery and warning intervals. `Date.now()` follows the wall
 * clock, which NTP can step backwards. A slot recorded before that step would
 * then sit in the future, and every request waiting for it would stall until
 * the clock caught up. Only differences between readings mean anything.
 */
export function monotonicNow(): number {
  return performance.now()
}

/**
 * Wait, keeping the process alive, but return early if the signal aborts.
 *
 * The timer is cleared on abort, so a cancelled request leaves nothing behind
 * to hold a shutdown open. The caller checks `signal.aborted` afterwards.
 */
export async function sleepUnlessAborted(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal === undefined) {
    await sleep(ms)
    return
  }
  if (signal.aborted) {
    return
  }
  const pending = interruptibleSleep(ms)
  const onAbort = (): void => {
    pending.interrupt()
  }
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    await pending.promise
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}

/** A wait that can be abandoned before it elapses. */
export interface InterruptibleSleep {
  /** Resolves when the delay elapses or {@link interrupt} is called. */
  readonly promise: Promise<void>
  /** Resolve now and cancel the underlying timer. */
  interrupt(): void
}

/**
 * Wait, but allow the wait to be cut short.
 *
 * The timer is cleared on interruption, so nothing is left holding the event
 * loop open once the delay is no longer wanted.
 */
export function interruptibleSleep(ms: number): InterruptibleSleep {
  let cancel = (): void => {}
  const promise = new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, Math.max(0, ms))
    cancel = (): void => {
      clearTimeout(timer)
      resolve()
    }
  })
  return { promise, interrupt: () => cancel() }
}

/** Returned by {@link raceTimeout} when the deadline came first. */
export const TIMED_OUT: unique symbol = Symbol('timed out')

/**
 * Race work against a deadline, without leaving the timer behind.
 *
 * The work is not cancelled when the deadline wins — that is the caller's
 * decision — but the timer is always cleared, so a fast result does not leave a
 * pending timer holding the process open.
 */
export async function raceTimeout<T>(
  work: Promise<T>,
  ms: number,
): Promise<T | typeof TIMED_OUT> {
  const deadline = interruptibleSleep(ms)
  const expired: Promise<typeof TIMED_OUT> = deadline.promise.then(() => TIMED_OUT)
  try {
    return await Promise.race<T | typeof TIMED_OUT>([work, expired])
  } finally {
    deadline.interrupt()
  }
}
