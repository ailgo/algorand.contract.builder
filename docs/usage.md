# Using it

A working guide, from starting the builder to an application on TestNet, in the page and from a
terminal. Each step says what happens underneath. The outputs shown were produced on this machine
with the pinned compilers (puya-sol `5eed4d44`, solc 0.8.39, Puya 5.10.1, puya-ts 1.3.1).

## 1. Start it

```sh
npm ci
npm run toolchain      # once: builds the pinned puya-sol, installs Puya (about an hour)
npm start              # builds the page and serves it
```

Open **http://localhost:4041/** (or http://127.0.0.1:4041/). The companion prints what it found:

```
algorand.contract.builder companion on http://127.0.0.1:4041
puya-sol 5eed4d44 · solc 0.8.39 · Puya 5.10.1
puya-ts 1.3.1
library DeltaVerse: 15 contract files in /home/…/DeltaVerse/contracts/smart_contracts
```

Underneath: one Node process with no dependencies. It listens on the loopback address only, serves
the built page from `dist/`, and answers `/api/*` for that page alone (Host and Origin are checked).
`http://localhost:4041/api/health` says which compilers it has and whether each is the pinned build.
Another port: `npm start -- --port 4050`. Details: [`companion.md`](companion.md).

## 2. The page

```
┌ top bar: companion status · network (TestNet) · wallet ──────────────────────────┐
│ modes   Application · Logic signature (account, delegated) · ASA · Native         │
│ kinds   Counter · Storage · ASA issuer · Vault · Consensus …                       │
├ form / editor ─────────────────────────┬ rail: Build · Deploy · Call · Proofs ·   │
│ fields → generated source              │       Txns · FAQ                          │
│ tools: Undo Reset Share History Import │ the panel for the chosen step             │
│        Copy Download Advanced          │                                           │
├ log ───────────────────────────────────┴───────────────────────────────────────────┤
```

- **Mode** is what Algorand calls the contract: an application, a logic signature, an asset, or a
  native application. It decides the compiler (puya-sol, puya-ts or none) and the deploy path.
- **Kind** is a starting contract with a form. Changing a field writes the source again; the
  source in the editor is always what will be compiled.
- **Advanced** opens the source for editing by hand. The form stops writing it until you leave.
- Work is kept in this browser (localStorage): the current work, History (a version per compile),
  sent transactions. Nothing is kept on a server.

## 3. Build

Press **Compile** in the Build panel. The page sends the source and the chosen options to the
companion (`POST /api/compile-sol` or `/api/compile-ts`), which runs:

```
puya-sol --source src/Counter.sol --import-path src --output-dir out --puya-path <pinned puya> [options]
```

in a fresh scratch folder, reads the compiler's `artifact-manifest.json`, hashes every program again
and returns them. The panel shows, per contract:

- the size of approval and clear against the 16,384-byte limit, and the extra pages it needs;
- the SHA-256 of each program, the bytes a proof pins and a verify compares;
- the TEAL, the ARC-56 specification, and its methods;
- diagnostics from solc and Puya, by file and line: click one to go to it.

Compiler options (Build panel, *Compiler options*):

| Option | Use it when |
|---|---|
| Optimisation level 0, 1, 2 | 2 by default. 0 compiles faster and keeps the TEAL close to the source when reading it |
| Revert strings: strip | The program is near 16 KiB: reasons go, the checks stay |
| Storage hash: sha256 | Many mapping reads: about 95 opcodes cheaper per key, but slot numbers no longer match solc's |
| ABI: evm, events: evm | A client that speaks the Ethereum ABI. Most Algorand tools expect ARC-4 and ARC-28 |
| Ensure budget `fn:N` | A function needs more than the 700 opcodes a call brings: it buys `N` with inner calls |
| Allow divergence | The compiler refused a construct the AVM cannot reproduce exactly, and you accept the difference by name |

What each means on the AVM: [`puya-sol.md`](puya-sol.md).

## 4. Deploy

Connect a wallet (top bar): Pera, Defly, Lute, Parsec, or KMD on LocalNet. The network is TestNet
until you choose otherwise; MainNet asks you to accept, in words, that the compiler is unaudited, and
caps each send at 5 Algos unless you raise it.

The Deploy panel is a ladder, as the page labels it. Each rung is checked before the next is offered;
a Solidity application climbs all ten:

| Rung | What is checked |
|---|---|
| Settings valid | The form's values and the constructor arguments |
| Compiled | The bytes on screen are the current source's: compile again after an edit |
| Within the limits | 16,384 bytes, approval and clear together, with extra pages |
| Network reachable | The node answers, and its genesis hash is the network chosen |
| Account connected and funded | A wallet account on that network, with enough for the fee and the minimum balance the create adds |
| Create simulated | The create runs against the network with an empty signature: fee, minimum balance or refusal come back before you sign |
| Created | Your wallet signs; the page waits for the round and reads the application id |
| Constructor simulated | The group of a payment to the application's account (its minimum balance and the boxes its storage will use) and `__postInit(...)`, the constructor; boxes and inner-transaction fees are filled in from it |
| Funded and constructed | Your wallet signs that group |
| Verified live | The programs on the chain are compared with the compile, byte for byte |

A native application skips the two constructor rungs. Logic signatures climb a different ladder (address shown → funded → a spend signed by the program);
an asset is one transaction. If a rung fails, the page says where: the method, and for
Algorand TypeScript the source line. Every path, and recovering a deploy that stopped:
[`deploy.md`](deploy.md).

## 5. Call

The Call panel reads the ARC-56 specification:

- **State**: global state, decoded by the names in the specification, and storage boxes with their
  non-zero words;
- **Methods**: a form per method. Read-only methods run by simulation with no wallet and no fee;
  the rest are signed by your wallet. Return values and ARC-28 events are decoded.

## 6. Prove and verify

A **proof** pins the sources, the options, the compiler's identity and each program's SHA-256. Anyone
with the same compiler can compile it again and compare. In the page: Proofs. From a terminal:

```sh
npx acb prove Counter.sol --out counter.proof.json
npx acb prove --check counter.proof.json
# proven   Counter approval.bin  963ec6a1…
# proven   Counter clear.bin     ebf590a0…
npx acb verify counter.proof.json --app <application id> --network testnet
```

`verify` fetches the application's programs from the network and compares them, byte for byte, with
the compile. A **verify link**, `http://localhost:4041/#verify=testnet:<app id>:<proof id>`, does the
same in the page for a proof that ships with it. Format and checks: [`proofs.md`](proofs.md).

## 7. Import a contract

**Import** (tools above the editor) brings in a contract written elsewhere, with every file it imports
by a relative path:

- from a **library**: a folder the companion reads in place, never changes, and never leaves. It is
  named in `libraries.json` (DeltaVerse is named there), `ACB_LIBRARIES="Name=folder;Name=folder"`
  or `npm start -- --library Name=folder`;
- from **this computer**: choose a folder, so imports between its files resolve, or single files.

It opens in Advanced, in the mode its language calls for (`.algo.ts` → Native, `.sol` → Application,
or Logic signature when it `is LogicSig`). The files it imports are listed in Build and sent with it
on every compile. Underneath: `shared/imports.ts` follows `import … from './x'` (TypeScript: `x.ts`,
`x.algo.ts`, `x/index.ts`) and `import "./X.sol"`, refuses a path that climbs out of the folder, and
leaves packages and `libs/AVM.sol` to the compiler.

## 8. From a terminal: `acb`

Everything above, without the page. Real output for the Counter of step 3:

```sh
$ npx acb compile Counter.sol --out out
Counter  application  approval 315 + clear 4 = 319/16384 bytes  extra pages 0
  approval sha256 963ec6a148ba441da2abeabb2405528968208b3be273155d6cb285935209e1af
  clear    sha256 ebf590a0e4e35bf753f533eb6e5a8d40f36b895fea7c7d489a3a0045c011de33
$ ls out
Counter.approval.bin  Counter.approval.teal  Counter.arc56.json  Counter.clear.bin  Counter.clear.teal

$ npx acb simulate Counter.sol --sender <your address>
TestNet accepted the create of Counter in simulation. Nothing was signed or sent.
Fee 1000 microAlgos; the creator keeps 0.1 Algos locked.

$ npx acb plan Counter.sol --sender <your address>        # the unsigned transactions, as JSON
$ ALGORAND_DEPLOYER_MNEMONIC="…" npx acb deploy Counter.sol --fund 0.5 --dry-run
```

`deploy` without `--dry-run` signs with the key in `ALGORAND_DEPLOYER_MNEMONIC` and sends. Prefer the
page and your wallet; keep a deploy key for TestNet. Every command, option, environment variable and
exit status: [`acb.md`](acb.md).

## 9. When something goes wrong

| You see | It means | Do |
|---|---|---|
| The top bar says the companion is not reachable | The page was opened without `npm start`, or on another port | Start it; open the address it prints |
| *puya-sol not found* in Build | The toolchain is not built | `npm run toolchain`; `npx acb doctor` says what is missing |
| A compile error naming a divergence | The construct runs differently on the AVM | Read the entry in [`puya-sol.md`](puya-sol.md#divergences); accept it by name only if the difference is harmless here |
| *program too large* | Over 16,384 bytes with extra pages | Strip revert strings, move code to a second contract, or use the Native mode |
| `dynamic cost budget exceeded` | The call needs more than its opcode budget | Ensure budget for that function, or add calls to the group |
| `invalid Box reference` | A box the call touches was not named | The page names boxes by simulation; from code, simulate with unnamed resources allowed |
| A refusal at *Constructor simulated* or *Funded and constructed* | `__postInit` reverted, or the payment did not cover the boxes | The application waits for the creator's next attempt: raise the funding and try that rung again |
| `missing required field: snd` from `acb` | The sender was the zero address, which encodes as nothing | Use a real address |
