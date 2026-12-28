#![cfg(test)]
use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token, Address, BytesN, Env,
};

struct Fixture {
    env: Env,
    client: SealedMilestoneClient<'static>,
    token_id: Address,
    buyer: Address,
    seller: Address,
    arbiter: Address,
}

fn setup() -> Fixture {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 1_000_000);
    let contract_id = env.register(SealedMilestone, ());
    let client = SealedMilestoneClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let token_id = env.register_stellar_asset_contract_v2(admin).address();
    let buyer = Address::generate(&env);
    let seller = Address::generate(&env);
    let arbiter = Address::generate(&env);
    token::StellarAssetClient::new(&env, &token_id).mint(&buyer, &10_000);
    Fixture { env, client, token_id, buyer, seller, arbiter }
}

impl Fixture {
    fn create(&self, amount: i128) -> u64 {
        self.client.create(
            &self.seller,
            &self.buyer,
            &self.arbiter,
            &self.token_id,
            &amount,
            &BytesN::from_array(&self.env, &[7u8; 32]),
            &BytesN::from_array(&self.env, &[9u8; 32]),
            &1_003_600, // fund within 1h
            &1_086_400, // reveal within 1d
            &3_600,     // 1h review window
            &7_200,     // 2h dispute window
        )
    }
    fn balance(&self, who: &Address) -> i128 {
        token::TokenClient::new(&self.env, &self.token_id).balance(who)
    }
    fn advance(&self, secs: u64) {
        self.env.ledger().with_mut(|l| l.timestamp += secs);
    }
    fn reveal(&self, id: u64) {
        self.client
            .reveal(&id, &BytesN::from_array(&self.env, &[3u8; 32]));
    }
}

#[test]
fn happy_path_accept_releases_to_seller() {
    let f = setup();
    let id = f.create(1_000);
    assert_eq!(f.client.get(&id).status, Status::Proposed);
    f.client.fund(&id, &f.arbiter);
    assert_eq!(f.balance(&f.buyer), 9_000);
    f.reveal(id);
    assert_eq!(f.client.get(&id).status, Status::Revealed);
    f.client.accept(&id);
    assert_eq!(f.client.get(&id).status, Status::Released);
    assert_eq!(f.balance(&f.seller), 1_000);
}

#[test]
fn buyer_ghosting_auto_releases_after_review_window() {
    let f = setup();
    let id = f.create(500);
    f.client.fund(&id, &f.arbiter);
    f.reveal(id);
    // Too early: timeout must refuse.
    assert_eq!(
        f.client.try_claim_timeout(&id),
        Err(Ok(Error::DeadlineNotReached))
    );
    f.advance(3_601);
    assert_eq!(f.client.claim_timeout(&id), Status::Released);
    assert_eq!(f.balance(&f.seller), 500);
}

#[test]
fn seller_never_reveals_refunds_buyer() {
    let f = setup();
    let id = f.create(700);
    f.client.fund(&id, &f.arbiter);
    f.advance(86_401);
    assert_eq!(f.client.claim_timeout(&id), Status::Refunded);
    assert_eq!(f.balance(&f.buyer), 10_000);
    assert_eq!(f.balance(&f.seller), 0);
}

#[test]
fn dispute_split_pays_both_sides_exactly() {
    let f = setup();
    let id = f.create(1_001);
    f.client.fund(&id, &f.arbiter);
    f.reveal(id);
    f.client
        .dispute(&id, &BytesN::from_array(&f.env, &[5u8; 32]));
    f.client.resolve(&id, &7_500); // 75% seller
    assert_eq!(f.client.get(&id).status, Status::Split);
    assert_eq!(f.balance(&f.seller), 750); // floor(1001*0.75)
    assert_eq!(f.balance(&f.buyer), 10_000 - 1_001 + 251);
}

#[test]
fn dispute_full_refund_and_full_release() {
    let f = setup();
    let a = f.create(100);
    f.client.fund(&a, &f.arbiter);
    f.reveal(a);
    f.client.dispute(&a, &BytesN::from_array(&f.env, &[1u8; 32]));
    f.client.resolve(&a, &0);
    assert_eq!(f.client.get(&a).status, Status::Refunded);

    let b = f.create(100);
    f.client.fund(&b, &f.arbiter);
    f.reveal(b);
    f.client.dispute(&b, &BytesN::from_array(&f.env, &[1u8; 32]));
    f.client.resolve(&b, &10_000);
    assert_eq!(f.client.get(&b).status, Status::Released);
    assert_eq!(f.balance(&f.seller), 100);
}

#[test]
fn cancel_before_funding_and_not_after() {
    let f = setup();
    let id = f.create(100);
    f.client.cancel(&id, &f.seller);
    assert_eq!(f.client.get(&id).status, Status::Cancelled);
    assert_eq!(f.client.try_fund(&id, &f.arbiter), Err(Ok(Error::WrongStatus)));

    let id2 = f.create(100);
    f.client.fund(&id2, &f.arbiter);
    assert_eq!(
        f.client.try_cancel(&id2, &f.buyer),
        Err(Ok(Error::WrongStatus))
    );
}

#[test]
fn invalid_creation_is_rejected() {
    let f = setup();
    let h = BytesN::from_array(&f.env, &[7u8; 32]);
    // buyer == seller
    assert_eq!(
        f.client.try_create(
            &f.seller, &f.seller, &f.arbiter, &f.token_id, &100, &h, &h,
            &1_003_600, &1_086_400, &3_600, &7_200,
        ),
        Err(Ok(Error::InvalidParties))
    );
    // zero amount
    assert_eq!(
        f.client.try_create(
            &f.seller, &f.buyer, &f.arbiter, &f.token_id, &0, &h, &h,
            &1_003_600, &1_086_400, &3_600, &7_200,
        ),
        Err(Ok(Error::InvalidAmount))
    );
    // reveal deadline before fund deadline
    assert_eq!(
        f.client.try_create(
            &f.seller, &f.buyer, &f.arbiter, &f.token_id, &100, &h, &h,
            &1_086_400, &1_003_600, &3_600, &7_200,
        ),
        Err(Ok(Error::InvalidDeadlines))
    );
}

#[test]
fn double_settlement_is_impossible() {
    let f = setup();
    let id = f.create(100);
    f.client.fund(&id, &f.arbiter);
    f.reveal(id);
    f.client.accept(&id);
    assert_eq!(f.client.try_accept(&id), Err(Ok(Error::WrongStatus)));
    assert_eq!(
        f.client.try_claim_timeout(&id),
        Err(Ok(Error::WrongStatus))
    );
    assert_eq!(f.balance(&f.seller), 100);
}

#[test]
fn late_fund_and_late_reveal_are_rejected() {
    let f = setup();
    let id = f.create(100);
    f.advance(3_601);
    assert_eq!(f.client.try_fund(&id, &f.arbiter), Err(Ok(Error::DeadlinePassed)));

    let f2 = setup();
    let id2 = f2.create(100);
    f2.client.fund(&id2, &f2.arbiter);
    f2.advance(86_401);
    assert_eq!(
        f2.client
            .try_reveal(&id2, &BytesN::from_array(&f2.env, &[3u8; 32])),
        Err(Ok(Error::DeadlinePassed))
    );
}

#[test]
fn dispute_after_review_window_is_rejected() {
    let f = setup();
    let id = f.create(100);
    f.client.fund(&id, &f.arbiter);
    f.reveal(id);
    f.advance(3_601);
    assert_eq!(
        f.client
            .try_dispute(&id, &BytesN::from_array(&f.env, &[5u8; 32])),
        Err(Ok(Error::DeadlinePassed))
    );
    // ...and the seller can now claim via timeout.
    assert_eq!(f.client.claim_timeout(&id), Status::Released);
}

#[test]
fn conservation_across_many_escrows() {
    let f = setup();
    let mut ids = [0u64; 5];
    for (i, id) in ids.iter_mut().enumerate() {
        *id = f.create(100 * (i as i128 + 1));
        f.client.fund(id, &f.arbiter);
    }
    // 100 accept, 200 ghost-release, 300 dispute-split 50%, 400 no-reveal
    // refund, 500 left revealed then accepted.
    f.reveal(ids[0]);
    f.client.accept(&ids[0]);
    f.reveal(ids[1]);
    f.reveal(ids[2]);
    f.client
        .dispute(&ids[2], &BytesN::from_array(&f.env, &[5u8; 32]));
    f.client.resolve(&ids[2], &5_000);
    f.reveal(ids[4]);
    f.advance(86_401);
    assert_eq!(f.client.claim_timeout(&ids[1]), Status::Released);
    assert_eq!(f.client.claim_timeout(&ids[3]), Status::Refunded);
    assert_eq!(f.client.claim_timeout(&ids[4]), Status::Released);
    // Every stroop accounted for: buyer + seller == initial mint.
    assert_eq!(f.balance(&f.buyer) + f.balance(&f.seller), 10_000);
    assert_eq!(f.balance(&f.seller), 100 + 200 + 150 + 500);
}

#[test]
fn arbiter_never_resolves_falls_back_to_half_split() {
    let f = setup();
    let id = f.create(1_001);
    f.client.fund(&id, &f.arbiter);
    f.reveal(id);
    f.client
        .dispute(&id, &BytesN::from_array(&f.env, &[5u8; 32]));
    // Reason hash is stored; dispute deadline is set.
    let e = f.client.get(&id);
    assert_eq!(e.reason_hash, BytesN::from_array(&f.env, &[5u8; 32]));
    assert!(e.dispute_deadline > 0);
    // Too early, and exactly at the deadline: fallback must refuse
    // (timeout is strictly after the deadline, like the other paths).
    assert_eq!(
        f.client.try_claim_timeout(&id),
        Err(Ok(Error::DeadlineNotReached))
    );
    f.advance(7_200);
    assert_eq!(
        f.client.try_claim_timeout(&id),
        Err(Ok(Error::DeadlineNotReached))
    );
    f.advance(1);
    assert_eq!(f.client.claim_timeout(&id), Status::Split);
    // floor(1001/2) = 500 to seller, remainder 501 to buyer.
    assert_eq!(f.balance(&f.seller), 500);
    assert_eq!(f.balance(&f.buyer), 10_000 - 1_001 + 501);
    // Terminal: arbiter can no longer resolve, no double settlement.
    assert_eq!(
        f.client.try_resolve(&id, &10_000),
        Err(Ok(Error::WrongStatus))
    );
    assert_eq!(
        f.client.try_claim_timeout(&id),
        Err(Ok(Error::WrongStatus))
    );
}

#[test]
fn arbiter_resolves_before_dispute_deadline_normally() {
    let f = setup();
    let id = f.create(400);
    f.client.fund(&id, &f.arbiter);
    f.reveal(id);
    f.client
        .dispute(&id, &BytesN::from_array(&f.env, &[5u8; 32]));
    f.advance(7_199);
    f.client.resolve(&id, &2_500);
    assert_eq!(f.client.get(&id).status, Status::Split);
    assert_eq!(f.balance(&f.seller), 100);
}

#[test]
fn invalid_split_and_amounts_are_rejected() {
    let f = setup();
    let id = f.create(100);
    f.client.fund(&id, &f.arbiter);
    f.reveal(id);
    f.client
        .dispute(&id, &BytesN::from_array(&f.env, &[5u8; 32]));
    assert_eq!(
        f.client.try_resolve(&id, &10_001),
        Err(Ok(Error::InvalidSplit))
    );
    // Double dispute is rejected.
    assert_eq!(
        f.client
            .try_dispute(&id, &BytesN::from_array(&f.env, &[6u8; 32])),
        Err(Ok(Error::WrongStatus))
    );
    // Negative amount and zero windows are rejected at creation.
    let h = BytesN::from_array(&f.env, &[7u8; 32]);
    assert_eq!(
        f.client.try_create(
            &f.seller, &f.buyer, &f.arbiter, &f.token_id, &-5, &h, &h,
            &1_003_600, &1_086_400, &3_600, &7_200,
        ),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        f.client.try_create(
            &f.seller, &f.buyer, &f.arbiter, &f.token_id, &100, &h, &h,
            &1_003_600, &1_086_400, &0, &7_200,
        ),
        Err(Ok(Error::InvalidDeadlines))
    );
    assert_eq!(
        f.client.try_create(
            &f.seller, &f.buyer, &f.arbiter, &f.token_id, &100, &h, &h,
            &1_003_600, &1_086_400, &3_600, &0,
        ),
        Err(Ok(Error::InvalidDeadlines))
    );
    // Arbiter must differ from both parties.
    assert_eq!(
        f.client.try_create(
            &f.seller, &f.buyer, &f.buyer, &f.token_id, &100, &h, &h,
            &1_003_600, &1_086_400, &3_600, &7_200,
        ),
        Err(Ok(Error::InvalidParties))
    );
}

#[test]
fn deadline_boundaries_are_strictly_after() {
    // Fund exactly at fund_deadline is allowed; one second later is not.
    let f = setup();
    let id = f.create(100);
    f.advance(3_600);
    f.client.fund(&id, &f.arbiter);
    // Reveal exactly at reveal_deadline (created at 1_000_000, +86_400).
    f.advance(86_400 - 3_600);
    f.reveal(id);
    // Dispute exactly at review_deadline is allowed.
    f.advance(3_600);
    f.client
        .dispute(&id, &BytesN::from_array(&f.env, &[5u8; 32]));
    assert_eq!(f.client.get(&id).status, Status::Disputed);

    // Timeout exactly at review_deadline refuses; +1s releases.
    let f2 = setup();
    let id2 = f2.create(100);
    f2.client.fund(&id2, &f2.arbiter);
    f2.reveal(id2);
    f2.advance(3_600);
    assert_eq!(
        f2.client.try_claim_timeout(&id2),
        Err(Ok(Error::DeadlineNotReached))
    );
    f2.advance(1);
    assert_eq!(f2.client.claim_timeout(&id2), Status::Released);
}

#[test]
fn unbounded_windows_are_rejected() {
    // Regression (audit 2026-12-28): dispute_window = u64::MAX used to pass
    // create, then now + dispute_window overflowed in dispute(), so every
    // dispute panicked and claim_timeout paid the seller in full.
    let f = setup();
    let h = BytesN::from_array(&f.env, &[7u8; 32]);
    for (review, dispute) in [
        (3_600, u64::MAX),        // overflow exploit
        (u64::MAX, 7_200),        // same via review window
        (1, 7_200),               // review window too small to inspect
        (3_600, 1),               // dispute window forces instant 50/50
        (19, 7_200),              // below MIN_WINDOW (20s demo floor)
        (3_600, 30 * 86_400 + 1), // above MAX_WINDOW (30 days)
    ] {
        assert_eq!(
            f.client.try_create(
                &f.seller, &f.buyer, &f.arbiter, &f.token_id, &100, &h, &h,
                &1_003_600, &1_086_400, &review, &dispute,
            ),
            Err(Ok(Error::InvalidDeadlines)),
            "review={review} dispute={dispute} must be rejected"
        );
    }
    // Boundary values the demo relies on (25s) and the max must pass.
    for (review, dispute) in [(25, 25), (20, 30 * 86_400)] {
        assert!(f.client.try_create(
            &f.seller, &f.buyer, &f.arbiter, &f.token_id, &100, &h, &h,
            &1_003_600, &1_086_400, &review, &dispute,
        ).is_ok());
    }
}

#[test]
fn far_future_deadlines_are_rejected() {
    let f = setup();
    let h = BytesN::from_array(&f.env, &[7u8; 32]);
    // reveal_deadline beyond the 90-day horizon (created at 1_000_000).
    assert_eq!(
        f.client.try_create(
            &f.seller, &f.buyer, &f.arbiter, &f.token_id, &100, &h, &h,
            &1_003_600, &(1_000_000 + 90 * 86_400 + 1), &3_600, &7_200,
        ),
        Err(Ok(Error::InvalidDeadlines))
    );
}

#[test]
fn fund_rejects_arbiter_the_buyer_did_not_consent_to() {
    // Regression (audit 2026-12-28): seller names the arbiter at create;
    // a colluding second address could resolve(10000) for garbage.
    // Funding now requires the buyer to name the arbiter they accept.
    let f = setup();
    let id = f.create(100);
    let colluding = Address::generate(&f.env);
    assert_eq!(
        f.client.try_fund(&id, &colluding),
        Err(Ok(Error::ArbiterMismatch))
    );
    // No funds moved, escrow still Proposed and fundable with consent.
    assert_eq!(f.balance(&f.buyer), 10_000);
    assert_eq!(f.client.get(&id).status, Status::Proposed);
    f.client.fund(&id, &f.arbiter);
    assert_eq!(f.client.get(&id).status, Status::Funded);
    assert_eq!(f.balance(&f.buyer), 9_900);
}
