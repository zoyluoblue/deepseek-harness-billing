/**
 * The projection the host route sends and the browser renders.
 *
 * Deliberately free of Node imports so the browser bundle can pull the types
 * in without dragging `node:http` (and the whole route module) into a client
 * artifact.
 *
 * @module @zoytown/dsh-billing/wire
 */

import type { BalanceSnapshot } from './types.js'

/**
 * The states the UI distinguishes.
 *
 * `loading` is absent on purpose: it is a browser-local fact about a request
 * in flight, not something the host can report. Every state here is a claim
 * about the account, and `error` is never collapsed into a zero balance.
 */
export type BalanceState = 'unconfigured' | 'ok' | 'low' | 'error'

/** One balance read, projected for the browser. */
export interface BalancePayload {
  /** Which state to render. */
  state: BalanceState
  /** The current snapshot, when the read succeeded. */
  snapshot: BalanceSnapshot | null
  /** The last successful snapshot, retained across a failure. */
  lastSuccess: BalanceSnapshot | null
  /** Classified failure, when the read failed. */
  error: { code: string, message: string } | null
  /** The configured warning floor, so the browser need not duplicate config. */
  threshold: number
}
