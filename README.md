<p align="center">
  <img src="assets/yetisplit-logo-1024.png" alt="YetiSplit" width="120" />
</p>

<h1 align="center">YetiSplit</h1>

<p align="center"><b>Group money on Sui. Split it, lock it, split the ice.</b><br/>
Shared expenses, prize payouts, group goals and team budgets, settled on-chain with receipts on Walrus that only your group can open.</p>

<p align="center">Built for <b>CLAY Hackathon III</b> · Sui testnet</p>

---

## Why

Bill-splitting apps keep a ledger and then everyone pays each other by bank transfer, one by one.
Crypto payment tools work, but they look like block explorers. YetiSplit is a clean app where the
**contract holds the money and enforces the rules**, so settling up is one click and nobody has to
trust whoever "holds the kitty".

## Four tools

| | What it does | What makes it Sui |
|---|---|---|
| 🧊 **Split** | Log shared expenses (equal, exact or % splits). Lock the room, every debtor deposits exactly what they owe into escrow, and **one `settle` call pays every creditor**. Missed deadline? Everyone is refunded. | Shared `Room` object with escrow; the last deposit and settlement run in **one programmable transaction block** |
| 🏆 **Prize** | Split one payout between a team by percentage, e.g. a hackathon prize 40/35/25. | All transfers happen atomically in a single transaction |
| 🎯 **Goal** | Chip in toward a target by a deadline. **All-or-nothing** (refunds if missed) or **keep-what's-raised**. | Each contribution mints a `Contribution` object you hand back for a refund |
| 💼 **Budget** | A team account. The admin gives teammates **spending passes** with limits (total, daily, weekly, monthly). Big withdrawals need approval. Revoke, freeze, take back funds. | Capability pattern: transferable `AdminCap`, **non-transferable** `SpenderCap` |

**Encrypted receipts.** Attach a photo or PDF to an expense or a budget withdrawal. It is encrypted in
the browser with **Seal**, stored on **Walrus**, and only people the on-chain policy allows can
decrypt it: room members for a split, the admin and pass holders for a budget. Settled rooms can save
an encrypted, tamper-proof settlement record the same way.

**Shareable settlement card.** When a room settles, YetiSplit draws a "Settled on Sui" card you can
download or share on X.

## Sui stack

- **Move** (2024 edition): 5 modules, 42 unit tests
- **Programmable transaction blocks**: deposit + settle together, multi-recipient payouts
- **Seal**: threshold encryption with access policies written in Move (`seal_approve*`)
- **Walrus**: encrypted receipt storage (upload relay; reads from the public aggregator)
- **dApp Kit + gRPC client** (`@mysten/sui` 3) and the **GraphQL indexer** for history
- **Enoki**: Google sign-in (zkLogin) and sponsored gas, switched on with API keys

## Deployment (testnet)

| | ID |
|---|---|
| Package | `0x08640af11f39a058151aa14154dd67019ec217d863baba4494c743cc84d09a95` |
| Explorer | [suiscan.xyz/testnet](https://suiscan.xyz/testnet/object/0x08640af11f39a058151aa14154dd67019ec217d863baba4494c743cc84d09a95) |

Details in [move/deployments/testnet.json](move/deployments/testnet.json).

## Repository

```
move/     Move package: split, prize, goal, budget, receipt (+ tests)
app/      Next.js 16 app: screens, chain reads, transactions, Seal + Walrus receipts
assets/   Logo
docs/     Architecture notes, demo script, submission checklist
```

## Run it

Contracts:

```
cd move
sui move test
```

App:

```
cd app
npm install
cp .env.example .env.local   # optional keys, see below
npm run dev
```

Open http://localhost:3000 and connect a Sui wallet set to **testnet** (for example Slush). Get
testnet SUI from the faucet. In development there is also a throwaway burner wallet for quick tests.

| Optional `.env.local` | Turns on |
|---|---|
| `WALRUS_UPLOADER_SECRET_KEY` | Encrypted receipts (server wallet with testnet SUI + WAL pays for storage) |
| `NEXT_PUBLIC_ENOKI_API_KEY`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Sign in with Google (zkLogin) |
| `ENOKI_PRIVATE_KEY`, `NEXT_PUBLIC_SPONSORED_GAS=1` | Gas-free transactions for users |

## How Split settles (the interesting part)

A Sui transaction has one sender, so "everyone pays at once" is impossible with plain transfers.
YetiSplit uses **escrow** instead:

1. Members log expenses. The contract keeps each member's `paid` and `owed`.
2. The creator **locks** the room. Net balance = paid − owed.
3. Each debtor **deposits** exactly their net amount into the room (the contract rejects any other amount).
4. When the escrow is full, **anyone** calls `settle`, which pays every creditor in the same transaction.
5. If the deadline passes first, `refund` returns every deposit. Funds can never get stuck.

Because everyone deposits their *net* amount, there is no "who pays whom" graph to simplify.

More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Status and limits

- Testnet only. Not audited. Do not use with real funds.
- Room history comes from the GraphQL indexer, which trails the chain by a few seconds.
- Nicknames for addresses are stored on your device only.
