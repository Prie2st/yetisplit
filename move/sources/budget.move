/// Budget mode: a shared team account with spending passes.
///
/// The admin (holder of `AdminCap`) funds the budget and issues each member
/// a `SpenderCap` with a spending limit, either a total cap
/// (`period_ms = 0`) or a cap that resets every period. Members withdraw on
/// their own within their limit. Withdrawals above the approval threshold
/// must be requested and approved by the admin. The admin can change
/// limits, revoke passes, freeze the budget and take back unspent funds.
module yetisplit::budget;

use std::string::String;
use sui::balance::{Self, Balance};
use sui::clock::Clock;
use sui::coin::{Self, Coin};
use sui::event;
use sui::table::{Self, Table};
use yetisplit::receipt;

const EWrongBudget: u64 = 0;
const EFrozen: u64 = 1;
const EZeroAmount: u64 = 2;
const EUnknownPass: u64 = 3;
const ERevoked: u64 = 4;
const EOverLimit: u64 = 5;
const EInsufficientFunds: u64 = 6;
const EApprovalRequired: u64 = 7;
const EUnknownRequest: u64 = 8;
const ENotRequester: u64 = 9;
const EBadInput: u64 = 10;
const ENoAccess: u64 = 11;

public struct Budget<phantom T> has key {
    id: UID,
    name: String,
    funds: Balance<T>,
    frozen: bool,
    /// Withdrawals above this amount need admin approval. 0 = never.
    approval_threshold: u64,
    allowances: Table<ID, Allowance>,
    requests: Table<u64, Request>,
    next_request_id: u64,
    total_funded: u64,
    total_spent: u64,
    pass_count: u64,
}

/// Full control over one budget. Transferable, so admin rights can be handed over.
public struct AdminCap has key, store {
    id: UID,
    budget_id: ID,
}

/// A member's spending pass. Key-only, so it cannot be transferred or sold.
public struct SpenderCap has key {
    id: UID,
    budget_id: ID,
    label: String,
}

/// Limit state for one pass, kept in the budget so the admin can change it.
public struct Allowance has drop, store {
    holder: address,
    label: String,
    limit: u64,
    spent: u64,
    /// 0 = `limit` is a total cap; otherwise it resets every `period_ms`.
    period_ms: u64,
    period_start_ms: u64,
    revoked: bool,
}

public struct Request has drop, store {
    pass_id: ID,
    requester: address,
    amount: u64,
    memo: String,
    receipt_blob: Option<String>,
    created_ms: u64,
}

// === Events ===

public struct BudgetCreated has copy, drop { budget_id: ID, admin: address, name: String }
public struct Funded has copy, drop { budget_id: ID, from: address, amount: u64 }
public struct PassIssued has copy, drop {
    budget_id: ID,
    pass_id: ID,
    holder: address,
    limit: u64,
    period_ms: u64,
}
public struct AllowanceUpdated has copy, drop { budget_id: ID, pass_id: ID, limit: u64, period_ms: u64 }
public struct PassRevoked has copy, drop { budget_id: ID, pass_id: ID }
public struct FrozenSet has copy, drop { budget_id: ID, frozen: bool }
public struct Withdrawal has copy, drop {
    budget_id: ID,
    pass_id: ID,
    holder: address,
    amount: u64,
    memo: String,
    receipt_blob: Option<String>,
}
public struct RequestCreated has copy, drop { budget_id: ID, request_id: u64, pass_id: ID, amount: u64 }
public struct RequestRejected has copy, drop { budget_id: ID, request_id: u64 }
public struct Reclaimed has copy, drop { budget_id: ID, amount: u64 }

// === Admin ===

/// Creates and shares a budget and sends the `AdminCap` to the sender.
#[allow(lint(self_transfer))]
public fun create<T>(name: String, approval_threshold: u64, ctx: &mut TxContext): ID {
    assert!(receipt::is_valid_text(&name), EBadInput);
    let budget = Budget<T> {
        id: object::new(ctx),
        name,
        funds: balance::zero(),
        frozen: false,
        approval_threshold,
        allowances: table::new(ctx),
        requests: table::new(ctx),
        next_request_id: 0,
        total_funded: 0,
        total_spent: 0,
        pass_count: 0,
    };
    let budget_id = object::id(&budget);
    let admin = ctx.sender();
    transfer::public_transfer(AdminCap { id: object::new(ctx), budget_id }, admin);
    event::emit(BudgetCreated { budget_id, admin, name: budget.name });
    transfer::share_object(budget);
    budget_id
}

/// Anyone can top up a budget.
public fun fund<T>(budget: &mut Budget<T>, payment: Coin<T>, ctx: &TxContext) {
    let amount = payment.value();
    assert!(amount > 0, EZeroAmount);
    budget.funds.join(payment.into_balance());
    budget.total_funded = budget.total_funded + amount;
    event::emit(Funded { budget_id: object::id(budget), from: ctx.sender(), amount });
}

/// Issues a spending pass to `holder`. Returns the pass ID.
public fun issue_pass<T>(
    budget: &mut Budget<T>,
    admin: &AdminCap,
    holder: address,
    label: String,
    limit: u64,
    period_ms: u64,
    clock: &Clock,
    ctx: &mut TxContext,
): ID {
    check_admin(budget, admin);
    assert!(receipt::is_valid_text(&label), EBadInput);
    let budget_id = object::id(budget);
    let cap = SpenderCap { id: object::new(ctx), budget_id, label };
    let pass_id = object::id(&cap);
    budget.allowances.add(pass_id, Allowance {
        holder,
        label,
        limit,
        spent: 0,
        period_ms,
        period_start_ms: clock.timestamp_ms(),
        revoked: false,
    });
    budget.pass_count = budget.pass_count + 1;
    transfer::transfer(cap, holder);
    event::emit(PassIssued { budget_id, pass_id, holder, limit, period_ms });
    pass_id
}

/// Changes a pass's limit or period. A new period starts now.
public fun set_allowance<T>(
    budget: &mut Budget<T>,
    admin: &AdminCap,
    pass_id: ID,
    limit: u64,
    period_ms: u64,
    clock: &Clock,
) {
    check_admin(budget, admin);
    assert!(budget.allowances.contains(pass_id), EUnknownPass);
    let a = budget.allowances.borrow_mut(pass_id);
    if (a.period_ms != period_ms) {
        a.period_ms = period_ms;
        a.period_start_ms = clock.timestamp_ms();
        a.spent = 0;
    };
    a.limit = limit;
    event::emit(AllowanceUpdated { budget_id: object::id(budget), pass_id, limit, period_ms });
}

/// Permanently disables a pass.
public fun revoke<T>(budget: &mut Budget<T>, admin: &AdminCap, pass_id: ID) {
    check_admin(budget, admin);
    assert!(budget.allowances.contains(pass_id), EUnknownPass);
    let a = budget.allowances.borrow_mut(pass_id);
    a.revoked = true;
    event::emit(PassRevoked { budget_id: object::id(budget), pass_id });
}

/// Freezing blocks every withdrawal and approval until unfrozen.
public fun set_frozen<T>(budget: &mut Budget<T>, admin: &AdminCap, frozen: bool) {
    check_admin(budget, admin);
    budget.frozen = frozen;
    event::emit(FrozenSet { budget_id: object::id(budget), frozen });
}

public fun set_approval_threshold<T>(budget: &mut Budget<T>, admin: &AdminCap, threshold: u64) {
    check_admin(budget, admin);
    budget.approval_threshold = threshold;
}

/// Admin takes back unspent funds.
public fun reclaim<T>(budget: &mut Budget<T>, admin: &AdminCap, amount: u64, ctx: &mut TxContext): Coin<T> {
    check_admin(budget, admin);
    assert!(amount > 0, EZeroAmount);
    assert!(budget.funds.value() >= amount, EInsufficientFunds);
    event::emit(Reclaimed { budget_id: object::id(budget), amount });
    coin::take(&mut budget.funds, amount, ctx)
}

// === Members ===

/// Withdraws within the pass's limit. Above the approval threshold, use
/// `request_withdrawal` instead.
public fun withdraw<T>(
    budget: &mut Budget<T>,
    pass: &SpenderCap,
    amount: u64,
    memo: String,
    receipt_blob: Option<String>,
    clock: &Clock,
    ctx: &mut TxContext,
): Coin<T> {
    assert!(pass.budget_id == object::id(budget), EWrongBudget);
    assert!(budget.approval_threshold == 0 || amount <= budget.approval_threshold, EApprovalRequired);
    assert!(receipt::is_valid_text(&memo), EBadInput);
    assert!(receipt::is_valid_optional(&receipt_blob), EBadInput);
    let pass_id = object::id(pass);
    let holder = ctx.sender();
    let payout = spend(budget, pass_id, amount, clock.timestamp_ms(), ctx);
    event::emit(Withdrawal { budget_id: object::id(budget), pass_id, holder, amount, memo, receipt_blob });
    payout
}

/// Asks the admin to approve a withdrawal. Returns the request ID.
public fun request_withdrawal<T>(
    budget: &mut Budget<T>,
    pass: &SpenderCap,
    amount: u64,
    memo: String,
    receipt_blob: Option<String>,
    clock: &Clock,
    ctx: &TxContext,
): u64 {
    let budget_id = object::id(budget);
    assert!(pass.budget_id == budget_id, EWrongBudget);
    assert!(amount > 0, EZeroAmount);
    assert!(receipt::is_valid_text(&memo), EBadInput);
    assert!(receipt::is_valid_optional(&receipt_blob), EBadInput);
    let pass_id = object::id(pass);
    assert!(!budget.allowances.borrow(pass_id).revoked, ERevoked);

    let request_id = budget.next_request_id;
    budget.next_request_id = request_id + 1;
    budget.requests.add(request_id, Request {
        pass_id,
        requester: ctx.sender(),
        amount,
        memo,
        receipt_blob,
        created_ms: clock.timestamp_ms(),
    });
    event::emit(RequestCreated { budget_id, request_id, pass_id, amount });
    request_id
}

/// Admin approves: the limit is checked now and the money goes to the requester.
public fun approve_request<T>(
    budget: &mut Budget<T>,
    admin: &AdminCap,
    request_id: u64,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    check_admin(budget, admin);
    assert!(budget.requests.contains(request_id), EUnknownRequest);
    let req = budget.requests.remove(request_id);
    let payout = spend(budget, req.pass_id, req.amount, clock.timestamp_ms(), ctx);
    transfer::public_transfer(payout, req.requester);
    event::emit(Withdrawal {
        budget_id: object::id(budget),
        pass_id: req.pass_id,
        holder: req.requester,
        amount: req.amount,
        memo: req.memo,
        receipt_blob: req.receipt_blob,
    });
}

public fun reject_request<T>(budget: &mut Budget<T>, admin: &AdminCap, request_id: u64) {
    check_admin(budget, admin);
    assert!(budget.requests.contains(request_id), EUnknownRequest);
    budget.requests.remove(request_id);
    event::emit(RequestRejected { budget_id: object::id(budget), request_id });
}

/// The member who made a request can withdraw it.
public fun cancel_request<T>(budget: &mut Budget<T>, pass: &SpenderCap, request_id: u64) {
    assert!(budget.requests.contains(request_id), EUnknownRequest);
    assert!(budget.requests.borrow(request_id).pass_id == object::id(pass), ENotRequester);
    budget.requests.remove(request_id);
}

// === Seal access policy ===

/// Pass holders can decrypt receipts of their budget while the pass is active.
entry fun seal_approve_spender<T>(id: vector<u8>, budget: &Budget<T>, pass: &SpenderCap) {
    assert!(pass.budget_id == object::id(budget), ENoAccess);
    assert!(receipt::has_prefix(&id, &object::uid_to_bytes(&budget.id)), ENoAccess);
    let pass_id = object::id(pass);
    assert!(budget.allowances.contains(pass_id), ENoAccess);
    assert!(!budget.allowances.borrow(pass_id).revoked, ENoAccess);
}

/// The admin can decrypt every receipt of the budget.
entry fun seal_approve_admin<T>(id: vector<u8>, budget: &Budget<T>, admin: &AdminCap) {
    assert!(admin.budget_id == object::id(budget), ENoAccess);
    assert!(receipt::has_prefix(&id, &object::uid_to_bytes(&budget.id)), ENoAccess);
}

// === Internal ===

fun check_admin<T>(budget: &Budget<T>, admin: &AdminCap) {
    assert!(admin.budget_id == object::id(budget), EWrongBudget);
}

/// Starts a fresh period if the current one is over.
fun roll_period(a: &mut Allowance, now: u64) {
    if (a.period_ms > 0 && now >= a.period_start_ms + a.period_ms) {
        let elapsed = (now - a.period_start_ms) / a.period_ms;
        a.period_start_ms = a.period_start_ms + elapsed * a.period_ms;
        a.spent = 0;
    }
}

fun spend<T>(budget: &mut Budget<T>, pass_id: ID, amount: u64, now: u64, ctx: &mut TxContext): Coin<T> {
    assert!(!budget.frozen, EFrozen);
    assert!(amount > 0, EZeroAmount);
    assert!(budget.allowances.contains(pass_id), EUnknownPass);
    assert!(budget.funds.value() >= amount, EInsufficientFunds);
    let a = budget.allowances.borrow_mut(pass_id);
    assert!(!a.revoked, ERevoked);
    roll_period(a, now);
    assert!(amount <= a.limit && a.spent <= a.limit - amount, EOverLimit);
    a.spent = a.spent + amount;
    budget.total_spent = budget.total_spent + amount;
    coin::take(&mut budget.funds, amount, ctx)
}

// === Views ===

public fun name<T>(budget: &Budget<T>): String { budget.name }
public fun balance_value<T>(budget: &Budget<T>): u64 { budget.funds.value() }
public fun is_frozen<T>(budget: &Budget<T>): bool { budget.frozen }
public fun approval_threshold<T>(budget: &Budget<T>): u64 { budget.approval_threshold }
public fun total_funded<T>(budget: &Budget<T>): u64 { budget.total_funded }
public fun total_spent<T>(budget: &Budget<T>): u64 { budget.total_spent }
public fun pass_count<T>(budget: &Budget<T>): u64 { budget.pass_count }
public fun has_request<T>(budget: &Budget<T>, request_id: u64): bool { budget.requests.contains(request_id) }
public fun admin_budget_id(admin: &AdminCap): ID { admin.budget_id }
public fun pass_budget_id(pass: &SpenderCap): ID { pass.budget_id }
public fun pass_label(pass: &SpenderCap): String { pass.label }

/// (limit, spent this period, period_ms, revoked) for a pass.
public fun allowance_info<T>(budget: &Budget<T>, pass_id: ID): (u64, u64, u64, bool) {
    let a = budget.allowances.borrow(pass_id);
    (a.limit, a.spent, a.period_ms, a.revoked)
}

/// What a pass can still withdraw right now, taking period resets into account.
public fun remaining<T>(budget: &Budget<T>, pass_id: ID, clock: &Clock): u64 {
    let a = budget.allowances.borrow(pass_id);
    if (a.revoked) return 0;
    let now = clock.timestamp_ms();
    let spent = if (a.period_ms > 0 && now >= a.period_start_ms + a.period_ms) 0 else a.spent;
    // The admin may lower a limit below what was already spent.
    if (spent >= a.limit) 0 else a.limit - spent
}
