import type { AccountKind, HoldingKind } from '../core/types';

const INFO: Record<AccountKind, [string, string]> = {
  cash: ['Cash', 'cash'],
  bank: ['Bank', 'business'],
  card: ['Credit card', 'card'],
  savings: ['Savings', 'lock-closed'],
  investment: ['Investment', 'trending-up'],
  loan: ['Loan', 'receipt'],
  other: ['Other', 'file-tray'],
  person: ['Lent & borrowed', 'people'],
};
export const accountTitle = (kind: AccountKind) => INFO[kind][0];
export const accountIcon = (kind: AccountKind) => INFO[kind][1];

const HOLDING_ICON: Record<HoldingKind, string> = { stock: 'trending-up', fund: 'pie-chart', etf: 'bar-chart', bond: 'shield-checkmark', other: 'wallet' };
export const holdingIcon = (kind?: HoldingKind) => (kind ? HOLDING_ICON[kind] : 'trending-up');
