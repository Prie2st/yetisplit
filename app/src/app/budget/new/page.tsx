'use client';

import { useCurrentClient } from '@mysten/dapp-kit-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Card, ConnectGate, ErrorBanner, Field, Input } from '@/components/ui';
import { COINS, coinInfo } from '@/lib/config';
import { budgetIdFromCreate, fetchBudget, txCreateBudget, txFund } from '@/lib/budget';
import { parseAmount } from '@/lib/format';
import { useExecute } from '@/lib/hooks';

export default function NewBudgetPage() {
  return (
    <ConnectGate title="Connect to create a budget">
      <NewBudgetForm />
    </ConnectGate>
  );
}

function NewBudgetForm() {
  const router = useRouter();
  const client = useCurrentClient();
  const { execute, pending, error, clearError } = useExecute();
  const [name, setName] = useState('');
  const [coinType, setCoinType] = useState(COINS[0].type);
  const [thresholdText, setThresholdText] = useState('');
  const [fundText, setFundText] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const { decimals, symbol } = coinInfo(coinType);

  async function submit() {
    setFormError(null);
    if (!name.trim()) return setFormError('Give the budget a name.');
    let threshold = 0n;
    let fund = 0n;
    try {
      if (thresholdText) threshold = parseAmount(thresholdText, decimals);
      if (fundText) fund = parseAmount(fundText, decimals);
    } catch (e) {
      return setFormError((e as Error).message);
    }
    const digest = await execute('Creating budget', txCreateBudget(coinType, name.trim(), threshold));
    if (!digest) return;
    const budgetId = await budgetIdFromCreate(client, digest);
    if (fund > 0n) {
      // The budget is shared once created, so funding is a second signature.
      const budget = await fetchBudget(client, budgetId);
      await execute('Funding budget', txFund(budget, fund));
    }
    router.push(`/budget/${budgetId}`);
  }

  return (
    <div className="mx-auto max-w-xl">
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">New team budget</h1>
      <p className="mb-6 text-sm text-muted">
        A shared account. You hold the admin key and give teammates spending passes with limits.
      </p>
      <Card className="space-y-5">
        <Field label="Budget name">
          <Input placeholder="Hackathon budget" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Currency">
          <div className="grid grid-cols-2 gap-2">
            {COINS.map((c) => (
              <button
                key={c.type}
                type="button"
                onClick={() => setCoinType(c.type)}
                className={`rounded-xl border px-3 py-2.5 text-sm font-medium transition ${
                  coinType === c.type ? 'border-ice bg-ice-soft text-ice' : 'border-line bg-white hover:border-slate-300'
                }`}
              >
                {c.symbol}
              </button>
            ))}
          </div>
        </Field>
        <Field label={`Starting funds (${symbol}, optional)`} hint="Anyone can top the budget up later.">
          <Input inputMode="decimal" className="num" placeholder="1000.00" value={fundText} onChange={(e) => setFundText(e.target.value)} />
        </Field>
        <Field
          label={`Approval needed above (${symbol}, optional)`}
          hint="Withdrawals larger than this must be requested and approved by you. Leave empty for no approvals."
        >
          <Input inputMode="decimal" className="num" placeholder="150.00" value={thresholdText} onChange={(e) => setThresholdText(e.target.value)} />
        </Field>
        <ErrorBanner message={formError ?? error} onClose={() => (setFormError(null), clearError())} />
        <Button variant="ice" className="w-full" loading={Boolean(pending)} onClick={submit}>
          {pending ?? 'Create budget'}
        </Button>
      </Card>
    </div>
  );
}
