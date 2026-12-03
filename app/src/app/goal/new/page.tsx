'use client';

import { useCurrentAccount, useCurrentClient } from '@mysten/dapp-kit-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Card, ConnectGate, ErrorBanner, Field, Input } from '@/components/ui';
import { COINS, coinInfo } from '@/lib/config';
import { isValidAddress, parseAmount } from '@/lib/format';
import { goalIdFromCreate, rememberGoal, txCreateGoal } from '@/lib/goal';
import { useExecute } from '@/lib/hooks';

function inDays(days: number): string {
  const d = new Date(Date.now() + days * 24 * 3600 * 1000);
  d.setMinutes(0, 0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export default function NewGoalPage() {
  return (
    <ConnectGate title="Connect to start a goal">
      <NewGoalForm />
    </ConnectGate>
  );
}

function NewGoalForm() {
  const router = useRouter();
  const client = useCurrentClient();
  const account = useCurrentAccount();
  const { execute, pending, error, clearError } = useExecute();
  const [name, setName] = useState('');
  const [coinType, setCoinType] = useState(COINS[0].type);
  const [targetText, setTargetText] = useState('');
  const [deadline, setDeadline] = useState(() => inDays(14));
  const [recipient, setRecipient] = useState(account?.address ?? '');
  const [allOrNothing, setAllOrNothing] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  async function submit() {
    setFormError(null);
    if (!name.trim()) return setFormError('Give the goal a name.');
    if (!isValidAddress(recipient)) return setFormError('Enter a valid recipient address.');
    let target: bigint;
    try {
      target = parseAmount(targetText, coinInfo(coinType).decimals);
    } catch (e) {
      return setFormError((e as Error).message);
    }
    if (target <= 0n) return setFormError('The target must be more than 0.');
    const deadlineMs = new Date(deadline).getTime();
    if (!(deadlineMs > Date.now())) return setFormError('Pick a deadline in the future.');

    const digest = await execute(
      'Creating goal',
      txCreateGoal(coinType, { name: name.trim(), recipient: recipient.trim(), target, deadlineMs, allOrNothing }),
    );
    if (!digest) return;
    const goalId = await goalIdFromCreate(client, digest);
    rememberGoal(goalId);
    router.push(`/goal/${goalId}`);
  }

  return (
    <div className="mx-auto max-w-xl">
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">New goal</h1>
      <p className="mb-6 text-sm text-muted">People chip in toward a target. The contract holds the money until the rules say it can move.</p>
      <Card className="space-y-5">
        <Field label="What are you raising for?">
          <Input placeholder="Team trip to Lagos" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
          <Field label="Target">
            <Input inputMode="decimal" className="num" placeholder="2000.00" value={targetText} onChange={(e) => setTargetText(e.target.value)} />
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
        <Field label="Deadline">
          <Input type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
        </Field>
        <Field label="Who receives the money" hint="Defaults to you.">
          <Input className="num text-xs" value={recipient} onChange={(e) => setRecipient(e.target.value)} />
        </Field>
        <Field label="If the target is missed">
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              { v: true, t: 'All-or-nothing', d: 'Everyone can take their money back.' },
              { v: false, t: "Keep what's raised", d: 'The recipient claims whatever came in.' },
            ].map((o) => (
              <button
                key={o.t}
                type="button"
                onClick={() => setAllOrNothing(o.v)}
                className={`rounded-xl border px-3 py-2.5 text-left transition ${
                  allOrNothing === o.v ? 'border-ice bg-ice-soft' : 'border-line bg-white hover:border-slate-300'
                }`}
              >
                <span className="block text-sm font-medium">{o.t}</span>
                <span className="text-xs text-muted">{o.d}</span>
              </button>
            ))}
          </div>
        </Field>
        <ErrorBanner message={formError ?? error} onClose={() => (setFormError(null), clearError())} />
        <Button variant="ice" className="w-full" loading={Boolean(pending)} onClick={submit}>
          {pending ?? 'Create goal'}
        </Button>
      </Card>
    </div>
  );
}
