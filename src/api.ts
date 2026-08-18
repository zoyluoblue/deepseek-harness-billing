/**
 * The single HTTP call this package makes: `GET {baseURL}/user/balance`.
 *
 * Isolated from the Cordis service so the wire behaviour — redirect refusal,
 * status classification, non-JSON error bodies — is testable without a
 * context, a credential provider, or a settings document.
 *
 * Named `api`, not `client`: `lib/client.js` is reserved by the harness for a
 * package's BROWSER bundle (it is what `exports["./client"]` must resolve to),
 * and emitting a host module there silently overwrites it.
 *
 * @module @zoytown/dsh-billing/api
 */

import { BillingError, parseBalance } from './types.js'
import type { BalanceSnapshot } from './types.js'

/**
 * The official DeepSeek platform base.
 *
 * Deliberately **not** derived from `$DEEPSEEK_BASE_URL`. That variable steers
 * the chat-completions adapter and users legitimately point it at gateways and
 * self-hosted endpoints, where `/user/balance` does not exist — reusing it
 * would turn a working proxy setup into a permanent 404 in the sidebar.
 */
export const DEFAULT_BILLING_BASE_URL = 'https://api.deepseek.com'

/** Path appended to the base. */
const BALANCE_PATH = '/user/balance'

/** Default ceiling on one balance request. */
export const DEFAULT_TIMEOUT_MS = 10_000

/** Sent so platform-side logs can attribute this traffic. */
const USER_AGENT = 'deepseek-harness-billing'

/** Everything one balance read needs. */
export interface FetchBalanceOptions {
  /** Resolved secret. Never logged, never echoed into an error message. */
  readonly apiKey: string
  /** Endpoint base; `/user/balance` is appended. */
  readonly baseURL: string
  /** Abort ceiling in milliseconds. */
  readonly timeoutMs?: number
  /** Caller cancellation, combined with the timeout. */
  readonly signal?: AbortSignal
  /** Injected for tests; defaults to the global. */
  readonly fetchImpl?: typeof fetch
}

/** True for the several shapes an abort surfaces as across runtimes. */
function isAbortError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')
}

/**
 * Build the request URL from a configured base.
 *
 * @param baseURL - configured endpoint base, with or without a trailing slash.
 * @returns the absolute balance URL.
 * @throws BillingError with `NETWORK_ERROR` when the base is unparseable, so a
 *   typo in settings surfaces as a balance failure rather than an exception
 *   escaping into the render path.
 */
export function balanceUrl(baseURL: string): string {
  const trimmed = baseURL.replace(/\/+$/, '')
  if (!URL.canParse(trimmed)) {
    throw new BillingError(`余额端点地址无法解析：${baseURL}`, 'NETWORK_ERROR')
  }
  return `${trimmed}${BALANCE_PATH}`
}

/**
 * Extract a human-readable reason from a failed response.
 *
 * The endpoint is not consistent here: an authenticated-but-invalid key
 * returns a JSON `error.message`, while a request with no `Authorization`
 * header at all returns **plain text**. Parsing unconditionally as JSON throws
 * on the second case and would mask a 401 as a malformed-response bug, so both
 * are handled and neither is allowed to fail.
 *
 * @param response - the non-2xx response, its body still unread.
 * @returns a trimmed reason, or `undefined` when the body yields nothing useful.
 */
async function readFailureReason(response: Response): Promise<string | undefined> {
  let raw: string
  try {
    raw = await response.text()
  } catch {
    return undefined
  }
  const text = raw.trim()
  if (text.length === 0) return undefined
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed === 'object' && parsed !== null) {
      const error = (parsed as { error?: unknown, message?: unknown }).error
      if (typeof error === 'string' && error.length > 0) return error
      if (typeof error === 'object' && error !== null) {
        const message = (error as { message?: unknown }).message
        if (typeof message === 'string' && message.length > 0) return message
      }
      const top = (parsed as { message?: unknown }).message
      if (typeof top === 'string' && top.length > 0) return top
    }
  } catch {
    // Not JSON — the plain-text case. Fall through and use the raw text.
  }
  // Bound it: this string reaches a sidebar tooltip and a command line.
  return text.length > 200 ? `${text.slice(0, 200)}…` : text
}

/**
 * Map an HTTP status onto the error taxonomy, with a message that says what to
 * do next rather than restating the status.
 *
 * @param status - the response status.
 * @param reason - server-supplied detail, when there was any.
 * @returns the classified error.
 */
function classify(status: number, reason: string | undefined): BillingError {
  const detail = reason === undefined ? '' : `：${reason}`
  if (status === 401 || status === 403) {
    return new BillingError(
      `密钥无效或无权访问余额接口（HTTP ${status}）${detail}`,
      'UNAUTHORIZED',
      { status },
    )
  }
  if (status === 404) {
    return new BillingError(
      `余额接口不存在（HTTP 404）。/user/balance 仅存在于 DeepSeek 官方平台，`
      + `请确认 baseURL 未指向网关或自建端点${detail}`,
      'ENDPOINT_UNAVAILABLE',
      { status },
    )
  }
  if (status === 429) {
    return new BillingError(`余额查询被限流（HTTP 429）${detail}`, 'RATE_LIMITED', { status })
  }
  return new BillingError(`余额查询失败（HTTP ${status}）${detail}`, 'HTTP_ERROR', { status })
}

/**
 * Read the account balance once. Performs no caching and no retry — both
 * belong to the calling service, which owns the policy.
 *
 * @param options - credential, endpoint, and cancellation for this one read.
 * @returns the validated snapshot.
 * @throws BillingError for every failure mode; nothing else escapes.
 */
export async function fetchBalance(options: FetchBalanceOptions): Promise<BalanceSnapshot> {
  const {
    apiKey,
    baseURL,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    signal,
    fetchImpl = fetch,
  } = options

  if (apiKey.length === 0) {
    throw new BillingError('未配置 DeepSeek 密钥。', 'CREDENTIAL_MISSING')
  }

  const url = balanceUrl(baseURL)
  const timeout = AbortSignal.timeout(timeoutMs)
  const combined = signal === undefined ? timeout : AbortSignal.any([signal, timeout])

  let response: Response
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      // A redirect would carry the Authorization header to whatever host the
      // Location names. Refuse before the target is contacted.
      redirect: 'error',
      headers: {
        'authorization': `Bearer ${apiKey}`,
        'accept': 'application/json',
        'user-agent': USER_AGENT,
      },
      signal: combined,
    })
  } catch (error: unknown) {
    // Caller cancellation and the internal timeout both land here and must not
    // be conflated: only the former is the user's doing.
    if (signal?.aborted === true) {
      throw new BillingError('余额查询已取消。', 'ABORTED', { cause: error })
    }
    if (isAbortError(error)) {
      throw new BillingError(`余额查询超时（${timeoutMs}ms）。`, 'NETWORK_ERROR', { cause: error })
    }
    throw new BillingError(`余额查询请求失败：${String(error)}`, 'NETWORK_ERROR', { cause: error })
  }

  if (!response.ok) throw classify(response.status, await readFailureReason(response))

  let body: unknown
  try {
    body = await response.json()
  } catch (error: unknown) {
    if (signal?.aborted === true) {
      throw new BillingError('余额查询已取消。', 'ABORTED', { cause: error })
    }
    throw new BillingError('余额响应不是合法 JSON。', 'MALFORMED_RESPONSE', { cause: error })
  }

  return parseBalance(body, Date.now())
}
