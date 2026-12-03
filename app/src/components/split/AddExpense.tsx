'use client';

import { useCurrentAccount, useCurrentClient } from '@mysten/dapp-kit-react';
import { useMemo, useState } from 'react';
import { ReceiptPicker } from '@/components/Receipt';
import { Amount, Button, Card, CardTitle, ErrorBanner, Field, Input } from '@/components/ui';
import { coinInfo } from '@/lib/config';
import { parseAmount, parsePercent, shortAddress } from '@/lib/format';
import { useExecute } from '@/lib/hooks';
import { useNames } from '@/lib/names';
import { encryptAndUpload } from '@/lib/receipts';
import { SplitMode, computeShares, txAddExpense, type RoomData } from '@/lib/yetisplit';

const MODES = [
  { value: SplitMode.Equal, label: 'Equal' },
  { value: SplitMode.Exact, label: 'Exact amounts' },
  { value: SplitMode.Percent, label: 'Percentages' },
];

export function AddExpense({ room, onDone }: { room: RoomData; onDone: () => void }) {
  const account = useCurrentAccount();
  const { nameOf } = useNames();
  const { decimals, symbol } = coinInfo(room.coinType);
  const { execute, pending, error, clearError } = useExecute();

  const memberAddrs = room.members.map((m) => m.address);
  const [payer, setPayer] = useState(
    memberAddrs.find((a) => a.toLowerCase() === account?.address.toLowerCase()) ?? memberAddrs[0],
  );
  const [amountText, setAmountText] = useState('');
  const [description, setDescription] = useState('');
  const [mode, setMode] = useState<number>(SplitMode.Equal);
  const [included, setIncluded] = useState<Set<string>>(() => new Set(memberAddrs));
  const [values, setValues] = useState<Record<string, string>>({});
  const [receipt, setReceipt] = useState<File | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const client = useCurrentClient();

  const participants = memberAddrs.filter((a) => included.has(a));
  const label = (a: string) =>
    a.toLowerCase() === account?.address.toLowerCase() ? 'You' : (nameOf(a) ?? shortAddress(a));

  // Live preview of who owes what, with the same rules as the contract.
  const preview = useMemo(() => {
    try {
      const amount = parseAmount(amountText || '0', decimals);
      if (amount <= 0n) return { error: null, shares: null, amount, chainValues: [] as bigint[] };
      const chainValues =
        mode === SplitMode.Exact
          ? participants.map((p) => parseAmount(values[p] || '0', decimals))
          : mode === SplitMode.Percent
            ? participants.map((p) => BigInt(parsePercent(values[p] || '0')))
            : [];
      const shares = computeShares(amount, participants.length, mode, chainValues);
      return { error: null, shares, amount, chainValues };
    } catch (e) {
      return { error: (e as Error).message, shares: null, amount: 0n, chainValues: [] as bigint[] };
    }
  }, [amountText, decimals, mode, participants, values]);

  async function submit() {
    if (!description.trim()) return;
    if (!preview.shares || !account) return;
    let receiptBlob: string | null = null;
    if (receipt) {
      setUploadError(null);
      try {
        receiptBlob = await encryptAndUpload(client, account.address, room.id, receipt, setStep);
      } catch (e) {
        setUploadError((e as Error).message);
        setStep(null);
        return;
      }
      setStep(null);
    }
    const digest = await execute(
      'Adding expense',
      txAddExpense(room, {
        payer,
        amount: preview.amount,
        description: description.trim(),
        participants,
        mode,
        values: preview.chainValues,
        receiptBlob,
      }),
    );
    if (digest) onDone();
  }

  function splitEvenly() {
    if (mode !== SplitMode.Percent || participants.length === 0) return;
    const each = Math.floor(10_000 / participants.length);
    const rest = 10_000 - each * participants.length;
    const next: Record<string, string> = {};
    participants.forEach((p, i) => (next[p] = String((each + (i === 0 ? rest : 0)) / 100)));
    setValues(next);
  }

  const sumPercent =
    mode === SplitMode.Percent
      ? participants.reduce((a, p) => a + (Number(values[p]) || 0), 0)
      : 0;

  return (
    <Card className="settle-pop">
      <CardTitle aside={<Button variant="ghost" onClick={onDone}>Cancel</Button>}>Add expense</CardTitle>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="What was it for?">
          <Input
            autoFocus
            placeholder="Airbnb, 2 nights"
            value={description}
            maxLength={200}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <Field label={`Amount (${symbol})`}>
          <Input
            inputMode="decimal"
            placeholder="120.00"
            className="num"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
          />
        </Field>
        <Field label="Paid by">
          <select
            value={payer}
            onChange={(e) => setPayer(e.target.value)}
            className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm outline-none focus:border-ice"
          >
            {memberAddrs.map((a) => (
              <option key={a} value={a}>
                {label(a)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Split">
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
            {MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                onClick={() => {
                  setMode(m.value);
                  setValues({});
                }}
                className={`rounded-lg px-2 py-1.5 text-xs font-medium transition ${
                  mode === m.value ? 'bg-white shadow-sm' : 'text-muted hover:text-ink'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </Field>
      </div>

      <div className="mt-5">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-sm font-medium">Shared between</span>
          {mode === SplitMode.Percent && (
            <button type="button" onClick={splitEvenly} className="text-xs text-ice hover:underline">
              Fill evenly
            </button>
          )}
        </div>
        <ul className="divide-y divide-line rounded-xl border border-line bg-white">
          {memberAddrs.map((a) => {
            const idx = participants.indexOf(a);
            const on = idx !== -1;
            return (
              <li key={a} className="flex items-center gap-3 px-3 py-2">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => {
                    const next = new Set(included);
                    if (on) next.delete(a);
                    else next.add(a);
                    setIncluded(next);
                  }}
                  className="h-4 w-4 accent-sky-500"
                />
                <span className="flex-1 text-sm">{label(a)}</span>
                {on && mode !== SplitMode.Equal && (
                  <Input
                    inputMode="decimal"
                    className="num w-28 py-1.5 text-right"
                    placeholder={mode === SplitMode.Percent ? '%' : '0.00'}
                    value={values[a] ?? ''}
                    onChange={(e) => setValues({ ...values, [a]: e.target.value })}
                  />
                )}
                <span className="w-32 text-right text-sm">
                  {on && preview.shares ? <Amount units={preview.shares[idx]} coinType={room.coinType} /> : '—'}
                </span>
              </li>
            );
          })}
        </ul>
        {mode === SplitMode.Percent && (
          <p className={`mt-2 text-right text-xs ${Math.abs(sumPercent - 100) < 0.001 ? 'text-gain' : 'text-muted'}`}>
            Total {sumPercent.toFixed(2)}% of 100%
          </p>
        )}
      </div>

      <div className="mt-5 space-y-3">
        <ReceiptPicker file={receipt} onChange={setReceipt} />
        {preview.error && amountText && <p className="text-sm text-owe">{preview.error}</p>}
        <ErrorBanner message={uploadError ?? error} onClose={() => (setUploadError(null), clearError())} />
        <Button
          variant="primary"
          className="w-full"
          loading={Boolean(pending || step)}
          disabled={!preview.shares || !description.trim()}
          onClick={submit}
        >
          {step ?? pending ?? 'Add expense'}
        </Button>
      </div>
    </Card>
  );
}
