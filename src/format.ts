/**
 * Presentation helpers shared by the command today and the Web UI next, so
 * both render an amount the same way.
 *
 * @module @zoytown/dsh-billing/format
 */

import type { BalanceSnapshot, CurrencyBalance } from './types.js'

/** Symbols for the currencies the platform actually issues. */
const SYMBOLS: Readonly<Record<string, string>> = {
  CNY: '¥',
  USD: '$',
}

/**
 * Render one amount.
 *
 * The platform already sends fixed-point decimal strings, so the digits pass
 * through untouched — reformatting them would risk changing a value on its way
 * to a screen. An unknown currency keeps its code rather than guessing a
 * symbol.
 *
 * @param amount - the decimal string from the wire.
 * @param currency - the currency code.
 * @returns a display string such as `¥25.00` or `25.00 SGD`.
 */
export function formatAmount(amount: string, currency: string): string {
  const symbol = SYMBOLS[currency.toUpperCase()]
  return symbol === undefined ? `${amount} ${currency}` : `${symbol}${amount}`
}

/**
 * Render one currency's total.
 *
 * @param balance - the currency entry.
 * @returns the formatted total.
 */
export function formatTotal(balance: CurrencyBalance): string {
  return formatAmount(balance.total, balance.currency)
}

/**
 * Render the granted/topped-up split.
 *
 * @param balance - the currency entry.
 * @returns a single line describing the breakdown.
 */
export function formatSplit(balance: CurrencyBalance): string {
  return `充值 ${formatAmount(balance.toppedUp, balance.currency)}`
    + ` · 赠金 ${formatAmount(balance.granted, balance.currency)}`
}

/**
 * Render how long ago a snapshot was taken, at the coarseness a status line
 * needs.
 *
 * @param snapshot - the snapshot to age.
 * @param now - current epoch milliseconds; injectable for tests.
 * @returns a relative-time phrase.
 */
export function formatAge(snapshot: BalanceSnapshot, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - snapshot.fetchedAt) / 1000))
  if (seconds < 5) return '刚刚'
  if (seconds < 60) return `${seconds} 秒前`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  return `${Math.floor(hours / 24)} 天前`
}
