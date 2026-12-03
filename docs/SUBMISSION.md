# CLAY Hackathon III submission checklist

The form at hackathon.lofitheyeti.com has 4 steps. This maps each required item to what we have.

## Required

| Item | Status | Value / where |
|---|---|---|
| Project title | ✅ | **YetiSplit** |
| Description | ✅ | See below |
| Project logo (1:1, JPG/PNG) | ✅ | `assets/yetisplit-logo-1024.png` |
| Public GitHub repository | ⏳ | Create a public repo and push this folder (see below) |
| Demo video (3–5 min, YouTube preferred) | ⏳ | Record with `docs/DEMO_SCRIPT.md`, upload as Unlisted |
| Team / lead name, email, contact handle | ⏳ | Your details (step 1 of the form) |

## Optional

| Item | Status | Value |
|---|---|---|
| Documentation | ✅ | `README.md`, `docs/ARCHITECTURE.md` in the repo |
| Website | ⏳ | Deploy `app/` (Vercel works; set the env vars there) |
| Package ID | ✅ | `0x08640af11f39a058151aa14154dd67019ec217d863baba4494c743cc84d09a95` (testnet) |

## Description (paste into the form)

> **YetiSplit is group money on Sui.** Four tools in one clean app: **Split** shared expenses and
> settle everyone in one click through on-chain escrow; split a **Prize** between teammates by
> percentage in one transaction; raise toward a **Goal** with automatic refunds if it's missed; and
> run a team **Budget** where teammates get non-transferable spending passes with limits and approvals.
> Receipts are encrypted in the browser with **Seal** and stored on **Walrus**, so only your group can
> open them. Built with 5 Move modules (42 tests), programmable transactions, Seal, Walrus and dApp
> Kit, with Enoki ready for Google sign-in and gas-free use. Live on Sui testnet.

Short version (if there is a character limit):

> Split expenses, prizes, goals and team budgets on Sui. The contract holds the money, settlement is
> one click, and receipts are encrypted with Seal on Walrus so only your group can see them.

## Before you submit

- [ ] Repo is **public** and the README renders (logo, tables).
- [ ] `.env.local` is **not** in the repo (it is git-ignored; double-check before the first push).
- [ ] Video is under 5 minutes and plays logged-out (Unlisted, not Private).
- [ ] Website (if deployed) works with a fresh wallet on testnet.
- [ ] Submit by **Dec 29** to leave a buffer before the end-of-year close.

## Ideas if there is time left

- Accept **$LOFI** as a room currency (mainnet only; would need a mainnet deployment).
- Deploy the package to mainnet with a fresh wallet (the current testnet wallet's recovery phrase
  appeared in a terminal log, so it must never hold real funds).
