/**
 * Inline icons at the harness's own 16px / 1.4-stroke idiom. Local rather than
 * imported: cross-plugin value imports are refused by the client bundle purity
 * gate, and three small paths are not worth a service.
 *
 * @module @zoytown/dsh-billing/client/icons
 */

import type { JSX } from 'react'

/** Shared attributes so every icon lands on the same optical weight. */
const base = {
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.4,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
  focusable: false,
} as const

/** Wallet — the balance itself. */
export function WalletIcon({ size = 13 }: { size?: number }): JSX.Element {
  return (
    <svg {...base} width={size} height={size}>
      <rect x="1.9" y="4" width="12.2" height="8.6" rx="2.2" />
      <path d="M11 8.3h1.7" />
    </svg>
  )
}

/** Key — nothing is configured yet. */
export function KeyIcon({ size = 13 }: { size?: number }): JSX.Element {
  return (
    <svg {...base} width={size} height={size}>
      <circle cx="5.4" cy="10.6" r="3" />
      <path d="M7.6 8.4 13 3M10.6 5.4l1.5 1.5" />
    </svg>
  )
}

/** Warning triangle — pairs with amber so colour is never the only signal. */
export function WarnIcon({ size = 13 }: { size?: number }): JSX.Element {
  return (
    <svg {...base} width={size} height={size} strokeWidth={1.5}>
      <path d="M8 2.4 14.6 13.4H1.4z" />
      <path d="M8 6.6v3" />
      <circle cx="8" cy="11.6" r="0.55" fill="currentColor" stroke="none" />
    </svg>
  )
}

/** Alert circle — a failed read. */
export function AlertIcon({ size = 13 }: { size?: number }): JSX.Element {
  return (
    <svg {...base} width={size} height={size} strokeWidth={1.5}>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 5v3.6" />
      <circle cx="8" cy="11" r="0.55" fill="currentColor" stroke="none" />
    </svg>
  )
}

/** Refresh — retry or force a read. */
export function RefreshIcon({ size = 12 }: { size?: number }): JSX.Element {
  return (
    <svg {...base} width={size} height={size} strokeWidth={1.5}>
      <path d="M13.4 8a5.4 5.4 0 1 1-1.7-3.9" />
      <path d="M13.6 2.4v3.1h-3.1" />
    </svg>
  )
}
