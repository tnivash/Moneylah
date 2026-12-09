import { Fragment } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { byType, gainLabel, holdingTitle, investmentFlows, investments, monthlySip, signedMoney } from '../core/investments';
import { shift, type Period } from '../core/ledger';
import { format } from '../core/money';
import { useLedger } from '../data/store';
import { holdingIcon } from './accounts';
import { Donut, PALETTE, Trend } from './Charts';
import { Card, Note, Row, useTheme } from './kit';
import { shortLabel } from './periods';
import { SummaryRow } from './TxnRow';

const SIX = [-5, -4, -3, -2, -1, 0];

/** Statistics for investments in the chosen period, with each country kept apart in its own currency. */
export function InvestmentStats({ period }: { period: Period }) {
  const { state } = useLedger();
  const theme = useTheme();
  const markets = investments(state);
  if (!markets.length) return <Note>No investments yet. Add one in the Investments tab to see how much you put in and how it is doing.</Note>;

  const flows = investmentFlows(state, period);
  const history = SIX.map((n) => {
    const p = shift(period, n);
    return { label: shortLabel(p), flows: investmentFlows(state, p) };
  });

  return (
    <>
      {markets.map((market) => {
        const money = (v: number) => format(v, market.currency);
        const flow = flows.get(market.currency) ?? { putIn: 0, takenOut: 0 };
        const net = flow.putIn - flow.takenOut;
        const sip = monthlySip(state, market);
        const shares = market.holdings.map((h) => ({ ...h, amount: h.value ?? h.invested })).filter((h) => h.amount > 0).sort((a, b) => b.amount - a.amount);
        const total = shares.reduce((a, h) => a + h.amount, 0);
        const types = byType(market);
        const trend = history.map((h) => ({ label: h.label, income: h.flows.get(market.currency)?.putIn ?? 0, expense: h.flows.get(market.currency)?.takenOut ?? 0 }));
        const percent = (amount: number) => `${Math.round((amount / total) * 100)}%`;
        return (
          <Fragment key={market.currency}>
            <Card title={`${market.name} · ${market.currency}`}>
              <SummaryRow items={[
                { label: 'Put in', value: money(flow.putIn), color: theme.income },
                { label: 'Taken out', value: money(flow.takenOut), color: theme.expense },
                { label: 'Net', value: signedMoney(net, market.currency) },
              ]} />
              <Row title="Invested to date" value={money(market.invested)} />
              {market.valued ? <Row title="Value now" value={money(market.value)} /> : null}
              {market.valued ? <Row title="Gain" value={gainLabel(market.gain, market.invested, market.currency)} valueColor={market.gain > 0 ? theme.income : market.gain < 0 ? theme.expense : undefined} /> : null}
              {sip > 0 ? <Row icon="calendar" title="SIP each month" value={money(sip)} /> : null}
            </Card>
            {total > 0 ? (
              <Card title="Where it is">
                <Donut values={shares.map((h) => h.amount)} label={money(total)} />
                {shares.map((h, i) => (
                  <Row
                    key={h.account.id}
                    icon={holdingIcon(h.account.holding)}
                    title={h.account.name}
                    subtitle={[percent(h.amount), holdingTitle(h.account.holding), h.gain === null ? '' : gainLabel(h.gain, h.invested, market.currency)].filter(Boolean).join(' · ')}
                    value={money(h.amount)}
                    onPress={() => router.push({ pathname: '/account/[id]', params: { id: h.account.id } })}>
                    <Dot color={PALETTE[i % PALETTE.length]} />
                  </Row>
                ))}
              </Card>
            ) : null}
            {types.length > 1 ? (
              <Card title="By type">
                {types.map((share) => (
                  <Row key={share.title} icon={holdingIcon(share.kind ?? undefined)} title={share.title} subtitle={percent(share.amount)} value={money(share.amount)} />
                ))}
              </Card>
            ) : null}
            <Card title="Money put in, last six periods"><Trend data={trend} names={['Put in', 'Taken out']} /></Card>
          </Fragment>
        );
      })}
      <Note>Values count an investment at its current value, or at what you put in if you haven't entered one. Moving money between two investments isn't counted as putting in or taking out.</Note>
    </>
  );
}

function Dot({ color }: { color: string }) {
  return <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />;
}
