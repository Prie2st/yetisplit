# Architecture

## Overview

```
Browser (Next.js, dApp Kit)
 ├─ reads:  Sui gRPC full node (objects, dynamic fields, balances)
 │          Sui GraphQL indexer (event history: rooms, contributions, withdrawals)
 ├─ writes: wallet signs PTBs → Sui testnet
 │          (optional) /api/sponsor → Enoki pays gas
 └─ receipts: Seal encrypt in browser → /api/walrus → Walrus upload relay
              Walrus aggregator → Seal decrypt (key servers check seal_approve*)
```

## Move package (`move/sources`)

| Module | Key objects | Notes |
|---|---|---|
| `split` | `Room<T>` (shared): members `VecMap<address, Member>`, expenses `Table<u64, Expense>`, escrow `Balance<T>` | States: Open → Locked → Settled / Failed. Join requests need creator approval so strangers cannot log fake expenses. Max 50 members. |
| `prize` | none (pure function) | `split_prize` splits a coin by basis points; rounding dust goes to the last recipient. |
| `goal` | `Goal<T>` (shared), `Contribution` (owned) | Refunds burn the `Contribution`. Creator or recipient can cancel before a claim. |
| `budget` | `Budget<T>` (shared), `AdminCap` (owned, transferable), `SpenderCap` (owned, **key only** so it cannot be transferred) | Limits live in the budget (`Table<ID, Allowance>`) so the admin can change or revoke them. Periods roll over lazily on the next spend. |
| `receipt` | none | Blob ID / text length checks and the Seal identity prefix check. |

### Rounding

- Equal splits: remainder units go to the first participants.
- Percentage splits: floors first, then one unit at a time to the first participants.
- Shares always add up to exactly the expense amount, so total paid equals total owed and the
  escrow is empty after settlement (asserted on-chain).

### Seal access policies

Seal identities are `object_id_bytes || 8-byte nonce`, so each receipt is bound to one room or budget.

| Function | Who can decrypt |
|---|---|
| `split::seal_approve` | Members of the room |
| `budget::seal_approve_spender` | Holders of an active (not revoked) pass for that budget |
| `budget::seal_approve_admin` | Holder of the budget's `AdminCap` |

Key servers: Mysten Labs testnet committee server + independent server, threshold 2 of 2.

## App (`app/src`)

| Path | Purpose |
|---|---|
| `lib/yetisplit.ts` | Split: BCS layouts mirroring the Move structs, reads, PTB builders, abort-code messages |
| `lib/goal.ts`, `lib/budget.ts` | Same for Goal and Budget |
| `lib/receipts.ts` | Seal encrypt/decrypt (one Seal client and session key per address), Walrus fetch |
| `lib/hooks.ts` | React Query hooks; `useExecute` signs, executes (or sponsors), waits, refreshes |
| `app/api/walrus` | Stores Seal ciphertexts on Walrus with a server wallet; rejects anything not encrypted for this package |
| `app/api/sponsor` | Enoki sponsorship; only sponsors calls into this package and `0x2` |
| `components/split/SettledCard.tsx` | Canvas-drawn share card and settlement record |

Objects are parsed from BCS, not from JSON, because the JSON shape differs between gRPC and GraphQL.

## Testing done

- `sui move test`: 42 tests (all passing), including the worked example, refunds, limits and failure cases.
- Live on testnet, through the app: create room, add member, expenses with encrypted receipt,
  lock, deposit from a second wallet, settle, settlement card and record; prize split; goal
  contribute/claim and cancel/refund; budget fund, pass, withdraw with receipt, request and approve,
  admin decrypt.
