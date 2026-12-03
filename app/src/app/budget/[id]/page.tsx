'use client';

import { useCurrentAccount, useCurrentClient } from '@mysten/dapp-kit-react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { ReceiptPicker, ReceiptViewer } from '@/components/Receipt';
import {
  Addr,
  Amount,
  Button,
  Card,
  CardTitle,
  ConnectGate,
  Empty,
  ErrorBanner,
  Field,
  Input,
  ObjectLink,
  StatusPill,
  TxLink,
} from '@/components/ui';
import {
  PERIODS,
  fetchBudget,
  fetchMyCaps,
  fetchPasses,
  fetchRequests,
  fetchWithdrawals,
  periodLabel,
  remainingOf,
  txCancelRequest,
  txDecideRequest,
  txFund,
  txIssuePass,
  txReclaim,
  txRequestWithdrawal,
  txRevoke,
  txSetAllowance,
  txSetFrozen,
  txSetThreshold,
  txWithdraw,
  type BudgetData,
  type PassData,
} from '@/lib/budget';
import { coinInfo } from '@/lib/config';
import { formatAmount, formatDate, isValidAddress, parseAmount } from '@/lib/format';
import { useBalance, useExecute, useNow } from '@/lib/hooks';
import { encryptAndUpload, type ReceiptAccess } from '@/lib/receipts';

const same = (a?: string, b?: string) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());

export default function BudgetPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <ConnectGate title="Connect to open this budget">
      <Budget id={id} />
    </ConnectGate>
  );
}

function useBudgetData(id: string) {
  const client = useCurrentClient();
  const account = useCurrentAccount();
  const budget = useQuery({ queryKey: ['budget', id], queryFn: () => fetchBudget(client, id), refetchInterval: 10_000 });
  const b = budget.data;
  const version = b ? `${b.totalSpent}-${b.passCount}-${b.requestCount}-${b.frozen}` : '';
  const passes = useQuery({
    queryKey: ['budget-passes', id, version],
    queryFn: () => fetchPasses(client, b!.allowancesTableId),
    enabled: Boolean(b),
  });
  const requests = useQuery({
    queryKey: ['budget-requests', id, version],
    queryFn: () => fetchRequests(client, b!.requestsTableId),
    enabled: Boolean(b),
  });
  const caps = useQuery({
    queryKey: ['budget-caps', id, account?.address, b?.passCount],
    queryFn: () => fetchMyCaps(client, account!.address, id),
    enabled: Boolean(b && account),
  });
  const withdrawals = useQuery({
    queryKey: ['budget-withdrawals', id, b?.totalSpent.toString()],
    queryFn: () => fetchWithdrawals(id),
    enabled: Boolean(b),
    // The GraphQL indexer trails the chain by a few seconds.
    refetchInterval: 15_000,
  });
  return { budget, passes, requests, caps, withdrawals };
}

function Budget({ id }: { id: string }) {
  const { budget, passes, requests, caps, withdrawals } = useBudgetData(id);
  const [copied, setCopied] = useState(false);
  const b = budget.data;

  if (budget.isLoading) return <p className="text-sm text-muted">Loading budget…</p>;
  if (budget.error || !b) return <ErrorBanner message={(budget.error as Error | null)?.message ?? 'Budget not found.'} />;

  const adminCapId = caps.data?.adminCapId ?? null;
  const myPass = caps.data?.pass ? passes.data?.find((p) => same(p.passId, caps.data!.pass!.id)) : undefined;
  const access: ReceiptAccess | null = adminCapId
    ? { kind: 'budget-admin', budgetId: b.id, coinType: b.coinType, adminCapId }
    : myPass && !myPass.revoked
      ? { kind: 'budget-spender', budgetId: b.id, coinType: b.coinType, passId: myPass.passId }
      : null;
  const labelOf = (passId: string) => passes.data?.find((p) => same(p.passId, passId))?.label;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <StatusPill label={b.frozen ? 'Frozen' : 'Active'} tone={b.frozen ? 'locked' : 'open'} />
            <span className="text-xs text-muted">
              {coinInfo(b.coinType).symbol}
              {adminCapId ? ' · you are the admin' : myPass ? ` · your pass: ${myPass.label}` : ''}
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{b.name}</h1>
          <ObjectLink id={b.id}>Budget {b.id.slice(0, 10)}…</ObjectLink>
        </div>
        <Button
          variant="secondary"
          onClick={() => {
            void navigator.clipboard.writeText(window.location.href);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? 'Link copied ✓' : 'Copy link'}
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Available" units={b.balance} coinType={b.coinType} big />
        <Stat label="Spent so far" units={b.totalSpent} coinType={b.coinType} />
        <Stat label="Funded in total" units={b.totalFunded} coinType={b.coinType} />
      </div>

      {myPass && <SpendPanel budget={b} pass={myPass} />}
      {!adminCapId && !myPass && caps.data && (
        <Card>
          <p className="text-sm text-muted">
            You have no spending pass for this budget. Ask the admin to issue one to your address. You can still top it up.
          </p>
          <div className="mt-3">
            <FundForm budget={b} />
          </div>
        </Card>
      )}
      {adminCapId && <AdminPanel budget={b} adminCapId={adminCapId} passes={passes.data ?? []} />}

      {requests.data && requests.data.length > 0 && (adminCapId || myPass) && (
        <Card>
          <CardTitle>Waiting for approval</CardTitle>
          <ul className="space-y-2">
            {requests.data
              .filter((r) => adminCapId || same(r.passId, myPass?.passId))
              .map((r) => (
                <RequestRow
                  key={r.requestId}
                  budget={b}
                  request={r}
                  label={labelOf(r.passId)}
                  adminCapId={adminCapId}
                  myPassId={myPass?.passId}
                  access={access}
                />
              ))}
          </ul>
        </Card>
      )}

      <Card>
        <CardTitle>Spending history</CardTitle>
        {!withdrawals.data ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : withdrawals.data.length === 0 ? (
          <Empty title="Nothing spent yet" />
        ) : (
          <ul className="divide-y divide-line">
            {withdrawals.data.map((w, i) => (
              <li key={`${w.digest}-${i}`} className="py-2.5">
                <div className="flex items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{w.memo || 'Withdrawal'}</span>
                    <span className="flex items-center gap-2 text-xs text-muted">
                      <Addr address={w.holder} /> {labelOf(w.passId) && `· ${labelOf(w.passId)}`} · <TxLink digest={w.digest} />
                    </span>
                  </span>
                  <Amount units={w.amount} coinType={b.coinType} />
                </div>
                {w.receiptBlob && access && <ReceiptViewer blobId={w.receiptBlob} access={access} />}
                {w.receiptBlob && !access && <p className="mt-1 text-xs text-muted">🔒 Receipt attached (members only)</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Stat({ label, units, coinType, big }: { label: string; units: bigint; coinType: string; big?: boolean }) {
  return (
    <Card className="py-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
      <p className={`mt-1 font-semibold ${big ? 'text-2xl' : 'text-lg'}`}>
        <Amount units={units} coinType={coinType} />
      </p>
    </Card>
  );
}

// ===== Member: spend =====

function SpendPanel({ budget, pass }: { budget: BudgetData; pass: PassData }) {
  const client = useCurrentClient();
  const account = useCurrentAccount();
  const now = useNow();
  const { execute, pending, error, clearError } = useExecute();
  const [amountText, setAmountText] = useState('');
  const [memo, setMemo] = useState('');
  const [receipt, setReceipt] = useState<File | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const { decimals, symbol } = coinInfo(budget.coinType);
  const remaining = remainingOf(pass, now);

  let amount: bigint | null = null;
  try {
    if (amountText) amount = parseAmount(amountText, decimals);
  } catch {
    amount = null;
  }
  const needsApproval = budget.approvalThreshold > 0n && amount !== null && amount > budget.approvalThreshold;
  const overLimit = amount !== null && amount > remaining;
  const overFunds = amount !== null && amount > budget.balance;
  const blocked = pass.revoked || budget.frozen;

  async function submit() {
    if (!amount || amount <= 0n || !account || !memo.trim()) return;
    setLocalError(null);
    let blob: string | null = null;
    if (receipt) {
      try {
        blob = await encryptAndUpload(client, account.address, budget.id, receipt, setStep);
      } catch (e) {
        setLocalError((e as Error).message);
        setStep(null);
        return;
      }
      setStep(null);
    }
    const tx = needsApproval
      ? txRequestWithdrawal(budget, pass.passId, amount, memo.trim(), blob)
      : txWithdraw(budget, pass.passId, amount, memo.trim(), blob, account.address);
    const digest = await execute(needsApproval ? 'Sending request' : 'Withdrawing', tx);
    if (digest) {
      setAmountText('');
      setMemo('');
      setReceipt(null);
    }
  }

  return (
    <Card>
      <CardTitle aside={<span className="text-xs text-muted">{periodLabel(pass.periodMs)}</span>}>Spend from the budget</CardTitle>
      <div className="mb-4 flex flex-wrap items-end gap-6">
        <div>
          <p className="text-xs text-muted">You can still spend</p>
          <p className="text-2xl font-semibold">
            <Amount units={remaining} coinType={budget.coinType} />
          </p>
        </div>
        <p className="text-xs text-muted">
          Limit <Amount units={pass.limit} coinType={budget.coinType} />
          {budget.approvalThreshold > 0n && (
            <>
              {' '}· approval needed above <Amount units={budget.approvalThreshold} coinType={budget.coinType} />
            </>
          )}
        </p>
      </div>
      {blocked ? (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {pass.revoked ? 'Your pass was revoked by the admin.' : 'The admin froze this budget. Withdrawals are paused.'}
        </p>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
            <div className="relative">
              <Input inputMode="decimal" className="num pr-14" placeholder="Amount" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">{symbol}</span>
            </div>
            <Input placeholder="What is it for? (server costs, Figma…)" maxLength={200} value={memo} onChange={(e) => setMemo(e.target.value)} />
          </div>
          <ReceiptPicker file={receipt} onChange={setReceipt} />
          {overLimit && <p className="text-sm text-owe">That is more than your remaining limit.</p>}
          {!overLimit && overFunds && <p className="text-sm text-owe">The budget does not have that much left.</p>}
          {needsApproval && !overLimit && <p className="text-sm text-amber-700">Above the approval threshold: this sends a request to the admin.</p>}
          <ErrorBanner message={localError ?? error} onClose={() => (setLocalError(null), clearError())} />
          <Button
            variant="ice"
            className="w-full"
            loading={Boolean(pending || step)}
            disabled={!amount || amount <= 0n || overLimit || overFunds || !memo.trim()}
            onClick={submit}
          >
            {step ?? pending ?? (needsApproval ? 'Request approval' : 'Withdraw')}
          </Button>
        </div>
      )}
    </Card>
  );
}

// ===== Requests =====

function RequestRow({
  budget,
  request: r,
  label,
  adminCapId,
  myPassId,
  access,
}: {
  budget: BudgetData;
  request: { requestId: number; passId: string; requester: string; amount: bigint; memo: string; receiptBlob: string | null; createdMs: number };
  label?: string;
  adminCapId: string | null;
  myPassId?: string;
  access: ReceiptAccess | null;
}) {
  const { execute, pending, error, clearError } = useExecute();
  return (
    <li className="rounded-xl border border-line bg-white px-3 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{r.memo}</span>
          <span className="flex items-center gap-2 text-xs text-muted">
            <Addr address={r.requester} /> {label && `· ${label}`} · {formatDate(r.createdMs)}
          </span>
        </span>
        <Amount units={r.amount} coinType={budget.coinType} className="font-medium" />
        {adminCapId ? (
          <span className="flex gap-1">
            <Button variant="ghost" className="px-2 py-1 text-xs" disabled={Boolean(pending)} onClick={() => execute('Rejecting', txDecideRequest(budget, adminCapId, r.requestId, false))}>
              Reject
            </Button>
            <Button className="px-3 py-1 text-xs" loading={pending === 'Approving'} onClick={() => execute('Approving', txDecideRequest(budget, adminCapId, r.requestId, true))}>
              Approve
            </Button>
          </span>
        ) : (
          myPassId &&
          same(myPassId, r.passId) && (
            <Button variant="ghost" className="px-2 py-1 text-xs" disabled={Boolean(pending)} onClick={() => execute('Cancelling', txCancelRequest(budget, myPassId, r.requestId))}>
              Cancel
            </Button>
          )
        )}
      </div>
      {r.receiptBlob && access && <ReceiptViewer blobId={r.receiptBlob} access={access} />}
      <ErrorBanner message={error} onClose={clearError} />
    </li>
  );
}

// ===== Admin =====

function FundForm({ budget }: { budget: BudgetData }) {
  const { execute, pending, error, clearError } = useExecute();
  const { data: wallet } = useBalance(budget.coinType);
  const [text, setText] = useState('');
  const { decimals, symbol } = coinInfo(budget.coinType);
  let amount: bigint | null = null;
  try {
    if (text) amount = parseAmount(text, decimals);
  } catch {
    amount = null;
  }
  return (
    <div>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Input inputMode="decimal" className="num pr-14" placeholder="Top up amount" value={text} onChange={(e) => setText(e.target.value)} />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">{symbol}</span>
        </div>
        <Button
          variant="secondary"
          loading={pending === 'Funding'}
          disabled={!amount || amount <= 0n || (wallet !== undefined && amount > wallet)}
          onClick={async () => {
            if (amount && (await execute('Funding', txFund(budget, amount)))) setText('');
          }}
        >
          Add funds
        </Button>
      </div>
      {wallet !== undefined && (
        <p className="mt-1 text-xs text-muted">
          In your wallet: <Amount units={wallet} coinType={budget.coinType} />
        </p>
      )}
      <ErrorBanner message={error} onClose={clearError} />
    </div>
  );
}

function AdminPanel({ budget, adminCapId, passes }: { budget: BudgetData; adminCapId: string; passes: PassData[] }) {
  const account = useCurrentAccount();
  const now = useNow();
  const { execute, pending, error, clearError } = useExecute();
  const { decimals, symbol } = coinInfo(budget.coinType);
  const [holder, setHolder] = useState('');
  const [label, setLabel] = useState('');
  const [limitText, setLimitText] = useState('');
  const [periodMs, setPeriodMs] = useState(PERIODS[0].ms);
  const [editing, setEditing] = useState<string | null>(null);
  const [editLimit, setEditLimit] = useState('');
  const [thresholdText, setThresholdText] = useState('');
  const [reclaimText, setReclaimText] = useState('');

  const parse = (t: string) => {
    try {
      return t ? parseAmount(t, decimals) : null;
    } catch {
      return null;
    }
  };
  const newLimit = parse(limitText);
  const canIssue = isValidAddress(holder) && label.trim() && newLimit !== null && newLimit > 0n;

  return (
    <Card>
      <CardTitle
        aside={
          <Button
            variant={budget.frozen ? 'primary' : 'danger'}
            className="px-3 py-1.5 text-xs"
            loading={pending === 'Updating'}
            onClick={() => execute('Updating', txSetFrozen(budget, adminCapId, !budget.frozen))}
          >
            {budget.frozen ? 'Unfreeze budget' : 'Freeze budget'}
          </Button>
        }
      >
        Admin
      </CardTitle>

      <div className="mb-6">
        <p className="mb-2 text-sm font-medium">Spending passes</p>
        {passes.length === 0 ? (
          <Empty title="No passes yet">Issue one below to let a teammate spend.</Empty>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line bg-white">
            {passes.map((p) => {
              const remaining = remainingOf(p, now);
              const used = p.limit === 0n ? 100 : Math.min(100, Number(((p.limit - remaining) * 100n) / p.limit));
              return (
                <li key={p.passId} className="px-3 py-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-sm font-medium">
                        {p.label}
                        {p.revoked && <StatusPill label="Revoked" tone="closed" />}
                      </span>
                      <Addr address={p.holder} />
                    </span>
                    <span className="text-right text-xs text-muted">
                      <Amount units={remaining} coinType={budget.coinType} /> left of{' '}
                      <Amount units={p.limit} coinType={budget.coinType} />
                      <br />
                      {periodLabel(p.periodMs)}
                    </span>
                    {!p.revoked && (
                      <span className="flex gap-1">
                        <Button
                          variant="ghost"
                          className="px-2 py-1 text-xs"
                          onClick={() => {
                            setEditing(editing === p.passId ? null : p.passId);
                            setEditLimit(formatAmount(p.limit, decimals).replace(/,/g, ''));
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          className="px-2 py-1 text-xs text-owe"
                          disabled={Boolean(pending)}
                          onClick={() => {
                            if (window.confirm(`Revoke ${p.label}'s pass? This cannot be undone.`)) {
                              void execute('Revoking', txRevoke(budget, adminCapId, p.passId));
                            }
                          }}
                        >
                          Revoke
                        </Button>
                      </span>
                    )}
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-ice" style={{ width: `${used}%` }} />
                  </div>
                  {editing === p.passId && (
                    <div className="mt-3 flex gap-2">
                      <Input inputMode="decimal" className="num" value={editLimit} onChange={(e) => setEditLimit(e.target.value)} />
                      <Button
                        className="px-3 py-1.5 text-xs"
                        disabled={parse(editLimit) === null}
                        loading={pending === 'Saving limit'}
                        onClick={async () => {
                          const l = parse(editLimit);
                          if (l === null) return;
                          if (await execute('Saving limit', txSetAllowance(budget, adminCapId, p.passId, l, p.periodMs))) setEditing(null);
                        }}
                      >
                        Save limit
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="mb-6 rounded-xl bg-frost p-4">
        <p className="mb-3 text-sm font-medium">Issue a spending pass</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Teammate's address">
            <Input className="num text-xs" placeholder="0x…" value={holder} onChange={(e) => setHolder(e.target.value)} />
          </Field>
          <Field label="Label">
            <Input placeholder="Dev" maxLength={40} value={label} onChange={(e) => setLabel(e.target.value)} />
          </Field>
          <Field label={`Limit (${symbol})`}>
            <Input inputMode="decimal" className="num" placeholder="200.00" value={limitText} onChange={(e) => setLimitText(e.target.value)} />
          </Field>
          <Field label="Resets">
            <select
              value={periodMs}
              onChange={(e) => setPeriodMs(Number(e.target.value))}
              className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm outline-none focus:border-ice"
            >
              {PERIODS.map((p) => (
                <option key={p.ms} value={p.ms}>
                  {p.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Button
          className="mt-3 w-full"
          disabled={!canIssue}
          loading={pending === 'Issuing pass'}
          onClick={async () => {
            if (!canIssue || newLimit === null) return;
            const d = await execute('Issuing pass', txIssuePass(budget, adminCapId, holder.trim(), label.trim(), newLimit, periodMs));
            if (d) {
              setHolder('');
              setLabel('');
              setLimitText('');
            }
          }}
        >
          Issue pass
        </Button>
        {account && !holder && (
          <button className="mt-2 text-xs text-ice hover:underline" onClick={() => setHolder(account.address)}>
            Use my own address
          </button>
        )}
      </div>

      <div className="grid gap-5 sm:grid-cols-3">
        <div>
          <p className="mb-2 text-sm font-medium">Top up</p>
          <FundForm budget={budget} />
        </div>
        <div>
          <p className="mb-2 text-sm font-medium">Approval threshold</p>
          <div className="flex gap-2">
            <Input
              inputMode="decimal"
              className="num"
              placeholder={budget.approvalThreshold > 0n ? formatAmount(budget.approvalThreshold, decimals) : 'None'}
              value={thresholdText}
              onChange={(e) => setThresholdText(e.target.value)}
            />
            <Button
              variant="secondary"
              disabled={parse(thresholdText || '0') === null}
              loading={pending === 'Setting threshold'}
              onClick={async () => {
                const t = parse(thresholdText || '0');
                if (t !== null && (await execute('Setting threshold', txSetThreshold(budget, adminCapId, t)))) setThresholdText('');
              }}
            >
              Set
            </Button>
          </div>
          <p className="mt-1 text-xs text-muted">0 or empty = no approvals.</p>
        </div>
        <div>
          <p className="mb-2 text-sm font-medium">Take back funds</p>
          <div className="flex gap-2">
            <Input inputMode="decimal" className="num" placeholder="Amount" value={reclaimText} onChange={(e) => setReclaimText(e.target.value)} />
            <Button
              variant="secondary"
              disabled={!parse(reclaimText) || (parse(reclaimText) ?? 0n) > budget.balance || !account}
              loading={pending === 'Reclaiming'}
              onClick={async () => {
                const a = parse(reclaimText);
                if (a && account && (await execute('Reclaiming', txReclaim(budget, adminCapId, a, account.address)))) setReclaimText('');
              }}
            >
              Take
            </Button>
          </div>
        </div>
      </div>
      <div className="mt-3">
        <ErrorBanner message={error} onClose={clearError} />
      </div>
    </Card>
  );
}
