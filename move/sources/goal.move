/// Goal mode: people contribute toward a target by a deadline.
///
/// - All-or-nothing: the recipient can claim only once the target is
///   reached; if the deadline passes first, contributors take their money back.
/// - Keep-what's-raised: the recipient can claim once the target is reached
///   or the deadline has passed, whatever the total.
///
/// Every contribution mints a `Contribution` object, which is what a
/// contributor hands back to get a refund. The creator or recipient can
/// cancel before a claim, which also opens refunds.
module yetisplit::goal;

use std::string::String;
use sui::balance::{Self, Balance};
use sui::clock::Clock;
use sui::coin::{Self, Coin};
use sui::event;
use yetisplit::receipt;

const ENotRecipient: u64 = 0;
const ENotOpen: u64 = 1;
const EZeroAmount: u64 = 2;
const EBadDeadline: u64 = 3;
const ETargetNotReached: u64 = 4;
const ENotClaimable: u64 = 5;
const EWrongGoal: u64 = 6;
const ENotRefundable: u64 = 7;
const ENotAllowed: u64 = 8;
const EAlreadyClosed: u64 = 9;
const EBadInput: u64 = 10;

public struct Goal<phantom T> has key {
    id: UID,
    name: String,
    creator: address,
    recipient: address,
    target: u64,
    deadline_ms: u64,
    all_or_nothing: bool,
    funds: Balance<T>,
    total_raised: u64,
    total_refunded: u64,
    contribution_count: u64,
    claimed: bool,
    cancelled: bool,
}

/// Proof of a contribution; returned to `refund` to get the money back.
public struct Contribution has key, store {
    id: UID,
    goal_id: ID,
    amount: u64,
}

public struct GoalCreated has copy, drop {
    goal_id: ID,
    creator: address,
    recipient: address,
    target: u64,
    deadline_ms: u64,
    all_or_nothing: bool,
}
public struct Contributed has copy, drop { goal_id: ID, contributor: address, amount: u64, total_raised: u64 }
public struct Claimed has copy, drop { goal_id: ID, recipient: address, amount: u64 }
public struct Cancelled has copy, drop { goal_id: ID, by: address }
public struct Refunded has copy, drop { goal_id: ID, to: address, amount: u64 }

public fun create<T>(
    name: String,
    recipient: address,
    target: u64,
    deadline_ms: u64,
    all_or_nothing: bool,
    clock: &Clock,
    ctx: &mut TxContext,
): ID {
    assert!(receipt::is_valid_text(&name), EBadInput);
    assert!(target > 0, EZeroAmount);
    assert!(deadline_ms > clock.timestamp_ms(), EBadDeadline);
    let goal = Goal<T> {
        id: object::new(ctx),
        name,
        creator: ctx.sender(),
        recipient,
        target,
        deadline_ms,
        all_or_nothing,
        funds: balance::zero(),
        total_raised: 0,
        total_refunded: 0,
        contribution_count: 0,
        claimed: false,
        cancelled: false,
    };
    let goal_id = object::id(&goal);
    event::emit(GoalCreated {
        goal_id,
        creator: goal.creator,
        recipient,
        target,
        deadline_ms,
        all_or_nothing,
    });
    transfer::share_object(goal);
    goal_id
}

/// Adds money to the goal and sends the contributor a `Contribution`.
/// Contributions above the target are allowed until the deadline or a claim.
#[allow(lint(self_transfer))]
public fun contribute<T>(goal: &mut Goal<T>, payment: Coin<T>, clock: &Clock, ctx: &mut TxContext): ID {
    assert!(is_open(goal, clock), ENotOpen);
    let amount = payment.value();
    assert!(amount > 0, EZeroAmount);
    goal.funds.join(payment.into_balance());
    goal.total_raised = goal.total_raised + amount;
    goal.contribution_count = goal.contribution_count + 1;

    let goal_id = object::id(goal);
    let contribution = Contribution { id: object::new(ctx), goal_id, amount };
    let contribution_id = object::id(&contribution);
    let contributor = ctx.sender();
    transfer::public_transfer(contribution, contributor);
    event::emit(Contributed { goal_id, contributor, amount, total_raised: goal.total_raised });
    contribution_id
}

/// The recipient takes everything raised, when the rules allow it.
public fun claim<T>(goal: &mut Goal<T>, clock: &Clock, ctx: &mut TxContext) {
    assert!(ctx.sender() == goal.recipient, ENotRecipient);
    assert!(!goal.claimed && !goal.cancelled, EAlreadyClosed);
    let reached = goal.total_raised >= goal.target;
    if (goal.all_or_nothing) {
        assert!(reached, ETargetNotReached);
    } else {
        assert!(reached || clock.timestamp_ms() > goal.deadline_ms, ENotClaimable);
    };
    goal.claimed = true;
    let amount = goal.funds.value();
    let payout = coin::from_balance(goal.funds.withdraw_all(), ctx);
    transfer::public_transfer(payout, goal.recipient);
    event::emit(Claimed { goal_id: object::id(goal), recipient: goal.recipient, amount });
}

/// Creator or recipient cancels before a claim; contributors can then refund.
public fun cancel<T>(goal: &mut Goal<T>, ctx: &TxContext) {
    let sender = ctx.sender();
    assert!(sender == goal.creator || sender == goal.recipient, ENotAllowed);
    assert!(!goal.claimed && !goal.cancelled, EAlreadyClosed);
    goal.cancelled = true;
    event::emit(Cancelled { goal_id: object::id(goal), by: sender });
}

/// Hands back a `Contribution` for its money when the goal was cancelled,
/// or when an all-or-nothing goal missed its target by the deadline.
#[allow(lint(self_transfer))]
public fun refund<T>(goal: &mut Goal<T>, contribution: Contribution, clock: &Clock, ctx: &mut TxContext) {
    let Contribution { id, goal_id, amount } = contribution;
    assert!(goal_id == object::id(goal), EWrongGoal);
    assert!(is_refundable(goal, clock), ENotRefundable);
    id.delete();
    goal.total_refunded = goal.total_refunded + amount;
    let back = coin::take(&mut goal.funds, amount, ctx);
    let to = ctx.sender();
    transfer::public_transfer(back, to);
    event::emit(Refunded { goal_id, to, amount });
}

/// Contributors may keep their `Contribution` as a memento or burn it.
public fun burn_contribution(contribution: Contribution) {
    let Contribution { id, goal_id: _, amount: _ } = contribution;
    id.delete();
}

// === Views ===

public fun is_open<T>(goal: &Goal<T>, clock: &Clock): bool {
    !goal.claimed && !goal.cancelled && clock.timestamp_ms() <= goal.deadline_ms
}

public fun is_refundable<T>(goal: &Goal<T>, clock: &Clock): bool {
    if (goal.claimed) return false;
    if (goal.cancelled) return true;
    goal.all_or_nothing
        && clock.timestamp_ms() > goal.deadline_ms
        && goal.total_raised < goal.target
}

public fun name<T>(goal: &Goal<T>): String { goal.name }
public fun creator<T>(goal: &Goal<T>): address { goal.creator }
public fun recipient<T>(goal: &Goal<T>): address { goal.recipient }
public fun target<T>(goal: &Goal<T>): u64 { goal.target }
public fun deadline_ms<T>(goal: &Goal<T>): u64 { goal.deadline_ms }
public fun all_or_nothing<T>(goal: &Goal<T>): bool { goal.all_or_nothing }
public fun total_raised<T>(goal: &Goal<T>): u64 { goal.total_raised }
public fun total_refunded<T>(goal: &Goal<T>): u64 { goal.total_refunded }
public fun balance_value<T>(goal: &Goal<T>): u64 { goal.funds.value() }
public fun contribution_count<T>(goal: &Goal<T>): u64 { goal.contribution_count }
public fun is_claimed<T>(goal: &Goal<T>): bool { goal.claimed }
public fun is_cancelled<T>(goal: &Goal<T>): bool { goal.cancelled }
public fun contribution_amount(c: &Contribution): u64 { c.amount }
public fun contribution_goal_id(c: &Contribution): ID { c.goal_id }
