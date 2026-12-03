# YetiSplit Move package

Group money on Sui: split expenses, split prizes, raise toward a goal, and run a team budget.

| Module | What it does |
|---|---|
| `split` | Shared expense room. Members log expenses (equal / exact / percent), the creator locks, debtors deposit their net amount into escrow, and one `settle` pays every creditor. Refunds if not funded by the deadline. |
| `prize` | One payer splits a coin between many recipients by basis points in one transaction. |
| `goal` | Contributions toward a target with a deadline. All-or-nothing (refunds if missed) or keep-what's-raised. Contributors get a `Contribution` object used for refunds. |
| `budget` | Shared team account. Admin issues non-transferable `SpenderCap` passes with total or per-period limits; withdrawals above a threshold need approval. Admin can revoke, freeze and reclaim. |
| `receipt` | Helpers for Walrus blob IDs and Seal identity prefixes. |

Receipts are stored on Walrus and encrypted with Seal. `split::seal_approve`, `budget::seal_approve_spender` and `budget::seal_approve_admin` define who can decrypt them. Seal identities are `object_id_bytes || nonce`.

All modules are generic over the coin type `T` (USDC, SUI, $LOFI…).

## Deployments

| Network | Package ID |
|---|---|
| Testnet | `0x08640af11f39a058151aa14154dd67019ec217d863baba4494c743cc84d09a95` |

Full details (UpgradeCap, digests) in [deployments/testnet.json](deployments/testnet.json).

## Build and test

```
sui move build
sui move test
```

## Split mode in one example

| Expense | Paid by | Split |
|---|---|---|
| Airbnb 120 | Ada | Equal: Ada, Ben, Chi |
| Dinner 60 | Ben | Equal: Ada, Ben, Chi |
| Taxi 30 | Chi | Equal: Ada, Chi |

Nets: Ada +45, Ben 0, Chi −45. After `lock`, Chi deposits 45 and `settle` pays Ada 45. This is the `full_split_flow` test.
