# Demo video script (about 4 minutes)

Target length 3:45–4:15 (the limit is 3–5 minutes). Record at 1080p, browser zoom 110%.

## Before recording

- [ ] Two browser profiles, each with a Sui wallet on **testnet** (e.g. Slush), funded from the faucet.
      Call them **Ada** (creator) and **Ben** (member). A third wallet (**Chi**) is optional.
- [ ] Set nicknames in the app (✎ next to each address) so the screen says "Ada", "Ben", not `0x…`.
- [ ] Prepare a receipt image (a photo of a real or mock dinner receipt).
- [ ] Pre-create one **Goal** that is ~80% funded and one **Budget** with a pass for Ben, so those
      segments are short. Leave the Split room to do live: it is the hero.
- [ ] Close other tabs and notifications. Wallet popups should be visible on screen.

---

## 0:00 – 0:20 · Hook

**Screen:** home page.

> "Every group trip ends the same way: a spreadsheet, five bank transfers, and someone chasing
> payments for a week. YetiSplit fixes that on Sui. The contract holds the money, and everyone is
> paid in one click."

## 0:20 – 2:10 · Split (the hero)

1. **Create room** "Lagos Hackathon Trip", currency SUI, add Ben. *(0:20)*
   > "A room is a shared object on Sui. Only members the creator approves can log expenses."
2. **Add expense** as Ada: "Airbnb, 2 nights", 0.6, split equally. **Attach the receipt photo.** *(0:40)*
   > "The receipt is encrypted in my browser with Seal and stored on Walrus. Only room members can open it."
3. Switch to **Ben**: add "Dinner", 0.3, **split by %** 50/50, show the live preview. *(1:05)*
4. Open the Airbnb expense as Ben, click **View receipt**, sign, and the image appears. *(1:20)*
   > "Ben is a member, so Seal's key servers let him decrypt. Anyone else is refused, enforced by Move."
5. Back to **Ada**: show balances (+/−), click **Lock room**. *(1:35)*
   > "Locking fixes everyone's net balance. Ben owes Ada 0.15."
6. **Ben**: click **Deposit and split the ice**. *(1:50)*
   > "A Sui transaction has one signer, so we use escrow: each person deposits exactly what they owe,
   > and because Ben is the last one, his deposit and the settlement happen in the same transaction."
7. Show the **Settled** screen and the **share card**, click **Download card**. *(2:05)*

## 2:10 – 2:35 · Prize

**Screen:** Prize page.

> "Won a hackathon? Split the prize 40/35/25 between Dev, Design and PM."

Fill three addresses, 0.3 SUI, click **Split the prize**, show the success screen with three payouts
and the single transaction link.

## 2:35 – 3:05 · Goal

**Screen:** the pre-made goal at ~80%.

> "Goals: chip in toward a target. All-or-nothing means if we miss, everyone takes their money back.
> The contract enforces it, not an organiser."

Contribute the rest as Ben, the bar turns green, then as the recipient click **Claim**.

## 3:05 – 3:40 · Budget

**Screen:** the pre-made budget.

> "Budgets are for teams. The admin gives each teammate a spending pass with a limit. Passes are
> Move capabilities that can't be transferred or sold."

As Ben: withdraw a small amount with a memo and an invoice. Then try an amount above the approval
threshold, which becomes a **request**. Switch to Ada (admin): **Approve**. Show the spending history and
open the invoice as admin.

## 3:40 – 4:05 · Under the hood

**Screen:** quick cuts: GitHub `move/sources`, the `sui move test` output (42 passing), the package on Suiscan.

> "Five Move modules, 42 unit tests, deployed on testnet. Seal for access-controlled receipts, Walrus
> for storage, programmable transactions for atomic settlement, and Enoki ready for Google sign-in
> and gas-free transactions."

## 4:05 – 4:15 · Close

**Screen:** logo.

> "YetiSplit. Split it, lock it, split the ice. Built on Sui for CLAY Hackathon III."

---

## Recording tips

- Speak over a screen recording, then trim waiting time in editing (Walrus uploads take ~15 s;
  cut them down to a second with a "Storing on Walrus…" frame).
- Show wallet approval popups briefly; they prove it is real.
- Upload to YouTube as **Unlisted** and paste the link into the form.
