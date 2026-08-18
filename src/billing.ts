/**
 * `ctx.billing` — the capability seam every consumer reads the balance
 * through. Owns credential resolution, the TTL cache, and single-flight
 * de-duplication; the HTTP call itself lives in `./api.js`.
 *
 * @module @zoytown/dsh-billing/billing
 */

import { Context, Service } from '@deepseek-ai/cordis'
import type { CredentialRef } from '@deepseek-ai/dsh-credentials'
import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment'
import { fetchBalance } from './api.js'
import { BillingError, isLow } from './types.js'
import type { BalanceSnapshot } from './types.js'

declare module '@deepseek-ai/cordis' {
  interface Context {
    billing: BillingService
  }
}

/** Fully-defaulted options for one balance read, projected per operation. */
export interface BillingOptions {
  /** Literal key from configuration; a non-empty value outranks the reference. */
  readonly apiKey?: string
  /** Credential reference resolved per read. */
  readonly apiKeyEnv: CredentialRef
  /** Endpoint base; `/user/balance` is appended. */
  readonly baseURL: string
  /** How long a successful snapshot stays fresh. */
  readonly cacheTtlMs: number
  /** Per-request abort ceiling. */
  readonly timeoutMs: number
  /** Warning floor; non-positive disables the floor check. */
  readonly lowBalanceThreshold: number
}

/** Non-blocking view of what the service currently knows. */
export interface BillingPeek {
  /** Last successful snapshot, however stale. */
  readonly snapshot?: BalanceSnapshot
  /** Failure of the most recent attempt, when it failed. */
  readonly error?: BillingError
  /** Whether a read is in flight right now. */
  readonly loading: boolean
  /** Whether {@link snapshot} is still within the TTL. */
  readonly fresh: boolean
}

/** Options for one {@link BillingService.getBalance} call. */
export interface GetBalanceOptions {
  /** Ignore a fresh cache entry; an in-flight read is still joined. */
  readonly force?: boolean
  /** Caller cancellation. Never cancels the shared read other callers joined. */
  readonly signal?: AbortSignal
}

/**
 * Reject when `signal` aborts, otherwise settle exactly as `promise` does.
 *
 * This is what keeps single-flight honest: the shared read carries no caller's
 * signal, so one consumer navigating away cannot cancel the read a second
 * consumer is still waiting on. Each caller races its own signal instead.
 *
 * @param promise - the shared read.
 * @param signal - this caller's cancellation.
 * @returns a promise settling on whichever comes first.
 */
function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new BillingError('余额查询已取消。', 'ABORTED'))
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      reject(new BillingError('余额查询已取消。', 'ABORTED'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(resolve, reject).finally(() => {
      signal.removeEventListener('abort', onAbort)
    })
  })
}

/**
 * Balance reads for every consumer in the composition.
 *
 * Caching policy in one place, because three surfaces (sidebar capsule,
 * settings page, `/balance`) can ask at the same moment and the endpoint is an
 * account endpoint with no documented rate limit:
 *
 * - a successful snapshot is served for `cacheTtlMs`;
 * - concurrent asks share one in-flight request;
 * - a **failure is never cached** — the next ask retries, and the last good
 *   snapshot is retained so a UI can show it beside the error;
 * - a committed credential change invalidates immediately.
 *
 * There is no background polling. Freshness is driven by consumers asking.
 */
export class BillingService extends Service {
  private cached: BalanceSnapshot | undefined
  private lastError: BillingError | undefined
  private inflight: Promise<BalanceSnapshot> | undefined

  /**
   * @param ctx - owning plugin context.
   * @param options - thunk returning the currently authoritative options, so a
   *   settings write reaches the next read without re-registering the service.
   */
  constructor(ctx: Context, private readonly options: () => BillingOptions) {
    super(ctx, 'billing')

    ctx.on('credentials/updated', (ref: CredentialRef) => {
      // Only our reference matters; another provider's rotation is not ours.
      if (ref === this.options().apiKeyEnv) this.invalidate()
    })
  }

  /** Drop the cached snapshot so the next ask hits the network. */
  invalidate(): void {
    this.cached = undefined
    this.lastError = undefined
  }

  /** Whether a snapshot is within its TTL right now. */
  private isFresh(snapshot: BalanceSnapshot | undefined): snapshot is BalanceSnapshot {
    if (snapshot === undefined) return false
    return Date.now() - snapshot.fetchedAt < this.options().cacheTtlMs
  }

  /**
   * What the service knows without touching the network — the read a UI does
   * on every render.
   *
   * @returns the last snapshot, last error, and liveness flags.
   */
  peek(): BillingPeek {
    return {
      ...this.cached === undefined ? {} : { snapshot: this.cached },
      ...this.lastError === undefined ? {} : { error: this.lastError },
      loading: this.inflight !== undefined,
      fresh: this.isFresh(this.cached),
    }
  }

  /** The configured warning floor, for consumers rendering the low state. */
  threshold(): number {
    return this.options().lowBalanceThreshold
  }

  /**
   * Whether a snapshot reads as low under the current threshold.
   *
   * @param snapshot - the snapshot to judge.
   * @returns true when the UI should present a warning.
   */
  isLow(snapshot: BalanceSnapshot): boolean {
    return isLow(snapshot, this.threshold())
  }

  /**
   * Whether a credential is currently available, without spending a request.
   *
   * Lets a surface render the unconfigured state honestly instead of showing a
   * failed request to someone who simply has not set a key yet.
   *
   * @returns true when a key would be found.
   */
  async configured(): Promise<boolean> {
    const options = this.options()
    if (options.apiKey !== undefined && options.apiKey.length > 0) return true
    const credentials = this.ctx.get('credentials')
    if (credentials !== undefined) return (await credentials.describe(options.apiKeyEnv)).configured
    const ambient = launchEnvironmentOf(this.ctx).get(options.apiKeyEnv)
    return ambient !== undefined && ambient.value.length > 0
  }

  /**
   * Read the balance, honouring cache and single-flight.
   *
   * @param options - freshness and cancellation for this call.
   * @returns the snapshot.
   * @throws BillingError on every failure path.
   */
  async getBalance(options: GetBalanceOptions = {}): Promise<BalanceSnapshot> {
    if (options.force !== true && this.isFresh(this.cached)) return this.cached

    this.inflight ??= this.load().finally(() => {
      this.inflight = undefined
    })
    const shared = this.inflight
    return options.signal === undefined ? shared : raceAbort(shared, options.signal)
  }

  /**
   * Resolve the credential for one read.
   *
   * Precedence mirrors the shipped DeepSeek search provider: a non-empty
   * literal in configuration wins; otherwise a mounted credentials seam is
   * authoritative; only a composition without that seam falls back to the
   * launching environment.
   *
   * @returns the secret.
   * @throws BillingError with `CREDENTIAL_MISSING` when nothing supplies one.
   */
  private async resolveKey(options: BillingOptions): Promise<string> {
    if (options.apiKey !== undefined && options.apiKey.length > 0) return options.apiKey

    const credentials = this.ctx.get('credentials')
    if (credentials !== undefined) {
      const hit = await credentials.resolve(options.apiKeyEnv)
      if (hit !== undefined && hit.value.length > 0) return hit.value
    } else {
      const ambient = launchEnvironmentOf(this.ctx).get(options.apiKeyEnv)
      if (ambient !== undefined && ambient.value.length > 0) return ambient.value
    }

    throw new BillingError(
      `未配置 ${options.apiKeyEnv}。余额查询复用模型调用的同一个密钥，请在「模型」设置页填写。`,
      'CREDENTIAL_MISSING',
    )
  }

  /** One uncached read, snapshotting options once so a mid-flight settings write cannot split it. */
  private async load(): Promise<BalanceSnapshot> {
    const options = this.options()
    try {
      const apiKey = await this.resolveKey(options)
      const snapshot = await fetchBalance({
        apiKey,
        baseURL: options.baseURL,
        timeoutMs: options.timeoutMs,
      })
      this.cached = snapshot
      this.lastError = undefined
      return snapshot
    } catch (error: unknown) {
      // Retain `cached`: the error surfaces beside the last known good value,
      // which is the whole reason a failed read must not clear it.
      this.lastError = error instanceof BillingError
        ? error
        : new BillingError(`余额查询失败：${String(error)}`, 'NETWORK_ERROR', { cause: error })
      throw this.lastError
    }
  }
}
