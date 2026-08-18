/**
 * Presentation helpers shared by the capsule and both settings surfaces.
 *
 * @module @zoytown/dsh-billing/client/view
 */

import { formatAmount } from '../format.ts'
import type { BalancePayload } from '../wire.ts'
import type { BalanceSnapshot, CurrencyBalance } from '../types.ts'

/**
 * The one amount a capsule has room for.
 *
 * A multi-currency account cannot be summarized in a sidebar pill, so the
 * capsule shows the **first currency the platform listed** and the settings
 * page shows all of them. It never sums across currencies — adding CNY to USD
 * would be a fabricated number.
 *
 * @param payload - the current payload, if any.
 * @returns the formatted amount, or `undefined` when there is none to show.
 */
export function primaryAmount(payload: BalancePayload | null): string | undefined {
  const snapshot = payload?.snapshot ?? payload?.lastSuccess
  const first = snapshot?.currencies[0]
  return first === undefined ? undefined : formatAmount(first.total, first.currency)
}

/**
 * Whether one currency sits below the warning floor.
 *
 * @param entry - the currency to judge.
 * @param threshold - the configured floor; non-positive disables the check.
 * @returns true when this currency should read as low.
 */
export function isCurrencyLow(entry: CurrencyBalance, threshold: number): boolean {
  if (!(threshold > 0)) return false
  const total = Number(entry.total)
  return Number.isFinite(total) && total < threshold
}

/**
 * Split of one currency into the fraction that was topped up, for the
 * composition bar. Returns `null` when the split cannot be derived, so the bar
 * renders empty instead of guessing.
 *
 * @param entry - the currency to measure.
 * @returns the topped-up fraction in [0, 1], or null.
 */
export function toppedUpFraction(entry: CurrencyBalance): number | null {
  const total = Number(entry.total)
  const toppedUp = Number(entry.toppedUp)
  if (!Number.isFinite(total) || !Number.isFinite(toppedUp) || total <= 0) return null
  return Math.min(1, Math.max(0, toppedUp / total))
}

/** Locale keys for the relative-time phrases, paired with their unit counts. */
export interface AgePhrase {
  /** Dictionary key to render. */
  readonly key: 'updatedJustNow' | 'updatedSeconds' | 'updatedMinutes' | 'updatedHours' | 'updatedDays'
  /** Count substituted into `{n}`; absent for "just now". */
  readonly n?: number
}

/**
 * Choose the relative-time phrase for a snapshot.
 *
 * Returns a key plus a count rather than a finished string so the caller can
 * run it through the locale binding — the copy stays in the dictionaries.
 *
 * @param snapshot - the snapshot to age.
 * @param now - current epoch milliseconds; injectable for tests.
 * @returns the phrase selection.
 */
export function agePhrase(snapshot: BalanceSnapshot, now: number = Date.now()): AgePhrase {
  const seconds = Math.max(0, Math.round((now - snapshot.fetchedAt) / 1000))
  if (seconds < 5) return { key: 'updatedJustNow' }
  if (seconds < 60) return { key: 'updatedSeconds', n: seconds }
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return { key: 'updatedMinutes', n: minutes }
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return { key: 'updatedHours', n: hours }
  return { key: 'updatedDays', n: Math.floor(hours / 24) }
}

/**
 * One-line summary of a snapshot, for the "last successful read" note.
 *
 * @param snapshot - the snapshot to summarize.
 * @returns every currency's total, joined.
 */
export function summarize(snapshot: BalanceSnapshot): string {
  return snapshot.currencies.map(entry => formatAmount(entry.total, entry.currency)).join(' · ')
}
