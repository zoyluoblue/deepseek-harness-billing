/** Copy for the balance capsule and the balance settings page. */

/** Simplified Chinese dictionary and key source of truth. */
export const zh = {
  nav: '余额',
  title: '账户余额',
  refresh: '刷新',
  retry: '重试',

  loading: '正在读取余额…',
  capsuleLoading: '正在读取余额',

  unconfiguredShort: '设置密钥',
  unconfiguredTitle: '尚未配置 DeepSeek 密钥',
  unconfiguredBody: '余额查询复用模型调用的同一个密钥，不需要单独再填一次。',
  goToModels: '前往「模型」设置',

  toppedUp: '充值',
  granted: '赠金',
  empty: '账户未返回任何币种余额。',

  lowBanner: '余额低于告警阈值 {threshold}，用尽后模型请求会直接失败。',
  unavailableBanner: '平台判定余额不足，模型请求将被拒绝。',
  topUp: '前往充值',

  errorTitle: '无法获取余额',
  lastSuccess: '上次成功获取：{summary}',
  capsuleError: '余额获取失败，点击重试',

  updatedJustNow: '刚刚更新',
  updatedSeconds: '{n} 秒前更新',
  updatedMinutes: '{n} 分钟前更新',
  updatedHours: '{n} 小时前更新',
  updatedDays: '{n} 天前更新',

  thresholdRow: '告警阈值',
} satisfies Record<string, string>

/** Balance locale key union. */
export type BillingLocaleKey = keyof typeof zh

/** English dictionary checked against the Chinese key set. */
export const en = {
  nav: 'Balance',
  title: 'Account balance',
  refresh: 'Refresh',
  retry: 'Retry',

  loading: 'Reading balance…',
  capsuleLoading: 'Reading balance',

  unconfiguredShort: 'Add key',
  unconfiguredTitle: 'No DeepSeek key configured',
  unconfiguredBody: 'Balance queries reuse the same key as model calls — there is nothing extra to enter.',
  goToModels: 'Open Models settings',

  toppedUp: 'Topped up',
  granted: 'Granted',
  empty: 'The account returned no currency balances.',

  lowBanner: 'Balance is below the {threshold} warning floor. Model requests fail once it runs out.',
  unavailableBanner: 'The platform reports this balance cannot fund requests.',
  topUp: 'Top up',

  errorTitle: 'Could not read the balance',
  lastSuccess: 'Last successful read: {summary}',
  capsuleError: 'Balance unavailable — click to retry',

  updatedJustNow: 'Updated just now',
  updatedSeconds: 'Updated {n}s ago',
  updatedMinutes: 'Updated {n}m ago',
  updatedHours: 'Updated {n}h ago',
  updatedDays: 'Updated {n}d ago',

  thresholdRow: 'Warning floor',
} satisfies Record<BillingLocaleKey, string>
