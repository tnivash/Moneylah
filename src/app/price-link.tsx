import { useEffect, useState } from 'react';
import { Alert, Switch } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { applyQuote, daysOld, formatPrice, STALE_DAYS, unitsText, worth, type Found } from '../core/prices';
import { format } from '../core/money';
import type { PriceLink, PriceSource } from '../core/types';
import { findPrice, searchFunds, searchStocks } from '../data/prices';
import { setPreferences, usePreferences } from '../data/preferences';
import { useLedger } from '../data/store';
import { Button, Card, decimalSeparator, Field, Note, Row, Screen, Segmented } from '../ui/kit';

const dayText = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** Ties an investment to a fund or stock, so its value follows the price on the internet. */
export default function PriceLinkForm() {
  const params = useLocalSearchParams<{ id?: string }>();
  const { state, update, accounts } = useLedger();
  const { livePrices } = usePreferences();
  const separator = decimalSeparator();
  const account = params.id ? accounts.get(params.id) : undefined;
  const existing = account?.link;

  const [source, setSource] = useState<PriceSource>(existing?.source ?? (account?.currency === 'INR' && account.holding === 'fund' ? 'mfapi' : 'yahoo'));
  const [code, setCode] = useState(existing?.code ?? '');
  const [name, setName] = useState(existing?.name ?? '');
  const [unitsInput, setUnitsInput] = useState(existing ? unitsText(existing.held ?? existing.units) : '');
  // A new link starts by searching for the investment's own name, so the right fund or stock is usually already listed.
  const [query, setQuery] = useState(existing ? '' : (account?.name ?? ''));
  const [results, setResults] = useState<{ code: string; name: string; exchange?: string }[]>([]);
  const [found, setFound] = useState<Found | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  // Funds matching the name typed, a moment after typing stops.
  useEffect(() => {
    if (query.trim().length < 3) { setResults([]); return; }
    let current = true;
    const timer = setTimeout(() => {
      (source === 'mfapi' ? searchFunds(query) : searchStocks(query)).then((list) => { if (current) { setResults(list); setProblem(''); } }, () => { if (current) setProblem('Could not search. Check your internet connection.'); });
    }, 500);
    return () => { current = false; clearTimeout(timer); };
  }, [query, source]);

  if (!account || account.kind !== 'investment') return <Screen><Note>This investment no longer exists.</Note></Screen>;

  // Units may have more decimals than money does, so they are read as plain numbers.
  const typedUnits = (() => {
    const n = Number(unitsInput.trim().replace(separator, '.'));
    return unitsInput.trim() && Number.isFinite(n) && n >= 0 ? n : null;
  })();
  const quote = found?.quote;
  const stale = quote ? daysOld(quote.day) >= STALE_DAYS : false;

  const choose = (next: PriceSource) => { setSource(next); setCode(''); setName(''); setFound(null); setProblem(''); setResults([]); setQuery(existing ? '' : (account?.name ?? '')); };

  const check = async () => {
    const wanted = code.trim();
    if (!wanted) return setProblem(source === 'mfapi' ? 'Search for a fund and choose it first.' : 'Enter the stock symbol first.');
    if (source === 'mfapi' && account.currency !== 'INR') return setProblem(`Indian mutual fund prices are in INR, but this investment uses ${account.currency}.`);
    setBusy(true);
    setProblem('');
    setFound(null);
    try {
      const result = await findPrice(source, wanted, null);
      if (result.quote.currency !== null && result.quote.currency !== account.currency) setProblem(`The price is in ${result.quote.currency}, but this investment uses ${account.currency}.`);
      else { setFound(result); if (!name && result.quote.name) setName(result.quote.name); }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    const fail = (message: string) => Alert.alert('Check the details', message);
    const wanted = code.trim();
    if (!wanted) return fail(source === 'mfapi' ? 'Choose a fund.' : 'Enter the stock symbol.');
    if (source === 'mfapi' && account.currency !== 'INR') return fail(`Indian mutual fund prices are in INR, but this investment uses ${account.currency}.`);
    if (typedUnits === null || typedUnits <= 0) return fail(`Enter how many ${source === 'mfapi' ? 'units' : 'shares'} you hold.`);
    const now = Date.now();
    const same = existing && existing.source === source && existing.code === wanted && Number(unitsText(existing.held ?? existing.units)) === typedUnits;
    const label = name.trim() || found?.quote.name || wanted;
    try {
      update((s) => {
        const current = s.accounts.find((a) => a.id === account.id);
        if (!current) return s;
        const link: PriceLink = same ? { ...existing, name: label } : { source, code: wanted, name: label, units: typedUnits, unitsAt: now };
        // A price just checked sets the value now, rather than waiting for the next lookup.
        const next = found && !same ? applyQuote({ ...current, link }, s.txns, found, now) : { ...current, link };
        return { ...s, accounts: s.accounts.map((a) => (a.id === account.id ? next : a)) };
      });
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
    router.back();
  };

  const remove = () =>
    Alert.alert('Remove live price?', 'The value stays as it is now, and you can update it by hand.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => { update((s) => ({ ...s, accounts: s.accounts.map((a) => { if (a.id !== account.id) return a; const { link: _gone, ...rest } = a; return rest; }) })); router.back(); } },
    ]);

  return (
    <>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel="Cancel" onPress={() => router.back()} />
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="checkmark" variant="prominent" accessibilityLabel="Save" onPress={save} />
      </Stack.Toolbar>
      <Screen>
        <Stack.Screen options={{ title: `${account.name}: live price` }} />
        <Card>
          <Row title="Live prices" subtitle="Looks up prices when the app opens">
            <Switch accessibilityLabel="Live prices" value={livePrices} onValueChange={(on) => setPreferences({ livePrices: on })} />
          </Row>
        </Card>
        {livePrices ? null : <Note warn>Live prices are off, so this investment's value won't update by itself. Turn them on above.</Note>}
        <Segmented value={source} onChange={choose} options={[{ value: 'mfapi', label: 'India mutual fund' }, { value: 'yahoo', label: 'Stock or ETF' }]} />
        {source === 'mfapi' ? (
          <>
          <Card title="Fund">
            <Field label="Search by name" value={query} onChangeText={setQuery} placeholder="e.g. Nifty 50 index" autoCapitalize="none" autoCorrect={false} />
            {results.map((r) => (
              <Row key={r.code} title={r.name} subtitle={`Code ${r.code}`} onPress={() => { setCode(r.code); setName(r.name); setResults([]); setQuery(''); setFound(null); setProblem(''); }} />
            ))}
            {code ? <Row icon="checkmark-circle" title={name || `Fund ${code}`} subtitle={`Code ${code}`} /> : null}
          </Card>
          <Note>Looking for a stock or ETF, not a mutual fund? Choose Stock or ETF above.</Note>
          </>
        ) : (
          <>
            <Card title="Stock or ETF">
              <Field label="Search by name" value={query} onChangeText={setQuery} placeholder="e.g. Tata Steel" autoCapitalize="none" autoCorrect={false} />
              {results.map((r) => (
                <Row key={r.code} title={r.name} subtitle={`${r.code}${r.exchange ? ` · ${r.exchange}` : ''}`} onPress={() => { setCode(r.code); setName(r.name); setResults([]); setQuery(''); setFound(null); setProblem(''); }} />
              ))}
              <Field label="Symbol" value={code} onChangeText={(v) => { setCode(v.trim().toUpperCase()); setFound(null); setProblem(''); }} placeholder="e.g. D05.SI" autoCapitalize="characters" autoCorrect={false} />
            </Card>
            <Note>Search by name, or type a symbol. Singapore stocks end in .SI (D05.SI). India's NSE stocks end in .NS (RELIANCE.NS) and BSE in .BO. US stocks need no ending (AAPL). The price must be in {account.currency}.</Note>
          </>
        )}
        <Card>
          <Field label={source === 'mfapi' ? 'Units held' : 'Shares held'} value={unitsInput} onChangeText={setUnitsInput} keyboardType="decimal-pad" placeholder="0" />
        </Card>
        <Button title={busy ? 'Checking…' : 'Check price'} onPress={() => { if (!busy) void check(); }} />
        {problem ? <Note warn>{problem}</Note> : null}
        {quote ? (
          <Card title="Price found">
            <Row title={quote.name || code} subtitle={`${dayText(quote.day)} · ${source === 'mfapi' ? 'Net asset value' : 'Last price'}`} value={formatPrice(quote.price, account.currency)} />
            {typedUnits !== null && typedUnits > 0 ? <Row title={`${unitsText(typedUnits)} ${source === 'mfapi' ? 'units' : 'shares'} are worth`} value={format(worth(typedUnits, quote.price, account.currency), account.currency)} /> : null}
          </Card>
        ) : null}
        {stale && quote ? <Note warn>No price since {dayText(quote.day)}. This fund or stock may have closed, merged or stopped trading, so its value won't change.</Note> : null}
        <Note>Only the {source === 'mfapi' ? 'fund code' : 'symbol'} is sent. Enter the {source === 'mfapi' ? 'units' : 'shares'} you hold now, from your broker. Money you put in or take out afterwards, including a SIP, is turned into {source === 'mfapi' ? 'units' : 'shares'} at that day's price.</Note>
        {existing ? <Button kind="danger" title="Remove live price" onPress={remove} /> : null}
      </Screen>
    </>
  );
}
