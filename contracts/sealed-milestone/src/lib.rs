#![no_std]
//! SealedMilestone — escrow for confidential digital deliverables.
//!
//! A seller (security researcher, auditor, data provider, AI agent) commits
//! to a deliverable by its SHA-256 hash *before* showing it. The buyer funds
//! the escrow, the seller reveals an encrypted bundle whose plaintext hashes
//! to the commitment, and the buyer accepts or disputes within a review
//! window. Silence has a price on both sides:
//!   - seller never reveals  -> buyer is refunded after the reveal deadline
//!   - buyer never responds  -> seller is paid after the review deadline
//! An arbiter only acts on dispute and may split the funds. If the
//! arbiter never resolves within `dispute_window`, anyone may call
//! `claim_timeout` for a neutral 50/50 split, so a missing arbiter
//! cannot lock funds forever (see docs/THREAT_MODEL.md).
//!
//! The contract never sees plaintext. Confidentiality is handled off-chain
//! (X25519 + AES-256-GCM sealed bundle, see `src/seal.mjs`); the chain
//! enforces money movement, deadlines, and an auditable event trail.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, BytesN,
    Env,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[contracttype]
pub enum Status {
    Proposed = 0,
    Funded = 1,
    Revealed = 2,
    Disputed = 3,
    Released = 4,
    Refunded = 5,
    Split = 6,
    Cancelled = 7,
}

#[derive(Clone, Debug)]
#[contracttype]
pub struct Escrow {
    pub buyer: Address,
    pub seller: Address,
    pub arbiter: Address,
    pub token: Address,
    pub amount: i128,
    /// Salted commitment SHA-256(salt || plaintext), committed before
    /// funding. The 32-byte salt stays secret until reveal, where it
    /// travels inside the encrypted bundle (see src/seal.mjs v3), so a
    /// short/guessable deliverable cannot be brute-forced from chain data.
    pub deliverable_hash: BytesN<32>,
    /// SHA-256 of the human-readable terms (scope, acceptance criteria).
    pub terms_hash: BytesN<32>,
    /// SHA-256 of the encrypted bundle actually delivered (set on reveal).
    pub bundle_hash: BytesN<32>,
    pub status: Status,
    pub fund_deadline: u64,
    pub reveal_deadline: u64,
    pub review_window: u64,
    pub review_deadline: u64,
    /// Seconds the arbiter has to resolve a dispute before the
    /// permissionless 50/50 fallback unlocks.
    pub dispute_window: u64,
    /// Set on dispute: dispute time + dispute_window. 0 before dispute.
    pub dispute_deadline: u64,
    /// SHA-256 of the buyer's dispute reason (set on dispute, else zero).
    /// This commits to a reason; it does not prove the reason is true.
    pub reason_hash: BytesN<32>,
    pub created_at: u64,
}

#[derive(Clone)]
#[contracttype]
enum DataKey {
    NextId,
    Escrow(u64),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotFound = 1,
    InvalidParties = 2,
    InvalidAmount = 3,
    InvalidDeadlines = 4,
    WrongStatus = 5,
    DeadlinePassed = 6,
    DeadlineNotReached = 7,
    InvalidSplit = 8,
    ArbiterMismatch = 9,
}

const DAY_IN_LEDGERS: u32 = 17_280;
/// Window bounds (seconds). MIN is a demo floor: the testnet proof uses
/// 25s windows; real deployments should raise this to hours/days.
/// MAX bounds every deadline computation so now + window can never
/// overflow (audit 2026-12-28: dispute_window = u64::MAX made dispute()
/// panic on overflow, disabling disputes and paying the seller).
pub const MIN_WINDOW: u64 = 20;
pub const MAX_WINDOW: u64 = 30 * 86_400;
/// fund/reveal deadlines may be at most this far in the future.
pub const MAX_DEADLINE_HORIZON: u64 = 90 * 86_400;

fn load(env: &Env, id: u64) -> Result<Escrow, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Escrow(id))
        .ok_or(Error::NotFound)
}

fn save(env: &Env, id: u64, escrow: &Escrow) {
    let key = DataKey::Escrow(id);
    env.storage().persistent().set(&key, escrow);
    // Keep escrow state alive ~60 days. extend_ttl(threshold, extend_to)
    // only extends when remaining TTL < threshold, so the threshold must
    // sit near the target or a fresh entry keeps its short default TTL.
    env.storage().persistent().extend_ttl(
        &key,
        59 * DAY_IN_LEDGERS,
        60 * DAY_IN_LEDGERS,
    );
}

fn pay(env: &Env, escrow: &Escrow, to: &Address, amount: i128) {
    if amount > 0 {
        token::TokenClient::new(env, &escrow.token).transfer(
            &env.current_contract_address(),
            to,
            &amount,
        );
    }
}

/// Emitted on every state transition; indexers can rebuild escrow history.
#[contractevent(topics = ["sealed_milestone", "transition"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Transition {
    #[topic]
    pub id: u64,
    pub status: u32,
    pub amount: i128,
}

fn emit(env: &Env, id: u64, escrow: &Escrow) {
    Transition { id, status: escrow.status as u32, amount: escrow.amount }.publish(env);
}

#[contract]
pub struct SealedMilestone;

#[contractimpl]
impl SealedMilestone {
    /// Seller proposes an escrow, committing to the deliverable hash.
    /// Returns the escrow id.
    #[allow(clippy::too_many_arguments)]
    pub fn create(
        env: Env,
        seller: Address,
        buyer: Address,
        arbiter: Address,
        token: Address,
        amount: i128,
        deliverable_hash: BytesN<32>,
        terms_hash: BytesN<32>,
        fund_deadline: u64,
        reveal_deadline: u64,
        review_window: u64,
        dispute_window: u64,
    ) -> Result<u64, Error> {
        seller.require_auth();
        if buyer == seller || arbiter == seller || arbiter == buyer {
            return Err(Error::InvalidParties);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let now = env.ledger().timestamp();
        let window_ok = |w: u64| (MIN_WINDOW..=MAX_WINDOW).contains(&w);
        if fund_deadline <= now
            || reveal_deadline <= fund_deadline
            || reveal_deadline > now.saturating_add(MAX_DEADLINE_HORIZON)
            || !window_ok(review_window)
            || !window_ok(dispute_window)
        {
            return Err(Error::InvalidDeadlines);
        }
        let id: u64 = env.storage().instance().get(&DataKey::NextId).unwrap_or(0);
        env.storage().instance().set(&DataKey::NextId, &(id + 1));
        env.storage()
            .instance()
            .extend_ttl(59 * DAY_IN_LEDGERS, 60 * DAY_IN_LEDGERS);
        let escrow = Escrow {
            buyer,
            seller,
            arbiter,
            token,
            amount,
            deliverable_hash,
            terms_hash,
            bundle_hash: BytesN::from_array(&env, &[0u8; 32]),
            status: Status::Proposed,
            fund_deadline,
            reveal_deadline,
            review_window,
            review_deadline: 0,
            dispute_window,
            dispute_deadline: 0,
            reason_hash: BytesN::from_array(&env, &[0u8; 32]),
            created_at: now,
        };
        save(&env, id, &escrow);
        emit(&env, id, &escrow);
        Ok(id)
    }

    /// Buyer funds the escrow. Funds move into the contract.
    ///
    /// Buyer consent to the arbiter: the seller proposes the arbiter at
    /// create(), but funding only succeeds when the buyer explicitly
    /// names the arbiter they accept (`expected_arbiter`). A seller who
    /// swaps in a colluding second address therefore cannot get funded
    /// by a buyer who checked — funding is no longer weak/implicit
    /// consent. Distinct addresses still do not prove independence;
    /// choosing an arbiter both sides trust remains off-chain diligence
    /// (docs/THREAT_MODEL.md).
    pub fn fund(env: Env, id: u64, expected_arbiter: Address) -> Result<(), Error> {
        let mut escrow = load(&env, id)?;
        escrow.buyer.require_auth();
        if expected_arbiter != escrow.arbiter {
            return Err(Error::ArbiterMismatch);
        }
        if escrow.status != Status::Proposed {
            return Err(Error::WrongStatus);
        }
        if env.ledger().timestamp() > escrow.fund_deadline {
            return Err(Error::DeadlinePassed);
        }
        token::TokenClient::new(&env, &escrow.token).transfer(
            &escrow.buyer,
            &env.current_contract_address(),
            &escrow.amount,
        );
        escrow.status = Status::Funded;
        save(&env, id, &escrow);
        emit(&env, id, &escrow);
        Ok(())
    }

    /// Either party may cancel before funding. No funds have moved.
    pub fn cancel(env: Env, id: u64, caller: Address) -> Result<(), Error> {
        let mut escrow = load(&env, id)?;
        caller.require_auth();
        if caller != escrow.buyer && caller != escrow.seller {
            return Err(Error::InvalidParties);
        }
        if escrow.status != Status::Proposed {
            return Err(Error::WrongStatus);
        }
        escrow.status = Status::Cancelled;
        save(&env, id, &escrow);
        emit(&env, id, &escrow);
        Ok(())
    }

    /// Seller reveals: records the hash of the encrypted bundle delivered
    /// off-chain and starts the buyer's review window.
    pub fn reveal(env: Env, id: u64, bundle_hash: BytesN<32>) -> Result<(), Error> {
        let mut escrow = load(&env, id)?;
        escrow.seller.require_auth();
        if escrow.status != Status::Funded {
            return Err(Error::WrongStatus);
        }
        let now = env.ledger().timestamp();
        if now > escrow.reveal_deadline {
            return Err(Error::DeadlinePassed);
        }
        escrow.bundle_hash = bundle_hash;
        escrow.review_deadline = now.saturating_add(escrow.review_window);
        escrow.status = Status::Revealed;
        save(&env, id, &escrow);
        emit(&env, id, &escrow);
        Ok(())
    }

    /// Buyer accepts the deliverable; seller is paid in full.
    pub fn accept(env: Env, id: u64) -> Result<(), Error> {
        let mut escrow = load(&env, id)?;
        escrow.buyer.require_auth();
        if escrow.status != Status::Revealed {
            return Err(Error::WrongStatus);
        }
        escrow.status = Status::Released;
        save(&env, id, &escrow);
        pay(&env, &escrow, &escrow.seller.clone(), escrow.amount);
        emit(&env, id, &escrow);
        Ok(())
    }

    /// Buyer disputes within the review window. Funds stay locked until
    /// the arbiter resolves.
    pub fn dispute(env: Env, id: u64, reason_hash: BytesN<32>) -> Result<(), Error> {
        let mut escrow = load(&env, id)?;
        escrow.buyer.require_auth();
        if escrow.status != Status::Revealed {
            return Err(Error::WrongStatus);
        }
        let now = env.ledger().timestamp();
        if now > escrow.review_deadline {
            return Err(Error::DeadlinePassed);
        }
        escrow.reason_hash = reason_hash;
        escrow.dispute_deadline = now.saturating_add(escrow.dispute_window);
        escrow.status = Status::Disputed;
        save(&env, id, &escrow);
        emit(&env, id, &escrow);
        Ok(())
    }

    /// Arbiter resolves a dispute: `seller_bps` basis points to the seller,
    /// the remainder back to the buyer. 10000 = seller wins all, 0 = refund.
    pub fn resolve(env: Env, id: u64, seller_bps: u32) -> Result<(), Error> {
        let mut escrow = load(&env, id)?;
        escrow.arbiter.require_auth();
        if escrow.status != Status::Disputed {
            return Err(Error::WrongStatus);
        }
        if seller_bps > 10_000 {
            return Err(Error::InvalidSplit);
        }
        let seller_amount = escrow.amount * seller_bps as i128 / 10_000;
        let buyer_amount = escrow.amount - seller_amount;
        escrow.status = if seller_bps == 10_000 {
            Status::Released
        } else if seller_bps == 0 {
            Status::Refunded
        } else {
            Status::Split
        };
        save(&env, id, &escrow);
        pay(&env, &escrow, &escrow.seller.clone(), seller_amount);
        pay(&env, &escrow, &escrow.buyer.clone(), buyer_amount);
        emit(&env, id, &escrow);
        Ok(())
    }

    /// Permissionless timeout settlement — anyone (a keeper, either party)
    /// may *execute* this once a deadline has passed; the caller never
    /// receives the funds. Beneficiaries are fixed by the state:
    ///   Funded   + reveal deadline passed  -> refund buyer
    ///   Revealed + review deadline passed  -> release to seller
    ///   Disputed + dispute deadline passed -> 50/50 split (arbiter
    ///     liveness fallback; seller gets floor(amount/2), buyer rest)
    pub fn claim_timeout(env: Env, id: u64) -> Result<Status, Error> {
        let mut escrow = load(&env, id)?;
        let now = env.ledger().timestamp();
        match escrow.status {
            Status::Funded if now > escrow.reveal_deadline => {
                escrow.status = Status::Refunded;
                save(&env, id, &escrow);
                pay(&env, &escrow, &escrow.buyer.clone(), escrow.amount);
                emit(&env, id, &escrow);
                Ok(Status::Refunded)
            }
            Status::Revealed if now > escrow.review_deadline => {
                escrow.status = Status::Released;
                save(&env, id, &escrow);
                pay(&env, &escrow, &escrow.seller.clone(), escrow.amount);
                emit(&env, id, &escrow);
                Ok(Status::Released)
            }
            Status::Disputed if now > escrow.dispute_deadline => {
                let seller_amount = escrow.amount / 2;
                let buyer_amount = escrow.amount - seller_amount;
                escrow.status = Status::Split;
                save(&env, id, &escrow);
                pay(&env, &escrow, &escrow.seller.clone(), seller_amount);
                pay(&env, &escrow, &escrow.buyer.clone(), buyer_amount);
                emit(&env, id, &escrow);
                Ok(Status::Split)
            }
            Status::Funded | Status::Revealed | Status::Disputed => {
                Err(Error::DeadlineNotReached)
            }
            _ => Err(Error::WrongStatus),
        }
    }

    pub fn get(env: Env, id: u64) -> Result<Escrow, Error> {
        load(&env, id)
    }

    pub fn count(env: Env) -> u64 {
        env.storage().instance().get(&DataKey::NextId).unwrap_or(0)
    }
}

mod test;
