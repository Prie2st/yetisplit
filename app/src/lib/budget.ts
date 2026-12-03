/** Budget mode: BCS layouts, reads and transactions for `yetisplit::budget`. */
import { bcs } from '@mysten/sui/bcs';
import type { SuiGrpcClient } from '@mysten/sui/grpc';
import { Transaction } from '@mysten/sui/transactions';
import { CLOCK_ID, PACKAGE_ID } from './config';
import { coinArg, getHistoryClient, typeArg } from './yetisplit';

const BudgetBcs = bcs.struct('Budget', {
  id: bcs.Address,
  name: bcs.string(),
  funds: bcs.struct('Balance', { value: bcs.u64() }),
  frozen: bcs.bool(),
  approval_threshold: bcs.u64(),
  allowances: bcs.struct('Table', { id: bcs.Address, size: bcs.u64() }),
  requests: bcs.struct('Table', { id: bcs.Address, size: bcs.u64() }),
  next_request_id: bcs.u64(),
  total_funded: bcs.u64(),
  total_spent: bcs.u64(),
  pass_count: bcs.u64(),
});

const AllowanceBcs = bcs.struct('Allowance', {
  holder: bcs.Address,
  label: bcs.string(),
  limit: bcs.u64(),
  spent: bcs.u64(),
  period_ms: bcs.u64(),
  period_start_ms: bcs.u64(),
  revoked: bcs.bool(),
});

const RequestBcs = bcs.struct('Request', {
  pass_id: bcs.Address,
  requester: bcs.Address,
  amount: bcs.u64(),
  memo: bcs.string(),
  receipt_blob: bcs.option(bcs.string()),
  created_ms: bcs.u64(),
});

const AdminCapBcs = bcs.struct('AdminCap', { id: bcs.Address, budget_id: bcs.Address });
const SpenderCapBcs = bcs.struct('SpenderCap', { id: bcs.Address, budget_id: bcs.Address, label: bcs.string() });

const WithdrawalBcs = bcs.struct('Withdrawal', {
  budget_id: bcs.Address,
  pass_id: bcs.Address,
  holder: bcs.Address,
  amount: bcs.u64(),
  memo: bcs.string(),
  receipt_blob: bcs.option(bcs.string()),
});

const BudgetCreatedBcs = bcs.struct('BudgetCreated', { budget_id: bcs.Address, admin: bcs.Address, name: bcs.string() });

export type BudgetData = {
  id: string;
  coinType: string;
  name: string;
  balance: bigint;
  frozen: boolean;
  approvalThreshold: bigint;
  allowancesTableId: string;
  requestsTableId: string;
  passCount: number;
  requestCount: number;
  totalFunded: bigint;
  totalSpent: bigint;
};

export type PassData = {
  passId: string;
  holder: string;
  label: string;
  limit: bigint;
  spent: bigint;
  periodMs: number;
  periodStartMs: number;
  revoked: boolean;
};

export type RequestData = {
  requestId: number;
  passId: string;
  requester: string;
  amount: bigint;
  memo: string;
  receiptBlob: string | null;
  createdMs: number;
};

export type WithdrawalData = {
  passId: string;
  holder: string;
  amount: bigint;
  memo: string;
  receiptBlob: string | null;
  digest: string;
};

export type MyBudgetCaps = { adminCapId: string | null; pass: { id: string; label: string } | null };

type Client = SuiGrpcClient;
const BUDGET_TYPE = `${PACKAGE_ID}::budget::Budget<`;

function parseBudget(objectId: string, type: string, content: Uint8Array): BudgetData {
  const b = BudgetBcs.parse(content);
  return {
    id: objectId,
    coinType: typeArg(type),
    name: b.name,
    balance: BigInt(b.funds.value),
    frozen: b.frozen,
    approvalThreshold: BigInt(b.approval_threshold),
    allowancesTableId: b.allowances.id,
    requestsTableId: b.requests.id,
    passCount: Number(b.pass_count),
    requestCount: Number(b.requests.size),
    totalFunded: BigInt(b.total_funded),
    totalSpent: BigInt(b.total_spent),
  };
}

export async function fetchBudget(client: Client, budgetId: string): Promise<BudgetData> {
  const { object } = await client
    .getObject({ objectId: budgetId, include: { content: true } })
    .catch(() => {
      throw new Error('This budget does not exist on testnet. Check the link.');
    });
  if (!object.type.startsWith(BUDGET_TYPE)) throw new Error('This link is not a YetiSplit budget.');
  return parseBudget(object.objectId, object.type, object.content);
}

async function allFields(client: Client, parentId: string) {
  const out = [];
  let page = await client.listDynamicFields({ parentId, include: { value: true }, limit: 50 });
  for (;;) {
    out.push(...page.dynamicFields);
    if (!page.hasNextPage) break;
    page = await client.listDynamicFields({ parentId, include: { value: true }, limit: 50, cursor: page.cursor });
  }
  return out;
}

export async function fetchPasses(client: Client, tableId: string): Promise<PassData[]> {
  const fields = await allFields(client, tableId);
  return fields.map((f) => {
    const a = AllowanceBcs.parse(f.value.bcs);
    return {
      passId: bcs.Address.parse(f.name.bcs),
      holder: a.holder,
      label: a.label,
      limit: BigInt(a.limit),
      spent: BigInt(a.spent),
      periodMs: Number(a.period_ms),
      periodStartMs: Number(a.period_start_ms),
      revoked: a.revoked,
    };
  });
}

export async function fetchRequests(client: Client, tableId: string): Promise<RequestData[]> {
  const fields = await allFields(client, tableId);
  return fields
    .map((f) => {
      const r = RequestBcs.parse(f.value.bcs);
      return {
        requestId: Number(bcs.u64().parse(f.name.bcs)),
        passId: r.pass_id,
        requester: r.requester,
        amount: BigInt(r.amount),
        memo: r.memo,
        receiptBlob: r.receipt_blob ?? null,
        createdMs: Number(r.created_ms),
      };
    })
    .sort((a, b) => a.createdMs - b.createdMs);
}

/** The connected account's admin key and spending pass for one budget, if any. */
export async function fetchMyCaps(client: Client, owner: string, budgetId: string): Promise<MyBudgetCaps> {
  const id = budgetId.toLowerCase();
  const [admins, passes] = await Promise.all([
    client.listOwnedObjects({ owner, type: `${PACKAGE_ID}::budget::AdminCap`, include: { content: true }, limit: 50 }),
    client.listOwnedObjects({ owner, type: `${PACKAGE_ID}::budget::SpenderCap`, include: { content: true }, limit: 50 }),
  ]);
  const admin = admins.objects.find((o) => AdminCapBcs.parse(o.content).budget_id.toLowerCase() === id);
  const pass = passes.objects.find((o) => SpenderCapBcs.parse(o.content).budget_id.toLowerCase() === id);
  return {
    adminCapId: admin?.objectId ?? null,
    pass: pass ? { id: pass.objectId, label: SpenderCapBcs.parse(pass.content).label } : null,
  };
}

/** Budgets where the account holds the admin key or a pass. */
export async function fetchMyBudgets(client: Client, owner: string) {
  const [admins, passes] = await Promise.all([
    client.listOwnedObjects({ owner, type: `${PACKAGE_ID}::budget::AdminCap`, include: { content: true }, limit: 50 }),
    client.listOwnedObjects({ owner, type: `${PACKAGE_ID}::budget::SpenderCap`, include: { content: true }, limit: 50 }),
  ]);
  const roles = new Map<string, 'admin' | 'member'>();
  for (const o of passes.objects) roles.set(SpenderCapBcs.parse(o.content).budget_id, 'member');
  for (const o of admins.objects) roles.set(AdminCapBcs.parse(o.content).budget_id, 'admin');
  if (roles.size === 0) return [];
  const { objects } = await client.getObjects({ objectIds: [...roles.keys()], include: { content: true } });
  return objects.flatMap((o) => {
    if (o instanceof Error || !o.type.startsWith(BUDGET_TYPE)) return [];
    const b = parseBudget(o.objectId, o.type, o.content);
    return [{ ...b, role: roles.get(o.objectId) ?? roles.get(b.id) ?? 'member' }];
  });
}

export async function fetchWithdrawals(budgetId: string): Promise<WithdrawalData[]> {
  const page = await getHistoryClient().listEvents({
    filter: { eventType: `${PACKAGE_ID}::budget::Withdrawal` },
    order: 'descending',
    limit: 50,
  });
  return page.events
    .map((ev) => ({ w: WithdrawalBcs.parse(ev.bcs), digest: ev.transactionDigest }))
    .filter(({ w }) => w.budget_id.toLowerCase() === budgetId.toLowerCase())
    .map(({ w, digest }) => ({
      passId: w.pass_id,
      holder: w.holder,
      amount: BigInt(w.amount),
      memo: w.memo,
      receiptBlob: w.receipt_blob ?? null,
      digest,
    }));
}

/** Mirrors `budget::remaining`: what a pass can still withdraw now. */
export function remainingOf(p: PassData, now: number): bigint {
  if (p.revoked) return 0n;
  const spent = p.periodMs > 0 && now >= p.periodStartMs + p.periodMs ? 0n : p.spent;
  return spent >= p.limit ? 0n : p.limit - spent;
}

export async function budgetIdFromCreate(client: Client, digest: string): Promise<string> {
  const result = await client.waitForTransaction({ digest, include: { events: true } });
  const tx = result.Transaction ?? result.FailedTransaction;
  const ev = tx?.events?.find((e) => e.eventType === `${PACKAGE_ID}::budget::BudgetCreated`);
  if (!ev) throw new Error('Budget was created, but its ID could not be read.');
  return BudgetCreatedBcs.parse(ev.bcs).budget_id;
}

// ===== Transactions =====

const target = (fn: string) => `${PACKAGE_ID}::budget::${fn}` as const;

export function txCreateBudget(coinType: string, name: string, threshold: bigint) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('create'),
    typeArguments: [coinType],
    arguments: [tx.pure.string(name), tx.pure.u64(threshold)],
  });
  return tx;
}

export function txFund(b: BudgetData, amount: bigint) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('fund'),
    typeArguments: [b.coinType],
    arguments: [tx.object(b.id), coinArg(tx, amount, b.coinType)],
  });
  return tx;
}

export function txIssuePass(b: BudgetData, adminCapId: string, holder: string, label: string, limit: bigint, periodMs: number) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('issue_pass'),
    typeArguments: [b.coinType],
    arguments: [
      tx.object(b.id),
      tx.object(adminCapId),
      tx.pure.address(holder),
      tx.pure.string(label),
      tx.pure.u64(limit),
      tx.pure.u64(periodMs),
      tx.object(CLOCK_ID),
    ],
  });
  return tx;
}

export function txSetAllowance(b: BudgetData, adminCapId: string, passId: string, limit: bigint, periodMs: number) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('set_allowance'),
    typeArguments: [b.coinType],
    arguments: [tx.object(b.id), tx.object(adminCapId), tx.pure.id(passId), tx.pure.u64(limit), tx.pure.u64(periodMs), tx.object(CLOCK_ID)],
  });
  return tx;
}

export function txRevoke(b: BudgetData, adminCapId: string, passId: string) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('revoke'),
    typeArguments: [b.coinType],
    arguments: [tx.object(b.id), tx.object(adminCapId), tx.pure.id(passId)],
  });
  return tx;
}

export function txSetFrozen(b: BudgetData, adminCapId: string, frozen: boolean) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('set_frozen'),
    typeArguments: [b.coinType],
    arguments: [tx.object(b.id), tx.object(adminCapId), tx.pure.bool(frozen)],
  });
  return tx;
}

export function txSetThreshold(b: BudgetData, adminCapId: string, threshold: bigint) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('set_approval_threshold'),
    typeArguments: [b.coinType],
    arguments: [tx.object(b.id), tx.object(adminCapId), tx.pure.u64(threshold)],
  });
  return tx;
}

export function txReclaim(b: BudgetData, adminCapId: string, amount: bigint, to: string) {
  const tx = new Transaction();
  const [coin] = tx.moveCall({
    target: target('reclaim'),
    typeArguments: [b.coinType],
    arguments: [tx.object(b.id), tx.object(adminCapId), tx.pure.u64(amount)],
  });
  tx.transferObjects([coin], tx.pure.address(to));
  return tx;
}

export function txWithdraw(b: BudgetData, passId: string, amount: bigint, memo: string, receiptBlob: string | null, to: string) {
  const tx = new Transaction();
  const [coin] = tx.moveCall({
    target: target('withdraw'),
    typeArguments: [b.coinType],
    arguments: [
      tx.object(b.id),
      tx.object(passId),
      tx.pure.u64(amount),
      tx.pure.string(memo),
      tx.pure.option('string', receiptBlob),
      tx.object(CLOCK_ID),
    ],
  });
  tx.transferObjects([coin], tx.pure.address(to));
  return tx;
}

export function txRequestWithdrawal(b: BudgetData, passId: string, amount: bigint, memo: string, receiptBlob: string | null) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('request_withdrawal'),
    typeArguments: [b.coinType],
    arguments: [
      tx.object(b.id),
      tx.object(passId),
      tx.pure.u64(amount),
      tx.pure.string(memo),
      tx.pure.option('string', receiptBlob),
      tx.object(CLOCK_ID),
    ],
  });
  return tx;
}

export function txDecideRequest(b: BudgetData, adminCapId: string, requestId: number, approve: boolean) {
  const tx = new Transaction();
  tx.moveCall({
    target: target(approve ? 'approve_request' : 'reject_request'),
    typeArguments: [b.coinType],
    arguments: approve
      ? [tx.object(b.id), tx.object(adminCapId), tx.pure.u64(requestId), tx.object(CLOCK_ID)]
      : [tx.object(b.id), tx.object(adminCapId), tx.pure.u64(requestId)],
  });
  return tx;
}

export function txCancelRequest(b: BudgetData, passId: string, requestId: number) {
  const tx = new Transaction();
  tx.moveCall({
    target: target('cancel_request'),
    typeArguments: [b.coinType],
    arguments: [tx.object(b.id), tx.object(passId), tx.pure.u64(requestId)],
  });
  return tx;
}

export const PERIODS = [
  { label: 'Total (no reset)', ms: 0 },
  { label: 'Per day', ms: 86_400_000 },
  { label: 'Per week', ms: 7 * 86_400_000 },
  { label: 'Per 30 days', ms: 30 * 86_400_000 },
];

export function periodLabel(ms: number): string {
  return PERIODS.find((p) => p.ms === ms)?.label ?? `Every ${Math.round(ms / 3_600_000)} h`;
}
