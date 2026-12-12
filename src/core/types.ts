export type TxnKind = 'expense' | 'income' | 'transfer';
/** A 'person' account tracks money lent to (positive) or borrowed from (negative) someone. */
export type AccountKind = 'cash' | 'bank' | 'card' | 'savings' | 'investment' | 'loan' | 'other' | 'person';
export type LoanKind = 'lend' | 'borrow' | 'repayment';
/** What an investment account holds. */
export type HoldingKind = 'stock' | 'fund' | 'etf' | 'bond' | 'other';
export const HOLDING_KINDS: HoldingKind[] = ['stock', 'fund', 'etf', 'bond', 'other'];
export const TXN_KINDS: TxnKind[] = ['expense', 'income', 'transfer'];
export const ACCOUNT_KINDS: AccountKind[] = ['cash', 'bank', 'card', 'savings', 'investment', 'loan', 'other', 'person'];

/** Where a price is looked up: India's mutual fund NAVs, or a stock exchange quote. */
export type PriceSource = 'mfapi' | 'yahoo';
export const PRICE_SOURCES: PriceSource[] = ['mfapi', 'yahoo'];

/** Ties an investment to one fund or stock whose price is found on the internet. */
export interface PriceLink {
  source: PriceSource;
  /** A mutual fund's scheme code, or a stock symbol such as D05.SI or RELIANCE.NS. */
  code: string;
  /** What the fund or stock is called. */
  name: string;
  /**
   * Units or shares held as of `unitsAt`, as entered. Money put in or taken out after that is turned into units at that
   * day's price, every time, so a purchase entered late but dated earlier is still counted. Only changed by the person.
   */
  units: number;
  unitsAt: number;
  /** Units held now, as worked out at the last price lookup. */
  held?: number;
  /** The latest price found, in the investment's currency, the day it is for (YYYY-MM-DD) and when it was fetched. */
  price?: number;
  priceDay?: string;
  fetchedAt?: number;
}

/** A monthly SIP: the investment is recorded on `day` of each month, paid from `from`. */
export interface Sip {
  /** In the investment's currency. */
  amount: number;
  /** 1 to 31. Months without that day use their last day. */
  day: number;
  /** The account the money comes out of. */
  from: string;
  /** The start date, at local midnight. Earlier instalments are never recorded. */
  since: number;
  /** The last instalment already recorded, or 0. Deleting a recorded one doesn't bring it back. */
  through: number;
}

export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  currency: string;
  /** Amounts everywhere are integers in the currency's minor units. */
  opening: number;
  includeInTotal: boolean;
  archived: boolean;
  statementDay: number;
  paymentDay: number;
  creditLimit: number;
  /** Investment accounts only: stocks, a mutual fund, and so on. */
  holding?: HoldingKind;
  /** Investment accounts only: what it was worth, in the account's currency, when `valueAt` was recorded. */
  value?: number;
  /** When `value` was entered. Money put in or taken out after that is added to or taken off the value. */
  valueAt?: number;
  /** Investment accounts only: a monthly plan whose instalments are recorded automatically. */
  sip?: Sip;
  /** Investment accounts only: the fund or stock this holds, whose price keeps the value up to date. */
  link?: PriceLink;
}

export interface Category {
  id: string;
  name: string;
  icon: string;
  /** An optional emoji shown beside the name. */
  emoji?: string;
  kind: 'expense' | 'income';
  parentId: string | null;
  order: number;
}

export interface Txn {
  id: string;
  kind: TxnKind;
  /** Milliseconds since the epoch. */
  date: number;
  /** Positive, in the source account's currency. */
  amount: number;
  /** Transfers only: amount received, in the destination account's currency. */
  toAmount: number;
  /** Value in `baseCurrency` when entered, so history doesn't move with rates. */
  baseAmount: number;
  baseCurrency: string;
  note: string;
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
  /** Set on transfers to or from a person. */
  loan?: LoanKind;
  /** The day a loan should be returned, at local midnight. */
  dueDate?: number;
}

export interface Budget {
  id: string;
  /** Limit per monthly cycle. */
  amount: number;
  currency: string;
  /** null means all spending. */
  categoryId: string | null;
}

/** 1 unit of `id` (a currency code) is worth `rate` units of `base`. */
export interface Rate {
  id: string;
  base: string;
  rate: number;
}

export interface Settings {
  baseCurrency: string;
  lockEnabled: boolean;
  hideWidgetAmounts: boolean;
  /** Day of the month (1-31) when monthly totals and budgets reset. */
  cycleDay: number;
  /** Which built-in category additions have been applied. */
  categorySet: number;
  /** Fetch today's exchange rates, replacing saved ones. */
  autoRates: boolean;
  /** When rates were last fetched on this device, or 0. */
  ratesUpdated: number;
  /** When a backup was last saved to a folder from this device, or 0. */
  lastBackup: number;
}

export interface State {
  accounts: Account[];
  categories: Category[];
  txns: Txn[];
  budgets: Budget[];
  rates: Rate[];
  settings: Settings;
}
