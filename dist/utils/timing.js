"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.TIMED_OUT = void 0;
exports.sleep = sleep;
exports.monotonicNow = monotonicNow;
exports.sleepUnlessAborted = sleepUnlessAborted;
exports.interruptibleSleep = interruptibleSleep;
exports.raceTimeout = raceTimeout;
/**
 * Wait, keeping the process alive for the duration.
 *
 * For use inside an operation a caller is awaiting.
 */
function sleep(ms) {
    return new Promise((resolve) => {
        setTimeout(resolve, Math.max(0, ms));
    });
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
function monotonicNow() {
    return performance.now();
}
/**
 * Wait, keeping the process alive, but return early if the signal aborts.
 *
 * The timer is cleared on abort, so a cancelled request leaves nothing behind
 * to hold a shutdown open. The caller checks `signal.aborted` afterwards.
 */
async function sleepUnlessAborted(ms, signal) {
    if (signal === undefined) {
        await sleep(ms);
        return;
    }
    if (signal.aborted) {
        return;
    }
    const pending = interruptibleSleep(ms);
    const onAbort = () => {
        pending.interrupt();
    };
    signal.addEventListener('abort', onAbort, { once: true });
    try {
        await pending.promise;
    }
    finally {
        signal.removeEventListener('abort', onAbort);
    }
}
/**
 * Wait, but allow the wait to be cut short.
 *
 * The timer is cleared on interruption, so nothing is left holding the event
 * loop open once the delay is no longer wanted.
 */
function interruptibleSleep(ms) {
    let cancel = () => { };
    const promise = new Promise((resolve) => {
        const timer = setTimeout(resolve, Math.max(0, ms));
        cancel = () => {
            clearTimeout(timer);
            resolve();
        };
    });
    return { promise, interrupt: () => cancel() };
}
/** Returned by {@link raceTimeout} when the deadline came first. */
exports.TIMED_OUT = Symbol('timed out');
/**
 * Race work against a deadline, without leaving the timer behind.
 *
 * The work is not cancelled when the deadline wins — that is the caller's
 * decision — but the timer is always cleared, so a fast result does not leave a
 * pending timer holding the process open.
 */
async function raceTimeout(work, ms) {
    const deadline = interruptibleSleep(ms);
    const expired = deadline.promise.then(() => exports.TIMED_OUT);
    try {
        return await Promise.race([work, expired]);
    }
    finally {
        deadline.interrupt();
    }
}
