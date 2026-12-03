/// Prize mode: one payer splits a coin between many recipients by
/// percentage (basis points) in a single atomic transaction.
module yetisplit::prize;

use std::string::String;
use sui::coin::Coin;
use sui::event;
use yetisplit::receipt;

const BPS_TOTAL: u64 = 10_000;
const MAX_RECIPIENTS: u64 = 50;

const ENoRecipients: u64 = 0;
const ELengthMismatch: u64 = 1;
const EBadShares: u64 = 2;
const EZeroAmount: u64 = 3;
const ETooManyRecipients: u64 = 4;
const EBadInput: u64 = 5;

public struct PrizeSplit has copy, drop {
    payer: address,
    label: String,
    total: u64,
    recipients: vector<address>,
    amounts: vector<u64>,
    receipt_blob: Option<String>,
}

/// Amounts each recipient receives. Every share must be > 0 and the shares
/// must add up to 10,000 bps. Rounding dust goes to the last recipient.
public fun compute_amounts(total: u64, bps: &vector<u64>): vector<u64> {
    let n = bps.length();
    assert!(n > 0, ENoRecipients);

    let mut sum: u128 = 0;
    let mut i = 0;
    while (i < n) {
        assert!(bps[i] > 0, EBadShares);
        sum = sum + (bps[i] as u128);
        i = i + 1;
    };
    assert!(sum == (BPS_TOTAL as u128), EBadShares);

    let mut amounts = vector[];
    let mut allocated: u64 = 0;
    i = 0;
    while (i + 1 < n) {
        let amt = (((total as u128) * (bps[i] as u128) / (BPS_TOTAL as u128)) as u64);
        allocated = allocated + amt;
        amounts.push_back(amt);
        i = i + 1;
    };
    amounts.push_back(total - allocated);
    amounts
}

/// Splits `payment` between `recipients` by `bps` and sends every part.
public fun split_prize<T>(
    mut payment: Coin<T>,
    recipients: vector<address>,
    bps: vector<u64>,
    label: String,
    receipt_blob: Option<String>,
    ctx: &mut TxContext,
) {
    let n = recipients.length();
    assert!(n > 0, ENoRecipients);
    assert!(n <= MAX_RECIPIENTS, ETooManyRecipients);
    assert!(n == bps.length(), ELengthMismatch);
    assert!(receipt::is_valid_text(&label), EBadInput);
    assert!(receipt::is_valid_optional(&receipt_blob), EBadInput);

    let total = payment.value();
    assert!(total > 0, EZeroAmount);

    let amounts = compute_amounts(total, &bps);
    let mut i = 0;
    while (i + 1 < n) {
        let part = payment.split(amounts[i], ctx);
        transfer::public_transfer(part, recipients[i]);
        i = i + 1;
    };
    // The remaining coin holds exactly the last amount.
    transfer::public_transfer(payment, recipients[n - 1]);

    event::emit(PrizeSplit {
        payer: ctx.sender(),
        label,
        total,
        recipients,
        amounts,
        receipt_blob,
    });
}
