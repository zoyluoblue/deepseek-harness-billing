/**
 * The balance capsule beside Settings at the sidebar foot.
 *
 * Two forms, chosen by the shell's `wide` flag: a pill carrying the amount in
 * the wide column, and a 32px icon with a status pip in the 56px rail. The
 * rule the whole component is built around — a failed read renders an em dash,
 * never a number, because "out of money" and "could not tell" must not look
 * the same.
 *
 * @module @zoytown/dsh-billing/client/BalanceCapsule
 */

import { useSyncExternalStore, type JSX } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { BillingInjected } from './controller.ts'
import { AlertIcon, KeyIcon, WalletIcon, WarnIcon } from './icons.tsx'
import { primaryAmount } from './view.ts'
import styles from './BalanceCapsule.module.css'

/** Props assembled by the sidebar slot renderer. */
export type BalanceCapsuleProps =
  PropsRuntime<'sidebar.footer.action'>
  & PropsLocale<'billing'>
  & InjectFace<BillingInjected>

/** Join class names, dropping the falsey ones. */
function cx(...values: (string | false | undefined)[]): string {
  return values.filter(Boolean).join(' ')
}

/** The balance capsule / rail icon. */
export function BalanceCapsule(props: BalanceCapsuleProps): JSX.Element | null {
  // The inject face is spread into props by the slot renderer, not nested.
  const { wide, t, subscribe, getSnapshot, ensure, refresh } = props
  const view = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

  // First paint schedules the only automatic read this plugin performs.
  ensure()

  const { status } = view
  const amount = primaryAmount(view.payload)

  if (status === 'idle' || status === 'loading') {
    return wide
      ? <span className={styles.skeleton} role="status" aria-label={t('capsuleLoading')} />
      : <span className={cx(styles.rail)} role="status" aria-label={t('capsuleLoading')} />
  }

  const tone = status === 'low'
    ? styles.low
    : status === 'error'
      ? styles.error
      : status === 'unconfigured'
        ? styles.unconfigured
        : styles.ok

  const icon = status === 'low'
    ? <WarnIcon />
    : status === 'error'
      ? <AlertIcon />
      : status === 'unconfigured'
        ? <KeyIcon />
        : <WalletIcon />

  const label = status === 'unconfigured'
    ? t('unconfiguredTitle')
    : status === 'error'
      ? t('capsuleError')
      : `${t('title')} ${amount ?? ''}`.trim()

  if (!wide) {
    return (
      <button
        type="button"
        className={cx(styles.rail, tone)}
        onClick={refresh}
        aria-label={label}
        title={label}
      >
        {icon}
        {(status === 'low' || status === 'error') && (
          <span
            className={cx(styles.pip, status === 'low' ? styles.pipLow : styles.pipError)}
          />
        )}
      </button>
    )
  }

  return (
    <button
      type="button"
      className={cx(styles.capsule, tone)}
      onClick={refresh}
      aria-label={label}
      title={label}
    >
      <span className={styles.icon}>{icon}</span>
      {status === 'unconfigured'
        ? t('unconfiguredShort')
        : (
            // An em dash holds the amount's place on failure: the row keeps its
            // width, and no digit is invented for a value we do not have.
            <span className={styles.amount}>{status === 'error' ? '—' : amount ?? '—'}</span>
          )}
    </button>
  )
}
