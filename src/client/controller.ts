/**
 * Browser-side balance state: one controller shared by the sidebar capsule and
 * both settings surfaces, so opening the settings page does not fire a second
 * request while the capsule is already reading.
 *
 * Exposes a `useSyncExternalStore`-shaped pair (`subscribe` / `getSnapshot`)
 * rather than a framework hook contract, so the components depend only on
 * React itself.
 *
 * @module @zoytown/dsh-billing/client/controller
 */

import type { BalancePayload } from '../wire.ts'

/** Route path the host half serves. */
const BALANCE_ROUTE = '/billing/balance'

/** What the components render. */
export interface BalanceView {
  /**
   * `idle` before the first read, `loading` while one is in flight, otherwise
   * the host's own verdict. `loading` is deliberately distinct from `error`:
   * a request in flight is not a failed one.
   */
  readonly status: 'idle' | 'loading' | 'unconfigured' | 'ok' | 'low' | 'error'
  /** Last payload received, retained across a later failure. */
  readonly payload: BalancePayload | null
  /** Transport-level failure, when the route itself could not be reached. */
  readonly transportError: string | null
  /** Whether a request is in flight (true even while an old payload shows). */
  readonly refreshing: boolean
}

const IDLE: BalanceView = {
  status: 'idle',
  payload: null,
  transportError: null,
  refreshing: false,
}

/**
 * Shared balance state for every browser surface in this plugin.
 *
 * The host already owns TTL caching and single-flight, so this controller
 * deliberately adds neither. What it does add is **one shared subscription**:
 * three mounted surfaces observing one view, and one `ensure()` that only
 * reaches the network on the first ask.
 */
export class BalanceController {
  private view: BalanceView = IDLE
  private readonly listeners = new Set<() => void>()
  private inflight: Promise<void> | null = null
  private started = false
  private disposed = false

  /**
   * @param fetchImpl - injected for tests. The default forwards to the global
   *   rather than capturing it: calling a captured `fetch` through
   *   `this.fetchImpl(...)` invokes it with the controller as its receiver,
   *   which browsers reject synchronously with `TypeError: Illegal
   *   invocation`. Node's fetch tolerates the wrong receiver, so this is
   *   invisible outside a real browser.
   */
  constructor(
    private readonly fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args),
  ) {}

  /** Subscribe to view changes; returns the unsubscriber. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Current view; reference-stable between changes so React can bail out. */
  readonly getSnapshot = (): BalanceView => this.view

  /** Read once on first mount, then never again on its own. */
  readonly ensure = (): void => {
    if (this.started) return
    this.started = true
    void this.load(false)
  }

  /** Explicit user refresh: bypasses the host's TTL. */
  readonly refresh = (): void => {
    void this.load(true)
  }

  /** Stop publishing; in-flight work settles into nothing. */
  readonly dispose = (): void => {
    this.disposed = true
    this.listeners.clear()
  }

  private publish(next: BalanceView): void {
    if (this.disposed) return
    this.view = next
    for (const listener of this.listeners) listener()
  }

  /**
   * Start or join the single in-flight read.
   *
   * The ordering here is load-bearing. An earlier version started the work as
   * an IIFE and assigned `this.inflight` afterwards; a **synchronous** throw
   * from `fetch` then ran the reset in `finally` before that assignment, so
   * `inflight` kept a settled promise forever and every later refresh
   * short-circuited into silence. Delegating to an `async` method removes the
   * hazard by construction: an async function converts even a synchronous
   * throw into a rejected promise, so the reset can only run a microtask after
   * the assignment below.
   */
  private load(force: boolean): Promise<void> {
    // Join an in-flight read rather than stacking requests when the capsule
    // and the settings page mount in the same tick.
    if (this.inflight !== null) return this.inflight

    this.publish({ ...this.view, refreshing: true, status: this.view.payload === null ? 'loading' : this.view.status })

    const task = this.run(force).finally(() => {
      this.inflight = null
    })
    this.inflight = task
    return task
  }

  /** One read. Never rejects: every failure is published into the view. */
  private async run(force: boolean): Promise<void> {
    try {
      const response = await this.fetchImpl(`${BALANCE_ROUTE}${force ? '?force=1' : ''}`, {
        method: 'GET',
        headers: { accept: 'application/json' },
        // Same-origin only: this route is loopback-fenced on the host side,
        // and no credentials should ride it anyway.
        credentials: 'omit',
      })
      if (!response.ok) {
        this.publish({
          status: 'error',
          payload: this.view.payload,
          transportError: `HTTP ${response.status}`,
          refreshing: false,
        })
        return
      }
      const payload = await response.json() as BalancePayload
      this.publish({
        status: payload.state,
        payload,
        transportError: null,
        refreshing: false,
      })
    } catch (error: unknown) {
      // A failed fetch keeps the previous payload visible; the panel shows
      // the error beside the last known amount rather than blanking it.
      this.publish({
        status: 'error',
        payload: this.view.payload,
        transportError: String(error),
        refreshing: false,
      })
    }
  }
}

/** The business face both settings surfaces and the capsule receive. */
export interface BillingInjected {
  /** Subscribe/read pair for `useSyncExternalStore`. */
  readonly subscribe: (listener: () => void) => () => void
  /** Current view. */
  readonly getSnapshot: () => BalanceView
  /** Trigger the first read. */
  readonly ensure: () => void
  /** Bypass the host TTL. */
  readonly refresh: () => void
}
