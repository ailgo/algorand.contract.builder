# Consensus on Algorand

Motions carried by M of N seats, acting from an application's own account.

## The ratios

| Ratio | Name | Carries when |
|---|---|---|
| 1:1 | director | the one seat moves it |
| 1:2 | either of two | either seat moves it |
| 2:2 | marriage | both say aye |
| 1:3 | diffusion | any seat moves it |
| 2:3 | majority | two of three say aye |
| 3:3 | unilateral | all three say aye |
| 12:13 | council | twelve of thirteen say aye |
| 51:100 | democracy | fifty-one of a hundred say aye |
| ladder | triumvirate | by the class of the motion: operational 1:3, strategic 2:3, economic 2:3, constitutional 3:3 |

Seats, thresholds and delays are fixed when the application is created. There is no owner, no
setter and no upgrade: an application compiled from Solidity can never be updated or deleted. To
change anything, deploy another and move there by motions of this one.

## What a motion is

In contract.builder, on EVM chains, a motion is any call: a target, a value and calldata. That
does not carry over to the AVM:

- a failed inner call aborts the whole transaction, so a motion that fails cannot be recorded as failed;
- hand-packed calldata does not reach an ARC-4 method;
- the caller of `execute` would have to name every application, account and box the target touches.

So a motion here is one of four actions the application takes from its own account:

| Action | Number | Uses |
|---|---|---|
| Pay | 0 | `to`, `amount` in microAlgos |
| Opt in | 1 | `assetId`: the application must opt in before it can hold an asset |
| Asset transfer | 2 | `assetId`, `to`, `amount` in base units; `to` must have opted in |
| Signal | 3 | `signal`, 32 bytes, logged as an event: a decision recorded on the chain |

## Using it

1. **Create** with the seats as one list of addresses, in seat order. Seats are numbered from 0.
   An address listed twice holds two seats.
2. **Move** a motion: `move(seat, action, to, assetId, amount, signal)`. The caller names the seat
   it holds and the contract checks it. The mover's aye is counted. On the ladder, `move` also
   takes the class.
3. **Aye**: `aye(id, seat)` from the other seats, until the motion carries.
4. **Execute**: `execute(id)`, by anyone, once any delay has passed. The caller's fee pays for the
   inner transaction, so allow two minimum fees.

A delay is notice, not a veto: nothing stops a carried motion.

## Expiry and withdrawal

Both are off by default, and the default program does not change when they are left off.

- **Expiry** (7, 30, 90 or 365 days). A motion must carry within the expiry of being moved, and be
  executed within the expiry of the moment it may be (when it carried, plus any delay). After that
  it can never carry or be executed: move it again. `expiresAt(id)` gives the time. Each motion
  keeps one more word, the time it was moved.
- **Withdrawal**. Until a motion carries, `withdraw(id, seat)` takes back that seat's aye, the
  mover's included. A carried motion cannot be undone; with an expiry, a carried motion nobody
  executes lapses.

Without them, a motion stays open to ayes for good, a carried motion can be executed at any later
time, and an aye is final.

## Costs and limits

- Storage is in boxes the application account pays for. The seats fill one page for up to 64
  seats and two for 100; each motion adds ten words, eleven with an expiry. Fund the account before moving motions, and
  again as they accumulate.
- Time is the timestamp of the previous block.
- Amounts are 64-bit: microAlgos, or base units of an asset.
- The application account must hold what a motion pays, above its own minimum balance, when the
  motion is executed, or the execute fails and can be sent again later.
- 12:13 and 51:100 have not been run on a network by the authors. Their constructors write many
  seats in one call; simulate before you rely on them, and use "ensure budget" if a call runs out
  of opcodes.
