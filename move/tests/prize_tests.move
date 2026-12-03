#[test_only, allow(deprecated_usage, unused_const)]
module yetisplit::prize_tests;

use std::string;
use sui::coin::{Self, Coin};
use sui::test_scenario as ts;
use yetisplit::prize;

public struct USDC has drop {}

const PAYER: address = @0x1;
const DEV: address = @0xA;
const DESIGN: address = @0xB;
const PM: address = @0xC;

#[test]
fun compute_amounts_even() {
    let amounts = prize::compute_amounts(1_000, &vector[4_000, 3_500, 2_500]);
    assert!(amounts == vector[400, 350, 250]);
}

#[test]
fun compute_amounts_dust_goes_to_last() {
    let amounts = prize::compute_amounts(100, &vector[3_333, 3_333, 3_334]);
    assert!(amounts == vector[33, 33, 34]);
}

#[test, expected_failure(abort_code = prize::EBadShares)]
fun compute_amounts_rejects_bad_total() {
    prize::compute_amounts(100, &vector[5_000, 4_000]);
}

#[test, expected_failure(abort_code = prize::EBadShares)]
fun compute_amounts_rejects_zero_share() {
    prize::compute_amounts(100, &vector[10_000, 0]);
}

#[test]
fun split_prize_pays_everyone() {
    let mut scenario = ts::begin(PAYER);
    let payment = coin::mint_for_testing<USDC>(1_500_000_000, scenario.ctx());
    prize::split_prize(
        payment,
        vector[DEV, DESIGN, PM],
        vector[4_000, 3_500, 2_500],
        string::utf8(b"CLAY Hackathon III prize"),
        option::none(),
        scenario.ctx(),
    );
    scenario.next_tx(PAYER);
    assert_received(&scenario, DEV, 600_000_000);
    assert_received(&scenario, DESIGN, 525_000_000);
    assert_received(&scenario, PM, 375_000_000);
    scenario.end();
}

#[test, expected_failure(abort_code = prize::ELengthMismatch)]
fun split_prize_rejects_length_mismatch() {
    let mut scenario = ts::begin(PAYER);
    let payment = coin::mint_for_testing<USDC>(100, scenario.ctx());
    prize::split_prize(
        payment,
        vector[DEV, DESIGN],
        vector[10_000],
        string::utf8(b"x"),
        option::none(),
        scenario.ctx(),
    );
    scenario.end();
}

fun assert_received(scenario: &ts::Scenario, who: address, amount: u64) {
    let c = scenario.take_from_address<Coin<USDC>>(who);
    assert!(c.value() == amount);
    ts::return_to_address(who, c);
}
