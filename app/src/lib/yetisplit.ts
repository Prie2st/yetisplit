/**
 * YetiSplit on-chain data: BCS layouts that mirror the Move structs, reads
 * through the Sui gRPC client, and transaction builders for every entry point
 * the app uses.
 */
import { bcs } from '@mysten/sui/bcs';
import { SuiGraphQLClient } from '@mysten/sui/graphql';
import type { SuiGrpcClient } from '@mysten/sui/grpc';
import { Transaction } from '@mysten/sui/transactions';
import { CLOCK_ID, GRAPHQL_URL, NETWORK, PACKAGE_ID } from './config';

let historyClient: SuiGraphQLClient | null = null;

/** Sponsored gas (Enoki): the sponsor owns the gas coin, so coins must not be split from it. */
export const SPONSORED_GAS = process.env.NEXT_PUBLIC_SPONSORED_GAS === "1";

/** A coin of `type` worth `balance`, drawn from the sender's coins and address balance. */
export function coinArg(tx: Transaction, balance: bigint, type: string) {
  return tx.coin({ balance, type, useGasCoin: !SPONSORED_GAS });
}
export function getHistoryClient() {
  historyClient ??= new SuiGraphQLClient({ url: GRAPHQL_URL, network: NETWORK });
  return historyClient;
}

// ===== BCS layouts (must match move/sources/split.move field order) =====

const MemberBcs = bcs.struct('Member', {
  paid: bcs.u64(),
  owed: bcs.u64(),
  deposited: bcs.u64(),
});

const RoomBcs = bcs.struct('Room', {
  id: bcs.Address,
  name: bcs.string(),
  creator: bcs.Address,
  members: bcs.struct('VecMap', {
    contents: bcs.vector(bcs.struct('Entry', { key: bcs.Address, value: MemberBcs })),
  }),
  pending: bcs.vector(bcs.Address),
  expenses: bcs.struct('Table', { id: bcs.Address, size: bcs.u64() }),
  next_expense_id: bcs.u64(),
  expense_count: bcs.u64(),
  status: bcs.u8(),
  deadline_ms: bcs.u64(),
  escrow: bcs.struct('Balance', { value: bcs.u64() }),
  total_due: bcs.u64(),
  total_deposited: bcs.u64(),
  settlement_blob: bcs.option(bcs.string()),
});

const ExpenseBcs = bcs.struct('Expense', {
  payer: bcs.Address,
  amount: bcs.u64(),
  description: bcs.string(),
  participants: bcs.vector(bcs.Address),
  shares: bcs.vector(bcs.u64()),
  split_mode: bcs.u8(),
  receipt_blob: bcs.option(bcs.string()),
  logged_by: bcs.Address,
  logged_at_ms: bcs.u64(),
});

const RoomCreatedBcs = bcs.struct('RoomCreated', {
  room_id: bcs.Address,
  creator: bcs.Address,
  name: bcs.string(),
  deadline_ms: bcs.u64(),
});

const MemberAddedBcs = bcs.struct('MemberAdded', {
  room_id: bcs.Address,
  member: bcs.Address,
});

// ===== Types =====

export const RoomStatus = { Open: 0, Locked: 1, Settled: 2, Failed: 3 } as const;
export const SplitMode = { Equal: 0, Exact: 1, Percent: 2 } as const;
export type SplitModeValue = (typeof SplitMode)[keyof typeof SplitMode];

export const STATUS_LABEL: Record<number, string> = {
  0: 'Open',
  1: 'Locked',
  2: 'Settled',
  3: 'Closed',
};

export type MemberData = {
  address: string;
  paid: bigint;
  owed: bigint;
  deposited: bigint;
  /** paid - owed: positive is owed money, negative owes money. */
  net: bigint;
};

export type RoomData = {
  id: string;
  coinType: string;
  name: string;
  creator: string;
  members: MemberData[];
  pending: string[];
  expensesTableId: string;
  expenseCount: number;
  status: number;
  deadlineMs: number;
  escrow: bigint;
  totalDue: bigint;
  totalDeposited: bigint;
  settlementBlob: string | null;
};

export type ExpenseData = {
  id: number;
  payer: string;
  amount: bigint;
  description: string;
  participants: string[];
  shares: bigint[];
  splitMode: number;
  receiptBlob: string | null;
  loggedBy: string;
  loggedAtMs: number;
};

export type RoomSummary = {
  id: string;
  name: string;
  coinType: string;
  status: number;
  memberCount: number;
  isCreator: boolean;
};

type Client = SuiGrpcClient;

// ===== Reads =====

/** `pkg::split::Room<0x2::sui::SUI>` -> `0x2::sui::SUI` */
export function typeArg(objectType: string): string {
  const start = objectType.indexOf('<');
  return start === -1 ? '' : objectType.slice(start + 1, objectType.lastIndexOf('>'));
}

function parseRoom(objectId: string, objectType: string, content: Uint8Array): RoomData {
  const r = RoomBcs.parse(content);
  return {
    id: objectId,
    coinType: typeArg(objectType),
    name: r.name,
    creator: r.creator,
    members: r.members.contents.map(({ key, value }) => {
      const paid = BigInt(value.paid);
      const owed = BigInt(value.owed);
      return { address: key, paid, owed, deposited: BigInt(value.deposited), net: paid - owed };
    }),
    pending: r.pending,
    expensesTableId: r.expenses.id,
    expenseCount: Number(r.expense_count),
    status: r.status,
    deadlineMs: Number(r.deadline_ms),
    escrow: BigInt(r.escrow.value),
    totalDue: BigInt(r.total_due),
    totalDeposited: BigInt(r.total_deposited),
    settlementBlob: r.settlement_blob ?? null,
  };
}

export async function fetchRoom(client: Client, roomId: string): Promise<RoomData> {
  const { object } = await client
    .getObject({ objectId: roomId, include: { content: true } })
    .catch(() => {
      throw new Error('This room does not exist on testnet. Check the link.');
    });
  if (!object.type.startsWith(`${PACKAGE_ID}::split::Room<`)) {
    throw new Error('This link is not a YetiSplit room.');
  }
  return parseRoom(object.objectId, object.type, object.content);
}

export async function fetchExpenses(client: Client, tableId: string): Promise<ExpenseData[]> {
  const expenses: ExpenseData[] = [];
  let page = await client.listDynamicFields({ parentId: tableId, include: { value: true }, limit: 50 });
  for (;;) {
    for (const field of page.dynamicFields) {
      const id = Number(bcs.u64().parse(field.name.bcs));
      const e = ExpenseBcs.parse(field.value.bcs);
      expenses.push({
        id,
        payer: e.payer,
        amount: BigInt(e.amount),
        description: e.description,
        participants: e.participants,
        shares: e.shares.map((s) => BigInt(s)),
        splitMode: e.split_mode,
        receiptBlob: e.receipt_blob ?? null,
        loggedBy: e.logged_by,
        loggedAtMs: Number(e.logged_at_ms),
      });
    }
    if (!page.hasNextPage) break;
    page = await client.listDynamicFields({
      parentId: tableId,
      include: { value: true },
      limit: 50,
      cursor: page.cursor,
    });
  }
  return expenses.sort((a, b) => b.loggedAtMs - a.loggedAtMs || b.id - a.id);
}

/**
 * Rooms the address created or was added to, found through events.
 * Reads the most recent events only, which is plenty for a hackathon demo.
 */
export async function fetchMyRooms(client: Client, address: string): Promise<RoomSummary[]> {
  const me = address.toLowerCase();
  const ids = new Set<string>();

  const history = getHistoryClient();
  try {
    const [created, added] = await Promise.all([
      history.listEvents({
        filter: { eventType: `${PACKAGE_ID}::split::RoomCreated`, sender: address },
        order: 'descending',
        limit: 50,
      }),
      history.listEvents({
        filter: { eventType: `${PACKAGE_ID}::split::MemberAdded` },
        order: 'descending',
        limit: 50,
      }),
    ]);
    for (const ev of created.events) ids.add(RoomCreatedBcs.parse(ev.bcs).room_id);
    for (const ev of added.events) {
      const e = MemberAddedBcs.parse(ev.bcs);
      if (e.member.toLowerCase() === me) ids.add(e.room_id);
    }
  } catch (e) {
    // The indexer being down should not hide rooms remembered on this device.
    console.warn('Room history unavailable', e);
  }
  for (const id of getRecentRooms()) ids.add(id);
  if (ids.size === 0) return [];

  const { objects } = await client.getObjects({ objectIds: [...ids], include: { content: true } });
  const rooms: RoomSummary[] = [];
  for (const obj of objects) {
    if (obj instanceof Error || !obj.type.startsWith(`${PACKAGE_ID}::split::Room<`)) continue;
    const room = parseRoom(obj.objectId, obj.type, obj.content);
    const isMember = room.members.some((m) => m.address.toLowerCase() === me);
    const isPending = room.pending.some((p) => p.toLowerCase() === me);
    if (!isMember && !isPending) continue;
    rooms.push({
      id: room.id,
      name: room.name,
      coinType: room.coinType,
      status: room.status,
      memberCount: room.members.length,
      isCreator: room.creator.toLowerCase() === me,
    });
  }
  return rooms;
}

/** Rooms opened on this device, so a room shows up before its first event is indexed. */
const RECENT_KEY = 'yetisplit:recent-rooms';

export function rememberRoom(id: string) {
  if (typeof window === 'undefined') return;
  const list = [id, ...getRecentRooms().filter((r) => r !== id)].slice(0, 20);
  window.localStorage.setItem(RECENT_KEY, JSON.stringify(list));
}

function getRecentRooms(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

// ===== Pure helpers mirroring Move =====

/** Same rules as `split::compute_shares`; throws with a readable message. */
export function computeShares(amount: bigint, n: number, mode: number, values: bigint[]): bigint[] {
  if (n <= 0) throw new Error('Pick at least one person to share it');
  const N = BigInt(n);
  if (mode === SplitMode.Equal) {
    const base = amount / N;
    const rem = amount % N;
    return Array.from({ length: n }, (_, i) => (BigInt(i) < rem ? base + 1n : base));
  }
  if (values.length !== n) throw new Error('Fill in a value for everyone');
  if (mode === SplitMode.Exact) {
    const sum = values.reduce((a, b) => a + b, 0n);
    if (sum !== amount) throw new Error('Exact amounts must add up to the total');
    return values;
  }
  if (mode === SplitMode.Percent) {
    if (values.some((v) => v <= 0n)) throw new Error('Every percentage must be above 0');
    const sum = values.reduce((a, b) => a + b, 0n);
    if (sum !== 10_000n) throw new Error('Percentages must add up to 100%');
    const shares = values.map((bps) => (amount * bps) / 10_000n);
    let rem = amount - shares.reduce((a, b) => a + b, 0n);
    for (let i = 0; rem > 0n; i++, rem--) shares[i] += 1n;
    return shares;
  }
  throw new Error('Unknown split mode');
}

/** Same rules as `prize::compute_amounts`. */
export function computePrizeAmounts(total: bigint, bps: number[]): bigint[] {
  if (bps.length === 0) throw new Error('Add at least one recipient');
  if (bps.some((b) => b <= 0)) throw new Error('Every share must be above 0%');
  if (bps.reduce((a, b) => a + b, 0) !== 10_000) throw new Error('Shares must add up to 100%');
  const amounts = bps.slice(0, -1).map((b) => (total * BigInt(b)) / 10_000n);
  amounts.push(total - amounts.reduce((a, b) => a + b, 0n));
  return amounts;
}

// ===== Transactions =====

const target = (module: string, fn: string) => `${PACKAGE_ID}::${module}::${fn}` as const;

export function txCreateRoom(coinType: string, name: string, deadlineMs: number) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('split', 'create'),
    typeArguments: [coinType],
    arguments: [tx.pure.string(name), tx.pure.u64(deadlineMs), tx.object(CLOCK_ID)],
  });
  return tx;
}

/** Reads the new room's ID from the RoomCreated event of a create transaction. */
export async function roomIdFromCreate(client: Client, digest: string): Promise<string> {
  const result = await client.waitForTransaction({ digest, include: { events: true } });
  const txResult = result.Transaction ?? result.FailedTransaction;
  const ev = txResult?.events?.find((e) => e.eventType === `${PACKAGE_ID}::split::RoomCreated`);
  if (!ev) throw new Error('Room was created, but its ID could not be read. Check your recent rooms.');
  return RoomCreatedBcs.parse(ev.bcs).room_id;
}

/** Members can only be added once the shared room exists, so this is a second transaction. */
export function txAddMembers(room: RoomData, members: string[]) {
  const tx = new Transaction();
  for (const m of members) {
    tx.moveCall({
      target: target('split', 'add_member'),
      typeArguments: [room.coinType],
      arguments: [tx.object(room.id), tx.pure.address(m)],
    });
  }
  return tx;
}

export function txRequestJoin(room: RoomData) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('split', 'request_join'),
    typeArguments: [room.coinType],
    arguments: [tx.object(room.id)],
  });
  return tx;
}

export function txApproveJoin(room: RoomData, member: string, approve: boolean) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('split', approve ? 'approve_join' : 'reject_join'),
    typeArguments: [room.coinType],
    arguments: [tx.object(room.id), tx.pure.address(member)],
  });
  return tx;
}

export function txAddExpense(
  room: RoomData,
  e: {
    payer: string;
    amount: bigint;
    description: string;
    participants: string[];
    mode: number;
    values: bigint[];
    receiptBlob?: string | null;
  },
) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('split', 'add_expense'),
    typeArguments: [room.coinType],
    arguments: [
      tx.object(room.id),
      tx.pure.address(e.payer),
      tx.pure.u64(e.amount),
      tx.pure.string(e.description),
      tx.pure.vector('address', e.participants),
      tx.pure.u8(e.mode),
      tx.pure.vector('u64', e.mode === SplitMode.Equal ? [] : e.values),
      tx.pure.option('string', e.receiptBlob ?? null),
      tx.object(CLOCK_ID),
    ],
  });
  return tx;
}

export function txRemoveExpense(room: RoomData, expenseId: number) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('split', 'remove_expense'),
    typeArguments: [room.coinType],
    arguments: [tx.object(room.id), tx.pure.u64(expenseId)],
  });
  return tx;
}

export function txLock(room: RoomData) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('split', 'lock'),
    typeArguments: [room.coinType],
    arguments: [tx.object(room.id), tx.object(CLOCK_ID)],
  });
  return tx;
}

/** Deposits exactly `amount`; if this completes funding, settles in the same transaction. */
export function txDeposit(room: RoomData, amount: bigint, settleToo: boolean) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('split', 'deposit'),
    typeArguments: [room.coinType],
    arguments: [tx.object(room.id), coinArg(tx, amount, room.coinType), tx.object(CLOCK_ID)],
  });
  if (settleToo) {
    tx.moveCall({
      target: target('split', 'settle'),
      typeArguments: [room.coinType],
      arguments: [tx.object(room.id)],
    });
  }
  return tx;
}

export function txSettle(room: RoomData) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('split', 'settle'),
    typeArguments: [room.coinType],
    arguments: [tx.object(room.id)],
  });
  return tx;
}

export function txRefund(room: RoomData) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('split', 'refund'),
    typeArguments: [room.coinType],
    arguments: [tx.object(room.id), tx.object(CLOCK_ID)],
  });
  return tx;
}

export function txSetSettlementReceipt(room: RoomData, blobId: string) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('split', 'set_settlement_receipt'),
    typeArguments: [room.coinType],
    arguments: [tx.object(room.id), tx.pure.string(blobId)],
  });
  return tx;
}

export function txCancel(room: RoomData) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('split', 'cancel'),
    typeArguments: [room.coinType],
    arguments: [tx.object(room.id)],
  });
  return tx;
}

export function txSplitPrize(coinType: string, total: bigint, recipients: string[], bps: number[], label: string) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('prize', 'split_prize'),
    typeArguments: [coinType],
    arguments: [
      coinArg(tx, total, coinType),
      tx.pure.vector('address', recipients),
      tx.pure.vector('u64', bps.map((b) => BigInt(b))),
      tx.pure.string(label),
      tx.pure.option('string', null),
    ],
  });
  return tx;
}

// ===== Errors =====

const ABORT_MESSAGES: Record<string, Record<number, string>> = {
  split: {
    0: 'Only the room creator can do that.',
    1: 'Everyone involved must be a member of the room.',
    2: 'That address is already a member.',
    3: 'The room is no longer open for changes.',
    4: 'The room has to be locked first.',
    7: 'The split values do not add up.',
    8: 'The amount must be more than 0.',
    10: 'Someone is listed twice.',
    11: 'You do not owe anything in this room.',
    12: 'You already deposited.',
    13: 'The deposit must match exactly what you owe.',
    14: 'Not everyone has deposited yet.',
    15: 'The deadline has passed.',
    16: 'Refunds open only after the deadline.',
    17: 'The room is full (50 members).',
    19: 'Only the person who logged it, or the creator, can remove it.',
    20: 'Pick a deadline in the future.',
    22: 'You already asked to join.',
    24: 'Text is too long (256 characters max).',
    25: 'Everyone has deposited, so settle instead of refunding.',
  },
  prize: {
    1: 'Every recipient needs a share.',
    2: 'Shares must each be above 0% and add up to 100%.',
    3: 'The prize amount must be more than 0.',
    4: 'At most 50 recipients.',
  },
  goal: {
    0: 'Only the recipient can claim.',
    1: 'This goal is no longer taking contributions.',
    2: 'The amount must be more than 0.',
    3: 'Pick a deadline in the future.',
    4: 'The target has not been reached yet.',
    5: 'Funds can be claimed once the target is reached or the deadline passes.',
    7: 'Refunds are not open for this goal.',
    8: 'Only the creator or recipient can cancel.',
    9: 'This goal is already closed.',
  },
  budget: {
    0: 'That admin key or pass belongs to a different budget.',
    1: 'The budget is frozen.',
    2: 'The amount must be more than 0.',
    3: 'Unknown spending pass.',
    4: 'This spending pass was revoked.',
    5: 'That is more than your remaining limit.',
    6: 'The budget does not have enough funds.',
    7: 'Amounts above the approval threshold need a request.',
    8: 'That request no longer exists.',
    10: 'Text is too long (256 characters max).',
  },
};

/** Turns a Move abort into a readable message when we recognise it. */
export function friendlyError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/rejected|denied|cancel/i.test(raw)) return 'You cancelled the request in your wallet.';
  if (/insufficient|balance/i.test(raw) && !/MoveAbort/i.test(raw)) {
    return 'Not enough funds in your wallet for this (including the network fee).';
  }
  for (const mod of Object.keys(ABORT_MESSAGES)) {
    const m = raw.match(new RegExp(`${mod}[^0-9]*?(?:,|abort code:?)\\s*(\\d+)`, 'i'));
    if (m && ABORT_MESSAGES[mod][Number(m[1])]) return ABORT_MESSAGES[mod][Number(m[1])];
  }
  return raw.length > 240 ? `${raw.slice(0, 240)}…` : raw;
}
