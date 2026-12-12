import { router, Stack, useLocalSearchParams } from 'expo-router';
import { currentValue, gainLabel } from '../../core/investments';
import { daysOld, formatPrice, STALE_DAYS, unitsText } from '../../core/prices';
import { nextSip, ordinal, sipSource } from '../../core/sip';
import { balance, cardStatement, endOfDay } from '../../core/ledger';
import { isOverdue, loanStatus } from '../../core/loans';
import { format } from '../../core/money';
import { usePreferences } from '../../data/preferences';
import { usePriceErrors } from '../../data/prices';
import { allowReminders, useRemindersBlocked } from '../../data/reminders';
import { useLedger } from '../../data/store';
import { Button, Card, Note, Row, Screen, useTheme } from '../../ui/kit';
import { TxnRow } from '../../ui/TxnRow';

const date = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export default function AccountDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { state, accounts } = useLedger();
  const theme = useTheme();
  const { cardReminders, livePrices } = usePreferences();
  const priceErrors = usePriceErrors();
  const blocked = useRemindersBlocked();
  const account = accounts.get(id);
  if (!account) return <Screen><Note>This account no longer exists.</Note></Screen>;

  const money = (v: number) => format(v, account.currency);
  const history = state.txns.filter((t) => t.accountId === id || t.toAccountId === id).sort((a, b) => b.date - a.date);
  const current = balance(account, state.txns, endOfDay(Date.now()));
  const card = account.kind === 'card' ? cardStatement(account, state.txns) : null;
  const loan = account.kind === 'person' ? loanStatus(account, state.txns) : null;
  const fund = account.kind === 'investment';
  const worth = fund ? currentValue(account, state.txns) : null;
  const payer = fund ? sipSource(state, account) : null;
  const upcoming = fund && account.sip && payer ? nextSip(account.sip) : null;

  return (
    <Screen>
      <Stack.Screen options={{ title: account.name }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="pencil" accessibilityLabel="Edit account" onPress={() => router.push({ pathname: '/account-form', params: { id } })} />
      </Stack.Toolbar>
      <Card>
        {loan ? <Row title={current > 0 ? 'Owes you' : current < 0 ? 'You owe' : 'Settled'} value={money(Math.abs(current))} valueColor={current > 0 ? theme.income : current < 0 ? theme.expense : undefined} /> : <Row title={fund ? 'Invested' : 'Balance today'} value={money(current)} />}
        {worth !== null ? <Row title="Current value" subtitle={account.valueAt ? `${account.link && livePrices ? 'Priced' : 'Entered'} ${date(account.valueAt)}, plus money moved since` : undefined} value={money(worth)} /> : null}
        {worth !== null ? <Row title="Gain" value={gainLabel(worth - current, current, account.currency)} valueColor={worth > current ? theme.income : worth < current ? theme.expense : undefined} /> : null}
        {card && account.creditLimit > 0 ? <Row title="Available credit" value={money(account.creditLimit + Math.min(current, 0))} /> : null}
      </Card>
      {fund && account.link ? (
        <Card title="Live price">
          <Row
            icon={priceErrors[id] ? 'cloud-offline' : 'cloud-done'}
            title={account.link.name}
            subtitle={`${unitsText(account.link.held ?? account.link.units)} ${account.link.source === 'mfapi' ? 'units' : 'shares'}${account.link.price && account.link.priceDay ? ` · ${formatPrice(account.link.price, account.currency)} on ${date(new Date(`${account.link.priceDay}T12:00:00`).getTime())}` : ' · not priced yet'}`}
          />
        </Card>
      ) : null}
      {fund && account.link && !livePrices ? <Note warn>Live prices are off, so this value only changes when you update it. Turn them on in Settings.</Note> : null}
      {fund && account.link && priceErrors[id] ? <Note warn>Could not update the price: {priceErrors[id]}</Note> : null}
      {fund && account.link?.priceDay && daysOld(account.link.priceDay) >= STALE_DAYS ? <Note warn>No price since {date(new Date(`${account.link.priceDay}T12:00:00`).getTime())}. This fund or stock may have closed, merged or stopped trading.</Note> : null}
      {fund && account.sip ? (
        <Card title="SIP">
          <Row
            title={`Monthly on the ${ordinal(account.sip.day)}`}
            subtitle={payer ? `From ${payer.name}${upcoming ? ` · next ${date(upcoming)}` : ''}` : 'Paused: the account it is paid from is closed or missing. Edit the account to choose another.'}
            value={money(account.sip.amount)}
            valueColor={payer ? undefined : theme.warn}
          />
        </Card>
      ) : null}
      {loan && loan.open.length ? (
        <Card title="Still to be returned">
          {loan.open.map((due) => (
            <Row key={due.txnId} title={due.dueDate === null ? 'No due date' : `${isOverdue(due.dueDate) ? 'Overdue since' : 'Due'} ${date(due.dueDate)}`} subtitle={`From ${date(due.date)}`} value={money(due.amount)} valueColor={due.dueDate !== null && isOverdue(due.dueDate) ? theme.danger : undefined} onPress={() => router.push({ pathname: '/txn', params: { id: due.txnId } })} />
          ))}
        </Card>
      ) : null}
      {loan && current !== 0 ? <Button title="Record repayment" onPress={() => router.push({ pathname: '/loan', params: { repay: id } })} /> : null}
      {fund && !account.archived ? <Button title="Invest" onPress={() => router.push({ pathname: '/invest', params: { account: id } })} /> : null}
      {fund && !account.archived ? <Button kind="plain" title="Withdraw" onPress={() => router.push({ pathname: '/invest', params: { account: id, type: 'withdraw' } })} /> : null}
      {fund ? <Button kind="plain" title={account.link ? 'Edit live price' : 'Link live price'} onPress={() => router.push({ pathname: '/price-link', params: { id } })} /> : null}
      {fund && !(account.link && livePrices) ? <Button kind="plain" title={worth === null ? 'Add current value' : 'Update current value'} onPress={() => router.push({ pathname: '/account-form', params: { id } })} /> : null}
      {loan ? <Button kind="plain" title="Lend or borrow more" onPress={() => router.push({ pathname: '/loan', params: { person: id, type: current < 0 ? 'borrow' : 'lend' } })} /> : null}
      {card ? (
        <Card title="Card statement">
          <Row title="Last statement" subtitle={`Closed ${date(card.closeDate)}`} value={money(card.statementAmount)} />
          <Row title="Still to pay" subtitle={`Due ${date(card.dueDate)}`} value={money(card.remaining)} />
          <Row title="New charges" subtitle={`Next statement ${date(card.nextCloseDate)}`} value={money(card.newCharges)} />
          {cardReminders && blocked && !account.archived ? <Row icon="notifications-off" title="Turn on payment reminders" subtitle="Notifications aren't allowed yet" onPress={() => void allowReminders().catch(() => {})} /> : null}
        </Card>
      ) : null}
      {card && card.remaining > 0 ? (
        <Button title="Record card payment" onPress={() => router.push({ pathname: '/txn', params: { payTo: id, amount: String(card.remaining) } })} />
      ) : null}
      <Card title="Transactions">
        {history.slice(0, 200).map((t) => <TxnRow key={t.id} txn={t} showDate />)}
        {history.length === 0 ? <Row title="No transactions yet" /> : null}
      </Card>
      {history.length > 200 ? <Note>Showing the latest 200. Export CSV for the full history.</Note> : null}
    </Screen>
  );
}
