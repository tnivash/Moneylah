import { useState } from 'react';
import { Alert, Switch } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import DateTimePicker from '@react-native-community/datetimepicker';
import { randomUUID } from 'expo-crypto';
import { accountInUse, removeAccount, upsert } from '../core/actions';
import { currentValue, HOLDING_TITLES } from '../core/investments';
import { CURRENCIES, isCurrencyCode, parseAmount, plain } from '../core/money';
import { ACCOUNT_KINDS, HOLDING_KINDS, type Account, type AccountKind, type HoldingKind, type Sip } from '../core/types';
import { usePreferences } from '../data/preferences';
import { allowReminders } from '../data/reminders';
import { useLedger } from '../data/store';
import { accountIcon, accountTitle, holdingIcon } from '../ui/accounts';
import { Button, Card, Chips, confirm, decimalSeparator, Field, Note, Row, Screen } from '../ui/kit';

export default function AccountForm() {
  const params = useLocalSearchParams<{ id?: string; kind?: string; currency?: string; name?: string; holding?: string }>();
  const { state, update, accounts } = useLedger();
  const separator = decimalSeparator();
  const { cardReminders } = usePreferences();
  const [existing] = useState(() => (params.id ? accounts.get(params.id) : undefined));
  const used = existing ? accountInUse(state, existing.id) : false;
  // People only take transfers, so an account with spending or income can't become one.
  const spends = !!existing && state.txns.some((t) => t.kind !== 'transfer' && t.accountId === existing.id);
  const kinds = ACCOUNT_KINDS.filter((k) => k !== 'person' || !spends);
  const money = (minor: number) => plain(minor, existing?.currency ?? state.settings.baseCurrency, separator);

  const [name, setName] = useState(existing?.name ?? params.name ?? '');
  // A new account can start as a given kind and currency, as when adding an investment for one country.
  const [kind, setKind] = useState<AccountKind>(existing?.kind ?? ACCOUNT_KINDS.find((k) => k === params.kind) ?? 'bank');
  const [currency, setCurrency] = useState(existing?.currency ?? (isCurrencyCode(params.currency) ? params.currency : state.settings.baseCurrency));
  const [holding, setHolding] = useState<HoldingKind>(existing?.holding ?? HOLDING_KINDS.find((k) => k === params.holding) ?? 'stock');
  /** What the investment is worth now, as shown: the value entered, plus money moved since. */
  const shown = existing ? currentValue(existing, state.txns) : null;
  const [valueText, setValueText] = useState(shown === null ? '' : money(shown));
  // A monthly SIP: the amount, the day, where it is paid from and when it starts.
  const [sipOn, setSipOn] = useState(!!existing?.sip);
  const [sipAmount, setSipAmount] = useState(existing?.sip ? money(existing.sip.amount) : '');
  const [sipDay, setSipDay] = useState(String(existing?.sip?.day ?? new Date().getDate()));
  const [sipFrom, setSipFrom] = useState(existing?.sip?.from ?? '');
  const [sipStart, setSipStart] = useState(() => new Date(existing?.sip?.since ?? new Date().setHours(0, 0, 0, 0)));
  const [opening, setOpening] = useState(existing?.opening ? money(existing.opening) : '');
  const [includeInTotal, setInclude] = useState(existing?.includeInTotal ?? true);
  const [archived, setArchived] = useState(existing?.archived ?? false);
  const [statementDay, setStatementDay] = useState(String(existing?.statementDay ?? 1));
  const [paymentDay, setPaymentDay] = useState(String(existing?.paymentDay ?? 15));
  const [limit, setLimit] = useState(existing?.creditLimit ? money(existing.creditLimit) : '');
  const currencies = [...new Set([currency, state.settings.baseCurrency, ...CURRENCIES])];
  // The money for a SIP comes from an ordinary account in the investment's currency.
  const payers = state.accounts.filter((a) => !a.archived && a.kind !== 'person' && a.kind !== 'investment' && a.currency === currency && a.id !== existing?.id);
  const payer = payers.find((a) => a.id === sipFrom) ?? payers.find((a) => a.kind === 'bank') ?? payers[0];

  const save = () => {
    const fail = (message: string) => Alert.alert('Check the details', message);
    if (!name.trim()) return fail('Enter an account name.');
    const openingMinor = opening.trim() ? parseAmount(opening, currency, separator) : 0;
    if (openingMinor === null) return fail('The opening balance is not a valid amount.');
    const limitMinor = limit.trim() ? parseAmount(limit, currency, separator) : 0;
    if (limitMinor === null || limitMinor < 0) return fail('The credit limit is not a valid amount.');
    const days = [Number(statementDay), Number(paymentDay)];
    if (kind === 'card' && !days.every((d) => Number.isInteger(d) && d >= 1 && d <= 31)) return fail('Days must be between 1 and 31.');
    let investment: Pick<Account, 'holding' | 'value' | 'valueAt'> = {};
    if (kind === 'investment') {
      const typed = valueText.trim();
      const worth = typed ? parseAmount(typed, currency, separator) : null;
      if (typed && (worth === null || worth < 0)) return fail('The current value is not a valid amount.');
      investment = { holding };
      if (worth !== null) {
        // Untouched, it keeps its date, so money moved since then still counts; a new value starts from now.
        investment = worth === shown && existing?.value !== undefined ? { holding, value: existing.value, valueAt: existing.valueAt } : { holding, value: worth, valueAt: Date.now() };
      }
    }
    let plan: Sip | undefined;
    if (kind === 'investment' && sipOn) {
      const instalment = parseAmount(sipAmount, currency, separator);
      if (instalment === null || instalment <= 0) return fail('Enter the SIP amount.');
      const day = Number(sipDay);
      if (!Number.isInteger(day) || day < 1 || day > 31) return fail('The SIP day must be between 1 and 31.');
      if (!payer) return fail(`Add an account that uses ${currency} to pay the SIP from.`);
      plan = { amount: instalment, day, from: payer.id, since: new Date(sipStart).setHours(0, 0, 0, 0), through: existing?.sip?.through ?? 0 };
    }
    const ok = update((s) =>
      upsert(s, 'accounts', {
        id: existing?.id ?? randomUUID(), name: name.trim(), kind, currency, opening: openingMinor, includeInTotal, archived,
        statementDay: kind === 'card' ? days[0] : 1, paymentDay: kind === 'card' ? days[1] : 15, creditLimit: kind === 'card' ? limitMinor : 0,
        ...investment,
        ...(plan ? { sip: plan } : {}),
        ...(kind === 'investment' && existing?.link ? { link: existing.link } : {}),
      }),
    );
    if (!ok) return;
    if (kind === 'card' && !archived && cardReminders) void allowReminders().catch(() => {});
    router.back();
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
        <Card><Field label="Name" value={name} onChangeText={setName} placeholder="e.g. Savings" maxLength={60} /></Card>
        <Card title="Type"><Chips value={kind} onChange={setKind} options={kinds.map((k) => ({ value: k, label: accountTitle(k), icon: accountIcon(k) }))} /></Card>
        <Card title="Currency"><Chips value={currency} onChange={setCurrency} disabled={used} options={currencies.map((c) => ({ value: c, label: c }))} /></Card>
        {used ? <Note>The currency is fixed because this account has transactions.</Note> : null}
        <Card>
          <Field label="Opening balance" value={opening} onChangeText={setOpening} keyboardType="numbers-and-punctuation" placeholder="0" />
          <Row title="Include in net worth"><Switch value={includeInTotal} onValueChange={setInclude} /></Row>
          {existing ? <Row title="Archived"><Switch value={archived} onValueChange={setArchived} /></Row> : null}
        </Card>
        {kind === 'investment' ? (
          <>
            <Card title="Holds">
              <Chips value={holding} onChange={setHolding} options={HOLDING_KINDS.map((k) => ({ value: k, label: HOLDING_TITLES[k], icon: holdingIcon(k) }))} />
              <Field label="Current value" value={valueText} onChangeText={setValueText} keyboardType="decimal-pad" placeholder="Optional" />
            </Card>
            <Note>Opening balance is what you had already invested before using the app. Money you invest later is recorded with Invest or withdraw. Enter the current value to see your gain; money you put in or take out afterwards is added to it automatically.</Note>
            <Card title="SIP">
              <Row title="Monthly SIP" subtitle="Records the investment each month">
                <Switch accessibilityLabel="Monthly SIP" value={sipOn} onValueChange={setSipOn} />
              </Row>
              {sipOn ? (
                <>
                  <Field label={`Amount (${currency})`} value={sipAmount} onChangeText={setSipAmount} keyboardType="decimal-pad" placeholder="0" />
                  <Field label="Day of the month" value={sipDay} onChangeText={setSipDay} keyboardType="number-pad" />
                  <Row title="Starts">
                    <DateTimePicker value={sipStart} mode="date" display="compact" onValueChange={(_, d) => setSipStart(d)} />
                  </Row>
                </>
              ) : null}
            </Card>
            {sipOn ? (
              <Card title="Paid from">
                {payers.length ? <Chips value={payer?.id ?? ''} onChange={setSipFrom} options={payers.map((a) => ({ value: a.id, label: a.name, icon: accountIcon(a.kind) }))} /> : <Row title={`No account uses ${currency} yet`} />}
              </Card>
            ) : null}
            {sipOn ? <Note>Each month's instalment is added as an investment on that day. Instalments from the start date until today are added when you save. If a month was skipped, delete that instalment from the transaction list.</Note> : null}
          </>
        ) : null}
        {kind === 'card' ? (
          <>
            <Card title="Credit card">
              <Field label="Statement day" value={statementDay} onChangeText={setStatementDay} keyboardType="number-pad" />
              <Field label="Payment due day" value={paymentDay} onChangeText={setPaymentDay} keyboardType="number-pad" />
              <Field label="Credit limit" value={limit} onChangeText={setLimit} keyboardType="decimal-pad" placeholder="Optional" />
            </Card>
            <Note>Enter money already owed as a negative opening balance. Day 31 means the last day of shorter months.</Note>
          </>
        ) : null}
        {existing && !used ? (
          <Button kind="danger" title="Delete account" onPress={() => confirm('Delete account?', 'This cannot be undone.', 'Delete', () => { if (update((s) => removeAccount(s, existing.id))) router.dismissTo('/accounts'); })} />
        ) : null}
      </Screen>
    </>
  );
}
