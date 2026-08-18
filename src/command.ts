/**
 * `/balance` — the human-facing surface over `ctx.billing`.
 *
 * A separate entry from the service so a headless or automation composition
 * can hold `ctx.billing` without mounting a command plane. Command results are
 * rendered by the UI adapter and never enter model history, so this costs zero
 * tokens and leaves the request prefix untouched.
 *
 * @module @zoytown/dsh-billing/command
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-commands'
import type { CommandResult } from '@deepseek-ai/dsh-commands'
import type { BillingService } from './billing.js'
import { formatAge, formatSplit, formatTotal } from './format.js'
import { BillingError, totalOf } from './types.js'
import type { BalanceSnapshot } from './types.js'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'billing-command'

/** Both are hard requirements: without either, the command cannot exist. */
export const inject = ['commands', 'billing']

/** Where a user tops up. The platform root, not a guessed deep link. */
const TOP_UP_URL = 'https://platform.deepseek.com'

/** Input tokens that mean "ignore the cache". */
const FORCE_TOKENS: readonly string[] = ['refresh', 'force', '--force', '-f']

/**
 * Render a settled snapshot as the command's success text.
 *
 * **One line, no padding.** The shipped Web adapter renders a command result
 * into a `white-space: nowrap` span, so newlines collapse into spaces and
 * column padding becomes a run of stray blanks in the middle of a sentence.
 * An earlier multi-line, `padEnd`-aligned layout looked right in a terminal
 * and wrong in the product. Low currencies are still marked individually,
 * because with several of them a single leading warning cannot say which one
 * is short.
 *
 * @param snapshot - the snapshot to render.
 * @param billing - service supplying the threshold judgement.
 * @returns the single-line command output.
 */
export function renderSnapshot(snapshot: BalanceSnapshot, billing: BillingService): string {
  const threshold = billing.threshold()

  if (snapshot.currencies.length === 0) {
    return `DeepSeek 账户余额 · 账户未返回任何币种余额 · ${formatAge(snapshot)}`
  }

  let anyLow = false
  const parts = snapshot.currencies.map((entry) => {
    const total = totalOf(entry)
    const low = threshold > 0 && total !== undefined && total < threshold
    if (low) anyLow = true
    return `${low ? '⚠ ' : ''}${formatTotal(entry)} ${entry.currency}（${formatSplit(entry)}）`
  })

  // The head marker carries the platform's own `is_available: false` verdict —
  // the one warning no per-currency marker can express, since that state can
  // occur with an amount that looks healthy. A threshold breach is already
  // marked on the currency itself, so repeating it here would print two ⚠ for
  // one fact.
  const head = snapshot.available ? 'DeepSeek 账户余额' : '⚠ DeepSeek 账户余额'
  const tail: string[] = []
  if (!snapshot.available) {
    tail.push(`平台判定余额不足，模型请求将被拒绝 · 充值：${TOP_UP_URL}`)
  } else if (anyLow) {
    tail.push(`低于告警阈值 ${threshold} · 充值：${TOP_UP_URL}`)
  }
  tail.push(formatAge(snapshot))

  return `${head} · ${parts.join(' / ')} · ${tail.join(' · ')}`
}

/**
 * Render a failed read, appending the last known good value when there is one
 * — an error that also says what the balance was an hour ago is far more
 * useful than an error alone.
 *
 * @param error - the classified failure.
 * @param billing - service holding any retained snapshot.
 * @returns the command's error text.
 */
export function renderError(error: BillingError, billing: BillingService): string {
  const retained = billing.peek().snapshot
  const parts = [`无法获取余额：${error.message}`]
  if (retained !== undefined) {
    const totals = retained.currencies.map(formatTotal).join(' · ')
    if (totals.length > 0) parts.push(`上次成功获取（${formatAge(retained)}）：${totals}`)
  }
  return parts.join(' · ')
}

/** Register `/balance`. */
export function apply(ctx: Context): void {
  ctx.commands.register({
    name: 'balance',
    description: '查看 DeepSeek 账户余额',
    input: { hint: 'refresh 强制刷新（默认使用缓存）' },
    handler: async ({ rawInput, signal }): Promise<CommandResult> => {
      const force = FORCE_TOKENS.includes(rawInput.trim().toLowerCase())
      try {
        const snapshot = await ctx.billing.getBalance({ force, signal })
        return { kind: 'success', text: renderSnapshot(snapshot, ctx.billing) }
      } catch (error: unknown) {
        if (error instanceof BillingError) {
          return { kind: 'error', text: renderError(error, ctx.billing) }
        }
        // The service wraps everything it throws, so reaching here means a bug
        // rather than a balance failure; surface it verbatim instead of
        // dressing it up as an API problem.
        return { kind: 'error', text: `余额命令内部错误：${String(error)}` }
      }
    },
  })
}
