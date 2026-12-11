# puya-sol: the Solidity compiler

[puya-sol](https://github.com/ailgo/puya-sol) compiles Solidity to the Algorand Virtual Machine (AVM). Every
Solidity mode in this builder goes through it: applications, contract-account logic signatures and
delegated logic signatures. This document explains what the compiler does, how this builder runs it,
and what Solidity means once it runs on Algorand. For depth it links to puya-sol's own documentation,
**at the pinned commit**, so the links describe the compiler this builder actually uses.

> Using the builder step by step, with real output: [`usage.md`](usage.md).

> **Pre-release and not audited.** puya-sol's own status. Treat the compiler as part of what you review:
> pin it, prove what it produced, read the TEAL. See [`review.md`](review.md) for what has been read here.

## Where it lives

| | |
|---|---|
| Repository | [github.com/ailgo/puya-sol](https://github.com/ailgo/puya-sol), the ailgo fork of [algorandfoundation/puya-sol](https://github.com/algorandfoundation/puya-sol). At the pin the two are the same commit |
| In this repository | `toolchain/puya-sol`, a git submodule ([`.gitmodules`](../.gitmodules)) |
| Pinned commit | `5eed4d440299d930244420621a71035005fbffff` |
| Pins | [`toolchain/pins.json`](../toolchain/pins.json): puya-sol, its Solidity and Puya submodules, solc 0.8.39, Puya 5.10.1 |
| Targets | AVM 13, consensus v42 or later: MainNet, TestNet and a current LocalNet. Both networks were shown to run version 13 programs ([`review.md`](review.md#avm-version)) |
| Licence | GPL-3.0-or-later, with an exception for compiled output: the TEAL, bytecode and ARC-56 it writes are yours to license. `libs/AVM.sol` is MIT. See ([its NOTICE](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/NOTICE.md)); a separate program, not copied here ([`NOTICE`](../NOTICE)) |

## The pipeline

```
 .sol sources
   │  solc 0.8.39 front end: parse, resolve names, type-check, analyse Yul
   ▼
 puya-sol builder (C++): walks solc's typed AST and lowers it
   │  awst.json: Puya's tree-shaped entry IR
   ▼
 Puya 5.10.1 (Python): optimise, allocate, emit
   │
   ▼
 <C>.approval.teal / .clear.teal / .bin, <C>.arc56.json, artifact-manifest.json
```

solc does the language: every name, type and analysis is solc's, so Solidity means what solc says it
means (its via-IR pipeline by default). The builder only lowers. Puya owns optimisation and code
generation; it is the same backend puya-ts uses, and here both compilers share one installed copy.
Upstream: [architecture](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/internals/architecture.md).

## How this builder runs it

The companion (`companion/compile-sol.ts`) runs, in a fresh scratch directory and without a shell:

```
puya-sol --source src/<entry> --import-path src --output-dir out --puya-path <pinned puya> [options]
```

- **Sources** are written under `src/` from the request: the entry and every file it imports by a relative
  path ([`shared/imports.ts`](../shared/imports.ts)). `libs/AVM.sol` cannot be supplied: only the compiler's
  bundled copy is wired to AVM operations; a copy would compile to bodies that revert.
- **Options** come from a fixed list, by name ([`shared/flags.ts`](../shared/flags.ts)); a request can never
  name a path or an option outside it. See [Options](#options).
- **Results** are read from puya-sol's own `artifact-manifest.json` (schema `puya-sol/artifact-manifest/v1`).
  A compile counts only when its phase is `backend-complete`; each file is hashed again and must match
  the hash the compiler recorded. Each contract becomes an application (approval, clear, ARC-56) or a logic
  signature (one program), with sizes and SHA-256.
- **Identity.** `puya-sol --version` prints the version, its solc and its commit; the companion adds the
  binary's SHA-256. Every compile result and every proof carries that identity, so two compiles are compared
  only when the compiler is the same.
- **Diagnostics** are solc's and Puya's messages, with file and line, shown in Build and on the Deploy ladder;
  click one to go to its line.

## Building it

`npm run toolchain` (`scripts/toolchain.mjs`):

1. Checks the machine: g++ 13.3+ (C++23), CMake 3.21.3+, Ninja, uv, Boost 1.83+ with static libraries, disk and
   memory. `--check` stops there and says what is missing, including how to unpack Boost under
   `toolchain/.deps` without root.
2. Fetches the pinned puya-sol and its Solidity and Puya submodules, shallow, and verifies each commit against
   `pins.json`.
3. Builds puya-sol (CMake, Ninja, Release, few jobs to spare memory): `toolchain/puya-sol/build/puya-sol`.
4. Installs Puya into its own environment with uv.
5. Compiles an example and writes `toolchain/manifest.json` (not committed).

`npx acb doctor` then reports the compiler, solc, Puya, the binary's hash and whether it is the pinned build.
`ACB_PUYA_SOL` and `ACB_PUYA` point at another build; `doctor` and every proof then say it is not the pinned one.
Upstream: [building](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/getting-started/building.md).

## Options

What the page and `acb` offer, and why the rest is left out:

| Option | Offered | Means |
|---|---|---|
| `--optimization-level 0\|1\|2` | yes, default 2 | Puya's optimisation |
| `--revert-strings default\|strip` | yes | strip drops string revert reasons: smaller programs |
| `--storage-hash keccak\|sha256` | yes, default keccak | how mapping and dynamic-array slots are derived; sha256 is about 95 opcodes cheaper per key, but slot numbers no longer match solc's |
| `--contract-abi arc4\|evm` | yes, default arc4 | ARC-4 methods and ARC-56, or one EVM-ABI blob after a keccak selector. Logic signatures are always arc4 |
| `--events arc28\|evm` | yes, default arc28 | what `emit` logs |
| `--ensure-budget fn:N` | yes | buys opcode budget at the start of `fn` with inner calls |
| `--allow-divergence <name>` | yes, by name | accepts a construct the AVM cannot reproduce exactly ([below](#divergences)) |
| `--creation-runtime-separation`, `--child-programs-via-box`, `--link-library` | no | keep code out of a program that is too large; their deploy paths (an update in `__postInit`, provisioning boxes) are not built here |
| `--delegatable`, `--delegate-calls`, `--self-calls`, `--reentrant-calls` | no | emulated delegate calls and re-entry: powerful, and a different security model |
| `--evm-memory-slots`, `--no-memory-promotion`, `--codegen legacy`, `--evm-*` environment values, `--xchain-*` | no | specialist; the defaults suit the kinds here |

Upstream: [every option](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/reference/options.md), [the command line](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/reference/cli.md).

## Solidity on the AVM

What changes when Solidity runs on Algorand. Each point was met while building and reading the kinds here.

### An application per contract, permanent

Inheritance is flattened into one program; internal and library functions become subroutines. The
application answers **NoOp calls only**: no update, no delete, no opt-in, no close-out, for anyone, the
creator included. It is permanent, and so is the creator's minimum balance for it. There is no built-in
owner, pause or rescue: whatever control exists is what the source declares. Upgrades go through
proxies, as on the EVM. For update, delete or per-account state, use the Native mode (puya-ts).

### The constructor runs in a second call

Creating the application only installs its program and sets `__ctor_pending`. The constructor, and
every non-constant state initialiser, runs in `__postInit(...)`: only from the creator, only once.
Until then every other call is refused. A group cannot call an application created in the same group,
so a deploy is two submissions: create, then fund-and-construct ([`deploy.md`](deploy.md)). A
constructor that reverts leaves the application waiting for the creator's next attempt.

### Storage is solc's layout, in boxes

Every storage word keeps its solc slot number and lives in a **page box** of 64 words (2 KiB), named by
the slot with its low six bits cleared. Declared variables (slots below 2^16) fill pages from word 0;
mapping entries and dynamic data live in hashed pages that hold only their stored range, and a page left
all zero is deleted, its minimum balance returned. Immutables are global state. Consequences:

- **The application's account pays for storage**: 2,500 + 400 per byte of each box's name and content,
  whoever sends the call. Fund it before `__postInit`, and again as storage grows. This is what deploy step
  2's payment is for.
- **Every call must name the boxes it touches.** The page finds them by simulating first.
- **Box state is readable**: Call shows a storage box's non-zero words.

Upstream: [storage format](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/internals/storage-format.md), [costs the escrow pays](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/evm/costs-the-escrow-pays.md).

### Addresses are 32 bytes

`address` is an Algorand account, 32 bytes. `abi.encodePacked(addr)`, `bytes32(addr)` and `uint160(addr)` do
not compile; `sha256(abi.encode(addr))` does (RecurringPayment uses it). An address cannot share a storage
slot with other fields. An application as an address, `address(this)` and an application caller's
`msg.sender`, is `bzero(24) ++ itob(appId)`; payments and asset operations resolve it to the application's
real account.
Upstream: [address width](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/evm/address-width.md), [application addresses](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/evm/application-addresses.md).

### Value, senders and calls

- **`msg.value`** is the previous transaction in the group, counted only when it is a payment to this
  application's own address, in **microAlgos**. A payment to anyone else counts as 0, and one payment is
  counted by one call. Accept that unit by name: `msg-value-units`.
- **External calls are inner transactions**, and `new C()` creates an application. A failed inner call
  aborts the whole transaction: a low-level `call` never returns `false`, so `to.call{value: v}("")` needs
  `low-level-call-outcome`; `.transfer` compiles (with solc's deprecation warning) and is what the kinds use.
- **Fees are pooled.** Inner transactions are sent with fee 0: the outer call pays one minimum fee for each.
  The page finds how many by simulating, within the highest fee you set.
- **Opcode budget** is 700 per application call, pooled across the group. `keccak256` costs 130 (and every
  mapping key under the default storage hash), `sha256` 35. `--ensure-budget` buys more.
- **Time.** `block.number` is the round (about 2.8 s, not 12); `block.timestamp` is the previous block's.
  Constants written in block counts need review.
- **Re-entry** into an application already in the call chain is refused by the AVM.

Upstream: [costs and limits](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/reference/costs-and-limits.md), [other differences](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/evm/other-entries.md).

### Divergences

What the AVM cannot reproduce exactly is a **compile error** unless accepted by name. The page offers:

| Name | Accepts |
|---|---|
| `block-chainid` | block.chainid is the network's genesis hash. |
| `block-prevrandao` | block.prevrandao is the block seed: known in advance, not secure randomness. |
| `block-difficulty` | block.difficulty is the block seed: known in advance, not secure randomness. |
| `block-basefee` | block.basefee is zero. |
| `block-blobbasefee` | block.blobbasefee is zero. |
| `block-gaslimit` | block.gaslimit is the group size times 700. |
| `block-coinbase` | block.coinbase is the zero address. |
| `tx-gasprice` | tx.gasprice is the transaction fee in microAlgos. |
| `address-balance-units` | address.balance is in microAlgos, not wei. |
| `gasleft` | gasleft() is the remaining opcode budget. |
| `low-level-call-outcome` | A failed low-level call aborts the whole transaction: false never comes back. |
| `try-catch` | catch clauses are dropped: a failed inner call aborts the outer one. |
| `staticcall` | Static calls are ordinary inner calls, not enforced read-only. |
| `msg-value-units` | msg.value is in microAlgos, not wei. |
| `call-gas` | A call's gas option is evaluated and ignored. |

A construct outside this list, such as `delegatecall`, needs options this builder does not offer. Upstream:
[EVM divergences](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/evm/index.md), [compiler enforcement](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/evm/compiler-enforcement.md).

## The AVM library: `libs/AVM.sol`

`import {…} from "libs/AVM.sol"` reaches what Solidity has no words for. Only the compiler's bundled copy is
treated as AVM operations.

| Part | Gives |
|---|---|
| `LogicSig` | marks a contract as a logic signature, with the `logicsig` modifier on its entry |
| `Txn` | the current transaction's fields: type, sender, receiver, amount, fee, rounds, lease, close-out and rekey fields, application and asset fields |
| `Group` | any transaction of the group by index (`Group.txnReceiver(i)` and the like) |
| `Global` | round, timestamp, minimum fee, group size, the current application and its address |
| `Asset` | create, opt in, transfer (a clawback when the contract is the clawback), freeze, destroy, balance. `create` makes the contract all four roles: manager, reserve, freeze and clawback |
| `Account` | balances and minimum balances |
| `Crypto` | ed25519, Falcon and VRF verification, hashes |
| `Scratch`, `Bits`, `ARC4` | scratch slots, bit operations, explicit ARC-4 encoding |

Upstream: [AVM library](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/reference/avm-library.md).

## Logic signatures

A contract that inherits `LogicSig` and has one `external` function returning `bool`, marked `logicsig`,
compiles to a logic signature: that function's body is the program, and `true` approves the transaction.
Its parameters are the transaction's arguments, ARC-4 encoded (`bytes` with a 2-byte length, `address` as
32 bytes). It reads the transaction and its group through `Txn` and `Group`; it has no storage and no
methods. The builder offers the same source as a **contract account** (the program's hash is an address the
program alone spends from) or a **delegated signature** (an account signs it; browser wallets do not sign
programs, so `acb lsig sign` does). A logic signature that pays must check, at least, the receiver, the
amount, the close-out and rekey fields and the fee; the shipped kinds and their reading in
[`review.md`](review.md) show how. Upstream: [logic signatures](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/reference/logic-signatures.md).

## Limits to know

- **16 KiB** for approval and clear together: 2 KiB plus up to seven extra pages, asked for at creation. Bytes
  above 8 KiB cost an extra fee. A larger program compiles, with a warning, and cannot be deployed; the page
  says how far over it is.
- **An unused `uint64` operation loses its overflow check** at optimisation level 2 (Puya removes the operation
  with its trap). A used result keeps it.
- **`msg.data` over 4,096 bytes** fails where it is read.
- **Hand-packed calldata around an ARC-4 selector** reaches the method only in narrow cases; name the function
  in the call instead.

Upstream: [known limitations](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/reference/known-limitations.md), [security considerations](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/reference/security-considerations.md).

## Trusting what it produced

1. **Pin** the compiler: this repository pins it by commit and checks the build against the pin.
2. **Prove** the bytes: a proof pins the source, the options, the compiler's identity and each program's hash,
   and anyone with the same compiler can compile it again and compare ([`proofs.md`](proofs.md)).
3. **Read** the TEAL: [`review.md`](review.md) records what was read of each kind and what it found.
4. **Verify live**: compare an application on the chain with the pins (the Proofs view, `acb verify`, or a
   `#verify=` link).

## Moving the pin

When puya-sol moves (upstream, then the ailgo fork):

1. Update `toolchain/puya-sol` to the new commit, and `pins.json` to its commit and those of its submodules.
2. `npm run toolchain`, then `npx acb doctor`.
3. `npm run proofs` to write every proof again; `git diff public/proofs` shows which programs' bytes changed.
4. Read the TEAL of whatever changed; record it in `review.md` and `CHANGELOG.md`.

At the time of writing, upstream and the fork have no commit past the pin.

## Upstream documents

All at the pinned commit, in [ailgo/puya-sol](https://github.com/ailgo/puya-sol/tree/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs):

- Getting started: [building](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/getting-started/building.md), [first contract](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/getting-started/first-contract.md), [compiling](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/getting-started/compiling.md), [calling and testing](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/getting-started/calling-and-testing.md), [deploying](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/getting-started/deploying.md)
- Reference: [command line](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/reference/cli.md), [options](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/reference/options.md), [AVM library](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/reference/avm-library.md), [logic signatures](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/reference/logic-signatures.md), [costs and limits](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/reference/costs-and-limits.md), [known limitations](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/reference/known-limitations.md), [security considerations](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/reference/security-considerations.md), [glossary](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/reference/glossary.md)
- EVM divergences: [overview](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/evm/index.md), [address width](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/evm/address-width.md), [application addresses](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/evm/application-addresses.md), [ARC-4 selectors](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/evm/arc4-selectors.md), [costs the escrow pays](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/evm/costs-the-escrow-pays.md), [other differences](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/evm/other-entries.md)
- Internals: [architecture](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/internals/architecture.md), [storage format](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/internals/storage-format.md), [memory model](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/internals/memory-model.md), [calls and delegation](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/internals/calls-and-delegation.md), [contract splitting](https://github.com/ailgo/puya-sol/blob/5eed4d440299d930244420621a71035005fbffff/docs/src/content/docs/internals/contract-splitting.md)
