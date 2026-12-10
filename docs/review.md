# What was read

Roadmap step 7.1: the TEAL of each shipped kind, read against its source, with what was found.
This is one reader's reading, not an audit. A second reader is step 7.2 and has not happened.

Read on 2026-12-09, from the sources in `public/proofs/`, compiled by puya-sol `5eed4d44`
(solc 0.8.39, Puya 5.10.1) at optimisation level 2, with each kind's default settings.

## How

For each program: the source, then its TEAL, line by line. Every branch was followed to its
`return` with the stack written down, to check that each path that fails a condition returns 0
with nothing left over that changes the answer, and that the path that passes checks every
condition the source names, in the source's terms. Then: what the program does *not* check, and
what that lets a holder or a stranger do. Each logic signature was then asked about its near
misses on TestNet by simulation (`ACB_NET_TESTS=1 node --test test/lsig.net.test.ts`).

## AVM version

Every program is `#pragma version 13`. A version 13 logic signature was simulated on TestNet and on
MainNet (algod 5.1.1 on both): both ran it and refused it only for the unfunded account, so both
networks accept version 13.

## Logic signatures

The logic signatures are read first: a contract account holds funds under its program alone, and a
delegated one speaks for the account that signed it.

### HashLock · contract account · 135 bytes · `1cca2863…`

Checks: a payment; no close-out; no rekey; fee at most 2000; SHA-256 of the first argument equals
`DIGEST`. The argument is read as ARC-4 `bytes` (a 2-byte length, checked against the argument's
length) before it is hashed. All five failing paths return 0.

Does not check: the receiver or the amount. By design, whoever knows the secret is paid. Once the
secret has been used once it is public, and anyone can send further payments to anyone, down to
the minimum balance (a close-out is refused, so the minimum balance stays). The source says the
first use can be raced; it is also true that **the first use opens the whole balance to everyone.**
Fund it with what one payment should carry.

### OptInOnly · contract account · 107 bytes · `95c44793…`

Checks: an asset transfer; of the one asset; of zero units; to the account itself; no asset
close-out; no rekey; and since this reading, **a fee of 0**.

**Found, and changed:** a zero-unit transfer to itself is approved again after the opt-in. With the
fee the account paid capped at 1000 microAlgos, anyone could repeat it and spend the account's Algos
one fee at a time. The default is now a fee of 0: whoever wants the opt-in pays its fee from another
transaction in the same group, and the Deploy view's spend form has *Pay the fee from my wallet* for
this. A fee above 0 can still be chosen, and the form and the source both say what it allows. The
pin moved from `8056e7ed…` (109 bytes) to `95c44793…`.

Does not check: anything in the rest of the group. It does not need to: its own transaction moves
nothing.

### LowFeeOnly · either · 8 bytes · `43438987…`

`txn Fee; pushint 1000; <=; return`. The source says it checks only the fee, and that is what it
does: as a contract account anyone can empty it; signed as a delegation it hands over the account,
rekey included. It ships as the smallest shape of a logic signature, labelled unsafe. **Never fund
or sign it as it is.**

### CallOneApp · delegated · 101 bytes · `c03ff5c6…`

Checks: an application call; to application `APP_ID`; NoOp; no rekey; fee at most 2000; last valid
round at most `LAST_ROUND`. All six failing paths return 0.

An application call has no close-out field and moves no Algos itself, so what the holder can take
from the signing account is fees, as the source says: up to 2000 microAlgos per call, for as many
calls as they send until `LAST_ROUND`. It does not limit the call's arguments, its foreign
references or the rest of its group; the called application decides what a call may do. What
the called application does from its own account is its own affair; it cannot spend the signer's.

**Found, and changed:** the default `LAST_ROUND` was 60,000,000, which both TestNet (about
70,000,000) and MainNet (about 67,700,000) have passed: the default approved nothing. That fails
safe, but it is useless as a starting point. The default is now 80,000,000, and the round field
shows the current round and a date for the one typed.

### RecurringPayment · delegated · 212 bytes · `9ef6ca81…`

Checks: a payment; the argument is 32 bytes and its SHA-256 is `RECEIVER_DIGEST`; the payment's
receiver is that argument; the amount is exactly `AMOUNT`; no close-out; no rekey; fee at most
`MAX_FEE`; first valid round a multiple of `PERIOD`; last valid round exactly 1000 after the first;
last valid round at most `LAST_ROUND`; the lease is `LEASE`. Every failing path returns 0, including
the two early ones that must drop the argument or the group index from the stack (`bury 1`, `pop`);
both were traced.

One payment per window holds because the network refuses a second transaction with the same sender
and lease until the first one's last valid round, and a transaction starting on that window's
multiple is dead by then. The generator refuses a `PERIOD` under 1001, so windows never overlap.

**Found, and changed:** the same past default `LAST_ROUND` as CallOneApp, now 80,000,000.

## Applications

What every application compiled from Solidity shares, read once in Counter and Vault:

- **Router.** A create must be a bare NoOp, and it only sets `__ctor_pending`. After that every
  call must be NoOp on an existing application and match a method selector, or it fails. No
  update, delete, opt-in or close-out route exists: the application is immutable, as the page says.
- **Constructor.** `__postInit` runs only while `__ctor_pending` is set, only from the creator, and
  clears it. Until it has run, every other method is refused (`constructor has not run`).
- **`msg.value`.** The previous transaction in the group (none for the first), counted only when it is
  a payment *to this application's own address*: `Amount × (Receiver = this application) × (type =
  pay)`. A payment to anyone else counts as 0, so a deposit cannot be faked, and one payment is
  counted by one call only (the call right after it). A close-out amount is not counted.
- **`msg.sender`.** The transaction's sender, except when an application is the caller: then a
  32-byte value of 24 zero bytes and the caller's application id, puya-sol's way of naming an
  application as an address.
- **Storage.** Box pages of 32-byte words, read and written by `__page_read` and `__page_write`.
  Arithmetic on `uint256` is checked (`overflow`, `underflow`).

### Counter · 428 + 4 bytes · `f0e42085…`

As its source: anyone may raise the count by any amount; the sum is checked against 256 bits. So
anyone can also raise it to the largest value in one call, after which every raise fails. A count
anyone can raise is a demonstration, not a tally.

### Vault · 710 + 4 bytes · `7800b395…`

`deposit()` adds `msg.value` (above) to `deposited` and logs it. `withdraw(to, amount)` is refused
unless `msg.sender` is the owner set by the constructor; it subtracts with an underflow check, so the
owner can take at most what was deposited, then pays `amount` by an inner payment whose fee the
caller pays. A `to` whose first 24 bytes are zero is taken as an application: it is paid at that
application's address and called once with NoOp, as an EVM `receive()` would be; that application can
refuse, and then the withdrawal fails as a whole. The AVM refuses re-entry into an application already
in the call chain, so the call cannot reach back into the vault.

**Found:** only deposits are counted, and only what is counted can be withdrawn. Algos sent to the
application's account any other way, the funding paid in deploy step 2 included, stay there for
good. The generated source now says so; its program bytes did not change.

### Greeter · 1549 + 4 bytes · `cb378c2f…`

`setGreeting` reads its argument as ARC-4 `string`, length checked, then refuses anyone but the
owner, then writes; the owner check comes before the write. A string is kept as Solidity keeps it,
over storage boxes that grow and shrink with it (`box_resize`, `box_del`), and the application's
account pays for them: the owner can spend that account's minimum balance on a long greeting, and
nobody else can. The event is encoded as ARC-4 `(string)`.

### Issuer · 751 + 4 bytes · `1251efd0…`

The constructor creates the asset by an inner transaction: the given total, decimals, name and unit
name, not default-frozen, with **this application as manager, reserve, freeze and clawback**.
puya-sol's `Asset.create` sets all four roles to the contract; it has no form that leaves any empty.
`send(to, amount)` is refused unless the sender is the owner; it moves units only *from this
application's own holding* (as a clawback from itself, since the application is the clawback),
to `to`. `balanceOf` reads a holding and gives 0 when there is none.

The application has no method that freezes, claws back from another holder, reconfigures or
destroys, and can never gain one: it cannot be updated. So no one can ever use those roles. But
**wallets show an asset with a clawback or freeze address as one that can be clawed back or
frozen**, and they cannot know this application never will. For an asset with those roles empty,
use the ASA mode, which creates it with your wallet as the creator and lets each role be cleared.

### Membership · native · 225 + 52 bytes · `7232e6f3…` / `3004bcad…`

`join` (OptIn) sets the member's count to 0 and adds one member. `add` raises the sender's own
count and the total, both checked. `leave` (CloseOut) takes the member's count off the total and
one off the members.

**Found, and changed:** an account can always leave by ClearState instead, which succeeds whatever
the approval program says and runs only the clear program. The clear program was `pushint 1;
return`, so a member who cleared was still counted, in `members` and in `total`, for good. The clear
program now does what `leave` does. The approval program's bytes did not change; the clear
program went from 4 bytes (`ed90f0d2…`) to 52.

Also, as with Counter: `total` is one sum all members share, so one member can raise it to the
largest value and every other member's `add` then fails.

### Managed · native · 155 + 4 bytes · `d6c99246…`

A call with arguments must be NoOp on an existing application and one of its two methods. A bare
call is routed by its completion: a NoOp only as the create, OptIn and CloseOut refused, and
UpdateApplication and DeleteApplication only from the creator. `set` is also the creator's alone.
As its source says, the creator can replace the programs with anything, so the application is only
as trustworthy as its creator's key.

### HelloWorld · native · 87 + 4 bytes · `1fca2ba7…`

One method returning `"Hello, " + name`, as ARC-4 `string`. It keeps and moves nothing.

### Consensus 2:3 · 2821 + 4 bytes, one extra page · `0d7faee7…`

The default, 2 of 3 seats, no delay. Read: the seat guard, `move`, `aye`, `execute` and the
constructor; the storage helpers were read as far as the slots each route touches.

- **Seats.** Fixed in the constructor: exactly `SEATS` accounts, none empty. The guard refuses
  unless `seat < SEATS` and that seat's account is `msg.sender`. An account listed twice holds two
  seats and can say aye for each, as the source says.
- **Motions.** `move` refuses an action above `SIGNAL`, appends a motion, and counts the mover's
  aye. `aye` refuses a carried motion and a second aye from the same seat (one bit for each seat),
  counts it, and carries the motion at `NEEDS`, stamping it with the previous block's timestamp.
- **Bounds.** Every route that names a motion checks its id against the array's length (slot 3,
  after the three seats) before reading, so an id never moved is refused, and a motion's nine slots
  (from `keccak256(3) + 9 × id`) never reach another's.
- **Execute.** In this order: the motion exists; it is carried; the delay has passed (the sum is
  checked); it has not been executed. Then it is marked executed, and then the action is taken: pay
  `amount` to `to` (an application's pseudo-address pays that application and calls it, as in
  Vault); opt in to `assetId`; transfer `amount` of `assetId` from this application's own holding to
  `to`; or log the signal. If the action fails, such as a payment above the balance or a receiver not
  opted in, the whole call fails and the mark is undone: the motion can be executed later, once
  the cause is put right. Anyone may execute; they pay the inner transaction's fee.

**Found, as design rather than compile:**

- **A motion never expires and cannot be withdrawn**, and an aye cannot be taken back. A motion
  short of its threshold stays open to ayes for good; a carried motion can be executed by anyone at
  any later time, when the circumstances that carried it may have changed. **Since this reading,**
  Consensus has two options, off by default so the default program is unchanged: an expiry (a
  motion must carry within it of being moved and be executed within it of when it may be) and
  withdrawal of an aye before a motion carries. Their TEAL was read in 2:3 with a 7-day delay and a
  30-day expiry: the motion's stride grows to ten slots for `movedAt`; `aye` refuses after `movedAt +
  EXPIRY`; `execute` refuses after `carriedAt + DELAY + EXPIRY`, both sums checked; `withdraw` checks
  the seat, that the motion has not carried and that the seat's bit is set, clears that bit alone
  (the mask is widened to 32 bytes before it is inverted) and lowers the count with an underflow
  check. Every ratio and the ladder compile with both on, the largest in 3,578 bytes. Not yet run on
  a network.
- **Seats are fixed for good.** If enough seat keys are lost that fewer than `NEEDS` remain, nothing
  in the account can move again. 3:3 locks on the loss of a single key.
- **Time is the previous block's timestamp**, which a block proposer sets within the network's
  bounds; a delay is approximate, to the second.

Not measured: the constructor's opcode cost at 13 and 100 seats.

## What would change this

A new puya-sol pin changes the bytes. Step 7.4 moves the pin, proves every kind again and records what
changed in the bytes; this reading then applies only where the bytes are unchanged.
