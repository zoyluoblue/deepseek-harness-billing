/**
 * `GET /billing/balance` — the browser half's data channel.
 *
 * A plain webserver route rather than a Typert Remote: a Remote needs a
 * generated invocation descriptor from the harness's own codegen, which an
 * out-of-tree package cannot produce. The route carries the same projection
 * the UI renders and nothing else.
 *
 * @module @zoytown/dsh-billing/route
 */

import type { Context } from '@deepseek-ai/cordis'
import type { IncomingMessage, ServerResponse } from 'node:http'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { isTrustedRequest } from './trust.js'
import { BillingError } from './types.js'
import type { BalancePayload } from './wire.js'

export type { BalancePayload, BalanceState } from './wire.js'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'billing-route'

/** Both required: without either there is nothing to serve, or nowhere to serve it. */
export const inject = ['webServer', 'billing']

/** Route path. Deliberately outside `/api`, which the connection plugin owns. */
export const BALANCE_ROUTE = '/billing/balance'

/** Plugin config. */
export interface Config {
  /**
   * Non-loopback authorities allowed to read the balance, as `host` or
   * `host:port`. Empty by default: a deployment bound to `0.0.0.0` serves the
   * balance to loopback only until it names its own authority here.
   */
  trustedHosts?: string[]
}

export const Config: z<Config> = z.object({
  trustedHosts: z.array(String).default([]),
})

/** Send one JSON response with caching disabled. */
function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    // The payload is account data; keep it out of any sniffing path.
    'x-content-type-options': 'nosniff',
  })
  response.end(text)
}

/**
 * Build the payload for one request.
 *
 * The unconfigured check runs first and without a network call, so someone who
 * simply has not set a key sees an invitation rather than a failure.
 *
 * @param ctx - context holding `ctx.billing`.
 * @param force - whether to bypass a fresh cache entry.
 * @returns the projection to send.
 */
export async function buildPayload(ctx: Context, force: boolean): Promise<BalancePayload> {
  const billing = ctx.billing
  const threshold = billing.threshold()

  if (!(await billing.configured())) {
    return { state: 'unconfigured', snapshot: null, lastSuccess: null, error: null, threshold }
  }

  try {
    const snapshot = await billing.getBalance({ force })
    return {
      state: billing.isLow(snapshot) ? 'low' : 'ok',
      snapshot,
      lastSuccess: snapshot,
      error: null,
      threshold,
    }
  } catch (error: unknown) {
    const classified = error instanceof BillingError
      ? error
      : new BillingError(String(error), 'NETWORK_ERROR')
    return {
      state: 'error',
      snapshot: null,
      // Retained so the panel can show "last known ¥25.00" beside the failure.
      lastSuccess: billing.peek().snapshot ?? null,
      error: { code: classified.code, message: classified.message },
      threshold,
    }
  }
}

/** Register the balance route. */
export function apply(ctx: Context, config: Config): void {
  const trustedHosts = config.trustedHosts ?? []

  ctx.webServer.register({
    kind: 'exact',
    path: BALANCE_ROUTE,
    handler: async (request: IncomingMessage, response: ServerResponse) => {
      if (request.method !== 'GET') {
        sendJson(response, 405, { error: 'method not allowed' })
        return
      }
      if (!isTrustedRequest(request, trustedHosts)) {
        // Deliberately terse: a rebinding probe learns nothing from a 403.
        sendJson(response, 403, { error: 'forbidden' })
        return
      }

      const force = new URL(request.url ?? '/', 'http://localhost').searchParams.get('force') === '1'
      try {
        sendJson(response, 200, await buildPayload(ctx, force))
      } catch (error: unknown) {
        // buildPayload classifies balance failures into the payload itself, so
        // reaching here is a bug in this package rather than an API problem.
        ctx.logger?.warn?.('billing route failed: %o', error)
        sendJson(response, 500, { error: 'internal error' })
      }
    },
  })
}
