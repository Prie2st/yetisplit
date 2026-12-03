'use client';

import { useMemo, useState } from 'react';
import {
  Addr,
  Amount,
  Button,
  Card,
  CardTitle,
  ConnectGate,
  ErrorBanner,
  Field,
  Input,
  TxLink,
} from '@/components/ui';
import { COINS, coinInfo } from '@/lib/config';
import { isValidAddress, parseAmount, parsePercent } from '@/lib/format';
import { useBalance, useExecute } from '@/lib/hooks';
import { computePrizeAmounts, txSplitPrize } from '@/lib/yetisplit';

type Row = { address: string; role: string; percent: string };

const START: Row[] = [
  { address: '', role: 'Dev', percent: '40' },
  { address: '', role: 'Design', percent: '35' },
  { address: '', role: 'PM', percent: '25' },
];

export default function PrizePage() {
  return (
    <ConnectGate title="Connect to split a prize">
      <PrizeForm />
    </ConnectGate>
  );
}

function PrizeForm() {
  const [coinType, setCoinType] = useState(COINS[0].type);
  const [amountText, setAmountText] = useState('');
  const [label, setLabel] = useState('CLAY Hackathon III prize');
  const [rows, setRows] = useState<Row[]>(START);
  const [done, setDone] = useState<{ digest: string; rows: Row[]; amounts: bigint[] } | null>(null);
  const { execute, pending, error, clearError } = useExecute();
  const { data: balance } = useBalance(coinType);
  const { decimals, symbol } = coinInfo(coinType);

  const preview = useMemo(() => {
    try {
      const total = parseAmount(amountText || '0', decimals);
      const bps = rows.map((r) => parsePercent(r.percent || '0'));
      if (total <= 0n) return { total, bps, amounts: null, error: null };
      return { total, bps, amounts: computePrizeAmounts(total, bps), error: null };
    } catch (e) {
      return { total: 0n, bps: [], amounts: null, error: (e as Error).message };
    }
  }, [amountText, decimals, rows]);

  const sumPercent = rows.reduce((a, r) => a + (Number(r.percent) || 0), 0);
  const badAddress = rows.find((r) => !isValidAddress(r.address));
  const notEnough = balance !== undefined && preview.total > balance;
  const canSend = preview.amounts && !badAddress && !notEnough && label.trim();

  function update(i: number, patch: Partial<Row>) {
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }

  async function send() {
    if (!preview.amounts) return;
    const digest = await execute(
      'Splitting prize',
      txSplitPrize(coinType, preview.total, rows.map((r) => r.address.trim()), preview.bps, label.trim()),
    );
    if (digest) setDone({ digest, rows, amounts: preview.amounts });
  }

  if (done) {
    return (
      <Card className="settle-pop mx-auto max-w-lg text-center">
        <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-emerald-50 text-2xl">🏆</div>
        <p className="text-xl font-semibold">Prize split. Everyone is paid.</p>
        <p className="mb-5 text-sm text-muted">
          {label} · one transaction · <TxLink digest={done.digest} />
        </p>
        <ul className="mb-5 space-y-2 text-left">
          {done.rows.map((r, i) => (
            <li key={i} className="flex items-center justify-between rounded-xl bg-white px-3 py-2">
              <span className="flex items-center gap-2">
                <Addr address={r.address} />
                <span className="text-xs text-muted">{r.role} · {r.percent}%</span>
              </span>
              <Amount units={done.amounts[i]} coinType={coinType} className="text-gain" />
            </li>
          ))}
        </ul>
        <Button variant="secondary" onClick={() => setDone(null)}>
          Split another
        </Button>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Split a prize</h1>
      <p className="mb-6 text-sm text-muted">
        Send one amount to several people by percentage, all in one transaction.
      </p>
      <Card className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
          <Field label="What is it for?">
            <Input value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} />
          </Field>
          <Field label="Currency">
            <select
              value={coinType}
              onChange={(e) => setCoinType(e.target.value)}
              className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm outline-none focus:border-ice"
            >
              {COINS.map((c) => (
                <option key={c.type} value={c.type}>
                  {c.symbol}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field
          label={`Total amount (${symbol})`}
          hint={balance !== undefined ? <>In your wallet: <Amount units={balance} coinType={coinType} /></> : null}
        >
          <Input inputMode="decimal" className="num text-lg" placeholder="1500.00" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
        </Field>

        <div>
          <CardTitle
            aside={
              <Button variant="ghost" className="py-1 text-xs" onClick={() => setRows([...rows, { address: '', role: '', percent: '' }])}>
                + Add recipient
              </Button>
            }
          >
            Recipients
          </CardTitle>
          <ul className="space-y-2">
            {rows.map((r, i) => (
              <li key={i} className="grid grid-cols-[1fr_76px_auto_auto] items-center gap-2 rounded-xl border border-line p-2 sm:grid-cols-[1fr_110px_90px_130px_auto] sm:border-0 sm:p-0">
                <Input
                  placeholder="0x… address"
                  className={`num col-span-4 text-xs sm:col-span-1 ${r.address && !isValidAddress(r.address) ? 'border-rose-300' : ''}`}
                  value={r.address}
                  onChange={(e) => update(i, { address: e.target.value })}
                />
                <Input placeholder="Role" value={r.role} onChange={(e) => update(i, { role: e.target.value })} />
                <div className="relative">
                  <Input inputMode="decimal" className="num pr-6 text-right" value={r.percent} onChange={(e) => update(i, { percent: e.target.value })} />
                  <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted">%</span>
                </div>
                <span className="text-right text-xs sm:text-sm">
                  {preview.amounts ? <Amount units={preview.amounts[i]} coinType={coinType} /> : '—'}
                </span>
                <button
                  className="px-1 text-slate-300 hover:text-owe disabled:opacity-30"
                  disabled={rows.length === 1}
                  onClick={() => setRows(rows.filter((_, j) => j !== i))}
                  aria-label="Remove recipient"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <p className={`mt-2 text-right text-xs ${Math.abs(sumPercent - 100) < 0.001 ? 'text-gain' : 'text-muted'}`}>
            Total {sumPercent.toFixed(2)}% of 100%
          </p>
        </div>

        {preview.error && amountText && <p className="text-sm text-owe">{preview.error}</p>}
        {notEnough && <p className="text-sm text-owe">Not enough {symbol} in your wallet.</p>}
        <ErrorBanner message={error} onClose={clearError} />
        <Button variant="ice" className="w-full py-3 text-base" disabled={!canSend} loading={Boolean(pending)} onClick={send}>
          {pending ?? 'Split the prize ❄'}
        </Button>
        <p className="text-center text-xs text-muted">
          Any rounding remainder goes to the last recipient. Everyone receives their share in the same transaction.
        </p>
      </Card>
    </div>
  );
}
