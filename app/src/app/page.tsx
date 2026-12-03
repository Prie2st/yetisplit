'use client';

import { useCurrentAccount, useCurrentClient } from '@mysten/dapp-kit-react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Amount, Button, Card, CardTitle, Empty, Input, StatusPill } from '@/components/ui';
import { fetchMyBudgets } from '@/lib/budget';
import { coinInfo } from '@/lib/config';
import { fetchMyGoals } from '@/lib/goal';
import { isValidAddress } from '@/lib/format';
import { useMyRooms } from '@/lib/hooks';
import { RoomStatus, STATUS_LABEL } from '@/lib/yetisplit';

const TONE = { 0: 'open', 1: 'locked', 2: 'settled', 3: 'closed' } as const;

export default function Home() {
  const account = useCurrentAccount();
  return (
    <div className="space-y-8">
      <Hero />
      <Tools />
      {account ? (
        <>
          <MyRooms />
          <div className="grid gap-5 md:grid-cols-2">
            <MyGoals />
            <MyBudgets />
          </div>
        </>
      ) : null}
      <OpenRoom />
    </div>
  );
}

const TOOLS = [
  { href: '/split/new', icon: '🧊', title: 'Split', text: 'Shared expenses, settled in one click.' },
  { href: '/prize', icon: '🏆', title: 'Prize', text: 'One payout, many recipients, by %.' },
  { href: '/goal/new', icon: '🎯', title: 'Goal', text: 'Chip in toward a target, refunds if missed.' },
  { href: '/budget/new', icon: '💼', title: 'Budget', text: 'Team account with spending limits.' },
];

function Tools() {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {TOOLS.map((t) => (
        <Link key={t.href} href={t.href} className="glass rounded-2xl border border-white/80 p-4 transition hover:-translate-y-0.5 hover:shadow-md">
          <span className="text-2xl">{t.icon}</span>
          <p className="mt-2 font-semibold">{t.title}</p>
          <p className="text-xs text-muted">{t.text}</p>
        </Link>
      ))}
    </div>
  );
}

const GOAL_PILL = {
  open: ['Open', 'open'],
  reached: ['Reached', 'settled'],
  claimed: ['Claimed', 'settled'],
  cancelled: ['Cancelled', 'closed'],
  failed: ['Missed', 'closed'],
  ended: ['Ended', 'locked'],
} as const;

function MyGoals() {
  const client = useCurrentClient();
  const account = useCurrentAccount();
  const { data, isLoading } = useQuery({
    queryKey: ['my-goals', account?.address],
    queryFn: () => fetchMyGoals(client, account!.address),
    enabled: Boolean(account),
  });
  return (
    <Card>
      <CardTitle aside={<Link href="/goal/new" className="text-xs text-ice hover:underline">+ New</Link>}>Your goals</CardTitle>
      {isLoading && <p className="text-sm text-muted">Loading…</p>}
      {data && data.length === 0 && <Empty title="No goals yet" />}
      <ul className="divide-y divide-line">
        {data?.map((g) => {
          const pct = g.target === 0n ? 0 : Math.min(100, Number((g.raised * 100n) / g.target));
          const [label, tone] = GOAL_PILL[g.state as keyof typeof GOAL_PILL] ?? ['?', 'closed'];
          return (
            <li key={g.id}>
              <Link href={`/goal/${g.id}`} className="block rounded-xl px-2 py-3 transition hover:bg-white">
                <span className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="truncate font-medium">{g.name}</span>
                  <StatusPill label={label} tone={tone} />
                </span>
                <span className="block h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <span className="block h-full rounded-full bg-ice" style={{ width: `${pct}%` }} />
                </span>
                <span className="mt-1 block text-xs text-muted">
                  <Amount units={g.raised} coinType={g.coinType} /> of <Amount units={g.target} coinType={g.coinType} />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function MyBudgets() {
  const client = useCurrentClient();
  const account = useCurrentAccount();
  const { data, isLoading } = useQuery({
    queryKey: ['my-budgets', account?.address],
    queryFn: () => fetchMyBudgets(client, account!.address),
    enabled: Boolean(account),
  });
  return (
    <Card>
      <CardTitle aside={<Link href="/budget/new" className="text-xs text-ice hover:underline">+ New</Link>}>Your budgets</CardTitle>
      {isLoading && <p className="text-sm text-muted">Loading…</p>}
      {data && data.length === 0 && <Empty title="No budgets yet" />}
      <ul className="divide-y divide-line">
        {data?.map((b) => (
          <li key={b.id}>
            <Link href={`/budget/${b.id}`} className="flex items-center gap-3 rounded-xl px-2 py-3 transition hover:bg-white">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-ice-soft">💼</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{b.name}</span>
                <span className="text-xs text-muted">{b.role === 'admin' ? 'Admin' : 'Spending pass'}{b.frozen ? ' · frozen' : ''}</span>
              </span>
              <Amount units={b.balance} coinType={b.coinType} className="text-sm" />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden rounded-3xl bg-ink px-6 py-10 text-white sm:px-10">
      <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-ice/30 blur-3xl" />
      <div className="relative max-w-xl">
        <p className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-sky-300">Group money on Sui</p>
        <h1 className="mb-3 text-3xl font-semibold tracking-tight sm:text-4xl">Split it. Lock it. Split the ice.</h1>
        <p className="mb-6 text-slate-300">
          Log shared expenses, let everyone deposit what they owe, and pay every creditor in one transaction.
          Or split a prize between your team in a single click.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link href="/split/new">
            <Button variant="ice">New split room</Button>
          </Link>
          <Link href="/prize">
            <Button variant="secondary">Split a prize</Button>
          </Link>
        </div>
      </div>
    </section>
  );
}

function MyRooms() {
  const { data: rooms, isLoading, error } = useMyRooms();
  return (
    <Card>
      <CardTitle>Your rooms</CardTitle>
      {isLoading && <p className="text-sm text-muted">Loading rooms…</p>}
      {error && <p className="text-sm text-owe">Could not load rooms: {(error as Error).message}</p>}
      {rooms && rooms.length === 0 && (
        <Empty title="No rooms yet">Create one, or open a room link a friend shared with you.</Empty>
      )}
      {rooms && rooms.length > 0 && (
        <ul className="divide-y divide-line">
          {rooms.map((room) => (
            <li key={room.id}>
              <Link
                href={`/split/${room.id}`}
                className="flex items-center gap-4 rounded-xl px-2 py-3 transition hover:bg-white"
              >
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-ice-soft text-lg">🧊</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{room.name}</span>
                  <span className="text-xs text-muted">
                    {room.memberCount} members · {coinInfo(room.coinType).symbol}
                    {room.isCreator ? ' · created by you' : ''}
                  </span>
                </span>
                <StatusPill
                  label={STATUS_LABEL[room.status] ?? '?'}
                  tone={TONE[room.status as keyof typeof TONE] ?? 'closed'}
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {rooms?.some((r) => r.status === RoomStatus.Open) === false && rooms.length > 0 && (
        <p className="mt-3 text-xs text-muted">All your rooms are locked or done.</p>
      )}
    </Card>
  );
}

function OpenRoom() {
  const router = useRouter();
  const [value, setValue] = useState('');
  const id = value.trim().split('/').pop() ?? '';
  return (
    <Card>
      <CardTitle>Open a room link</CardTitle>
      <form
        className="flex flex-col gap-3 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (isValidAddress(id)) router.push(`/split/${id}`);
        }}
      >
        <Input placeholder="Paste a room link or ID (0x…)" value={value} onChange={(e) => setValue(e.target.value)} />
        <Button type="submit" variant="secondary" disabled={!isValidAddress(id)}>
          Open
        </Button>
      </form>
    </Card>
  );
}
