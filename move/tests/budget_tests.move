#[test_only, allow(deprecated_usage, unused_const)]
module yetisplit::budget_tests;

use std::string;
use sui::clock::{Self, Clock};
use sui::coin::{Self, Coin};
use sui::test_scenario::{Self as ts, Scenario};
use yetisplit::budget::{Self, Budget, AdminCap, SpenderCap};

public struct USDC has drop {}

const ADMIN: address = @0x1;
const DEV: address = @0xA;
const WEEK: u64 = 604_800_000;

/// Admin creates a 1,000 budget (approval above 150) and gives DEV a pass
/// with `limit` per `period_ms`. Returns the pass ID.
fun setup(limit: u64, period_ms: u64): (Scenario, Clock, ID) {
    let mut scenario = ts::begin(ADMIN);
    let clock = clock::create_for_testing(scenario.ctx());
    budget::create<USDC>(string::utf8(b"Hackathon budget"), 150, scenario.ctx());
    scenario.next_tx(ADMIN);
    let pass_id;
    {
        let mut b = scenario.take_shared<Budget<USDC>>();
        let admin = scenario.take_from_sender<AdminCap>();
        b.fund(coin::mint_for_testing<USDC>(1_000, scenario.ctx()), scenario.ctx());
        pass_id = b.issue_pass(&admin, DEV, string::utf8(b"Dev"), limit, period_ms, &clock, scenario.ctx());
        scenario.return_to_sender(admin);
        ts::return_shared(b);
    };
    (scenario, clock, pass_id)
}

fun withdraw_as_dev(scenario: &mut Scenario, clock: &Clock, amount: u64) {
    scenario.next_tx(DEV);
    let mut b = scenario.take_shared<Budget<USDC>>();
    let pass = scenario.take_from_sender<SpenderCap>();
    let c = b.withdraw(&pass, amount, string::utf8(b"Server costs"), option::none(), clock, scenario.ctx());
    transfer::public_transfer(c, DEV);
    scenario.return_to_sender(pass);
    ts::return_shared(b);
}

#[test]
fun withdraw_within_limit() {
    let (mut scenario, clock, pass_id) = setup(200, 0);
    withdraw_as_dev(&mut scenario, &clock, 120);
    scenario.next_tx(DEV);
    {
        let b = scenario.take_shared<Budget<USDC>>();
        assert!(b.balance_value() == 880);
        assert!(b.total_spent() == 120);
        assert!(b.remaining(pass_id, &clock) == 80);
        let got = scenario.take_from_sender<Coin<USDC>>();
        assert!(got.value() == 120);
        scenario.return_to_sender(got);
        ts::return_shared(b);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = budget::EOverLimit)]
fun over_limit_blocked() {
    let (mut scenario, clock, _) = setup(200, 0);
    withdraw_as_dev(&mut scenario, &clock, 120);
    withdraw_as_dev(&mut scenario, &clock, 100);
    clock.destroy_for_testing();
    scenario.end();
}

#[test]
fun limit_resets_each_period() {
    let (mut scenario, mut clock, pass_id) = setup(100, WEEK);
    withdraw_as_dev(&mut scenario, &clock, 100);
    clock.set_for_testing(WEEK + 1);
    scenario.next_tx(DEV);
    {
        let b = scenario.take_shared<Budget<USDC>>();
        assert!(b.remaining(pass_id, &clock) == 100);
        ts::return_shared(b);
    };
    withdraw_as_dev(&mut scenario, &clock, 100);
    scenario.next_tx(DEV);
    {
        let b = scenario.take_shared<Budget<USDC>>();
        assert!(b.total_spent() == 200);
        ts::return_shared(b);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = budget::EApprovalRequired)]
fun large_withdrawal_needs_approval() {
    let (mut scenario, clock, _) = setup(500, 0);
    withdraw_as_dev(&mut scenario, &clock, 200);
    clock.destroy_for_testing();
    scenario.end();
}

#[test]
fun request_then_approve() {
    let (mut scenario, clock, _) = setup(500, 0);
    scenario.next_tx(DEV);
    let request_id;
    {
        let mut b = scenario.take_shared<Budget<USDC>>();
        let pass = scenario.take_from_sender<SpenderCap>();
        request_id = b.request_withdrawal(
            &pass, 300, string::utf8(b"GPU rental"),
            option::some(string::utf8(b"walrus-blob-invoice")), &clock, scenario.ctx(),
        );
        scenario.return_to_sender(pass);
        ts::return_shared(b);
    };
    scenario.next_tx(ADMIN);
    {
        let mut b = scenario.take_shared<Budget<USDC>>();
        let admin = scenario.take_from_sender<AdminCap>();
        b.approve_request(&admin, request_id, &clock, scenario.ctx());
        assert!(!b.has_request(request_id));
        assert!(b.balance_value() == 700);
        scenario.return_to_sender(admin);
        ts::return_shared(b);
    };
    scenario.next_tx(DEV);
    {
        let got = scenario.take_from_address<Coin<USDC>>(DEV);
        assert!(got.value() == 300);
        ts::return_to_address(DEV, got);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = budget::ERevoked)]
fun revoked_pass_blocked() {
    let (mut scenario, clock, pass_id) = setup(200, 0);
    scenario.next_tx(ADMIN);
    {
        let mut b = scenario.take_shared<Budget<USDC>>();
        let admin = scenario.take_from_sender<AdminCap>();
        b.revoke(&admin, pass_id);
        scenario.return_to_sender(admin);
        ts::return_shared(b);
    };
    withdraw_as_dev(&mut scenario, &clock, 10);
    clock.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = budget::EFrozen)]
fun frozen_budget_blocked() {
    let (mut scenario, clock, _) = setup(200, 0);
    scenario.next_tx(ADMIN);
    {
        let mut b = scenario.take_shared<Budget<USDC>>();
        let admin = scenario.take_from_sender<AdminCap>();
        b.set_frozen(&admin, true);
        scenario.return_to_sender(admin);
        ts::return_shared(b);
    };
    withdraw_as_dev(&mut scenario, &clock, 10);
    clock.destroy_for_testing();
    scenario.end();
}

#[test]
fun admin_reclaims_unspent() {
    let (mut scenario, clock, _) = setup(200, 0);
    scenario.next_tx(ADMIN);
    {
        let mut b = scenario.take_shared<Budget<USDC>>();
        let admin = scenario.take_from_sender<AdminCap>();
        let back = b.reclaim(&admin, 600, scenario.ctx());
        assert!(back.value() == 600);
        assert!(b.balance_value() == 400);
        transfer::public_transfer(back, ADMIN);
        scenario.return_to_sender(admin);
        ts::return_shared(b);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = budget::EWrongBudget)]
fun admin_cap_of_other_budget_rejected() {
    let (mut scenario, clock, pass_id) = setup(200, 0);
    // A second budget with its own AdminCap.
    scenario.next_tx(DEV);
    budget::create<USDC>(string::utf8(b"Other"), 0, scenario.ctx());
    scenario.next_tx(DEV);
    {
        let other_admin = scenario.take_from_sender<AdminCap>();
        let mut b = ts::take_shared_by_id<Budget<USDC>>(&scenario, pass_budget_of(&scenario, pass_id));
        b.revoke(&other_admin, pass_id);
        scenario.return_to_sender(other_admin);
        ts::return_shared(b);
    };
    clock.destroy_for_testing();
    scenario.end();
}

// The first budget's ID, read from DEV's pass.
fun pass_budget_of(scenario: &Scenario, _pass_id: ID): ID {
    let pass = scenario.take_from_address<SpenderCap>(DEV);
    let id = pass.pass_budget_id();
    ts::return_to_address(DEV, pass);
    id
}
