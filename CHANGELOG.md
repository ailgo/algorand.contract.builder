# Changelog

What changed, and above all what was fixed, in each release. The reading behind each contract fix is in
[`docs/review.md`](docs/review.md).

## Unreleased

### Fixed

- **Membership (native) counted members who had left.** An account can always leave by ClearState,
  which runs only the clear program, and that program did nothing: `members` and `total` went on
  counting the account for good. The clear program now does what `leave()` does. The approval
  program's bytes are unchanged; the clear program went from 4 bytes to 52 (`3004bcad…`).

### Added

- **FAQ tab** in the page: the first questions answered, each linking to its document, with every
  document and repository listed.
- **`docs/usage.md`**: using it, from start to TestNet, in the page and with `acb`, each step with what
  happens underneath, real output, and troubleshooting.
- **README**: badges for the network, toolchain and languages; a documentation table; a quick start.
- **`docs/puya-sol.md`**: the Solidity compiler explained in full, linked into puya-sol's own
  documentation at the pinned commit; the README now says how the ailgo repositories fit together.
- **Import a contract**, with every file it imports by a relative path: from a library the companion
  offers (folders on this machine named in `libraries.json`, which names DeltaVerse's Algorand
  contracts) or from a folder or files chosen in the page. `acb compile`, `prove` and `verify`
  follow relative imports too, so a contract that imports another file now compiles. All fifteen
  DeltaVerse contracts compile with the pinned puya-ts.
- **Consensus: expiry and withdrawal**, as options, off by default. With an expiry (7, 30, 90 or 365
  days) a motion must carry within it of being moved, and be executed within it of when it may be;
  `expiresAt(id)` says when. With withdrawal, a seat may take back its aye until the motion carries.
  Left off, the default program is byte for byte what it was. Read in TEAL, compiled for every
  ratio; not yet run on a network.
- **Failures in native contracts name their TypeScript line**, read from the source comments puya-ts
  writes into its TEAL.
- **`docs/review.md` covers every shipped kind**, Consensus included.

### Warnings recorded, not changed

- **Issuer**: its asset names the application as freeze and clawback. No method can use either, but
  wallets flag the asset. puya-sol always sets those roles; use the ASA mode for an asset without them.
- **Consensus**: seats are fixed for good, so losing enough keys locks the account; 3:3 locks on one.
- **Counter, Membership**: anyone can push a shared total to its largest value and freeze it.

## v0.0.2 · 2026-12-09

The first release in which Solidity compiles. Notes: https://github.com/ailgo/algorand.contract.builder/releases/tag/v0.0.2

### Fixed

- **OptInOnly could be drained.** Its zero-unit transfer to itself is approved again after the opt-in,
  and the account paid its fee: anyone could repeat it and spend the account's Algos, up to 1000
  microAlgos at a time. The account now pays no fee (`MAX_FEE = 0` by default): whoever wants the opt-in
  pays from the same group, and the spend form has *Pay the fee from my wallet* for that. A fee
  above 0 can still be chosen, and the form and source say what it allows.
- **CallOneApp and RecurringPayment defaulted to a past round.** Their default last round, 60,000,000,
  had passed on TestNet and MainNet, so the default programs approved nothing. Now 80,000,000.
- **RecurringPayment could pay any receiver** in its first draft. It was held out of v0.0.1, then
  rewritten: one receiver, by the SHA-256 of its address, exactly one amount, once a period, by lease.
- **Vault** now says in its source that only deposits are counted, so only deposits can be
  withdrawn. Algos sent any other way, the deploy funding included, stay in its account. Its program
  bytes did not change.
- **A verify or share link pasted into an open tab** was ignored; it is now acted on.

### Added

Connect with Parsec and Pera; network status and your own node; a ten-stage Deploy ladder with
compiling inside it; state and failure locations in Call; proofs checked against the chain and
`#verify=` links; LocalNet detection; a MainNet ceiling of 5 Algos a send, raised by hand; the
documents in `docs/`.

## v0.0.1

The scaffold, tagged before puya-sol had finished building. Do not use it.
