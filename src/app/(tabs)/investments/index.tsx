import { router, Stack } from 'expo-router';
import { BROKERS, gainLabel, holdingTitle, investments, marketName } from '../../../core/investments';
import { format } from '../../../core/money';
import { multiCurrency } from '../../../data/features';
import { usePreferences } from '../../../data/preferences';
import { usePriceErrors } from '../../../data/prices';
import { useLedger } from '../../../data/store';
import { holdingIcon } from '../../../ui/accounts';
import { Button, Card, Note, Row, Screen, useTheme } from '../../../ui/kit';
import { SummaryRow } from '../../../ui/TxnRow';

/** Stocks, mutual funds and other investments, with each country kept apart in its own currency. */
export default function Investments() {
  const { state } = useLedger();
  const theme = useTheme();
  const { livePrices } = usePreferences();
  const priceErrors = usePriceErrors();
  const markets = investments(state);
  const linked = state.accounts.some((a) => a.kind === 'investment' && !a.archived && a.link);
  /** Starts a new investment, filled in with the usual broker for that country when there is one. */
  const add = (currency?: string, preset?: { name: string; holding: string }) => router.push({ pathname: '/account-form', params: { kind: 'investment', ...(currency ? { currency } : {}), ...(preset ?? (currency && BROKERS[currency]) ?? {}) } });
  const colour = (gain: number) => (gain > 0 ? theme.income : gain < 0 ? theme.expense : undefined);

  return (
    <>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="plus" accessibilityLabel="Add investment" onPress={() => add()} />
      </Stack.Toolbar>
      <Screen>
        {markets.map((market) => (
          <Card key={market.currency} title={`${market.name} · ${market.currency}`}>
            <SummaryRow items={[
              { label: 'Invested', value: format(market.invested, market.currency) },
              ...(market.valued ? [
                { label: 'Value now', value: format(market.value, market.currency) },
                { label: 'Gain', value: gainLabel(market.gain, market.invested, market.currency), color: colour(market.gain) },
              ] : []),
            ]} />
            {market.holdings.map(({ account, invested, value, gain }) => (
              <Row
                key={account.id}
                icon={holdingIcon(account.holding)}
                title={account.name}
                subtitle={[holdingTitle(account.holding), value === null ? 'No value yet' : `Worth ${format(value, account.currency)}`, gain === null ? '' : gainLabel(gain, invested, account.currency), account.sip ? `SIP ${format(account.sip.amount, account.currency)} a month` : '', account.link ? (livePrices ? (priceErrors[account.id] ? 'Price not updating' : 'Live price') : '') : 'Tap to add live price'].filter(Boolean).join(' · ')}
                value={format(invested, account.currency)}
                onPress={() => router.push({ pathname: '/account/[id]', params: { id: account.id } })}
              />
            ))}
          </Card>
        ))}
        {markets.length === 0 ? <Note>Track the money you put into stocks, mutual funds and ETFs. Each country keeps its own currency and its own totals, so Singapore and India are never mixed.</Note> : null}
        {markets.length ? <Button title="Invest or withdraw" onPress={() => router.push('/invest')} /> : null}
        {linked && !livePrices ? <Note warn>Live prices are off, so linked investments won't update by themselves. Turn them on under Settings, Investments.</Note> : null}
        <Card title="Add an investment">
          {multiCurrency ? (
            <>
              <Row icon="add-circle" title="Moomoo" subtitle="Singapore · SGD" onPress={() => add('SGD')} />
              <Row icon="add-circle" title="Groww" subtitle="India mutual funds · INR" onPress={() => add('INR')} />
              <Row icon="add-circle" title="India stocks" subtitle="NSE / BSE · INR" onPress={() => add('INR', { name: 'India stocks', holding: 'stock' })} />
              <Row icon="add-circle" title="US stocks" subtitle="United States · USD" onPress={() => add('USD')} />
              <Row icon="add-circle" title="Another broker or country" onPress={() => add()} />
            </>
          ) : (
            <Row icon="add-circle" title={BROKERS[state.settings.baseCurrency]?.name ?? 'New investment'} subtitle={`${marketName(state.settings.baseCurrency)} · ${state.settings.baseCurrency}`} onPress={() => add(state.settings.baseCurrency)} />
          )}
        </Card>
        <Note>Invested is the money you put in, less what you took out. Enter a current value on an investment to see your gain; money you put in or take out afterwards is added to it automatically. An investment with no value is counted at what you put in.</Note>
      </Screen>
    </>
  );
}
