/**
 * Provide `ctx.billing`: DeepSeek account balance for DeepSeek Harness.
 *
 * Registers no model-facing tool and appends no session event, so mounting it
 * costs the conversation nothing. The `/balance` command is a separate entry
 * (`dsh-billing/command`) so a headless composition can hold the service
 * without a human-command surface.
 *
 * @module @zoytown/dsh-billing
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { installSettingsSection, settingsNamespace } from '@deepseek-ai/dsh-settings'
import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment'
import { BillingService } from './billing.js'
import type { BillingOptions } from './billing.js'
import { DEFAULT_BILLING_BASE_URL, DEFAULT_TIMEOUT_MS } from './api.js'

export { BillingService } from './billing.js'
export type { BillingOptions, BillingPeek, GetBalanceOptions } from './billing.js'
export { DEFAULT_BILLING_BASE_URL, DEFAULT_TIMEOUT_MS, fetchBalance, balanceUrl } from './api.js'
export type { FetchBalanceOptions } from './api.js'
export { BillingError, isLow, parseBalance, totalOf } from './types.js'
export type { BalanceSnapshot, BillingErrorCode, CurrencyBalance } from './types.js'
export { formatAge, formatAmount, formatSplit, formatTotal } from './format.js'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'billing'

/** Credential reference shared with the LLM adapter — this package adds no new secret. */
const DEFAULT_API_KEY_ENV = 'DEEPSEEK_API_KEY'

/**
 * Environment variable naming the billing endpoint.
 *
 * Deliberately distinct from `$DEEPSEEK_BASE_URL`, which belongs to the
 * chat-completions adapter: `/user/balance` exists only on the official
 * platform, so a user who points the adapter at a gateway must not have their
 * balance queries redirected there too.
 */
const BILLING_BASE_URL_ENV = 'DEEPSEEK_BILLING_BASE_URL'

/** Default freshness window for a successful snapshot. */
export const DEFAULT_CACHE_TTL_MS = 60_000

/** Default warning floor, in the account's own currency units. */
export const DEFAULT_LOW_BALANCE_THRESHOLD = 10

/** Plugin config; every field optional, `apply` fills the defaults. */
export interface Config {
  /** Literal DeepSeek API key; prefer {@link apiKeyEnv} so no secret enters configuration files. */
  apiKey?: string
  /** Credential reference resolved per read; defaults to `DEEPSEEK_API_KEY`. */
  apiKeyEnv?: string
  /** Billing endpoint base; `/user/balance` is appended. */
  baseURL?: string
  /** How long a successful snapshot stays fresh, in milliseconds. */
  cacheTtlMs?: number
  /** Per-request abort ceiling, in milliseconds. */
  timeoutMs?: number
  /** Warn below this amount; `0` disables the floor and leaves the platform verdict. */
  lowBalanceThreshold?: number
}

export const Config: z<Config> = z.object({
  // `role('secret')` keeps a literal key out of every `describe()` response, so
  // a configuration surface learns only whether a value exists — never the value.
  apiKey: z.string().role('secret'),
  apiKeyEnv: z.string().role('credential-ref').default(DEFAULT_API_KEY_ENV),
  // Carried by the schema rather than only applied at the use site: a settings
  // UI renders the resolved section, and a default the schema omits reads there
  // as "no value at all".
  baseURL: z.string().default(DEFAULT_BILLING_BASE_URL),
  cacheTtlMs: z.number().step(1).min(0).default(DEFAULT_CACHE_TTL_MS),
  timeoutMs: z.number().step(1).min(1).default(DEFAULT_TIMEOUT_MS),
  lowBalanceThreshold: z.number().min(0).default(DEFAULT_LOW_BALANCE_THRESHOLD),
})

/** Settings namespace carrying the endpoint, thresholds, and key reference. */
export const BILLING_SETTINGS_NAMESPACE = settingsNamespace('billing')

/**
 * Project one resolved section into the options the next read uses.
 *
 * Environment fallbacks live here so the service reads fully-defaulted values
 * and never has to know about the environment plane.
 *
 * @param ctx - plugin context supplying the environment plane.
 * @param config - the currently authoritative section.
 * @returns options for one read.
 */
function resolveOptions(ctx: Context, config: Config): BillingOptions {
  const literalApiKey = config.apiKey !== undefined && config.apiKey.length > 0
    ? config.apiKey
    : undefined
  return {
    ...literalApiKey === undefined ? {} : { apiKey: literalApiKey },
    apiKeyEnv: credentialRef(config.apiKeyEnv ?? DEFAULT_API_KEY_ENV),
    baseURL: config.baseURL
      ?? launchEnvironmentOf(ctx).get(BILLING_BASE_URL_ENV)?.value
      ?? DEFAULT_BILLING_BASE_URL,
    cacheTtlMs: config.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS,
    timeoutMs: config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    lowBalanceThreshold: config.lowBalanceThreshold ?? DEFAULT_LOW_BALANCE_THRESHOLD,
  }
}

/**
 * Mount the balance service.
 *
 * @param ctx - the plugin context.
 * @param config - composition-entry configuration, used as the settings base layer.
 */
export function apply(ctx: Context, config: Config): void {
  let current: () => Config = () => config

  installSettingsSection(ctx, BILLING_SETTINGS_NAMESPACE, Config, config, {
    setSource: (source) => {
      current = source
    },
    // The service projects options per read, so a committed change needs no
    // re-registration; it only has to stop serving a snapshot fetched under the
    // superseded endpoint or key.
    onChange: () => {
      ctx.get('billing')?.invalidate()
    },
  })

  // Instantiated rather than mounted with `ctx.plugin`: the Service base
  // registers itself on `ctx` and unregisters with this fiber, and the options
  // thunk is a live source, not a serializable plugin config.
  new BillingService(ctx, () => resolveOptions(ctx, current()))
}
