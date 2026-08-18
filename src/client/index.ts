/**
 * Browser half of deepseek-harness-billing: the sidebar capsule plus two settings surfaces.
 *
 * One shared {@link BalanceController} backs both, so opening the settings
 * page while the capsule is already reading joins that read instead of firing
 * a second one.
 *
 * @module @zoytown/dsh-billing/client
 */

import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only imports: they pull the SlotMap and Context declaration merges of
// packages this bundle must NOT value-import. The client bundle purity gate
// forbids cross-plugin value imports (they would duplicate a runtime identity
// the frozen module table cannot share); type-only imports are erased and
// never reach it, while the slot keys themselves are just strings.
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { BalanceCapsule } from './BalanceCapsule.tsx'
import { BalancePanel } from './BalancePanel.tsx'
import { BalanceController, type BillingInjected } from './controller.ts'
import { en, zh, type BillingLocaleKey } from './locales.ts'

export type { BalanceView, BillingInjected } from './controller.ts'
export type { BillingLocaleKey } from './locales.ts'
export { BalanceCapsule } from './BalanceCapsule.tsx'
export { BalancePanel } from './BalancePanel.tsx'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Balance capsule and settings copy. */
    billing: BillingLocaleKey
  }
}

/** Dictionary namespace owned by this plugin. */
export const NS = 'billing'

/** Services this browser half needs. */
export const inject = ['slots', 'locale']

/**
 * Mount the three balance surfaces.
 *
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'billing: dictionaries')

  const t = ctx.locale.bind(NS)
  const controller = new BalanceController()
  ctx.effect(() => () => {
    controller.dispose()
  }, 'billing: controller')

  const injected = (): BillingInjected => ({
    subscribe: controller.subscribe,
    getSnapshot: controller.getSnapshot,
    ensure: controller.ensure,
    refresh: controller.refresh,
  })

  // The sidebar foot, beside Settings. `sidebar.footer.action` is an additive
  // list seat, so this adds a control rather than replacing any shipped one.
  ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
    name: 'sidebar.footer.action',
    id: 'billing',
    order: 10,
    locale: NS,
    inject: injected,
  }, BalanceCapsule))

  // The top-level `余额` nav entry, after Agent presets.
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'billing',
    order: 50,
    label: () => t('nav'),
    locale: NS,
    inject: injected,
  }, BalancePanel))

  // The same page as a tab under Settings → Plugins, where someone looking at
}
