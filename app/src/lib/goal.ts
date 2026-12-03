/** Goal mode: BCS layouts, reads and transactions for `yetisplit::goal`. */
import { bcs } from '@mysten/sui/bcs';
import type { SuiGrpcClient } from '@mysten/sui/grpc';
import { Transaction } from '@mysten/sui/transactions';
import { CLOCK_ID, PACKAGE_ID } from './config';
import { coinArg, getHistoryClient, typeArg } from './yetisplit';

const GoalBcs = bcs.struct('Goal', {
  id: bcs.Address,
  name: bcs.string(),
  creator: bcs.Address,
  recipient: bcs.Address,
  target: bcs.u64(),
  deadline_ms: bcs.u64(),
  all_or_nothing: bcs.bool(),
  funds: bcs.struct('Balance', { value: bcs.u64() }),
  total_raised: bcs.u64(),
  total_refunded: bcs.u64(),
  contribution_count: bcs.u64(),
  claimed: bcs.bool(),
  cancelled: bcs.bool(),
});

const ContributionBcs = bcs.struct('Contribution', {
  id: bcs.Address,
  goal_id: bcs.Address,
  amount: bcs.u64(),
});

const GoalCreatedBcs = bcs.struct('GoalCreated', {
  goal_id: bcs.Address,
  creator: bcs.Address,
  recipient: bcs.Address,
  target: bcs.u64(),
  deadline_ms: bcs.u64(),
  all_or_nothing: bcs.bool(),
});

const ContributedBcs = bcs.struct('Contributed', {
  goal_id: bcs.Address,
  contributor: bcs.Address,
  amount: bcs.u64(),
  total_raised: bcs.u64(),
});

export type GoalData = {
  id: string;
  coinType: string;
  name: string;
  creator: string;
  recipient: string;
  target: bigint;
  deadlineMs: number;
  allOrNothing: boolean;
  balance: bigint;
  totalRaised: bigint;
  totalRefunded: bigint;
  contributionCount: number;
  claimed: boolean;
  cancelled: boolean;
};

export type ContributionData = { id: string; goalId: string; amount: bigint };
export type ContributionEvent = { contributor: string; amount: bigint; digest: string };

type Client = SuiGrpcClient;
const GOAL_TYPE = `${PACKAGE_ID}::goal::Goal<`;

function parseGoal(objectId: string, type: string, content: Uint8Array): GoalData {
  const g = GoalBcs.parse(content);
  return {
    id: objectId,
    coinType: typeArg(type),
    name: g.name,
    creator: g.creator,
    recipient: g.recipient,
    target: BigInt(g.target),
    deadlineMs: Number(g.deadline_ms),
    allOrNothing: g.all_or_nothing,
    balance: BigInt(g.funds.value),
    totalRaised: BigInt(g.total_raised),
    totalRefunded: BigInt(g.total_refunded),
    contributionCount: Number(g.contribution_count),
    claimed: g.claimed,
    cancelled: g.cancelled,
  };
}

export async function fetchGoal(client: Client, goalId: string): Promise<GoalData> {
  const { object } = await client
    .getObject({ objectId: goalId, include: { content: true } })
    .catch(() => {
      throw new Error('This goal does not exist on testnet. Check the link.');
    });
  if (!object.type.startsWith(GOAL_TYPE)) throw new Error('This link is not a YetiSplit goal.');
  return parseGoal(object.objectId, object.type, object.content);
}

/** The connected account's unrefunded contributions to one goal. */
export async function fetchMyContributions(client: Client, owner: string, goalId: string): Promise<ContributionData[]> {
  const out: ContributionData[] = [];
  let page = await client.listOwnedObjects({
    owner,
    type: `${PACKAGE_ID}::goal::Contribution`,
    include: { content: true },
    limit: 50,
  });
  for (;;) {
    for (const o of page.objects) {
      const c = ContributionBcs.parse(o.content);
      if (c.goal_id.toLowerCase() === goalId.toLowerCase()) {
        out.push({ id: o.objectId, goalId: c.goal_id, amount: BigInt(c.amount) });
      }
    }
    if (!page.hasNextPage) break;
    page = await client.listOwnedObjects({
      owner,
      type: `${PACKAGE_ID}::goal::Contribution`,
      include: { content: true },
      limit: 50,
      cursor: page.cursor,
    });
  }
  return out;
}

/** Recent contributions to a goal, newest first (from the GraphQL indexer). */
export async function fetchContributionEvents(goalId: string): Promise<ContributionEvent[]> {
  const page = await getHistoryClient().listEvents({
    filter: { eventType: `${PACKAGE_ID}::goal::Contributed` },
    order: 'descending',
    limit: 50,
  });
  return page.events
    .map((ev) => ({ e: ContributedBcs.parse(ev.bcs), digest: ev.transactionDigest }))
    .filter(({ e }) => e.goal_id.toLowerCase() === goalId.toLowerCase())
    .map(({ e, digest }) => ({ contributor: e.contributor, amount: BigInt(e.amount), digest }));
}

export type GoalSummary = { id: string; name: string; coinType: string; target: bigint; raised: bigint; state: string };

export function goalState(g: GoalData, now: number): 'open' | 'reached' | 'claimed' | 'cancelled' | 'failed' | 'ended' {
  if (g.claimed) return 'claimed';
  if (g.cancelled) return 'cancelled';
  const reached = g.totalRaised >= g.target;
  if (now <= g.deadlineMs) return reached ? 'reached' : 'open';
  if (g.allOrNothing && !reached) return 'failed';
  return 'ended';
}

/** Goals the account created, plus goals opened on this device. */
export async function fetchMyGoals(client: Client, address: string): Promise<GoalSummary[]> {
  const ids = new Set<string>(getRecent());
  try {
    const page = await getHistoryClient().listEvents({
      filter: { eventType: `${PACKAGE_ID}::goal::GoalCreated`, sender: address },
      order: 'descending',
      limit: 50,
    });
    for (const ev of page.events) ids.add(GoalCreatedBcs.parse(ev.bcs).goal_id);
  } catch (e) {
    console.warn('Goal history unavailable', e);
  }
  if (ids.size === 0) return [];
  const { objects } = await client.getObjects({ objectIds: [...ids], include: { content: true } });
  const now = Date.now();
  return objects.flatMap((o) => {
    if (o instanceof Error || !o.type.startsWith(GOAL_TYPE)) return [];
    const g = parseGoal(o.objectId, o.type, o.content);
    return [{ id: g.id, name: g.name, coinType: g.coinType, target: g.target, raised: g.totalRaised, state: goalState(g, now) }];
  });
}

const RECENT_KEY = 'yetisplit:recent-goals';
export function rememberGoal(id: string) {
  const list = [id, ...getRecent().filter((r) => r !== id)].slice(0, 20);
  window.localStorage.setItem(RECENT_KEY, JSON.stringify(list));
}
function getRecent(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export async function goalIdFromCreate(client: Client, digest: string): Promise<string> {
  const result = await client.waitForTransaction({ digest, include: { events: true } });
  const tx = result.Transaction ?? result.FailedTransaction;
  const ev = tx?.events?.find((e) => e.eventType === `${PACKAGE_ID}::goal::GoalCreated`);
  if (!ev) throw new Error('Goal was created, but its ID could not be read.');
  return GoalCreatedBcs.parse(ev.bcs).goal_id;
}

// ===== Transactions =====

const target = (fn: string) => `${PACKAGE_ID}::goal::${fn}` as const;

export function txCreateGoal(
  coinType: string,
  g: { name: string; recipient: string; target: bigint; deadlineMs: number; allOrNothing: boolean },
) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('create'),
    typeArguments: [coinType],
    arguments: [
      tx.pure.string(g.name),
      tx.pure.address(g.recipient),
      tx.pure.u64(g.target),
      tx.pure.u64(g.deadlineMs),
      tx.pure.bool(g.allOrNothing),
      tx.object(CLOCK_ID),
    ],
  });
  return tx;
}

export function txContribute(goal: GoalData, amount: bigint) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('contribute'),
    typeArguments: [goal.coinType],
    arguments: [tx.object(goal.id), coinArg(tx, amount, goal.coinType), tx.object(CLOCK_ID)],
  });
  return tx;
}

export function txClaim(goal: GoalData) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('claim'),
    typeArguments: [goal.coinType],
    arguments: [tx.object(goal.id), tx.object(CLOCK_ID)],
  });
  return tx;
}

export function txCancelGoal(goal: GoalData) {
  const tx = new Transaction();
  tx.moveCall({ target: target('cancel'), typeArguments: [goal.coinType], arguments: [tx.object(goal.id)] });
  return tx;
}

/** Refunds every listed contribution in one transaction. */
export function txRefundAll(goal: GoalData, contributions: ContributionData[]) {
  const tx = new Transaction();
  for (const c of contributions) {
    tx.moveCall({
      target: target('refund'),
      typeArguments: [goal.coinType],
      arguments: [tx.object(goal.id), tx.object(c.id), tx.object(CLOCK_ID)],
    });
  }
  return tx;
}
