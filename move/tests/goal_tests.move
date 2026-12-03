#[test_only, allow(deprecated_usage, unused_const)]
module yetisplit::goal_tests;

use std::string;
use sui::clock::{Self, Clock};
use sui::coin::{Self, Coin};
use sui::test_scenario::{Self as ts, Scenario};
use yetisplit::goal::{Self, Goal, Contribution};

public struct USDC has drop {}

const CREATOR: address = @0x1;
const RECIPIENT: address = @0x2;
const ALICE: address = @0xA;
const BOB: address = @0xB;
const TARGET: u64 = 2_000;
const DEADLINE: u64 = 1_000_000;

fun setup(all_or_nothing: bool): (Scenario, Clock) {
    let mut scenario = ts::begin(CREATOR);
    let clock = clock::create_for_testing(scenario.ctx());
    goal::create<USDC>(
        string::utf8(b"Team trip"), RECIPIENT, TARGET, DEADLINE, all_or_nothing, &clock, scenario.ctx(),
    );
    (scenario, clock)
}

fun give(scenario: &mut Scenario, clock: &Clock, who: address, amount: u64) {
    scenario.next_tx(who);
    let mut g = scenario.take_shared<Goal<USDC>>();
    g.contribute(coin::mint_for_testing<USDC>(amount, scenario.ctx()), clock, scenario.ctx());
    ts::return_shared(g);
}

#[test]
fun all_or_nothing_success() {
    let (mut scenario, clock) = setup(true);
    give(&mut scenario, &clock, ALICE, 1_200);
    give(&mut scenario, &clock, BOB, 800);
    scenario.next_tx(RECIPIENT);
    {
        let mut g = scenario.take_shared<Goal<USDC>>();
        assert!(g.total_raised() == 2_000);
        assert!(g.contribution_count() == 2);
        g.claim(&clock, scenario.ctx());
        assert!(g.is_claimed());
        assert!(g.balance_value() == 0);
        ts::return_shared(g);
    };
    scenario.next_tx(RECIPIENT);
    {
        let paid = scenario.take_from_address<Coin<USDC>>(RECIPIENT);
        assert!(paid.value() == 2_000);
        ts::return_to_address(RECIPIENT, paid);
    };
    // Contributors hold their receipts.
    scenario.next_tx(ALICE);
    {
        let c = scenario.take_from_sender<Contribution>();
        assert!(c.contribution_amount() == 1_200);
        goal::burn_contribution(c);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = goal::ETargetNotReached)]
fun all_or_nothing_cannot_claim_short() {
    let (mut scenario, clock) = setup(true);
    give(&mut scenario, &clock, ALICE, 500);
    scenario.next_tx(RECIPIENT);
    {
        let mut g = scenario.take_shared<Goal<USDC>>();
        g.claim(&clock, scenario.ctx());
        ts::return_shared(g);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test]
fun all_or_nothing_failure_refunds() {
    let (mut scenario, mut clock) = setup(true);
    give(&mut scenario, &clock, ALICE, 500);
    clock.set_for_testing(DEADLINE + 1);
    scenario.next_tx(ALICE);
    {
        let mut g = scenario.take_shared<Goal<USDC>>();
        assert!(g.is_refundable(&clock));
        let c = scenario.take_from_sender<Contribution>();
        g.refund(c, &clock, scenario.ctx());
        assert!(g.total_refunded() == 500);
        assert!(g.balance_value() == 0);
        ts::return_shared(g);
    };
    scenario.next_tx(ALICE);
    {
        let back = scenario.take_from_address<Coin<USDC>>(ALICE);
        assert!(back.value() == 500);
        ts::return_to_address(ALICE, back);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test]
fun keep_what_is_raised_after_deadline() {
    let (mut scenario, mut clock) = setup(false);
    give(&mut scenario, &clock, ALICE, 700);
    clock.set_for_testing(DEADLINE + 1);
    scenario.next_tx(RECIPIENT);
    {
        let mut g = scenario.take_shared<Goal<USDC>>();
        g.claim(&clock, scenario.ctx());
        ts::return_shared(g);
    };
    scenario.next_tx(RECIPIENT);
    {
        let paid = scenario.take_from_address<Coin<USDC>>(RECIPIENT);
        assert!(paid.value() == 700);
        ts::return_to_address(RECIPIENT, paid);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = goal::ENotClaimable)]
fun keep_what_is_raised_waits_for_deadline() {
    let (mut scenario, clock) = setup(false);
    give(&mut scenario, &clock, ALICE, 700);
    scenario.next_tx(RECIPIENT);
    {
        let mut g = scenario.take_shared<Goal<USDC>>();
        g.claim(&clock, scenario.ctx());
        ts::return_shared(g);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test]
fun cancel_opens_refunds() {
    let (mut scenario, clock) = setup(false);
    give(&mut scenario, &clock, BOB, 300);
    scenario.next_tx(CREATOR);
    {
        let mut g = scenario.take_shared<Goal<USDC>>();
        g.cancel(scenario.ctx());
        ts::return_shared(g);
    };
    scenario.next_tx(BOB);
    {
        let mut g = scenario.take_shared<Goal<USDC>>();
        let c = scenario.take_from_sender<Contribution>();
        g.refund(c, &clock, scenario.ctx());
        ts::return_shared(g);
    };
    scenario.next_tx(BOB);
    {
        let back = scenario.take_from_address<Coin<USDC>>(BOB);
        assert!(back.value() == 300);
        ts::return_to_address(BOB, back);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = goal::ENotRecipient)]
fun only_recipient_claims() {
    let (mut scenario, clock) = setup(true);
    give(&mut scenario, &clock, ALICE, 2_000);
    scenario.next_tx(ALICE);
    {
        let mut g = scenario.take_shared<Goal<USDC>>();
        g.claim(&clock, scenario.ctx());
        ts::return_shared(g);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = goal::ENotRefundable)]
fun no_refund_while_running() {
    let (mut scenario, clock) = setup(true);
    give(&mut scenario, &clock, ALICE, 500);
    scenario.next_tx(ALICE);
    {
        let mut g = scenario.take_shared<Goal<USDC>>();
        let c = scenario.take_from_sender<Contribution>();
        g.refund(c, &clock, scenario.ctx());
        ts::return_shared(g);
    };
    clock.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = goal::ENotOpen)]
fun no_contribution_after_deadline() {
    let (mut scenario, mut clock) = setup(true);
    clock.set_for_testing(DEADLINE + 1);
    give(&mut scenario, &clock, ALICE, 500);
    clock.destroy_for_testing();
    scenario.end();
}
