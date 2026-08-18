/**
 * Wire shapes, domain snapshot, and the error taxonomy for the DeepSeek
 * balance endpoint. Kept free of Cordis imports so tests and a future client
 * face can read the same contract.
 *
 * @module @zoytown/dsh-billing/types
 */

/** One currency's balance, exactly as the platform reports it. */
export interface CurrencyBalance {
  /** ISO-ish currency code the platform returned, e.g. `CNY` or `USD`. */
  readonly currency: string
  /** Total available balance — granted plus topped-up. */
  readonly total: string
  /** Not-yet-expired granted balance. */
  readonly granted: string
  /** Topped-up balance. */
  readonly toppedUp: string
}

/**
 * One successful read of the balance endpoint.
 *
 * Amounts stay **strings** all the way to presentation. The platform sends
 * decimal strings; parsing them into IEEE-754 doubles would round money for no
 * gain, since nothing here does arithmetic on them. {@link totalOf} parses a
 * single value on demand for threshold comparison, and that is the only place
 * a number is derived.
 */
export interface BalanceSnapshot {
  /** Platform's own verdict on whether the balance can still fund API calls. */
  readonly available: boolean
  /**
   * Every currency the account holds. This is an array on the wire and stays
   * one here: an account may carry CNY and USD at once, and collapsing it to a
   * single entry silently hides money.
   */
  readonly currencies: readonly CurrencyBalance[]
  /** Epoch milliseconds at which this snapshot was received. */
  readonly fetchedAt: number
}

/** What went wrong, at the granularity a user-facing message needs. */
export type BillingErrorCode =
  /** No value behind the credential reference — nothing was sent. */
  | 'CREDENTIAL_MISSING'
  /** The key was rejected (HTTP 401/403). */
  | 'UNAUTHORIZED'
  /** The platform is throttling this account (HTTP 429). */
  | 'RATE_LIMITED'
  /**
   * The endpoint does not exist (HTTP 404). Almost always means `baseURL`
   * points at a gateway or self-hosted endpoint: `/user/balance` lives only on
   * the official DeepSeek platform.
   */
  | 'ENDPOINT_UNAVAILABLE'
  /** Any other non-2xx response. */
  | 'HTTP_ERROR'
  /** HTTP 200 whose body is not a balance document. */
  | 'MALFORMED_RESPONSE'
  /** Transport failure, DNS, TLS, timeout, or a refused redirect. */
  | 'NETWORK_ERROR'
  /** The caller cancelled before the read settled. */
  | 'ABORTED'

/** A balance read that failed, carrying a code a UI can branch on. */
export class BillingError extends Error {
  /** Stable machine-readable cause. */
  readonly code: BillingErrorCode
  /** HTTP status, when the failure had one. */
  readonly status?: number

  constructor(
    message: string,
    code: BillingErrorCode,
    options: { status?: number, cause?: unknown } = {},
  ) {
    super(message, options.cause === undefined ? {} : { cause: options.cause })
    this.name = 'BillingError'
    this.code = code
    if (options.status !== undefined) this.status = options.status
  }
}

/**
 * Parse one currency's total for comparison only.
 *
 * @param balance - the currency entry to read.
 * @returns the numeric total, or `undefined` when the platform sent something
 *   unparseable — a caller must then skip the comparison rather than treat the
 *   amount as zero.
 */
export function totalOf(balance: CurrencyBalance): number | undefined {
  const parsed = Number(balance.total)
  return Number.isFinite(parsed) ? parsed : undefined
}

/**
 * Whether a snapshot should read as a warning.
 *
 * Two independent triggers: the platform's own `is_available: false` (always
 * authoritative), and any currency falling below the configured floor. An
 * unparseable amount never triggers the floor — see {@link totalOf}.
 *
 * @param snapshot - the snapshot under test.
 * @param threshold - the warning floor; a non-positive value disables the
 *   floor check while leaving the platform verdict intact.
 * @returns true when the UI should present this as low balance.
 */
export function isLow(snapshot: BalanceSnapshot, threshold: number): boolean {
  if (!snapshot.available) return true
  if (!(threshold > 0)) return false
  return snapshot.currencies.some((entry) => {
    const total = totalOf(entry)
    return total !== undefined && total < threshold
  })
}

/** Raw per-currency object as the endpoint sends it. */
interface WireBalanceInfo {
  currency?: unknown
  total_balance?: unknown
  granted_balance?: unknown
  topped_up_balance?: unknown
}

/** Raw document as the endpoint sends it. */
interface WireBalanceResponse {
  is_available?: unknown
  balance_infos?: unknown
}

/** Read a wire field that must be a string, tolerating an absent optional one. */
function optionalString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback
}

/**
 * Validate and narrow a decoded balance document.
 *
 * Deliberately strict about the two fields presentation depends on
 * (`currency`, `total_balance`) and lenient about the split fields, which
 * default to `"0"` — a missing breakdown is worth showing beside a known
 * total, while a missing total is not showable at all.
 *
 * @param body - the decoded JSON body.
 * @param fetchedAt - epoch milliseconds to stamp the snapshot with.
 * @returns the validated snapshot.
 * @throws BillingError with `MALFORMED_RESPONSE` when the shape does not hold.
 */
export function parseBalance(body: unknown, fetchedAt: number): BalanceSnapshot {
  if (typeof body !== 'object' || body === null) {
    throw new BillingError('余额响应不是一个 JSON 对象。', 'MALFORMED_RESPONSE')
  }
  const wire = body as WireBalanceResponse
  if (!Array.isArray(wire.balance_infos)) {
    throw new BillingError('余额响应缺少 balance_infos 数组。', 'MALFORMED_RESPONSE')
  }
  const currencies = wire.balance_infos.map((raw: unknown, index: number): CurrencyBalance => {
    if (typeof raw !== 'object' || raw === null) {
      throw new BillingError(`balance_infos[${index}] 不是一个对象。`, 'MALFORMED_RESPONSE')
    }
    const info = raw as WireBalanceInfo
    if (typeof info.currency !== 'string' || info.currency.length === 0) {
      throw new BillingError(`balance_infos[${index}] 缺少 currency。`, 'MALFORMED_RESPONSE')
    }
    if (typeof info.total_balance !== 'string') {
      throw new BillingError(`balance_infos[${index}] 缺少 total_balance。`, 'MALFORMED_RESPONSE')
    }
    return {
      currency: info.currency,
      total: info.total_balance,
      granted: optionalString(info.granted_balance, '0'),
      toppedUp: optionalString(info.topped_up_balance, '0'),
    }
  })
  return {
    // An absent flag is treated as available: the endpoint answered 200 with a
    // readable document, and inventing a warning from a missing field would
    // make the capsule cry wolf.
    available: typeof wire.is_available === 'boolean' ? wire.is_available : true,
    currencies,
    fetchedAt,
  }
}
