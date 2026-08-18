/**
 * The balance settings page, shared verbatim by the top-level `余额` section
 * and the tab under Settings → Plugins. One component because the content is
 * the same fact; only where it is mounted differs.
 *
 * Information order is deliberate: the data first, then the controls, then the
 * pointer at whoever owns the key. A banner explaining *what happened* always
 * precedes the number it is about.
 *
 * @module @zoytown/dsh-billing/client/BalancePanel
 */

import { useSyncExternalStore, type JSX } from 'react'
import { formatAmount } from '../format.ts'
import type { CurrencyBalance } from '../types.ts'
import type { BillingInjected } from './controller.ts'
import type { BillingLocaleKey } from './locales.ts'
import { AlertIcon, KeyIcon, RefreshIcon, WarnIcon } from './icons.tsx'
import { agePhrase, isCurrencyLow, summarize, toppedUpFraction } from './view.ts'
import styles from './BalancePanel.module.css'

/**
 * The locale binding both slots supply. Typed against this plugin's own key
 * union rather than `string`: the slot renderer hands over a narrower
 * `TranslateNS<'billing'>`, and a wider parameter type would not accept it
 * under parameter contravariance — while the narrow type additionally catches
 * a typo'd key at build time.
 */
type Translate = (key: BillingLocaleKey) => string

/** Substitute `{name}` placeholders without depending on a locale formatter. */
function fill(text: string, vars: Record<string, string | number>): string {
  return Object.entries(vars).reduce(
    (acc, [key, value]) => acc.split(`{${key}}`).join(String(value)),
    text,
  )
}

/** Join class names, dropping the falsey ones. */
function cx(...values: (string | false | undefined)[]): string {
  return values.filter(Boolean).join(' ')
}

/** One currency card. */
function CurrencyCard(
  { entry, threshold, t }: { entry: CurrencyBalance, threshold: number, t: Translate },
): JSX.Element {
  const low = isCurrencyLow(entry, threshold)
  const fraction = toppedUpFraction(entry)
  return (
    <div className={styles.card}>
      <div className={styles.cardTop}>
        <span className={cx(styles.total, low && styles.totalLow)}>
          {formatAmount(entry.total, entry.currency)}
        </span>
        <span className={styles.code}>{entry.currency}</span>
      </div>
      <div className={styles.bar}>
        {fraction === null
          ? null
          : low
            ? <i className={styles.barLow} style={{ width: '100%' }} />
            : (
                <>
                  <i className={styles.barToppedUp} style={{ width: `${fraction * 100}%` }} />
                  <i className={styles.barGranted} style={{ width: `${(1 - fraction) * 100}%` }} />
                </>
              )}
      </div>
      <div className={styles.split}>
        <span className={styles.splitItem}>
          <span className={styles.splitKey}>{t('toppedUp')}</span>
          <span className={styles.splitValue}>{formatAmount(entry.toppedUp, entry.currency)}</span>
        </span>
        <span className={styles.splitItem}>
          <span className={styles.splitKey}>{t('granted')}</span>
          <span className={styles.splitValue}>{formatAmount(entry.granted, entry.currency)}</span>
        </span>
      </div>
    </div>
  )
}

/** Skeleton card shown before the first payload lands. */
function SkeletonCard(): JSX.Element {
  return (
    <div className={styles.card}>
      <div className={styles.cardTop}>
        <span className={cx(styles.skeletonLine, styles.skeletonTotal)} />
        <span className={styles.skeletonLine} style={{ width: 30 }} />
      </div>
      <div className={styles.bar} />
      <div className={styles.split}>
        <span className={styles.skeletonLine} style={{ width: 58 }} />
        <span className={styles.skeletonLine} style={{ width: 58 }} />
      </div>
    </div>
  )
}

/**
 * Props both settings slots supply. The inject face is spread into props by
 * the slot renderer, so this type is the intersection rather than a nested
 * `inject` object — and being a structural subset of each slot's composed
 * props is exactly what lets one component serve both seats.
 */
export type BalancePanelProps = { t: Translate } & BillingInjected

/** The settings page body. */
export function BalancePanel(props: BalancePanelProps): JSX.Element {
  const { t, subscribe, getSnapshot, ensure, refresh } = props
  const view = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  ensure()

  const { status, payload } = view
  const threshold = payload?.threshold ?? 0
  const snapshot = payload?.snapshot ?? null

  if (status === 'idle' || status === 'loading') {
    return (
      <div className={styles.panel}>
        <div className={styles.head}>
          <span className={styles.heading}>{t('title')}</span>
        </div>
        <div className={styles.grid}><SkeletonCard /></div>
      </div>
    )
  }

  if (status === 'unconfigured') {
    return (
      <div className={styles.panel}>
        <div className={styles.hollow}>
          <span className={styles.hollowIcon}><KeyIcon size={26} /></span>
          <span className={styles.hollowTitle}>{t('unconfiguredTitle')}</span>
          <span className={styles.hollowBody}>{t('unconfiguredBody')}</span>
        </div>
      </div>
    )
  }

  const age = snapshot === null ? null : agePhrase(snapshot)
  const lastSuccess = payload?.lastSuccess ?? null

  return (
    <div className={styles.panel}>
      <div className={styles.head}>
        <span className={styles.heading}>{t('title')}</span>
        <span className={styles.headRight}>
          {age !== null && (
            <span className={styles.stamp}>
              {age.n === undefined ? t(age.key) : fill(t(age.key), { n: age.n })}
            </span>
          )}
          <button
            type="button"
            className={styles.button}
            onClick={refresh}
            disabled={view.refreshing}
          >
            <RefreshIcon />
            {status === 'error' ? t('retry') : t('refresh')}
          </button>
        </span>
      </div>

      {status === 'error' && (
        <div className={cx(styles.banner, styles.bannerError)} role="alert">
          <AlertIcon size={14} />
          <span>
            {t('errorTitle')}
            {payload?.error !== null && payload?.error !== undefined ? `：${payload.error.message}` : ''}
            {view.transportError !== null ? `：${view.transportError}` : ''}
          </span>
        </div>
      )}

      {status === 'low' && snapshot !== null && (
        <div className={cx(styles.banner, styles.bannerWarn)} role="status">
          <WarnIcon size={14} />
          <span>
            {snapshot.available
              ? fill(t('lowBanner'), { threshold })
              : t('unavailableBanner')}
          </span>
        </div>
      )}

      {/* On failure the last known snapshot still renders — an outage must not
          read as an empty account — labelled by the note below the grid. */}
      {(() => {
        const shown = snapshot ?? lastSuccess
        if (shown === null) return null
        if (shown.currencies.length === 0) {
          return <div className={styles.hollow}><span className={styles.hollowBody}>{t('empty')}</span></div>
        }
        return (
          <div className={styles.grid}>
            {shown.currencies.map(entry => (
              <CurrencyCard key={entry.currency} entry={entry} threshold={threshold} t={t} />
            ))}
          </div>
        )
      })()}

      {status === 'error' && lastSuccess !== null && (
        <div className={styles.row}>
          <span className={styles.rowLabel}>
            <span className={styles.rowHint}>
              {fill(t('lastSuccess'), { summary: summarize(lastSuccess) })}
            </span>
          </span>
        </div>
      )}

      <div className={styles.row}>
        <span className={styles.rowLabel}>
          <span className={styles.rowTitle}>{t('thresholdRow')}</span>
        </span>
        <span className={styles.rowValue}>{threshold}</span>
      </div>

    </div>
  )
}
