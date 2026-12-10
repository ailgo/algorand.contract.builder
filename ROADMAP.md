# Roadmap

Steps, in order. No dates. Each overview step lists what it takes; a step is done when its last line holds.

## Where it stands

- **Step 1, Connect:** Parsec is in. The adapter, the probe, the Connect dialog with wallet states, account, balance and network, and the named refusals are built and tested against a stand-in for Parsec's socket (`test/parsec.test.ts`) and in the page. **Not yet run against a real Parsec or a real Pera.** Parsec has no method for signing a program, so 2.4 resolves to "keep `acb lsig sign`" until it has one (`docs/parsec.md`). Open: 1.1 to 1.5 (Pera, by hand), 2.5 against a recorded real session, 3.3, and step 4.
- **Step 2, Networks:** done. LocalNet is looked for before it is chosen and its state shown in the Network dialog. Status, visible failover, genesis check on connect, wallet and page agreement (Parsec says its network; the others refuse by genesis hash), a node of your own, the MainNet agreement and banner, the round clock.
- **Step 3, One flow:** done. Logic signatures have their own last rung (program account funded; signed by the delegating account); spending keeps its own form below the ladder. The ladder, compile inside Deploy, diagnostics that jump to the line, stale marking, automatic recompile, resume after a reload, failures in Txns, and the same stages from `acb deploy`.
- **Step 4:** not started: it needs your signature.
- **Step 5, Call:** 1, 2, 3 and 4 done: open by id with a description from a compile, a proof or a file; reads by simulation; global, local and box state read from the chain, named and typed from the ARC-56 description, Solidity storage boxes shown as their non-zero words; events decoded. 5 is done as far as the compiler allows: a refusal shows the compiler's message for its program counter, then the method or function and the TEAL line, from a source map the node makes of the application's TEAL (used only when that TEAL assembles to the program on the chain). puya-sol writes no map to Solidity lines, so the Solidity line itself waits on the compiler. 6 needs live applications.
- **Step 6, Proofs live:** 1 and 2 done: the Proofs view reads an application's programs from the chain and compares them with the pins, for each place a proof says it is live and for any id typed in; `#verify=<network>:<app id>:<proof id>` opens a shipped proof, checks the chain and proves the source, also when pasted into an open tab. A proof downloaded from Deploy records where this browser created the application. 3 is partial: export and import work, sharing by link does not.
- **Step 7, MainNet readiness:** 3 done: a MainNet send may take at most 5 Algos from the signing account until raised by hand (Network, or `ACB_MAINNET_CEILING` for `acb deploy`), and a close-out or rekey of it is refused. 1 is done for the five logic signatures and written down in `docs/review.md`: it found that OptInOnly let anyone spend its account's Algos on repeated fees (now the account pays no fee and the opt-in is paid for from the same group) and that the default last round of CallOneApp and RecurringPayment had passed on both networks (now 80,000,000); both networks were shown to accept AVM version 13. Every shipped kind is read, Consensus included (it found that a motion never expires and cannot be withdrawn, and that seats are fixed for good: recorded as design, not changed), with what every Solidity application shares (router, constructor, `msg.value`, `msg.sender`); that found that Membership counted members who left by ClearState (now its clear program keeps the counts) and that Issuer's asset carries freeze and clawback roles wallets will flag (puya-sol sets them; the review points to the ASA mode). 2 and 4 not started (4 waits on an upstream release).
- **Consensus:** an expiry for motions and withdrawal of an aye are options now, off by default (the default program is unchanged); read in TEAL, compiled for every ratio, not yet run on a network. Still to do: measure the constructor's cost at 13 and 100 seats.
- **Import:** done. Contracts with their relative imports, from companion libraries (`libraries.json`, naming DeltaVerse) or the participant's own files; all fifteen DeltaVerse contracts compile. Importing from the page's file picker was checked offline, not in a browser.
- **Step 8:** 2 done (`npx acb` runs from a checkout). 4 begun: release `v0.0.2`, with what was run in its notes. 1 and 3 not started.

## Overview

1. Connect: Pera and Parsec, first-class
2. Networks: a TestNet and MainNet connection that says what it is doing
3. One flow: compile runs inside Deploy, with feedback at every stage
4. First live runs on TestNet, and what they prove
5. Call and Txns against live applications
6. Proofs that name where they are live
7. MainNet readiness
8. Hosted page and releases

## 1. Connect: Pera and Parsec, first-class

Today the Connect button lists Pera, Defly, Lute and KMD through `@txnlab/use-wallet`, and none has signed anything from this page.

1. Pera
   1. Connect from the page on TestNet; confirm the session survives a reload and a network switch.
   2. Sign a single transaction (the application create) and a group of two (fund, then `__postInit`).
   3. Handle the refusals by name: request rejected, session expired, wrong network in the wallet, account not in the wallet.
   4. Show which account will sign, its balance and its minimum balance, before every signature.
   5. Pera Web and Pera mobile (WalletConnect) both checked.
2. Parsec
   1. Read Parsec Connect's interface in the parsec-wallet repository and write down, in `docs/parsec.md`, exactly what it offers for Algorand: accounts, transaction and group signing, network selection, and whether it signs programs.
   2. Write `src/chain/parsec.ts`: an adapter with the same shape the page already uses (`connect`, `accounts`, `signTransactions`, `disconnect`), registered with the wallet manager as a custom provider.
   3. Detect Parsec when it is present and list it first in Connect; when it is absent, say how to get it instead of hiding the entry.
   4. If Parsec signs programs, offer delegated logic signatures in the page through it, with the same warning the command line prints; if it does not, keep the `acb lsig sign` path and say so.
   5. Tests: the adapter against a recorded Parsec session; a refusal; a wrong-network answer.
3. The Connect dialog
   1. One list: wallet, state (connected, available, not installed), account, network.
   2. Switch account without disconnecting.
   3. The chosen wallet and account are remembered per network, never a key.
4. Done when: a create and a two-transaction group have each been signed in Pera and in Parsec on TestNet from this page.

## 2. Networks: a connection that says what it is doing

1. Status in the network button: node in use, last round seen, how long ago, and a plain "not reachable" when it is not.
2. Failover that is visible: when the first node fails and the second answers, say which one answered.
3. Genesis check on connect, not only before a send; refuse a node that answers for another network.
4. Wallet and page agree: if the wallet is on another network than the page, stop and say which is which.
5. Custom node: an algod address and token for a participant's own node, kept in the browser, checked by genesis hash.
6. LocalNet: detect a running one; offer KMD accounts only there.
7. MainNet switch: the acknowledgement is asked once per session, names the account and its balance, and is shown as a standing banner while MainNet is selected.
8. Round clock: fields that take a round (last round of a delegation, a recurring payment) show the current round and what date a round is likely to be.
9. Done when: pulling the network cable, switching the wallet's network, and pointing at a wrong node each give one clear sentence.

## 3. One flow: compile inside Deploy, with feedback

Today Build compiles and Deploy shows the result; a stale compile silently hides the Deploy form.

1. Deploy owns the pipeline. One button, "Compile and prepare", and a ladder of stages, each with a state (waiting, running, done, failed) and its own message:
   1. Settings valid
   2. Compiled (compiler, time, sizes, hashes)
   3. Within limits (bytes, pages, schema)
   4. Network reachable and genesis checked
   5. Account connected and funded for what follows (the figure, itemised)
   6. Create simulated (fee, minimum balance)
   7. Create signed, sent, confirmed (application id, link)
   8. Constructor simulated (boxes found, fee, funding needed)
   9. Constructor signed, sent, confirmed
   10. Verified live (bytes on the chain match the compile)
2. A stage that fails says what failed, in the participant's terms, and what to do; the stages after it stay waiting.
3. Compiler diagnostics appear in the ladder with file and line, and a click moves the editor there.
4. Editing the source or the settings marks stage 2 and everything after it stale, in view, instead of hiding the form.
5. Recompile on change is automatic after a pause when the companion is present; the last good artifact stays on screen, marked as old.
6. Resume: an application created but not constructed is remembered, and the ladder reopens at stage 8 after a reload.
7. The same ladder for logic signatures (compiled, address, funded, spend simulated, sent) and native applications.
8. Every stage writes to the Txns record, including failures, so a failed deploy can be read afterwards.
9. `acb deploy` prints the same stages in the same words.
10. Done when: a participant who has never opened Build can go from a kind to a verified live application without leaving Deploy, and every failure names its stage.

## 4. First live runs on TestNet

Nothing has been signed or sent yet. These runs are the participant's; the page and `acb` record them.

1. Counter: create, fund and construct, `increment`, read `count`, `acb verify`.
2. Each application kind in turn: Storage, ASA issuer (inner asset create, the fee it needs), Vault (payment in, withdrawal out), Consensus 2:3 (move, aye, execute each action).
3. Consensus at 13 and at 100 seats: measure the constructor's opcode cost; set "ensure budget" defaults from the result, or withdraw the ratio.
4. Each logic signature as a contract account: fund, spend, and one refused spend.
5. A delegated logic signature: sign, import, use, and the end at its last round.
6. Native kinds: opt in, close out, update, delete.
7. ASA mode: create, opt in, transfer, freeze, clawback, reconfigure, destroy.
8. Fix what the runs find; add each as a recorded case to the tests.
9. Done when: every kind has a TestNet record in its proof.

## 5. Call and Txns against live applications

1. Open an application by id with its ARC-56 from the current compile, a proof, or a file.
2. Read-only methods by simulation, with no wallet.
3. Box, global and local state viewers.
4. ARC-28 events decoded in the transaction record.
5. Errors from a call mapped back to the Solidity line through the compiler's source information.
6. Done when: every method of every shipped kind has been called from the page.

## 6. Proofs that name where they are live

1. A proof's `record` lists network and application id; the page checks each against the chain and shows the result, never the claim.
2. "Verify live" from a link: `#verify=<network>:<app id>:<proof>`.
3. Proofs for participant contracts: export, import, share.
4. Done when: a stranger can confirm, from a link, that an application is the source they are reading.

## 7. MainNet readiness

1. Read the TEAL of every shipped kind, and write down what was read.
2. A second reader for the logic-signature kinds.
3. Limits on first MainNet use: a small funding ceiling unless raised by hand.
4. Track puya-sol: move the pin on each upstream release, prove every kind again, and record what changed in the bytes.
5. Done when: steps 1 and 2 are written down and step 4 has been done once.

## 8. Hosted page and releases

1. A hosted copy of the page that works with a companion on the participant's machine, or without one for the ASA mode.
2. `acb` installable with `npx`.
3. Toolchain builds for macOS, and a container for machines without a compiler.
4. A release for each roadmap step, tagged, with what was run written in its notes.
