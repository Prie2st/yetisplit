# YetiSplit app

Next.js 16 front end for the YetiSplit Move package on Sui testnet.

## Run

```
npm install
npm run dev
```

Open http://localhost:3000. In development the wallet list includes an **Unsafe Burner Wallet**
(an in-memory key, lost on reload) for quick testing. Fund it with `sui client faucet --address <addr>`.
It is never included in production builds.

## Features (week 2)

- **Rooms:** your rooms (from on-chain events via the GraphQL indexer, plus rooms opened on this device), open a room by link.
- **New split room:** name, currency (SUI or testnet USDC), settle-by deadline, optional members.
- **Room page:**
  - Members: invite link, ask-to-join, creator approves/rejects or adds by address, local nicknames.
  - Expenses: add (equal / exact / percent, live preview using the contract's rounding), expand, remove.
  - Balances: live net per member; deposit status once locked.
  - Lock (creator) → deposit exactly what you owe → **Split the ice** pays everyone in one transaction.
    The last debtor's deposit settles in the same transaction.
  - Refund everyone after a missed deadline; creator can close an open room.
- **Prize:** split one amount by percentage between many recipients in one transaction.

## Google sign-in (zkLogin)

1. Create an app in the Enoki portal (https://portal.enoki.mystenlabs.com) and copy its **public** API key.
2. Create a Google OAuth client ID (Web) and add `http://localhost:3000` as an authorized origin and redirect URI.
3. Register that client ID in the Enoki app.
4. Put both in `.env.local` (see `.env.example`) and restart `npm run dev`.

"Sign in with Google" then appears in the connect dialog.

## Code map

| Path | Purpose |
|---|---|
| `src/lib/config.ts` | Network, package ID, supported coins, Enoki keys |
| `src/lib/dapp-kit.ts` | dApp Kit instance (gRPC client, wallets, Enoki) |
| `src/lib/yetisplit.ts` | BCS layouts mirroring Move structs, reads, transaction builders, error messages |
| `src/lib/hooks.ts` | React Query hooks and `useExecute` (sign, execute, wait, refresh) |
| `src/app/split/[id]/page.tsx` | Room page |
| `src/components/split/AddExpense.tsx` | Expense form |
| `src/app/prize/page.tsx` | Prize mode |
