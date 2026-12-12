import { useMemo, useState } from 'react';
import { Alert, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import DateTimePicker from '@react-native-community/datetimepicker';
import { randomUUID } from 'expo-crypto';
import { remove, upsert } from '../core/actions';
import { rootCategory, withEmoji } from '../core/ledger';
import { connects, transferTargets } from '../core/investments';
import { loanConflict } from '../core/loans';
import { convertAt, digits, format, parseAmount, plain, rateBetween } from '../core/money';
import { noteSuggestions } from '../core/notes';
import type { Account, TxnKind } from '../core/types';
import { pickerLocale } from '../data/preferences';
import { allowReminders } from '../data/reminders';
import { useLedger } from '../data/store';
import { accountIcon } from '../ui/accounts';
import { DueDate } from '../ui/DueDate';
import { Button, Card, Chips, confirm, decimalSeparator, Field, Note, Row, Screen, Segmented } from '../ui/kit';

export default function TxnForm() {
  const params = useLocalSearchParams<{ id?: string; date?: string; payTo?: string; amount?: string }>();
  const { state, update, accounts, categories, converter } = useLedger();
  const separator = decimalSeparator();
  const [existing] = useState(() => state.txns.find((t) => t.id === params.id));
  const base = state.settings.baseCurrency;
  // People appear only on their own loans; new ones are entered through Lend or borrow.
  const usable = state.accounts.filter((a) => (!a.archived && a.kind !== 'person') || a.id === existing?.accountId || a.id === existing?.toAccountId);
  const payCard = params.payTo ? accounts.get(params.payTo) : undefined;
  const text = (minor: number, accountId?: string | null) => plain(minor, accounts.get(accountId ?? '')?.currency ?? base, separator);

  const [kind, setKind] = useState<TxnKind>(existing?.kind ?? (payCard ? 'transfer' : 'expense'));
  const [date, setDate] = useState(() => {
    if (existing) return new Date(existing.date);
    const now = new Date();
    if (!params.date) return now;
    const day = new Date(Number(params.date));
    day.setHours(now.getHours(), now.getMinutes());
    return day;
  });
  const [accountId, setAccountId] = useState(() => {
    if (existing) return existing.accountId;
    // A new entry starts on an ordinary account; paying a card or an investment starts on a bank that can pay it.
    const ordinary = (a: Account) => a.kind !== 'investment' && a.kind !== 'person' && a.id !== payCard?.id && connects(a, payCard);
    return (payCard ? usable.find((a) => ordinary(a) && a.kind === 'bank') : undefined)?.id ?? usable.find(ordinary)?.id ?? '';
  });
  /** A transfer to or from an investment is shown as an investment, not as an ordinary transfer. */
  const [invest, setInvest] = useState(() => {
    const touches = (id?: string | null) => (id ? accounts.get(id)?.kind === 'investment' : false);
    return (!existing || existing.kind === 'transfer') && (touches(existing?.accountId) || touches(existing?.toAccountId) || touches(params.payTo));
  });
  const [toAccountId, setToAccountId] = useState(existing?.toAccountId ?? payCard?.id ?? null);
  const [amountText, setAmountText] = useState(() => {
    if (existing) return text(existing.amount, existing.accountId);
    // A prefilled card payment is only valid when the paying account uses the card's currency.
    if (payCard && params.amount !== undefined && accounts.get(accountId)?.currency === payCard.currency) return text(Number(params.amount), payCard.id);
    return '';
  });
  /** null means "follow the exchange rate". */
  const [toText, setToText] = useState<string | null>(() => {
    if (existing?.kind === 'transfer') return text(existing.toAmount, existing.toAccountId);
    return payCard && params.amount !== undefined ? text(Number(params.amount), payCard.id) : null;
  });
  /** null means no rate has been typed here. */
  const [rateText, setRateText] = useState<string | null>(null);
  /** null means "follow the exchange rate". */
  const [baseText, setBaseText] = useState<string | null>(() =>
    existing && existing.baseCurrency === base ? plain(existing.baseAmount, base, separator) : null,
  );
  /** True while the amount may be filled in from the other currency, because none was typed. */
  const [amountAuto, setAmountAuto] = useState(() => amountText === '');
  const [dueDate, setDueDate] = useState<number | null>(existing?.dueDate ?? null);
  const [categoryId, setCategoryId] = useState(existing?.categoryId ?? null);
  const [note, setNote] = useState(existing?.note ?? '');

  const from = accounts.get(accountId);
  const to = toAccountId ? accounts.get(toAccountId) : undefined;
  const currency = from?.currency ?? base;
  const amount = parseAmount(amountText, currency, separator);
  const crossCurrency = kind === 'transfer' && !!to && to.currency !== currency;
  const foreign = kind !== 'transfer' && currency !== base;
  // The other currency involved, if any, and the one the rate is quoted per.
  const target = crossCurrency ? to!.currency : foreign ? base : null;
  const unit = target === base || foreign ? base : currency;
  const other = unit === currency ? (target ?? base) : currency;
  const typedRate = rateText === null ? null : Number(rateText.trim().replace(separator, '.'));
  const converted = amount === null ? null : converter.convert(amount, currency);
  const followed = amount === null || target === null ? null : typedRate === null ? converter.convert(amount, currency, target) : convertAt(amount, currency, target, unit, typedRate);
  const followedText = followed === null || target === null ? '' : plain(followed, target, separator);
  const baseShown = baseText ?? followedText;
  const toShown = toText ?? followedText;

  /** The typed rate, else the one the typed amounts imply, else the saved one. */
  const rateShown = () => {
    if (rateText !== null) return rateText;
    if (target === null) return '';
    const display = (rate: number) => (Number.isFinite(rate) && rate > 0 ? String(Number(rate.toPrecision(6))).replace('.', separator) : '');
    const manual = amountAuto ? null : foreign ? baseText : toText;
    if (manual !== null) {
      const received = parseAmount(manual, target, separator);
      if (amount === null || amount <= 0 || received === null || received <= 0) return '';
      return display(unit === currency ? rateBetween(amount, unit, received, other) : rateBetween(received, unit, amount, other));
    }
    // A large sample keeps the precision of small rates.
    const sample = 1_000_000 * 10 ** digits(unit);
    const worth = converter.convert(sample, unit, other);
    return worth === null ? '' : display(rateBetween(sample, unit, worth, other));
  };
  /** Works the amount out from a value typed in the other currency. */
  const fillAmount = (value: string, rate: string | null) => {
    if (target === null) return;
    const minor = parseAmount(value, target, separator);
    const result = minor === null ? null : rate === null ? converter.convert(minor, target, currency) : convertAt(minor, target, currency, unit, Number(rate.trim().replace(separator, '.')));
    setAmountText(result === null ? '' : plain(result, currency, separator));
  };
  const typeTarget = (v: string) => {
    (foreign ? setBaseText : setToText)(v);
    if (amountAuto) fillAmount(v, rateText);
    else setRateText(null);
  };
  const typeRate = (v: string) => {
    setRateText(v);
    const value = foreign ? baseText : toText;
    // Keep whichever side was typed, and recalculate the other.
    if (amountAuto && value !== null) fillAmount(value, v);
    else { setBaseText(null); setToText(null); }
  };
  const resetRate = () => {
    setRateText(null); setBaseText(null); setToText(null);
    if (amountAuto) setAmountText('');
  };
  /** The received amount stays: it is in the destination's currency, which hasn't changed. */
  /**
   * Money put into an investment comes from somewhere, so choosing one as the account of an expense or income
   * turns the entry into a transfer: paid from a bank or cash in the same currency, into the investment.
   */
  const investInto = (investment: Account) => {
    // Already set up this way: leave the amounts alone rather than working them out again.
    if (kind === 'transfer' && invest && to?.id === investment.id && from && from.kind !== 'investment') return;
    const pays = (a: Account) => a.kind !== 'investment' && a.kind !== 'person' && !a.archived && connects(a, investment);
    const same = (a: Account) => pays(a) && a.currency === investment.currency;
    const funding = usable.find((a) => a.id === accountId && pays(a)) ?? usable.find((a) => a.kind === 'bank' && same(a)) ?? usable.find(same) ?? usable.find((a) => a.kind === 'bank' && pays(a)) ?? usable.find(pays);
    if (!funding) return Alert.alert('No account to pay from', `No account can pay for ${investment.currency}. Add one in the Accounts tab first.`);
    setKind('transfer'); setInvest(true); setAccountId(funding.id); setToAccountId(investment.id);
    setRateText(null); setBaseText(null); setCategoryId(null);
    // Paying in another currency: what was typed is what the investment receives, and what leaves follows the rate.
    if (funding.currency !== investment.currency && amountText) { setToText(amountText); setAmountText(''); setAmountAuto(true); } else setToText(null);
  };
  const changeKind = (v: TxnKind | 'invest') => {
    if (v === 'invest') {
      const holdings = usable.filter((a) => a.kind === 'investment');
      const inv = (to?.kind === 'investment' ? to : undefined) ?? (from?.kind === 'investment' ? from : undefined) ?? holdings.find((a) => connects(from, a)) ?? holdings[0];
      return inv ? investInto(inv) : Alert.alert('No investment yet', 'Add one on the Investments tab first.');
    }
    setInvest(false);
    // Expenses, income and plain transfers are between ordinary accounts, so an investment on either end is cleared.
    if (v === 'transfer' && to?.kind === 'investment') setToAccountId(null);
    if (from?.kind === 'investment') { const other = usable.find((a) => a.kind !== 'investment' && a.kind !== 'person'); if (other) setAccountId(other.id); }
    setKind(v);
    if (amountAuto) resetRate(); else setRateText(null);
  };
  /** Turns the transfer round, taking each amount with its account. */
  const swap = () => {
    if (!to) return;
    const received = crossCurrency ? toShown : amountText;
    setAccountId(to.id); setToAccountId(from?.id ?? null);
    setAmountText(received); setToText(amountText); setAmountAuto(false);
    setRateText(null); setBaseText(null);
  };
  const changeAccount = (id: string) => {
    const picked = accounts.get(id);
    if (kind !== 'transfer' && picked?.kind === 'investment') return investInto(picked);
    setAccountId(id); setRateText(null); setBaseText(null);
    // An investment keeps to its own country, so a destination that no longer fits is cleared.
    if (!connects(accounts.get(id), to)) setToAccountId(null);
    if (amountAuto) setAmountText('');
  };

  const roots = state.categories.filter((c) => c.kind === kind && !c.parentId).sort((a, b) => a.order - b.order);
  const selected = categoryId ? categories.get(categoryId) : undefined;
  const rootId = selected?.parentId ?? selected?.id ?? null;
  const children = state.categories.filter((c) => c.parentId === rootId && rootId !== null).sort((a, b) => a.order - b.order);
  const accountOptions = usable.map((a) => ({ value: a.id, label: usable.some((b) => b.currency !== a.currency) ? `${a.name} (${a.currency})` : a.name, icon: accountIcon(a.kind) }));

  // Where a transfer from the chosen account can go: investments connect only to accounts in their own currency.
  const targets = new Set(transferTargets(usable, from, existing?.toAccountId).map((a) => a.id));
  // Investing goes from an ordinary account into an investment, or back out; a plain transfer never involves one.
  const isInvestment = (id: string) => accounts.get(id)?.kind === 'investment';
  const withdrawing = invest && from?.kind === 'investment';
  const fromOptions = kind !== 'transfer' ? accountOptions.filter((o) => !isInvestment(o.value) || o.value === existing?.accountId) : accountOptions.filter((o) => (invest ? isInvestment(o.value) === withdrawing : !isInvestment(o.value) || o.value === existing?.accountId));
  const toOptions = accountOptions.filter((o) => targets.has(o.value) && (invest ? isInvestment(o.value) !== withdrawing : !isInvestment(o.value) || o.value === existing?.toAccountId));

  // With manual rates, one typed on a new entry is kept for next time; editing an old one leaves it alone.
  const remembered = !state.settings.autoRates && !existing && target !== null && unit === base && typedRate !== null && Number.isFinite(typedRate) && typedRate > 0;
  const rateField = target === null ? null : <Field label={`1 ${unit} in ${other}`} value={rateShown()} onChangeText={typeRate} keyboardType="decimal-pad" placeholder="Exchange rate" />;

  // Earlier notes, narrowed by what is typed and ranked by the chosen category.
  const suggestions = useMemo(() => {
    const others = state.txns.filter((t) => t.id !== existing?.id);
    const inCategory = rootId && kind !== 'transfer' ? (id: string | null) => rootCategory(id, categories)?.id === rootId : null;
    return noteSuggestions(others, kind, note, inCategory);
  }, [state.txns, existing, kind, note, rootId, categories]);
  /** Fills the note, and the category last used with it if none is chosen yet. */
  const useSuggestion = (text: string) => {
    const picked = suggestions.find((s) => s.note === text);
    setNote(text);
    if (picked?.categoryId && !categoryId && kind !== 'transfer' && categories.get(picked.categoryId)?.kind === kind) setCategoryId(picked.categoryId);
  };

  const isLoan = kind === 'transfer' && (from?.kind === 'person' || to?.kind === 'person');
  const canBeDue = isLoan && existing?.loan !== 'repayment';

  const save = () => {
    const fail = (message: string) => Alert.alert('Check the details', message);
    if (!from || (kind !== 'transfer' && from.kind === 'person')) return fail('Choose an account.');
    if (canBeDue && dueDate !== null && dueDate < new Date(date).setHours(0, 0, 0, 0)) return fail('The due date is before the date of the loan.');
    if (amount === null || amount <= 0) return fail('Enter an amount greater than zero.');
    let toAmount = 0;
    if (kind === 'transfer') {
      if (!to || to.id === from.id) return fail('Choose a different account to transfer to.');
      // A record that already had this pair can still be edited; new ones keep Singapore with Singapore and India with India.
      if (!connects(from, to) && !(existing && existing.accountId === from.id && existing.toAccountId === to.id)) return fail('An investment connects only to accounts of its own country: Singapore with Singapore (or US stocks), India with India.');
      const received = crossCurrency ? parseAmount(toShown, to.currency, separator) : amount;
      if (received === null || received <= 0) return fail(`Enter the amount received in ${to.currency}.`);
      toAmount = received;
    }
    // Without a rate the value isn't known yet, so the amount is kept and valued once a rate is added.
    const known = currency === base ? amount : kind === 'transfer' && to?.currency === base ? toAmount : converted;
    let baseAmount = known ?? amount;
    let baseCurrency = known === null ? currency : base;
    if (target !== null && typedRate !== null && !(Number.isFinite(typedRate) && typedRate > 0)) return fail('The exchange rate must be a number greater than zero.');
    if (foreign) {
      const typed = parseAmount(baseShown, base, separator);
      if (typed === null || typed <= 0) return fail(`Enter the exchange rate or the value in ${base}.`);
      baseAmount = typed;
      baseCurrency = base;
    }
    const txn = {
      id: existing?.id ?? randomUUID(), kind, date: date.getTime(), amount, toAmount, baseAmount, baseCurrency, note: note.trim(),
      accountId: from.id, toAccountId: kind === 'transfer' ? to!.id : null,
      categoryId: kind !== 'transfer' && selected?.kind === kind ? selected.id : null,
      // Lending and borrowing follow the direction, which may have been changed.
      ...(isLoan && existing?.loan ? { loan: existing.loan === 'repayment' ? existing.loan : to?.kind === 'person' ? 'lend' as const : 'borrow' as const } : {}),
      ...(canBeDue && dueDate !== null ? { dueDate } : {}),
    };
    // Checked for every edit: one can also turn a loan into an ordinary transfer or expense.
    const conflict = loanConflict(state, upsert(state, 'txns', txn).txns);
    if (conflict) return fail(conflict);
    const commit = () => {
      const saved = update((s) => {
        const next = upsert(s, 'txns', txn);
        return remembered ? upsert(next, 'rates', { id: other, base, rate: Number((1 / typedRate!).toPrecision(10)) }) : next;
      });
      if (!saved) return;
      if (canBeDue && dueDate !== null) void allowReminders().catch(() => {});
      router.back();
    };
    // The same number in two different currencies means a rate of 1, which is almost never real.
    if (kind === 'transfer' && crossCurrency && toAmount === amount && digits(currency) === digits(to!.currency)) {
      return Alert.alert('Check the amount received', `${plain(amount, currency, separator)} ${currency} and ${plain(toAmount, to!.currency, separator)} ${to!.currency} are the same number, as if 1 ${currency} were 1 ${to!.currency}. Enter what ${to!.name} actually received.`, [
        { text: 'Fix it', style: 'cancel' },
        { text: 'Save anyway', onPress: commit },
      ]);
    }
    commit();
  };

  return (
    <>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel="Cancel" onPress={() => router.back()} />
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="checkmark" variant="prominent" accessibilityLabel="Save" onPress={save} />
      </Stack.Toolbar>
      <Screen>
        <Stack.Screen options={{ title: existing ? 'Edit transaction' : 'New transaction' }} />
        <Segmented value={kind === 'transfer' && invest ? 'invest' : kind} onChange={changeKind} options={[{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }, { value: 'transfer', label: 'Transfer' }, { value: 'invest', label: 'Invest' }]} />
        <Card>
          <Field label={`Amount (${currency})`} value={amountText} onChangeText={(v) => { setAmountText(v); setAmountAuto(v === ''); setBaseText(null); }} keyboardType="decimal-pad" placeholder="0" autoFocus={!existing} />
          {foreign ? rateField : null}
          {foreign ? <Field label={`Value in ${base}`} value={baseShown} onChangeText={typeTarget} keyboardType="decimal-pad" placeholder="0" /> : null}
          <Row title="Date">
            <DateTimePicker value={date} mode="datetime" display="compact" locale={pickerLocale()} onValueChange={(_, d) => setDate(d)} />
          </Row>
        </Card>
        <Card title={kind !== 'transfer' ? 'Account' : !invest ? 'From' : from?.kind === 'investment' ? 'Withdraw from' : 'Paid from'}>
          <Chips value={accountId} onChange={changeAccount} options={fromOptions} />
        </Card>
        {kind !== 'transfer' && from?.kind === 'investment' ? (
          <>
            <Note warn>This takes the money out of {from.name} as an {kind}. To invest, record where the money came from instead.</Note>
            <Button kind="plain" title="Pay into this investment from another account" onPress={() => investInto(from)} />
          </>
        ) : null}
        {kind === 'transfer' ? (
          <Card title={!invest ? 'To' : from?.kind === 'investment' ? 'Received into' : 'Invest into'}>
            <Chips value={toAccountId ?? ''} onChange={(v) => { setToAccountId(v); resetRate(); }} options={toOptions} />
            {to ? <Button kind="plain" title="Swap From and To" onPress={swap} /> : null}
            {crossCurrency ? rateField : null}
            {crossCurrency ? <Field label={`Received (${to!.currency})`} value={toShown} onChangeText={typeTarget} keyboardType="decimal-pad" placeholder="0" /> : null}
          </Card>
        ) : (
          <Card title="Category">
            <Chips value={rootId} onChange={setCategoryId} options={roots.map((c) => ({ value: c.id, label: withEmoji(c), icon: c.icon }))} />
            {selected?.kind === kind && children.length ? (
              <View>
                <Chips value={categoryId} onChange={setCategoryId} options={[{ value: rootId, label: 'General' }, ...children.map((c) => ({ value: c.id, label: withEmoji(c), icon: c.icon }))]} />
              </View>
            ) : null}
          </Card>
        )}
        {target !== null && state.settings.autoRates && state.settings.ratesUpdated ? <Note>Rate updated {new Date(state.settings.ratesUpdated).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}. Change it if your bank used a different one.</Note> : null}
        {canBeDue ? <Card><DueDate value={dueDate} onChange={setDueDate} from={date} /></Card> : null}
        {kind === 'transfer' && !existing && !payCard ? <Card><Row icon="people" title="Lend or borrow money" subtitle="With a person and a return date" onPress={() => router.replace('/loan')} /></Card> : null}
        {remembered ? <Note>This rate will be saved for your next {other} entries.</Note> : null}
        {payCard && to ? <Note>Still to pay: {format(Number(params.amount), to.currency)}</Note> : null}
        <Card>
          <Field label="Note" value={note} onChangeText={setNote} placeholder="Optional" maxLength={500} />
          {suggestions.length ? <Chips value={null as string | null} onChange={(v) => { if (v) useSuggestion(v); }} options={suggestions.map((s) => ({ value: s.note, label: s.note }))} /> : null}
        </Card>
        {existing ? (
          <Button kind="danger" title="Delete" onPress={() => confirm('Delete transaction?', 'This cannot be undone.', 'Delete', () => { const conflict = loanConflict(state, remove(state, 'txns', existing.id).txns); if (conflict) return Alert.alert('Cannot delete', conflict); if (update((s) => remove(s, 'txns', existing.id))) router.back(); })} />
        ) : null}
      </Screen>
    </>
  );
}
