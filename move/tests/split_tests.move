#[test_only, allow(deprecated_usage, unused_const)]
module yetisplit::split_tests;

use std::string;
use sui::clock::{Self, Clock};
use sui::coin::{Self, Coin};
use sui::test_scenario::{Self as ts, Scenario};
use yetisplit::split::{Self, Room};

public struct USDC has drop {}

const ADA: address = @0xA;
const BEN: address = @0xB;
const CHI: address = @0xC;
const STRANGER: address = @0xD;
const DEADLINE: u64 = 1_000_000;

// Ada creates "Lagos Trip" and adds Ben and Chi.
fun setup(): (Scenario, Clock) {
    let mut scenario = ts::begin(ADA);
    let clock = clock::create_for_testing(scenario.ctx());
    split::create<USDC>(string::utf8(b"Lagos Trip"), DEADLINE, &clock, scenario.ctx());
    scenario.next_tx(ADA);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.add_member(BEN, scenario.ctx());
        room.add_member(CHI, scenario.ctx());
        ts::return_shared(room);
    };
    (scenario, clock)
}

// The worked example: Airbnb 120 (Ada, equal x3), dinner 60 (Ben, equal x3),
// taxi 30 (Chi, equal Ada + Chi). Nets: Ada +45, Ben 0, Chi -45.
fun log_trip(scenario: &mut Scenario, clock: &Clock) {
    scenario.next_tx(ADA);
    let mut room = scenario.take_shared<Room<USDC>>();
    room.add_expense(
        ADA, 120, string::utf8(b"Airbnb, 2 nights"),
        vector[ADA, BEN, CHI], split::split_equal(), vector[],
        option::some(string::utf8(b"walrus-blob-airbnb")), clock, scenario.ctx(),
    );
    room.add_expense(
        BEN, 60, string::utf8(b"Dinner"),
        vector[ADA, BEN, CHI], split::split_equal(), vector[],
        option::none(), clock, scenario.ctx(),
    );
    room.add_expense(
        CHI, 30, string::utf8(b"Taxi"),
        vector[ADA, CHI], split::split_equal(), vector[],
        option::none(), clock, scenario.ctx(),
    );
    ts::return_shared(room);
}

#[test]
fun full_split_flow() {
    let (mut scenario, clock) = setup();
    log_trip(&mut scenario, &clock);

    scenario.next_tx(ADA);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        assert!(room.expense_count() == 3);
        room.lock(&clock, scenario.ctx());
        assert!(room.status() == split::status_locked());
        assert!(room.total_due() == 45);
        assert!(room.due(CHI) == 45);
        assert!(room.due(BEN) == 0);
        assert!(room.credit(ADA) == 45);
        ts::return_shared(room);
    };

    scenario.next_tx(CHI);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        let payment = coin::mint_for_testing<USDC>(45, scenario.ctx());
        room.deposit(payment, &clock, scenario.ctx());
        assert!(room.escrow_value() == 45);
        ts::return_shared(room);
    };

    // Anyone can settle, even Ben who owes nothing.
    scenario.next_tx(BEN);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.settle(scenario.ctx());
        assert!(room.status() == split::status_settled());
        assert!(room.escrow_value() == 0);
        room.set_settlement_receipt(string::utf8(b"walrus-blob-summary"), scenario.ctx());
        ts::return_shared(room);
    };

    scenario.next_tx(ADA);
    {
        let paid = scenario.take_from_address<Coin<USDC>>(ADA);
        assert!(paid.value() == 45);
        ts::return_to_address(ADA, paid);
    };

    clock.destroy_for_testing();
    scenario.end();
}

#[test]
fun several_debtors_one_settle() {
    // Ada pays 300 for all three: Ben and Chi each owe 100.
    let (mut scenario, clock) = setup();
    scenario.next_tx(ADA);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.add_expense(
            ADA, 300, string::utf8(b"Venue"), vector[ADA, BEN, CHI],
            split::split_equal(), vector[], option::none(), &clock, scenario.ctx(),
        );
        room.lock(&clock, scenario.ctx());
        ts::return_shared(room);
    };
    scenario.next_tx(BEN);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.deposit(coin::mint_for_testing<USDC>(100, scenario.ctx()), &clock, scenario.ctx());
        ts::return_shared(room);
    };
    scenario.next_tx(CHI);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.deposit(coin::mint_for_testing<USDC>(100, scenario.ctx()), &clock, scenario.ctx());
        room.settle(scenario.ctx());
        ts::return_shared(room);
    };
    scenario.next_tx(ADA);
    {
        let paid = scenario.take_from_address<Coin<USDC>>(ADA);
        assert!(paid.value() == 200);
        ts::return_to_address(ADA, paid);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test]
fun compute_shares_modes() {
    // Equal: remainder units go to the first participants.
    assert!(split::compute_shares(100, 3, split::split_equal(), &vector[]) == vector[34, 33, 33]);
    // Exact amounts.
    assert!(split::compute_shares(120, 3, split::split_exact(), &vector[50, 40, 30]) == vector[50, 40, 30]);
    // Percent: 50/30/20 of 101 = 50.5/30.3/20.2 -> floors 50/30/20, 1 unit left to the first.
    assert!(split::compute_shares(101, 3, split::split_percent(), &vector[5_000, 3_000, 2_000]) == vector[51, 30, 20]);
}

#[test, expected_failure(abort_code = split::EBadShares)]
fun exact_must_add_up() {
    split::compute_shares(120, 3, split::split_exact(), &vector[50, 40, 20]);
}

#[test, expected_failure(abort_code = split::EBadShares)]
fun percent_must_add_up() {
    split::compute_shares(100, 2, split::split_percent(), &vector[5_000, 4_000]);
}

#[test, expected_failure(abort_code = split::EBadSplitMode)]
fun unknown_mode_rejected() {
    split::compute_shares(100, 2, 9, &vector[]);
}

#[test]
fun remove_expense_reverses_balances() {
    let (mut scenario, clock) = setup();
    log_trip(&mut scenario, &clock);
    scenario.next_tx(ADA);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        // Remove the taxi (expense 2): Ada 120/60, Ben 60/60, Chi 0/60.
        room.remove_expense(2, scenario.ctx());
        assert!(!room.has_expense(2));
        assert!(room.expense_count() == 2);
        let (paid, owed, _) = room.member_info(CHI);
        assert!(paid == 0 && owed == 60);
        let (paid_a, owed_a, _) = room.member_info(ADA);
        assert!(paid_a == 120 && owed_a == 60);
        ts::return_shared(room);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = split::ENotAllowed)]
fun only_logger_or_creator_can_remove() {
    let (mut scenario, clock) = setup();
    scenario.next_tx(BEN);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.add_expense(
            BEN, 60, string::utf8(b"Dinner"), vector[ADA, BEN, CHI],
            split::split_equal(), vector[], option::none(), &clock, scenario.ctx(),
        );
        ts::return_shared(room);
    };
    scenario.next_tx(CHI);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.remove_expense(0, scenario.ctx());
        ts::return_shared(room);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = split::ENotMember)]
fun stranger_cannot_add_expense() {
    let (mut scenario, clock) = setup();
    scenario.next_tx(STRANGER);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.add_expense(
            ADA, 1_000, string::utf8(b"Fake"), vector[BEN, CHI],
            split::split_equal(), vector[], option::none(), &clock, scenario.ctx(),
        );
        ts::return_shared(room);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = split::EDuplicateParticipant)]
fun duplicate_participant_rejected() {
    let (mut scenario, clock) = setup();
    scenario.next_tx(ADA);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.add_expense(
            ADA, 100, string::utf8(b"Dup"), vector[BEN, BEN],
            split::split_equal(), vector[], option::none(), &clock, scenario.ctx(),
        );
        ts::return_shared(room);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test]
fun join_request_then_approve() {
    let (mut scenario, clock) = setup();
    scenario.next_tx(STRANGER);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.request_join(scenario.ctx());
        assert!(room.pending() == vector[STRANGER]);
        ts::return_shared(room);
    };
    scenario.next_tx(ADA);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.approve_join(STRANGER, scenario.ctx());
        assert!(room.is_member(STRANGER));
        assert!(room.pending().is_empty());
        assert!(room.member_count() == 4);
        ts::return_shared(room);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = split::EWrongAmount)]
fun deposit_must_be_exact() {
    let (mut scenario, clock) = setup();
    log_trip(&mut scenario, &clock);
    scenario.next_tx(ADA);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.lock(&clock, scenario.ctx());
        ts::return_shared(room);
    };
    scenario.next_tx(CHI);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.deposit(coin::mint_for_testing<USDC>(40, scenario.ctx()), &clock, scenario.ctx());
        ts::return_shared(room);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = split::ENothingDue)]
fun creditor_cannot_deposit() {
    let (mut scenario, clock) = setup();
    log_trip(&mut scenario, &clock);
    scenario.next_tx(ADA);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.lock(&clock, scenario.ctx());
        room.deposit(coin::mint_for_testing<USDC>(45, scenario.ctx()), &clock, scenario.ctx());
        ts::return_shared(room);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = split::ENotFullyFunded)]
fun cannot_settle_before_funded() {
    let (mut scenario, clock) = setup();
    log_trip(&mut scenario, &clock);
    scenario.next_tx(ADA);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.lock(&clock, scenario.ctx());
        room.settle(scenario.ctx());
        ts::return_shared(room);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = split::ENotOpen)]
fun no_expenses_after_lock() {
    let (mut scenario, clock) = setup();
    scenario.next_tx(ADA);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.lock(&clock, scenario.ctx());
        room.add_expense(
            ADA, 10, string::utf8(b"Late"), vector[ADA, BEN],
            split::split_equal(), vector[], option::none(), &clock, scenario.ctx(),
        );
        ts::return_shared(room);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test]
fun refund_after_missed_deadline() {
    // Ada pays 300 for all; Ben deposits 100, Chi never does.
    let (mut scenario, mut clock) = setup();
    scenario.next_tx(ADA);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.add_expense(
            ADA, 300, string::utf8(b"Venue"), vector[ADA, BEN, CHI],
            split::split_equal(), vector[], option::none(), &clock, scenario.ctx(),
        );
        room.lock(&clock, scenario.ctx());
        ts::return_shared(room);
    };
    scenario.next_tx(BEN);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.deposit(coin::mint_for_testing<USDC>(100, scenario.ctx()), &clock, scenario.ctx());
        ts::return_shared(room);
    };
    clock.set_for_testing(DEADLINE + 1);
    scenario.next_tx(ADA);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.refund(&clock, scenario.ctx());
        assert!(room.status() == split::status_failed());
        assert!(room.escrow_value() == 0);
        ts::return_shared(room);
    };
    scenario.next_tx(BEN);
    {
        let back = scenario.take_from_address<Coin<USDC>>(BEN);
        assert!(back.value() == 100);
        ts::return_to_address(BEN, back);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = split::EDeadlineNotPassed)]
fun no_refund_before_deadline() {
    let (mut scenario, clock) = setup();
    log_trip(&mut scenario, &clock);
    scenario.next_tx(ADA);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.lock(&clock, scenario.ctx());
        room.refund(&clock, scenario.ctx());
        ts::return_shared(room);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = split::EDeadlinePassed)]
fun no_deposit_after_deadline() {
    let (mut scenario, mut clock) = setup();
    log_trip(&mut scenario, &clock);
    scenario.next_tx(ADA);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.lock(&clock, scenario.ctx());
        ts::return_shared(room);
    };
    clock.set_for_testing(DEADLINE + 1);
    scenario.next_tx(CHI);
    {
        let mut room = scenario.take_shared<Room<USDC>>();
        room.deposit(coin::mint_for_testing<USDC>(45, scenario.ctx()), &clock, scenario.ctx());
        ts::return_shared(room);
    };
    clock.destroy_for_testing();
    scenario.end();
}
