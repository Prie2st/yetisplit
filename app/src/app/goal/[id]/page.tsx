'use client';

import { useCurrentAccount, useCurrentClient } from '@mysten/dapp-kit-react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Addr,
  Amount,
  Button,
  Card,
  CardTitle,
  ConnectGate,
  Empty,
  ErrorBanner,
  Input,
  ObjectLink,
  StatusPill,
  TxLink,
} from '@/components/ui';
import { coinInfo } from '@/lib/config';
import { formatDate, parseAmount } from '@/lib/format';
import {
  fetchContributionEvents,
  fetchGoal,
  fetchMyContributions,
  goalState,
  rememberGoal,
  txCancelGoal,
  txClaim,
  txContribute,
  txRefundAll,
} from '@/lib/goal';
import { useBalance, useExecute, useNow } from '@/lib/hooks';

const same = (a?: string, b?: string) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());

const STATE_PILL = {
  open: { label: 'Open', tone: 'open' },
  reached: { label: 'Target reached', tone: 'settled' },
  claimed: { label: 'Claimed', tone: 'settled' },
  cancelled: { label: 'Cancelled', tone: 'closed' },
  failed: { label: 'Missed target', tone: 'closed' },
  ended: { label: 'Ended', tone: 'locked' },
} as const;

export default function GoalPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <ConnectGate title="Connect to view this goal">
      <Goal id={id} />
    </ConnectGate>
  );
}

function Goal({ id }: { id: string }) {
  const client = useCurrentClient();
  const account = useCurrentAccount();
  const now = useNow(10_000);
  const { execute, pending, error, clearError } = useExecute();
  const [amountText, setAmountText] = useState('');
  const [copied, setCopied] = useState(false);

  const { data: goal, isLoading, error: loadError } = useQuery({
    queryKey: ['goal', id],
    queryFn: () => fetchGoal(client, id),
    refetchInterval: 10_000,
  });
  const { data: mine } = useQuery({
    queryKey: ['my-contributions', id, account?.address, goal?.totalRaised.toString(), goal?.totalRefunded.toString()],
    queryFn: () => fetchMyContributions(client, account!.address, id),
    enabled: Boolean(account && goal),
  });
  const { data: history } = useQuery({
    queryKey: ['goal-history', id, goal?.contributionCount],
    queryFn: () => fetchContributionEvents(id),
    enabled: Boolean(goal),
    // The GraphQL indexer trails the chain by a few seconds.
    refetchInterval: 15_000,
  });
  const { data: walletBalance } = useBalance(goal?.coinType);

  useEffect(() => {
    if (goal) rememberGoal(goal.id);
  }, [goal]);

  if (isLoading) return <p className="text-sm text-muted">Loading goal…</p>;
  if (loadError || !goal) return <ErrorBanner message={(loadError as Error | null)?.message ?? 'Goal not found.'} />;

  const state = goalState(goal, now);
  const pill = STATE_PILL[state];
  const { decimals, symbol } = coinInfo(goal.coinType);
  const pct = goal.target === 0n ? 0 : Math.min(100, Number((goal.totalRaised * 1000n) / goal.target) / 10);
  const isRecipient = same(account?.address, goal.recipient);
  const canCancel = (same(account?.address, goal.creator) || isRecipient) && !goal.claimed && !goal.cancelled;
  const canContribute = state === 'open' || state === 'reached';
  const reached = goal.totalRaised >= goal.target;
  const canClaim =
    isRecipient && !goal.claimed && !goal.cancelled && (goal.allOrNothing ? reached : reached || now > goal.deadlineMs);
  const refundable = !goal.claimed && (goal.cancelled || (goal.allOrNothing && now > goal.deadlineMs && !reached));
  const myTotal = mine?.reduce((a, c) => a + c.amount, 0n) ?? 0n;

  let amount: bigint | null = null;
  let amountError: string | null = null;
  try {
    if (amountText) amount = parseAmount(amountText, decimals);
  } catch (e) {
    amountError = (e as Error).message;
  }

  const msLeft = goal.deadlineMs - now;
  const timeLeft =
    msLeft <= 0
      ? 'Deadline passed'
      : msLeft > 86_400_000
        ? `${Math.floor(msLeft / 86_400_000)} days left`
        : `${Math.max(1, Math.floor(msLeft / 3_600_000))} hours left`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <StatusPill label={pill.label} tone={pill.tone} />
            <span className="text-xs text-muted">
              {goal.allOrNothing ? 'All-or-nothing' : "Keep what's raised"} · ends {formatDate(goal.deadlineMs)}
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{goal.name}</h1>
          <ObjectLink id={goal.id}>Goal {goal.id.slice(0, 10)}…</ObjectLink>
        </div>
        <Button
          variant="secondary"
          onClick={() => {
            void navigator.clipboard.writeText(window.location.href);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? 'Link copied ✓' : 'Copy share link'}
        </Button>
      </div>

      <Card>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <p className="text-3xl font-semibold">
            <Amount units={goal.totalRaised} coinType={goal.coinType} />
          </p>
          <p className="text-sm text-muted">
            of <Amount units={goal.target} coinType={goal.coinType} /> · {goal.contributionCount} contribution
            {goal.contributionCount === 1 ? '' : 's'} · {timeLeft}
          </p>
        </div>
        <div className="h-3 overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full rounded-full transition-all duration-700 ${reached ? 'bg-gain' : 'bg-ice'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className="mt-2 text-xs text-muted">
          {pct.toFixed(1)}% · recipient <Addr address={goal.recipient} />
          {goal.totalRefunded > 0n && (
            <> · <Amount units={goal.totalRefunded} coinType={goal.coinType} /> refunded</>
          )}
        </p>

        {canContribute && (
          <div className="mt-5 flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Input inputMode="decimal" className="num pr-14" placeholder="Amount" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">{symbol}</span>
            </div>
            <Button
              variant="ice"
              loading={pending === 'Contributing'}
              disabled={!amount || amount <= 0n || (walletBalance !== undefined && amount > walletBalance)}
              onClick={async () => {
                if (!amount) return;
                const d = await execute('Contributing', txContribute(goal, amount));
                if (d) setAmountText('');
              }}
            >
              {pending === 'Contributing' ? pending : 'Contribute'}
            </Button>
          </div>
        )}
        {amountError && <p className="mt-2 text-sm text-owe">{amountError}</p>}
        {walletBalance !== undefined && canContribute && (
          <p className="mt-2 text-xs text-muted">
            In your wallet: <Amount units={walletBalance} coinType={goal.coinType} />
          </p>
        )}

        <div className="mt-5 flex flex-wrap gap-2">
          {canClaim && (
            <Button variant="primary" loading={pending === 'Claiming'} onClick={() => execute('Claiming', txClaim(goal))}>
              Claim <Amount units={goal.balance} coinType={goal.coinType} />
            </Button>
          )}
          {refundable && mine && mine.length > 0 && (
            <Button variant="secondary" loading={pending === 'Refunding'} onClick={() => execute('Refunding', txRefundAll(goal, mine))}>
              Refund my <Amount units={myTotal} coinType={goal.coinType} />
            </Button>
          )}
          {canCancel && (
            <Button
              variant="ghost"
              disabled={Boolean(pending)}
              onClick={() => {
                if (window.confirm('Cancel this goal? Every contributor will be able to take their money back.')) {
                  void execute('Cancelling', txCancelGoal(goal));
                }
              }}
            >
              Cancel goal
            </Button>
          )}
        </div>
        {goal.claimed && <p className="mt-3 text-sm text-gain">The recipient claimed the funds.</p>}
        {refundable && (!mine || mine.length === 0) && (
          <p className="mt-3 text-sm text-muted">Refunds are open. You have no contributions here to refund.</p>
        )}
        <div className="mt-3">
          <ErrorBanner message={error} onClose={clearError} />
        </div>
      </Card>

      <Card>
        <CardTitle aside={myTotal > 0n && <span className="text-xs text-muted">You gave <Amount units={myTotal} coinType={goal.coinType} /></span>}>
          Contributions
        </CardTitle>
        {!history ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : history.length === 0 ? (
          <Empty title="No contributions yet">Share the link to get the first one.</Empty>
        ) : (
          <ul className="divide-y divide-line">
            {history.map((h, i) => (
              <li key={`${h.digest}-${i}`} className="flex items-center justify-between py-2">
                <Addr address={h.contributor} />
                <span className="flex items-center gap-3">
                  <TxLink digest={h.digest} />
                  <Amount units={h.amount} coinType={goal.coinType} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
