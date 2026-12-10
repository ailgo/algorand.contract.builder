# acb

The command line. It compiles, proves, verifies and deploys with the same code as the page
(`shared/`, `companion/`), so a compile from either gives the same bytes.

```sh
npx acb <command> …          # or: npm run acb -- <command> …   or: node companion/cli.ts <command> …
```

Node 24 runs it as it is; nothing is built first.

## Commands

| Command | Does | Touches a network |
|---|---|---|
| `build-toolchain [--jobs N]` | Builds the pinned puya-sol and installs Puya: `scripts/toolchain.mjs` | downloads the pinned sources |
| `doctor` | Says which compilers this machine has, their versions, and whether puya-sol is the pinned build | no |
| `compile <file> [--out dir]` | Compiles a `.sol` or `.algo.ts` file, with every file it imports by a relative path, and prints each program's size and SHA-256; `--out` writes `.bin`, `.teal` and `.arc56.json` | no |
| `prove <file> --out p.json [--id --title --about]` | Compiles and writes a proof ([`proofs.md`](proofs.md)) | no |
| `prove --check <proof.json>` | Compiles a proof's sources again and compares each program with its pin | no |
| `verify <file\|proof.json> --app <id>` | Compiles, reads the application's programs from the network, and compares them byte for byte | reads |
| `plan <file> --sender <addr> [--args …] [--fund …]` | Prints the deploy transactions as JSON, unsigned | reads parameters |
| `simulate <file> --sender <addr>` | Runs the create against the network. Nothing is signed or sent | simulates |
| `deploy <file> [--args …] [--fund …] [--max-fee …] [--dry-run]` | The ten stages of [`deploy.md`](deploy.md): create, fund and construct, verify | **sends**, signed with your key |
| `lsig sign <program.bin> --out f.lsig` | Signs a logic signature for delegation and writes it, base64, for the page to load | no |

`deploy` was written for, and checked with, applications compiled from Solidity; use the page for a native application.
`--dry-run` stops after stage 6, before anything is signed.

## Options

| Option | For | Values |
|---|---|---|
| `--optimization-level` | both compilers | `0`, `1`, `2` (default 2 for puya-sol, 1 for puya-ts) |
| `--revert-strings` | puya-sol | `default`, `strip` |
| `--storage-hash` | puya-sol | `keccak`, `sha256` |
| `--ensure-budget fn:N` | puya-sol, repeatable | adds opcode budget at the start of `fn` |
| `--allow-divergence name` | puya-sol, repeatable | accepts, by name, a construct that behaves differently on the AVM (the names are in `shared/flags.ts`) |
| `--logicsig` | puya-sol | build as a logic signature; also inferred from `is LogicSig` |
| `--args '[…]'` | `plan`, `deploy` | the constructor's arguments as a JSON list |
| `--fund <Algos>` | `plan`, `deploy` | what step 2 pays the application's account (default: one storage page) |
| `--max-fee <Algos>` | `deploy` | the most step 2 may pay in fees (default 0.02) |
| `--network` | network commands | `localnet`, `testnet`, `mainnet` |
| `--i-accept-unaudited-compiler` | `deploy`, `lsig sign` on MainNet | required there |

## Environment

| Variable | Means |
|---|---|
| `ALGORAND_NETWORK` | The network when `--network` is not given. Default `testnet` |
| `ALGORAND_DEPLOYER_MNEMONIC` | The 25 words of the account that signs `deploy` and `lsig sign`. Read only by those two commands; never written anywhere |
| `ALGORAND_DEPLOY_MAINNET` | Must be `true` for anything to be signed for MainNet |
| `ACB_MAINNET_CEILING` | The most a MainNet `deploy` may send from the signing account, funding and fees together, in Algos. Default 5 |
| `ACB_PUYA_SOL`, `ACB_PUYA`, `ACB_PUYA_TS` | Use a compiler other than the pinned build. `doctor` then reports it as not pinned, and proofs made with it say so |
| `ACB_TIMEOUT_MS` | How long one compile may take. Default 180000 |
| `ACB_KEEP` | Keep the scratch directory of each compile under `.acb/work`, to read what the compiler wrote |

## Exit status

| Status | Means |
|---|---|
| 0 | Done; for `prove --check` and `verify`, the programs match |
| 1 | It did not: a compile error, a mismatch, a refusal from the network, a stage that stopped |
| 2 | The command was not understood, or no command was given; the usage is printed |
| 3 | The compile could not run or finish: no compiler on this machine (`npm run toolchain`), out of time, or an unfinished artifact manifest |

A compile that puya-sol itself stops with returns puya-sol's own status.

## Examples

```sh
npx acb compile contracts/Counter.sol --out build/
npx acb prove contracts/Counter.sol --out counter.proof.json --title Counter
npx acb prove --check counter.proof.json
npx acb simulate contracts/Counter.sol --sender <your address>
ALGORAND_DEPLOYER_MNEMONIC="…" npx acb deploy contracts/Counter.sol --args '["5"]' --dry-run
npx acb verify counter.proof.json --app 123456 --network testnet
```
