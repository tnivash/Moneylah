import { useState } from 'react';
import { Alert } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import DateTimePicker from '@react-native-community/datetimepicker';
import { randomUUID } from 'expo-crypto';
import { upsert } from '../core/actions';
import { holdingTitle } from '../core/investments';
import { parseAmount } from '../core/money';
import type { Txn } from '../core/types';
import { pickerLocale } from '../data/preferences';
import { useLedger } from '../data/store';
import { accountIcon, holdingIcon } from '../ui/accounts';
import { Button, Card, Chips, decimalSeparator, Field, Note, Row, Screen, Segmented } from '../ui/kit';

/** Puts money into an investment, or takes it out: a transfer between one of your accounts and the investment. */
export default function InvestForm() {
  const params = useLocalSearchParams<{ account?: string; type?: 'invest' | 'withdraw' }>();
  const { state, update, accounts, converter } = useLedger();
  const separator = decimalSeparator();
  const holdings = state.accounts.filter((a) => a.kind === 'investment' && !a.archived);

  const [type, setType] = useState<'invest' | 'withdraw'>(params.type === 'withdraw' ? 'withdraw' : 'invest');
  const [holdingId, setHoldingId] = useState(() => (params.account && accounts.get(params.account)?.kind === 'investment' ? params.account : (holdings[0]?.id ?? '')));
  const holding = holdings.find((a) => a.id === holdingId) ?? holdings[0];
  // An investment has one currency, so the money account must use it too. Moving money between currencies is a Transfer.
  const money = state.accounts.filter((a) => !a.archived && a.kind !== 'person' && a.kind !== 'investment' && a.currency === holding?.currency);
  const [picked, setAccountId] = useState(() => money.find((a) => a.kind === 'bank')?.id ?? money[0]?.id ?? '');
  const mine = money.find((a) => a.id === picked) ?? money.find((a) => a.kind === 'bank') ?? money[0];
  const currency = holding?.currency ?? state.settings.baseCurrency;
  const [amountText, setAmountText] = useState('');
  const [date, setDate] = useState(() => new Date());
  const [note, setNote] = useState('');
  const investing = type === 'invest';

  const save = () => {
    const fail = (message: string) => Alert.alert('Check the details', message);
    if (!holding) return fail('Add an investment first.');
    if (!mine) return fail(`Add an account that uses ${currency} first.`);
    const amount = parseAmount(amountText, currency, separator);
    if (amount === null || amount <= 0) return fail('Enter an amount greater than zero.');
    const value = converter.convert(amount, currency);
    const txn: Txn = {
      id: randomUUID(), kind: 'transfer', date: date.getTime(), amount, toAmount: amount,
      // Without a rate the value isn't known yet, so it is worked out once a rate is added.
      baseAmount: value ?? amount, baseCurrency: value === null ? currency : converter.base, note: note.trim(),
      accountId: investing ? mine.id : holding.id, toAccountId: investing ? holding.id : mine.id, categoryId: null,
    };
    if (update((s) => upsert(s, 'txns', txn))) router.back();
  };

  if (!holding) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Invest or withdraw' }} />
        <Note>Add an investment first, such as a stock account or a mutual fund, then record the money you put in.</Note>
        <Button title="Add an investment" onPress={() => router.replace({ pathname: '/account-form', params: { kind: 'investment' } })} />
      </Screen>
    );
  }

  return (
    <>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel="Cancel" onPress={() => router.back()} />
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="checkmark" variant="prominent" accessibilityLabel="Save" onPress={save} />
      </Stack.Toolbar>
      <Screen>
        <Stack.Screen options={{ title: investing ? 'Invest' : 'Withdraw' }} />
        <Segmented value={type} onChange={setType} options={[{ value: 'invest', label: 'Invest' }, { value: 'withdraw', label: 'Withdraw' }]} />
        <Card title={investing ? 'Into' : 'From'}>
          <Chips value={holding.id} onChange={setHoldingId} options={holdings.map((a) => ({ value: a.id, label: `${a.name} (${a.currency})`, icon: holdingIcon(a.holding) }))} />
        </Card>
        <Card>
          <Field label={`Amount (${currency})`} value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" placeholder="0" autoFocus />
          <Row title="Date">
            <DateTimePicker value={date} mode="datetime" display="compact" locale={pickerLocale()} onValueChange={(_, d) => setDate(d)} />
          </Row>
        </Card>
        <Card title={investing ? 'Paid from' : 'Received into'}>
          {money.length ? <Chips value={mine?.id ?? ''} onChange={setAccountId} options={money.map((a) => ({ value: a.id, label: `${a.name} (${a.currency})`, icon: accountIcon(a.kind) }))} /> : <Row title={`No account uses ${currency} yet`} />}
        </Card>
        {investing && holding.currency === 'USD' ? <Button kind="plain" title="Pay from a Singapore dollar account" onPress={() => router.replace({ pathname: '/txn', params: { payTo: holding.id } })} /> : null}
        <Card><Field label="Note" value={note} onChangeText={setNote} placeholder="Optional" maxLength={500} /></Card>
        <Note>{holdingTitle(holding.holding)} in {currency}. This moves money between accounts. It doesn't count as income or spending.</Note>
      </Screen>
    </>
  );
}
