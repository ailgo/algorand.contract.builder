<div align="center">

# algorand.contract.builder

**Write, compile, prove and deploy Algorand smart contracts, from a form or by hand, with your own wallet.**

Solidity → AVM through [puya-sol](https://github.com/ailgo/puya-sol) · Algorand TypeScript through puya-ts · ASAs with no compiler

[![Algorand](<https://img.shields.io/badge/Algorand-AVM%2013-000000?style=for-the-badge&logo=algorand&logoColor=white>)](https://developer.algorand.org/docs/get-details/dapps/avm/)
[![TestNet](<https://img.shields.io/badge/TestNet-default-00C2A8?style=for-the-badge&logo=algorand&logoColor=white>)](docs/deploy.md)
[![MainNet](<https://img.shields.io/badge/MainNet-guarded-6C47FF?style=for-the-badge&logo=algorand&logoColor=white>)](docs/deploy.md#mainnet)

[![Release](https://img.shields.io/github/v/release/ailgo/algorand.contract.builder?include_prereleases&label=release&color=00C2A8)](https://github.com/ailgo/algorand.contract.builder/releases)
[![License: AGPL-3.0-only](<https://img.shields.io/badge/license-AGPL--3.0--only-blue>)](LICENSE)
[![puya-sol](<https://img.shields.io/badge/puya--sol-5eed4d44-000000?logo=algorand&logoColor=white>)](docs/puya-sol.md)
[![Puya](<https://img.shields.io/badge/Puya-5.10.1-000000?logo=algorand&logoColor=white>)](toolchain/pins.json)
[![solc](<https://img.shields.io/badge/solc-0.8.39-363636?logo=solidity&logoColor=white>)](docs/puya-sol.md#the-pipeline)
[![puya-ts](<https://img.shields.io/badge/puya--ts-1.3.1-3178C6?logo=typescript&logoColor=white>)](package.json)
[![Node](<https://img.shields.io/badge/Node-%E2%89%A524-5FA04E?logo=nodedotjs&logoColor=white>)](package.json)

**Languages**

[![TypeScript](<https://img.shields.io/badge/TypeScript-92.5%25-3178C6?logo=typescript&logoColor=white>)](src)
[![CSS](<https://img.shields.io/badge/CSS-4.9%25-663399?logo=css&logoColor=white>)](src/skin.css)
[![JavaScript](<https://img.shields.io/badge/JavaScript-1.9%25-F7DF1E?logo=javascript&logoColor=black>)](scripts)
[![HTML](<https://img.shields.io/badge/HTML-0.7%25-E34F26?logo=html5&logoColor=white>)](index.html)

**Contracts it builds**

[![Solidity](<https://img.shields.io/badge/Solidity-applications%20%C2%B7%20logic%20signatures-363636?logo=solidity&logoColor=white>)](docs/puya-sol.md)
[![Algorand TypeScript](<https://img.shields.io/badge/Algorand%20TypeScript-native%20applications-3178C6?logo=typescript&logoColor=white>)](docs/usage.md#3-build)
[![ASA](<https://img.shields.io/badge/ASA-assets-000000?logo=algorand&logoColor=white>)](docs/usage.md#4-deploy)

[Using it](docs/usage.md) · [Compiler](docs/puya-sol.md) · [Deploying](docs/deploy.md) · [acb CLI](docs/acb.md) · [Companion](docs/companion.md) · [Proofs](docs/proofs.md) · [Review](docs/review.md) · [Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md)

</div>

---

It is [contract.builder](https://github.com/AgenticPlace/contract.builder) joined to [puya-sol](https://github.com/ailgo/puya-sol), the Solidity compiler for Algorand. The form, the editor, the proofs and the look come from the first; the compiler comes from the second.

> [!WARNING]
> **puya-sol is pre-release and has not been audited.** Solidity compiled by it does not behave exactly as it does on an EVM chain ([what differs](docs/puya-sol.md#solidity-on-the-avm)). An application compiled from Solidity can never be updated or deleted. Use TestNet until you have read the contract's TEAL ([`docs/review.md`](docs/review.md)) and tested it. MainNet is off until you tick a box that says so ([MainNet](docs/deploy.md#mainnet)).

## Quick start

```sh
git clone https://github.com/ailgo/algorand.contract.builder && cd algorand.contract.builder
npm ci
npm run toolchain   # once: builds the pinned puya-sol, installs Puya
npm start           # open http://localhost:4041/
```

Then: choose a mode and a kind, press **Compile**, climb the **Deploy** ladder with your wallet on TestNet, and call it in **Call**. The **FAQ** tab in the page answers the first questions and links every document. Walkthrough with real output: [`docs/usage.md`](docs/usage.md). Requirements and no-root builds: [Start](#start).

## Documentation

| Document | Read it for |
|---|---|
| [Using it](docs/usage.md) | Start to TestNet, in the page and from a terminal, each step with what happens underneath; troubleshooting |
| [puya-sol, the Solidity compiler](docs/puya-sol.md) | The pipeline, how it is built and run here, options, what Solidity means on the AVM, `libs/AVM.sol`, limits, moving the pin |
| [Deploying](docs/deploy.md) | The Deploy ladder rung by rung, each mode's path, wallets, MainNet, where a refusal happened |
| [acb](docs/acb.md) | The command line: every command, option, environment variable and exit status |
| [The companion](docs/companion.md) | The local compile service: endpoints, libraries, what it refuses and why, settings |
| [Proofs](docs/proofs.md) | The proof format, checking one, verify links, the proofs that ship |
| [Review](docs/review.md) | The TEAL of every shipped kind read against its source |
| [Parsec](docs/parsec.md) | The Parsec wallet over Parsec Connect |
| [Consensus](public/docs/consensus.md) | The Consensus kind: ratios, motions, expiry, costs |
| [All documents](docs/README.md) · [Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md) · [Notice](NOTICE) | |

## Part of ailgo

[ailgo](https://github.com/ailgo) keeps the Algorand tools this builder is made from and works with. Each is used where it lives, pinned, and not copied in:

| Repository | Its part here |
|---|---|
| [ailgo/algorand.contract.builder](https://github.com/ailgo/algorand.contract.builder) | This: the page, the companion and `acb` |
| [ailgo/puya-sol](https://github.com/ailgo/puya-sol) | The Solidity compiler, a submodule at `toolchain/puya-sol`, pinned at `5eed4d44` (fork of [algorandfoundation/puya-sol](https://github.com/algorandfoundation/puya-sol); the same commit). Everything about it: [`docs/puya-sol.md`](docs/puya-sol.md) |
| [ailgo/use-wallet](https://github.com/ailgo/use-wallet) | ailgo's fork of TxnLab's wallet library. The page uses the published `@txnlab/use-wallet` 5.4.3 from npm, with Pera, Defly, Lute, KMD for LocalNet, and this repository's own Parsec provider ([`docs/parsec.md`](docs/parsec.md)); the fork is not a dependency |

Puya 5.10.1 and puya-ts 1.3.1 come from their own upstreams, pinned in [`toolchain/pins.json`](toolchain/pins.json) and `package.json`. Contracts kept elsewhere, such as DeltaVerse's, are read in place through [libraries](#importing-a-contract).

> **puya-sol is pre-release and has not been audited.** Solidity compiled by it does not behave exactly as it does on an EVM chain. An application compiled from Solidity can never be updated or deleted. Use TestNet until you have read the contract's TEAL and tested it. MainNet is off until you tick a box that says so.

## Status

Early. What has and has not been run by its authors (Ubuntu 24.04, g++ 13.3, puya-sol `5eed4d44`, solc 0.8.39, Puya 5.10.1, puya-ts 1.3.1):

- **Run:** `npm run toolchain` end to end. Every built-in kind compiles, within the size limits, from the page and from `acb`; so does every Consensus ratio from 1:1 to 51:100 (about 3 KB each). Two compiles of one source give the same bytes. The 13 proofs in `public/proofs` prove again from their sources (`npm run proofs:check`).
- **Run against TestNet, read-only or by simulation:** the create of an application compiled from Solidity and of a native one; `acb verify` against a live application; reading global state in **Call**; a verify link checking a live application against a proof; and the four logic signatures with tests, each approving what it should and refusing its near-misses (`ACB_NET_TESTS=1 npm test`).
- **Read:** the TEAL of every shipped kind, against its source, by one reader ([`docs/review.md`](docs/review.md)); it led to three fixes and several warnings. No second reader yet.
- **In a browser, against a stand-in for Parsec:** connect, the network check, the Deploy ladder through "create simulated", a signing request and its refusal.
- **Not yet run: any signed transaction**, a real Parsec, or Pera by hand. The second step of a Solidity deploy (fund, then `__postInit`) cannot be simulated before the application exists, so its first real run is yours. Use TestNet.
- Not measured: the opcode cost of the Consensus constructor at 13 and 100 seats. Not seen: box display against a live application with boxes.
- It uses algosdk alone; algokit-utils is not a dependency.
- Release `v0.0.2` is the first with the compiler working; tag `v0.0.1` was cut before it had finished building.

## The modes

Algorand has more than one thing it calls a contract. Each has a mode.

| Mode | What it is | Written in | Compiler |
|---|---|---|---|
| Application | A stateful program with its own account, called by ARC-4 methods | Solidity | puya-sol |
| Logic signature · contract account | A program that *is* an account: it approves or refuses each transaction that spends from it | Solidity | puya-sol |
| Logic signature · delegated | A program an account holder signs, so others can send the transactions it approves from that account | Solidity | puya-sol |
| Asset (ASA) | A token made by one transaction. Nothing to compile | a form | none |
| Native application | An application with what Solidity cannot express here: opt-in and per-account state, update and delete | Algorand TypeScript | puya-ts |

Kinds that ship: Counter, Storage, ASA issuer, Vault and Consensus (applications); HashLock, AsaOptIn, LowFeeOnly, CallOneApp and RecurringPayment (logic signatures); Membership, Managed and a blank contract (native). What to know before using them:

- **AsaOptIn** lets its account pay no fee by default: the opt-in is paid for from the same group (*Pay the fee from my wallet*). A fee above 0 lets anyone spend the account's Algos on repeated opt-ins.
- **LowFeeOnly** checks only the fee. It is the smallest shape of a logic signature: never fund or sign it as it is.
- **Vault** returns only what was deposited through `deposit()`; anything else sent to it stays there.
- **ASA issuer**'s asset names the application as freeze and clawback, which wallets flag; use the ASA mode for an asset without them.
- **Consensus** seats are fixed for good. Motions can be given an expiry and ayes made withdrawable; both are off by default.
- **Membership** keeps its counts when a member leaves by ClearState.

Every fix is listed in [`CHANGELOG.md`](CHANGELOG.md), with the reading behind it in [`docs/review.md`](docs/review.md).

## Start

Needs Node 24, and to compile Solidity: g++ 13.3 or newer, CMake 3.21.3 or newer, Boost 1.83 or newer with static libraries, [uv](https://docs.astral.sh/uv/), about 3.5 GB of disk and an hour of patience.

```sh
git clone https://github.com/ailgo/algorand.contract.builder
cd algorand.contract.builder
npm ci
npm run toolchain     # fetches the pinned puya-sol, builds it, installs Puya, compiles an example
npm start             # builds the page and serves it at http://127.0.0.1:4041
```

Do not clone with `--recursive`: the compiler's sources are large, and `npm run toolchain` fetches only the pinned commits, shallow.

Without the toolchain the page still opens: the ASA mode works, and the compiled modes say what is missing. `npx acb doctor` says what this machine has.

No root? `node scripts/toolchain.mjs --check` prints how to unpack Boost under `toolchain/.deps` without it.

## How it fits together

```
 page (127.0.0.1:4041)  ──  POST /api/compile-sol  ──▶  companion  ──▶  puya-sol ──▶ puya
   form → source                                         (Node, loopback only)
   artifact, proof                                    ◀──  programs, TEAL, ARC-56, hashes
   plan → simulate → your wallet signs → algod
```

- **The companion** (`companion/`) is a small Node server with no dependencies. It listens on 127.0.0.1 only, answers only its own page (Host and Origin are checked), takes JSON only, and runs the compiler with a fixed argument list, in a scratch directory, without a shell. A request cannot name a path or an option outside an allowlist (`shared/flags.ts`). It never sees a key. Its endpoints and guards: [`docs/companion.md`](docs/companion.md).
- **The page** (`src/`) builds every transaction, simulates it against the network, shows what it will do and cost, and hands it to your wallet. Keys stay in the wallet.
- **`acb`** (`companion/cli.ts`) does the same from a terminal: `compile`, `prove`, `verify`, `plan`, `simulate`, `deploy`, `lsig sign`. Reference: [`docs/acb.md`](docs/acb.md).
- **`shared/`** is the code all three use: limits, flags, ARC-4 arguments, transaction plans, proofs.

## Importing a contract

**Import** (in the tools above the editor) brings a contract written elsewhere into the editor, with every file it imports by a relative path, in the mode its language calls for: Algorand TypeScript (`.algo.ts`) opens as a native application, Solidity as an application or a logic signature. The original is never changed; the editor holds a copy, and the files it imports are sent with it when it compiles.

- **Libraries.** Folders of contracts on this machine, named in [`libraries.json`](libraries.json). It names DeltaVerse's Algorand contracts (`~/DeltaVerse/contracts/smart_contracts`); a folder that does not exist on a machine is left out. Add your own there, with `ACB_LIBRARIES="Name=folder;Name=folder"`, or `npm start -- --library Name=folder`. The companion reads a contract when it is imported and nothing outside its library's folder.
- **From this computer.** A folder (so imports between its files resolve) or single files.

`acb compile`, `prove` and `verify` follow a file's relative imports in the same way. All fifteen DeltaVerse contracts compile with the pinned puya-ts.

## Deploying an application compiled from Solidity

It takes two submissions, because a group cannot call an application created in the same group.

1. **Create.** A bare application call with the two programs, the state schema and the extra pages.
2. **Fund and construct.** One atomic group: a payment to the application's account, then `__postInit(...)` with the constructor's arguments. Solidity storage lives in boxes, and the application's account pays their minimum balance; that is what the payment is for.

Between the two, the application exists and refuses every call but `__postInit` from its creator. If step 2 fails, nothing is lost: open the application in **Call** and send it again.

Each step is simulated before it is signed. The simulation supplies the box references and the fee.

Deploy shows this as a ladder of ten stages, from "settings valid" to "verified live". **Compile and prepare** runs the first six without a signature. A stage that fails says why and what to do; a compiler message jumps to its line. Change the source and it compiles again by itself. A deploy that stopped half way is picked up after a reload. `acb deploy` prints the same stages. Every stage, each mode's path and MainNet are in [`docs/deploy.md`](docs/deploy.md).

## Proofs

A proof is a JSON file that pins the sources, the compiler options, the compiler (commits and binary hash) and the SHA-256 of every program. **Prove it here** compiles the sources again on your machine and compares. **Live** reads a deployed application's programs from the network and compares them with the pins. A link of the form `#verify=testnet:<app id>:<proof id>` does both for anyone who opens it. The format is in [`docs/proofs.md`](docs/proofs.md).

A proof says the bytes come from the source. It does not say the source is right.

## Calling an application

**Call** opens an application by id, with the description from the current compile, a proof or an ARC-56 file. Read-only methods answer by simulation with no wallet; the rest are simulated, then signed. **State** reads global, local and box state from the chain, named and typed where the description says; Solidity storage boxes show their non-zero words.

## Networks and wallets

TestNet by default; LocalNet (with KMD) and MainNet are in the list. Wallets: Parsec, Pera, Defly, Lute. Nodes: AlgoNode, then Nodely, or one of your own. The network button shows the node in use and the round it is at; the network's genesis hash is checked on connect and before anything is sent. MainNet asks for agreement once a session and keeps a banner up while it is chosen.

Parsec is reached over Parsec Connect, a socket it opens on this machine while unlocked; `docs/parsec.md` says what it offers. The page asks Parsec which network it is on and stops when the two differ.

Browser wallets do not sign programs, so a delegated logic signature is signed outside the page — `acb lsig sign program.bin --out program.lsig` — and imported.

From a terminal, `acb deploy` signs with `ALGORAND_DEPLOYER_MNEMONIC` on `ALGORAND_NETWORK` (default `testnet`). MainNet also needs `ALGORAND_DEPLOY_MAINNET=true` and `--i-accept-unaudited-compiler`.

## The Solidity compiler

[puya-sol](https://github.com/ailgo/puya-sol) takes Solidity through solc 0.8.39's own front end (every name, type and check is solc's), lowers solc's typed tree to AWST in C++, and hands it to Puya, which optimises it and writes TEAL, bytecode and an ARC-56 specification. The companion runs it with a fixed command line in a scratch folder, reads its `artifact-manifest.json`, hashes every program again and refuses a compile that did not finish its backend. `npm run toolchain` builds the pinned commit; `npx acb doctor` says whether the compiler on this machine is that build.

[`docs/puya-sol.md`](docs/puya-sol.md) explains the pipeline, the options offered and those left out, storage in boxes, addresses, value and fees, divergences, the `libs/AVM.sol` library, logic signatures, limits, how to trust its output and how to move the pin, with links into puya-sol's own documentation at the pinned commit.

## What Solidity does differently here

- The constructor runs in a second call, `__postInit`. `msg.sender` there is the creator.
- No update, no delete, no opt-in, no per-account state. Use the Native mode for those.
- `address` is 32 bytes. An address cannot share a storage slot with other fields; the kinds here keep addresses `immutable` or in arrays of their own.
- Storage is in boxes. Every transaction must name the boxes it touches; the page finds them by simulation.
- A call has 700 opcodes of budget, pooled across its group. "Ensure budget" in the compiler options adds to it for a named function.
- Programs are limited to 16,384 bytes, approval and clear together.
- What the AVM cannot reproduce exactly (such as `msg.value` in microAlgos, a low-level call that cannot return `false`, `gasleft()`) is a compile error unless you accept it by name in the compiler options. The full list is in [`docs/puya-sol.md`](docs/puya-sol.md#divergences).
- `libs/AVM.sol` is the compiler's own. A copy of it in your sources is refused: only the compiler's copy is wired to the AVM.

See [`ROADMAP.md`](ROADMAP.md) for what comes next, [`CHANGELOG.md`](CHANGELOG.md) for what changed, and [`docs/`](docs/README.md) for every document.

## Tests

```sh
npm test
```

Offline tests always run. Tests that need a compiler are skipped, by name, where it is not installed. `ACB_NET_TESTS=1` adds the ones that ask TestNet, by simulation. `npm run proofs` writes the shipped proofs again; `npm run proofs:check` proves them.

## Layout

```
toolchain/puya-sol   submodule, pinned (toolchain/pins.json)
scripts/toolchain.mjs
shared/              limits, flags, artifact, plan, proof, state, ARC-4 arguments
companion/           server, sandbox, compile-sol, compile-ts, cli (acb)
src/                 the page: modes, kinds, generators, chain (algod, wallet, parsec, send), panels
docs/                puya-sol, deploy, acb, companion, proofs, review, parsec
public/docs          documents the page links to
public/proofs        proofs that ship with it
test/
```

## Licence

AGPL-3.0-only. See `LICENSE` and `NOTICE`: puya-sol (GPL-3.0-or-later, with an exception for what it compiles), Solidity (GPL-3.0) and Puya are separate programs, referenced and not copied. Contracts you generate are yours.

Algorand and the Algorand logo are trademarks of the Algorand Foundation, used here to name the network this builds for. This project is not affiliated with or endorsed by the Algorand Foundation.
