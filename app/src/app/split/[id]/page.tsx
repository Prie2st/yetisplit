'use client';

import { useCurrentAccount } from '@mysten/dapp-kit-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ReceiptViewer } from '@/components/Receipt';
import { AddExpense } from '@/components/split/AddExpense';
import { SettledActions } from '@/components/split/SettledCard';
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
} from '@/components/ui';
import { coinInfo } from '@/lib/config';
import { formatDate, isValidAddress } from '@/lib/format';
import { useBalance, useExecute, useExpenses, useNow, useRoom } from '@/lib/hooks';
import { useNames } from '@/lib/names';
import {
  RoomStatus,
  STATUS_LABEL,
  SplitMode,
  rememberRoom,
  txAddMembers,
  txApproveJoin,
  txCancel,
  txDeposit,
  txLock,
  txRefund,
  txRemoveExpense,
  txRequestJoin,
  txSettle,
  type ExpenseData,
  type MemberData,
  type RoomData,
} from '@/lib/yetisplit';

const TONE = { 0: 'open', 1: 'locked', 2: 'settled', 3: 'closed' } as const;
const same = (a?: string, b?: string) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());

export default function RoomPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <ConnectGate title="Connect to open this room">
      <Room id={id} />
    </ConnectGate>
  );
}

function Room({ id }: { id: string }) {
  const account = useCurrentAccount();
  const { data: room, isLoading, error } = useRoom(id);

  useEffect(() => {
    if (room) rememberRoom(room.id);
  }, [room]);

  if (isLoading) return <p className="text-sm text-muted">Loading room…</p>;
  if (error || !room) {
    return (
      <Card className="mx-auto max-w-md text-center">
        <p className="mb-2 font-medium">Room not found</p>
        <p className="mb-4 text-sm text-muted">{(error as Error | null)?.message ?? 'Check the link and try again.'}</p>
        <Link href="/">
          <Button variant="secondary">Back to rooms</Button>
        </Link>
      </Card>
    );
  }

  const me = room.members.find((m) => same(m.address, account?.address));
  const isCreator = same(room.creator, account?.address);

  return (
    <div className="space-y-5">
      <RoomHeader room={room} />
      {!me ? (
        <JoinCard room={room} />
      ) : (
        <>
          <ActionPanel room={room} me={me} isCreator={isCreator} />
          <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
            <Expenses room={room} isCreator={isCreator} />
            <div className="space-y-5">
              <Balances room={room} />
              {isCreator && room.status === RoomStatus.Open && <ManageMembers room={room} />}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ===== Header =====

function RoomHeader({ room }: { room: RoomData }) {
  const [copied, setCopied] = useState(false);
  const deadlinePassed = useNow() > room.deadlineMs;
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <div className="mb-1 flex items-center gap-2">
          <StatusPill
            label={STATUS_LABEL[room.status]}
            tone={TONE[room.status as keyof typeof TONE] ?? 'closed'}
          />
          <span className="text-xs text-muted">
            {coinInfo(room.coinType).symbol} · settle by {formatDate(room.deadlineMs)}
            {deadlinePassed && room.status < RoomStatus.Settled ? ' (passed)' : ''}
          </span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">{room.name}</h1>
        <ObjectLink id={room.id}>Room {room.id.slice(0, 10)}…</ObjectLink>
      </div>
      <Button
        variant="secondary"
        onClick={() => {
          void navigator.clipboard.writeText(window.location.href);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? 'Link copied ✓' : 'Copy invite link'}
      </Button>
    </div>
  );
}

// ===== Not a member yet =====

function JoinCard({ room }: { room: RoomData }) {
  const account = useCurrentAccount();
  const { execute, pending, error, clearError } = useExecute();
  const isPending = room.pending.some((p) => same(p, account?.address));
  return (
    <Card className="mx-auto max-w-md text-center">
      <p className="mb-1 text-lg font-semibold">You are not in this room yet</p>
      <p className="mb-5 text-sm text-muted">
        {room.members.length} member{room.members.length === 1 ? '' : 's'}. The creator approves new members.
      </p>
      {room.status !== RoomStatus.Open ? (
        <p className="text-sm text-muted">This room is no longer taking new members.</p>
      ) : isPending ? (
        <p className="rounded-xl bg-ice-soft px-4 py-3 text-sm text-ice">Request sent. Waiting for the creator to approve.</p>
      ) : (
        <Button variant="ice" loading={Boolean(pending)} onClick={() => execute('Sending request', txRequestJoin(room))}>
          {pending ?? 'Ask to join'}
        </Button>
      )}
      <div className="mt-3">
        <ErrorBanner message={error} onClose={clearError} />
      </div>
    </Card>
  );
}

// ===== Main action panel: changes with the room's status =====

function ActionPanel({ room, me, isCreator }: { room: RoomData; me: MemberData; isCreator: boolean }) {
  const { execute, pending, error, clearError } = useExecute();
  const { data: walletBalance } = useBalance(room.coinType);
  const [confirmLock, setConfirmLock] = useState(false);
  const due = me.net < 0n ? -me.net : 0n;
  const credit = me.net > 0n ? me.net : 0n;
  const fullyFunded = room.totalDeposited === room.totalDue;
  const deadlinePassed = useNow() > room.deadlineMs;
  const debtors = room.members.filter((m) => m.net < 0n);
  const depositedCount = debtors.filter((m) => m.deposited > 0n).length;

  let body: React.ReactNode = null;

  if (room.status === RoomStatus.Open) {
    body = (
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex-1">
          <p className="text-sm text-muted">Your balance so far</p>
          <p className="text-2xl font-semibold">
            <Amount units={me.net} coinType={room.coinType} signed />
          </p>
          <p className="mt-1 text-xs text-muted">
            {me.net < 0n ? 'You will owe this when the room locks.' : me.net > 0n ? 'You will receive this at settlement.' : 'You are even.'}
          </p>
        </div>
        {isCreator &&
          (confirmLock ? (
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted">No more expenses after locking.</span>
              <Button variant="ghost" onClick={() => setConfirmLock(false)}>
                Back
              </Button>
              <Button loading={Boolean(pending)} onClick={() => execute('Locking room', txLock(room))}>
                {pending ?? 'Lock room'}
              </Button>
            </div>
          ) : (
            <Button onClick={() => setConfirmLock(true)}>Lock room and settle up</Button>
          ))}
        {!isCreator && <p className="text-sm text-muted">The creator locks the room when everyone is done.</p>}
      </div>
    );
  } else if (room.status === RoomStatus.Locked) {
    const iAmLastDebtor = due > 0n && me.deposited === 0n && room.totalDeposited + due === room.totalDue;
    body = (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-6">
          <div className="flex-1">
            <p className="text-sm text-muted">
              Deposits {depositedCount} of {debtors.length}
            </p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-ice transition-all"
                style={{
                  width: `${room.totalDue === 0n ? 100 : Number((room.totalDeposited * 100n) / room.totalDue)}%`,
                }}
              />
            </div>
            <p className="mt-2 text-xs text-muted">
              <Amount units={room.totalDeposited} coinType={room.coinType} /> of{' '}
              <Amount units={room.totalDue} coinType={room.coinType} /> in escrow
            </p>
          </div>

          {due > 0n && me.deposited === 0n && !deadlinePassed && (
            <div className="text-right">
              <p className="mb-2 text-sm">
                You owe <Amount units={due} coinType={room.coinType} className="font-semibold" />
              </p>
              <Button
                variant="ice"
                loading={Boolean(pending)}
                disabled={walletBalance !== undefined && walletBalance < due}
                onClick={() => execute('Depositing', txDeposit(room, due, iAmLastDebtor))}
              >
                {pending ?? (iAmLastDebtor ? 'Deposit and split the ice ❄' : 'Deposit')}
              </Button>
              {walletBalance !== undefined && walletBalance < due && (
                <p className="mt-1 text-xs text-owe">Not enough {coinInfo(room.coinType).symbol} in your wallet.</p>
              )}
            </div>
          )}
          {due > 0n && me.deposited > 0n && <p className="text-sm text-gain">You deposited ✓</p>}
          {credit > 0n && (
            <p className="text-sm">
              You receive <Amount units={credit} coinType={room.coinType} className="font-semibold text-gain" /> at settlement
            </p>
          )}
        </div>

        {fullyFunded && (
          <Button variant="ice" className="w-full py-3 text-base" loading={Boolean(pending)} onClick={() => execute('Settling', txSettle(room))}>
            {pending ?? 'Split the ice ❄ Pay everyone'}
          </Button>
        )}
        {!fullyFunded && deadlinePassed && (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
            <span>The deadline passed before everyone deposited. Anyone can return all deposits.</span>
            <Button variant="secondary" loading={Boolean(pending)} onClick={() => execute('Refunding', txRefund(room))}>
              {pending ?? 'Refund everyone'}
            </Button>
          </div>
        )}
      </div>
    );
  } else if (room.status === RoomStatus.Settled) {
    body = <SettledSummary room={room} />;
  } else {
    body = (
      <p className="text-sm text-muted">
        This room is closed. {room.totalDeposited > 0n ? 'All deposits were refunded.' : 'No money moved.'}
      </p>
    );
  }

  return (
    <Card className={room.status === RoomStatus.Settled ? 'border-emerald-200' : ''}>
      {body}
      {isCreator && room.status === RoomStatus.Open && (
        <div className="mt-4 border-t border-line pt-3 text-right">
          <button
            className="text-xs text-muted hover:text-owe"
            onClick={() => {
              if (window.confirm('Close this room for everyone? No money has moved yet.')) {
                void execute('Closing room', txCancel(room));
              }
            }}
          >
            Close room
          </button>
        </div>
      )}
      <div className="mt-3">
        <ErrorBanner message={error} onClose={clearError} />
      </div>
    </Card>
  );
}

function SettledSummary({ room }: { room: RoomData }) {
  const { nameOf } = useNames();
  const creditors = room.members.filter((m) => m.net > 0n);
  const debtors = room.members.filter((m) => m.net < 0n);
  return (
    <div className="settle-pop text-center">
      <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-emerald-50 text-2xl">❄</div>
      <p className="text-xl font-semibold">Ice split. Everyone is square.</p>
      <p className="mb-5 text-sm text-muted">
        <Amount units={room.totalDue} coinType={room.coinType} /> paid out in one transaction.
      </p>
      <div className="mx-auto grid max-w-lg gap-3 text-left sm:grid-cols-2">
        <div className="rounded-xl bg-white p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Paid in</p>
          {debtors.map((m) => (
            <div key={m.address} className="flex items-center justify-between py-1">
              <Addr address={m.address} name={nameOf(m.address)} />
              <Amount units={-m.net} coinType={room.coinType} />
            </div>
          ))}
        </div>
        <div className="rounded-xl bg-white p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Paid out</p>
          {creditors.map((m) => (
            <div key={m.address} className="flex items-center justify-between py-1">
              <Addr address={m.address} name={nameOf(m.address)} />
              <Amount units={m.net} coinType={room.coinType} className="text-gain" />
            </div>
          ))}
        </div>
      </div>
      <SettledActions room={room} />
    </div>
  );
}

// ===== Expenses =====

function Expenses({ room, isCreator }: { room: RoomData; isCreator: boolean }) {
  const account = useCurrentAccount();
  const { nameOf } = useNames();
  const { data: expenses, isLoading } = useExpenses(room.expensesTableId, room.expenseCount);
  const { execute, pending, error, clearError } = useExecute();
  const [adding, setAdding] = useState(false);
  const open = room.status === RoomStatus.Open;
  const total = expenses?.reduce((a, e) => a + e.amount, 0n) ?? 0n;

  if (adding) return <AddExpense room={room} onDone={() => setAdding(false)} />;

  return (
    <Card>
      <CardTitle
        aside={
          open && (
            <Button variant="ice" className="py-2" onClick={() => setAdding(true)}>
              + Add expense
            </Button>
          )
        }
      >
        Expenses {expenses && expenses.length > 0 && <span className="normal-case">· <Amount units={total} coinType={room.coinType} /></span>}
      </CardTitle>
      {isLoading && <p className="text-sm text-muted">Loading expenses…</p>}
      {expenses && expenses.length === 0 && (
        <Empty title="No expenses yet">{open ? 'Add the first one: who paid, how much, and who shares it.' : null}</Empty>
      )}
      <ul className="space-y-2">
        {expenses?.map((e) => (
          <ExpenseRow
            key={e.id}
            expense={e}
            room={room}
            nameOf={nameOf}
            canRemove={open && (isCreator || same(e.loggedBy, account?.address))}
            removing={pending !== null}
            onRemove={() => execute('Removing expense', txRemoveExpense(room, e.id))}
          />
        ))}
      </ul>
      <div className="mt-3">
        <ErrorBanner message={error} onClose={clearError} />
      </div>
    </Card>
  );
}

function ExpenseRow({
  expense: e,
  room,
  nameOf,
  canRemove,
  removing,
  onRemove,
}: {
  expense: ExpenseData;
  room: RoomData;
  nameOf: (a: string) => string | undefined;
  canRemove: boolean;
  removing: boolean;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const modeLabel = e.splitMode === SplitMode.Equal ? 'equally' : e.splitMode === SplitMode.Exact ? 'by amount' : 'by %';
  return (
    <li className="rounded-xl border border-line bg-white">
      <button className="flex w-full items-center gap-3 px-3 py-3 text-left" onClick={() => setOpen(!open)}>
        <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-frost text-sm">
          🧾
          {e.receiptBlob && (
            <span className="absolute -bottom-1 -right-1 text-[10px]" title="Encrypted receipt attached">
              🔒
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{e.description || 'Expense'}</span>
          <span className="text-xs text-muted">
            Paid by {nameOf(e.payer) ?? `${e.payer.slice(0, 6)}…`} · split {modeLabel} between {e.participants.length} ·{' '}
            {formatDate(e.loggedAtMs)}
          </span>
        </span>
        <Amount units={e.amount} coinType={room.coinType} className="font-medium" />
      </button>
      {open && (
        <div className="border-t border-line px-3 py-3">
          <ul className="space-y-1">
            {e.participants.map((p, i) => (
              <li key={p} className="flex items-center justify-between text-sm">
                <Addr address={p} name={nameOf(p)} />
                <Amount units={e.shares[i]} coinType={room.coinType} />
              </li>
            ))}
          </ul>
          {e.receiptBlob && (
            <ReceiptViewer blobId={e.receiptBlob} access={{ kind: 'room', roomId: room.id, coinType: room.coinType }} />
          )}
          {canRemove && (
            <div className="mt-3 text-right">
              <Button variant="danger" className="py-1.5 text-xs" disabled={removing} onClick={onRemove}>
                Remove expense
              </Button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

// ===== Balances & members =====

function Balances({ room }: { room: RoomData }) {
  const { nameOf, setName } = useNames();
  const [editing, setEditing] = useState<string | null>(null);
  const locked = room.status === RoomStatus.Locked;
  const sorted = [...room.members].sort((a, b) => (b.net > a.net ? 1 : b.net < a.net ? -1 : 0));
  return (
    <Card>
      <CardTitle>Balances</CardTitle>
      <ul className="space-y-1">
        {sorted.map((m) => (
          <li key={m.address} className="flex items-center gap-2 rounded-lg px-1 py-1.5">
            <div className="min-w-0 flex-1">
              {editing === m.address ? (
                <Input
                  autoFocus
                  defaultValue={nameOf(m.address) ?? ''}
                  placeholder="Nickname"
                  className="py-1"
                  onBlur={(e) => {
                    setName(m.address, e.target.value);
                    setEditing(null);
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                />
              ) : (
                <div className="flex items-center gap-1">
                  <Addr address={m.address} name={nameOf(m.address)} />
                  <button
                    className="text-xs text-slate-300 hover:text-ice"
                    title="Set a nickname (only on this device)"
                    onClick={() => setEditing(m.address)}
                  >
                    ✎
                  </button>
                  {same(m.address, room.creator) && <span className="text-[10px] text-muted">creator</span>}
                </div>
              )}
            </div>
            <div className="text-right text-sm">
              <Amount units={m.net} coinType={room.coinType} signed />
              {locked && m.net < 0n && (
                <p className={`text-[11px] ${m.deposited > 0n ? 'text-gain' : 'text-muted'}`}>
                  {m.deposited > 0n ? 'deposited ✓' : 'waiting'}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 border-t border-line pt-3 text-xs text-muted">
        <span className="text-gain">+</span> is owed money, <span className="text-owe">−</span> owes money. Balances always add up to zero.
      </p>
    </Card>
  );
}

function ManageMembers({ room }: { room: RoomData }) {
  const { execute, pending, error, clearError } = useExecute();
  const { nameOf } = useNames();
  const [address, setAddress] = useState('');
  const valid = isValidAddress(address) && !room.members.some((m) => same(m.address, address.trim()));
  return (
    <Card>
      <CardTitle>Members</CardTitle>
      {room.pending.length > 0 && (
        <div className="mb-4">
          <p className="mb-2 text-sm font-medium">Asking to join</p>
          <ul className="space-y-2">
            {room.pending.map((p) => (
              <li key={p} className="flex items-center gap-2">
                <span className="flex-1">
                  <Addr address={p} name={nameOf(p)} />
                </span>
                <Button variant="ghost" className="px-2 py-1 text-xs" disabled={Boolean(pending)} onClick={() => execute('Rejecting', txApproveJoin(room, p, false))}>
                  Reject
                </Button>
                <Button className="px-3 py-1 text-xs" disabled={Boolean(pending)} onClick={() => execute('Approving', txApproveJoin(room, p, true))}>
                  Approve
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!valid) return;
          const digest = await execute('Adding member', txAddMembers(room, [address.trim()]));
          if (digest) setAddress('');
        }}
      >
        <Input placeholder="Add by address 0x…" className="num text-xs" value={address} onChange={(e) => setAddress(e.target.value)} />
        <Button type="submit" variant="secondary" disabled={!valid} loading={pending === 'Adding member'}>
          Add
        </Button>
      </form>
      <p className="mt-2 text-xs text-muted">Or share the invite link: people ask to join and you approve them here.</p>
      <div className="mt-3">
        <ErrorBanner message={error} onClose={clearError} />
      </div>
    </Card>
  );
}
