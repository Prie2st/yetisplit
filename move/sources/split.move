/// Split mode: a group logs shared expenses, the creator locks the room,
/// every member who owes deposits their net amount into escrow, and one
/// `settle` call pays every creditor at once. If the room is not fully
/// funded by the deadline, `refund` returns every deposit.
module yetisplit::split;

use std::string::String;
use sui::balance::{Self, Balance};
use sui::clock::Clock;
use sui::coin::{Self, Coin};
use sui::event;
use sui::table::{Self, Table};
use sui::vec_map::{Self, VecMap};
use yetisplit::receipt;

// === Status ===
const STATUS_OPEN: u8 = 0;
const STATUS_LOCKED: u8 = 1;
const STATUS_SETTLED: u8 = 2;
const STATUS_FAILED: u8 = 3;

// === Split modes ===
const SPLIT_EQUAL: u8 = 0;
const SPLIT_EXACT: u8 = 1;
const SPLIT_PERCENT: u8 = 2;

const BPS_TOTAL: u64 = 10_000;
const MAX_MEMBERS: u64 = 50;
const MAX_PENDING: u64 = 100;

// === Errors ===
const ENotCreator: u64 = 0;
const ENotMember: u64 = 1;
const EAlreadyMember: u64 = 2;
const ENotOpen: u64 = 3;
const ENotLocked: u64 = 4;
const EBadSplitMode: u64 = 5;
const ELengthMismatch: u64 = 6;
const EBadShares: u64 = 7;
const EZeroAmount: u64 = 8;
const ENoParticipants: u64 = 9;
const EDuplicateParticipant: u64 = 10;
const ENothingDue: u64 = 11;
const EAlreadyDeposited: u64 = 12;
const EWrongAmount: u64 = 13;
const ENotFullyFunded: u64 = 14;
const EDeadlinePassed: u64 = 15;
const EDeadlineNotPassed: u64 = 16;
const ETooManyMembers: u64 = 17;
const ENoExpense: u64 = 18;
const ENotAllowed: u64 = 19;
const EBadDeadline: u64 = 20;
const ENotPending: u64 = 21;
const EAlreadyPending: u64 = 22;
const ENotSettled: u64 = 23;
const EBadInput: u64 = 24;
const EFullyFunded: u64 = 25;
const ENoAccess: u64 = 26;

// === Objects ===

/// Running totals for one member. Net = paid - owed.
public struct Member has copy, drop, store {
    paid: u64,
    owed: u64,
    deposited: u64,
}

public struct Expense has drop, store {
    payer: address,
    amount: u64,
    description: String,
    participants: vector<address>,
    shares: vector<u64>,
    split_mode: u8,
    receipt_blob: Option<String>,
    logged_by: address,
    logged_at_ms: u64,
}

public struct Room<phantom T> has key {
    id: UID,
    name: String,
    creator: address,
    members: VecMap<address, Member>,
    pending: vector<address>,
    expenses: Table<u64, Expense>,
    next_expense_id: u64,
    expense_count: u64,
    status: u8,
    deadline_ms: u64,
    escrow: Balance<T>,
    total_due: u64,
    total_deposited: u64,
    settlement_blob: Option<String>,
}

// === Events ===

public struct RoomCreated has copy, drop { room_id: ID, creator: address, name: String, deadline_ms: u64 }
public struct JoinRequested has copy, drop { room_id: ID, member: address }
public struct MemberAdded has copy, drop { room_id: ID, member: address }
public struct ExpenseAdded has copy, drop {
    room_id: ID,
    expense_id: u64,
    payer: address,
    amount: u64,
    logged_by: address,
}
public struct ExpenseRemoved has copy, drop { room_id: ID, expense_id: u64 }
public struct RoomLocked has copy, drop { room_id: ID, total_due: u64 }
public struct Deposited has copy, drop { room_id: ID, member: address, amount: u64 }
public struct RoomSettled has copy, drop { room_id: ID, total: u64 }
public struct RoomFailed has copy, drop { room_id: ID, refunded: u64 }
public struct SettlementReceiptSet has copy, drop { room_id: ID, blob_id: String }

// === Create & membership ===

/// Creates and shares a room. The creator is its first member.
public fun create<T>(name: String, deadline_ms: u64, clock: &Clock, ctx: &mut TxContext): ID {
    assert!(receipt::is_valid_text(&name), EBadInput);
    assert!(deadline_ms > clock.timestamp_ms(), EBadDeadline);
    let creator = ctx.sender();
    let mut members = vec_map::empty();
    members.insert(creator, new_member());
    let room = Room<T> {
        id: object::new(ctx),
        name,
        creator,
        members,
        pending: vector[],
        expenses: table::new(ctx),
        next_expense_id: 0,
        expense_count: 0,
        status: STATUS_OPEN,
        deadline_ms,
        escrow: balance::zero(),
        total_due: 0,
        total_deposited: 0,
        settlement_blob: option::none(),
    };
    let room_id = object::id(&room);
    event::emit(RoomCreated { room_id, creator, name: room.name, deadline_ms });
    transfer::share_object(room);
    room_id
}

/// Creator adds a member directly.
public fun add_member<T>(room: &mut Room<T>, member: address, ctx: &TxContext) {
    assert!(ctx.sender() == room.creator, ENotCreator);
    assert!(room.status == STATUS_OPEN, ENotOpen);
    insert_member(room, member);
}

/// Anyone with the invite link asks to join; the creator approves.
public fun request_join<T>(room: &mut Room<T>, ctx: &TxContext) {
    assert!(room.status == STATUS_OPEN, ENotOpen);
    let sender = ctx.sender();
    assert!(!room.members.contains(&sender), EAlreadyMember);
    assert!(!room.pending.contains(&sender), EAlreadyPending);
    assert!(room.pending.length() < MAX_PENDING, ETooManyMembers);
    room.pending.push_back(sender);
    event::emit(JoinRequested { room_id: object::id(room), member: sender });
}

public fun approve_join<T>(room: &mut Room<T>, member: address, ctx: &TxContext) {
    assert!(ctx.sender() == room.creator, ENotCreator);
    assert!(room.status == STATUS_OPEN, ENotOpen);
    assert!(room.pending.contains(&member), ENotPending);
    insert_member(room, member);
}

public fun reject_join<T>(room: &mut Room<T>, member: address, ctx: &TxContext) {
    assert!(ctx.sender() == room.creator, ENotCreator);
    let (found, i) = room.pending.index_of(&member);
    assert!(found, ENotPending);
    room.pending.remove(i);
}

/// Creator can move the deadline while the room is still open.
public fun set_deadline<T>(room: &mut Room<T>, deadline_ms: u64, clock: &Clock, ctx: &TxContext) {
    assert!(ctx.sender() == room.creator, ENotCreator);
    assert!(room.status == STATUS_OPEN, ENotOpen);
    assert!(deadline_ms > clock.timestamp_ms(), EBadDeadline);
    room.deadline_ms = deadline_ms;
}

/// Creator closes an open room. Open rooms never hold funds.
public fun cancel<T>(room: &mut Room<T>, ctx: &TxContext) {
    assert!(ctx.sender() == room.creator, ENotCreator);
    assert!(room.status == STATUS_OPEN, ENotOpen);
    room.status = STATUS_FAILED;
    event::emit(RoomFailed { room_id: object::id(room), refunded: 0 });
}

// === Expenses ===

/// Logs an expense. Any member can log one; payer and participants must be
/// members. `values` is empty for EQUAL, exact amounts for EXACT, and basis
/// points (adding up to 10,000) for PERCENT. Returns the expense ID.
public fun add_expense<T>(
    room: &mut Room<T>,
    payer: address,
    amount: u64,
    description: String,
    participants: vector<address>,
    split_mode: u8,
    values: vector<u64>,
    receipt_blob: Option<String>,
    clock: &Clock,
    ctx: &TxContext,
): u64 {
    assert!(room.status == STATUS_OPEN, ENotOpen);
    let sender = ctx.sender();
    assert!(room.members.contains(&sender), ENotMember);
    assert!(room.members.contains(&payer), ENotMember);
    assert!(amount > 0, EZeroAmount);
    assert!(receipt::is_valid_text(&description), EBadInput);
    assert!(receipt::is_valid_optional(&receipt_blob), EBadInput);

    let n = participants.length();
    assert!(n > 0, ENoParticipants);
    let mut i = 0;
    while (i < n) {
        let p = participants[i];
        assert!(room.members.contains(&p), ENotMember);
        let mut j = i + 1;
        while (j < n) {
            assert!(participants[j] != p, EDuplicateParticipant);
            j = j + 1;
        };
        i = i + 1;
    };

    let shares = compute_shares(amount, n, split_mode, &values);

    let payer_m = room.members.get_mut(&payer);
    payer_m.paid = payer_m.paid + amount;
    i = 0;
    while (i < n) {
        let m = room.members.get_mut(&participants[i]);
        m.owed = m.owed + shares[i];
        i = i + 1;
    };

    let expense_id = room.next_expense_id;
    room.next_expense_id = expense_id + 1;
    room.expense_count = room.expense_count + 1;
    room.expenses.add(expense_id, Expense {
        payer,
        amount,
        description,
        participants,
        shares,
        split_mode,
        receipt_blob,
        logged_by: sender,
        logged_at_ms: clock.timestamp_ms(),
    });

    event::emit(ExpenseAdded { room_id: object::id(room), expense_id, payer, amount, logged_by: sender });
    expense_id
}

/// The member who logged an expense, or the creator, can remove it while
/// the room is open. Its effect on every balance is reversed.
public fun remove_expense<T>(room: &mut Room<T>, expense_id: u64, ctx: &TxContext) {
    assert!(room.status == STATUS_OPEN, ENotOpen);
    assert!(room.expenses.contains(expense_id), ENoExpense);
    let sender = ctx.sender();
    let logged_by = room.expenses.borrow(expense_id).logged_by;
    assert!(sender == logged_by || sender == room.creator, ENotAllowed);

    let expense = room.expenses.remove(expense_id);
    room.expense_count = room.expense_count - 1;

    let payer_m = room.members.get_mut(&expense.payer);
    payer_m.paid = payer_m.paid - expense.amount;
    let n = expense.participants.length();
    let mut i = 0;
    while (i < n) {
        let m = room.members.get_mut(&expense.participants[i]);
        m.owed = m.owed - expense.shares[i];
        i = i + 1;
    };

    event::emit(ExpenseRemoved { room_id: object::id(room), expense_id });
}

/// How an expense is divided between `n` participants. The shares always
/// add up to exactly `amount`; rounding units go to the first participants.
public fun compute_shares(amount: u64, n: u64, split_mode: u8, values: &vector<u64>): vector<u64> {
    assert!(n > 0, ENoParticipants);
    let mut shares = vector[];
    if (split_mode == SPLIT_EQUAL) {
        assert!(values.is_empty(), ELengthMismatch);
        let base = amount / n;
        let rem = amount % n;
        let mut i = 0;
        while (i < n) {
            shares.push_back(if (i < rem) base + 1 else base);
            i = i + 1;
        };
    } else if (split_mode == SPLIT_EXACT) {
        assert!(values.length() == n, ELengthMismatch);
        let mut sum: u128 = 0;
        let mut i = 0;
        while (i < n) {
            sum = sum + (values[i] as u128);
            shares.push_back(values[i]);
            i = i + 1;
        };
        assert!(sum == (amount as u128), EBadShares);
    } else if (split_mode == SPLIT_PERCENT) {
        assert!(values.length() == n, ELengthMismatch);
        let mut sum_bps: u128 = 0;
        let mut i = 0;
        while (i < n) {
            assert!(values[i] > 0, EBadShares);
            sum_bps = sum_bps + (values[i] as u128);
            i = i + 1;
        };
        assert!(sum_bps == (BPS_TOTAL as u128), EBadShares);
        let mut allocated: u64 = 0;
        i = 0;
        while (i < n) {
            let s = (((amount as u128) * (values[i] as u128) / (BPS_TOTAL as u128)) as u64);
            allocated = allocated + s;
            shares.push_back(s);
            i = i + 1;
        };
        // Each share loses less than one unit to rounding, so rem < n.
        let mut rem = amount - allocated;
        i = 0;
        while (rem > 0) {
            let s = &mut shares[i];
            *s = *s + 1;
            rem = rem - 1;
            i = i + 1;
        };
    } else {
        abort EBadSplitMode
    };
    shares
}

// === Lock, deposit, settle, refund ===

/// Creator locks the room: no more expenses, and the amount each debtor
/// must deposit is fixed.
public fun lock<T>(room: &mut Room<T>, clock: &Clock, ctx: &TxContext) {
    assert!(ctx.sender() == room.creator, ENotCreator);
    assert!(room.status == STATUS_OPEN, ENotOpen);
    assert!(clock.timestamp_ms() < room.deadline_ms, EDeadlinePassed);
    let mut total_due: u64 = 0;
    let n = room.members.length();
    let mut i = 0;
    while (i < n) {
        let (_, m) = room.members.get_entry_by_idx(i);
        total_due = total_due + due_of(m);
        i = i + 1;
    };
    room.total_due = total_due;
    room.status = STATUS_LOCKED;
    event::emit(RoomLocked { room_id: object::id(room), total_due });
}

/// A debtor deposits exactly what they owe. The app splits the right amount
/// off the user's coin in the same transaction.
public fun deposit<T>(room: &mut Room<T>, payment: Coin<T>, clock: &Clock, ctx: &TxContext) {
    assert!(room.status == STATUS_LOCKED, ENotLocked);
    assert!(clock.timestamp_ms() <= room.deadline_ms, EDeadlinePassed);
    let sender = ctx.sender();
    assert!(room.members.contains(&sender), ENotMember);

    let m = room.members.get_mut(&sender);
    let due = due_of(m);
    assert!(due > 0, ENothingDue);
    assert!(m.deposited == 0, EAlreadyDeposited);
    assert!(payment.value() == due, EWrongAmount);
    m.deposited = due;

    room.total_deposited = room.total_deposited + due;
    room.escrow.join(payment.into_balance());
    event::emit(Deposited { room_id: object::id(room), member: sender, amount: due });
}

/// Once every debtor has deposited, anyone can settle: every creditor is
/// paid from escrow in this one transaction.
public fun settle<T>(room: &mut Room<T>, ctx: &mut TxContext) {
    assert!(room.status == STATUS_LOCKED, ENotLocked);
    assert!(room.total_deposited == room.total_due, ENotFullyFunded);
    let n = room.members.length();
    let mut i = 0;
    while (i < n) {
        let (addr_ref, m_ref) = room.members.get_entry_by_idx(i);
        let addr = *addr_ref;
        let credit = credit_of(m_ref);
        if (credit > 0) {
            let payout = coin::take(&mut room.escrow, credit, ctx);
            transfer::public_transfer(payout, addr);
        };
        i = i + 1;
    };
    // Paid totals equal owed totals, so escrow is now empty.
    assert!(room.escrow.value() == 0, ENotFullyFunded);
    room.status = STATUS_SETTLED;
    event::emit(RoomSettled { room_id: object::id(room), total: room.total_due });
}

/// After the deadline, if the room was never fully funded, anyone can
/// trigger refunds: every deposit goes back to the member who made it.
public fun refund<T>(room: &mut Room<T>, clock: &Clock, ctx: &mut TxContext) {
    assert!(room.status == STATUS_LOCKED, ENotLocked);
    assert!(clock.timestamp_ms() > room.deadline_ms, EDeadlineNotPassed);
    assert!(room.total_deposited < room.total_due, EFullyFunded);
    let n = room.members.length();
    let mut refunded: u64 = 0;
    let mut i = 0;
    while (i < n) {
        let (addr_ref, m_ref) = room.members.get_entry_by_idx(i);
        let addr = *addr_ref;
        let amount = m_ref.deposited;
        if (amount > 0) {
            let back = coin::take(&mut room.escrow, amount, ctx);
            transfer::public_transfer(back, addr);
            refunded = refunded + amount;
        };
        i = i + 1;
    };
    room.status = STATUS_FAILED;
    event::emit(RoomFailed { room_id: object::id(room), refunded });
}

/// Any member records the Walrus blob of the settlement summary.
public fun set_settlement_receipt<T>(room: &mut Room<T>, blob_id: String, ctx: &TxContext) {
    assert!(room.status == STATUS_SETTLED, ENotSettled);
    assert!(room.members.contains(&ctx.sender()), ENotMember);
    assert!(receipt::is_valid_blob_id(&blob_id), EBadInput);
    room.settlement_blob = option::some(blob_id);
    event::emit(SettlementReceiptSet { room_id: object::id(room), blob_id });
}

// === Seal access policy ===

/// Seal key servers call this to decide who can decrypt a receipt: only
/// room members, and only for identities under this room's ID.
entry fun seal_approve<T>(id: vector<u8>, room: &Room<T>, ctx: &TxContext) {
    assert!(receipt::has_prefix(&id, &object::uid_to_bytes(&room.id)), ENoAccess);
    assert!(room.members.contains(&ctx.sender()), ENoAccess);
}

// === Internal ===

fun new_member(): Member { Member { paid: 0, owed: 0, deposited: 0 } }

fun insert_member<T>(room: &mut Room<T>, member: address) {
    assert!(!room.members.contains(&member), EAlreadyMember);
    assert!(room.members.length() < MAX_MEMBERS, ETooManyMembers);
    room.members.insert(member, new_member());
    let (found, i) = room.pending.index_of(&member);
    if (found) { room.pending.remove(i); };
    event::emit(MemberAdded { room_id: object::id(room), member });
}

fun due_of(m: &Member): u64 { if (m.owed > m.paid) m.owed - m.paid else 0 }

fun credit_of(m: &Member): u64 { if (m.paid > m.owed) m.paid - m.owed else 0 }

// === Views ===

public fun name<T>(room: &Room<T>): String { room.name }
public fun creator<T>(room: &Room<T>): address { room.creator }
public fun status<T>(room: &Room<T>): u8 { room.status }
public fun deadline_ms<T>(room: &Room<T>): u64 { room.deadline_ms }
public fun is_member<T>(room: &Room<T>, addr: address): bool { room.members.contains(&addr) }
public fun member_count<T>(room: &Room<T>): u64 { room.members.length() }
public fun pending<T>(room: &Room<T>): vector<address> { room.pending }
public fun expense_count<T>(room: &Room<T>): u64 { room.expense_count }
public fun has_expense<T>(room: &Room<T>, expense_id: u64): bool { room.expenses.contains(expense_id) }
public fun total_due<T>(room: &Room<T>): u64 { room.total_due }
public fun total_deposited<T>(room: &Room<T>): u64 { room.total_deposited }
public fun escrow_value<T>(room: &Room<T>): u64 { room.escrow.value() }
public fun settlement_blob<T>(room: &Room<T>): Option<String> { room.settlement_blob }

/// (paid, owed, deposited) for a member.
public fun member_info<T>(room: &Room<T>, addr: address): (u64, u64, u64) {
    let m = room.members.get(&addr);
    (m.paid, m.owed, m.deposited)
}

/// What a member still has to deposit (0 for creditors).
public fun due<T>(room: &Room<T>, addr: address): u64 { due_of(room.members.get(&addr)) }

/// What a member receives at settlement (0 for debtors).
public fun credit<T>(room: &Room<T>, addr: address): u64 { credit_of(room.members.get(&addr)) }

public fun status_open(): u8 { STATUS_OPEN }
public fun status_locked(): u8 { STATUS_LOCKED }
public fun status_settled(): u8 { STATUS_SETTLED }
public fun status_failed(): u8 { STATUS_FAILED }
public fun split_equal(): u8 { SPLIT_EQUAL }
public fun split_exact(): u8 { SPLIT_EXACT }
public fun split_percent(): u8 { SPLIT_PERCENT }
