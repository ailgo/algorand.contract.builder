# Proofs

A proof pins a source to the exact programs it compiles to. Nothing in a proof is trusted: it is
checked by compiling its sources again and comparing, and by reading the chain.

## The format

```json
{
  "format": "algorand.contract.builder/proof/1",
  "id": "counter", "title": "Counter", "about": "…",
  "mode": "application",
  "entry": "Counter.sol",
  "sources": { "Counter.sol": "// SPDX-License-Identifier: MIT …" },
  "flags": { "optimizationLevel": 2, "revertStrings": "default", "storageHash": "keccak", "contractAbi": "arc4", "events": "arc28", "ensureBudget": {}, "allowDivergence": [] },
  "toolchain": { "compiler": "puya-sol", "version": "<puya-sol commit>", "solc": "0.8.39", "puya": "5.10.1", "binarySha256": "…" },
  "programs": [
    { "contract": "Counter", "file": "approval.bin", "sha256": "…", "size": 428 },
    { "contract": "Counter", "file": "clear.bin", "sha256": "…", "size": 4 }
  ],
  "record": [{ "network": "testnet", "appId": "123456", "note": "…" }],
  "provenance": "…"
}
```

- `programs` lists every program the compile produced: `approval.bin` and `clear.bin` for an
  application, `bin` for a logic signature.
- `record` is where the proof's author says it is live. It is a claim: the page checks it against
  the chain and shows the result, never the claim alone. A proof downloaded from **Deploy** records
  where this browser created the application.
- `toolchain` says which compiler made it. Two compiles are comparable only with the same compiler.

## Checking one

1. **Prove it here** (or `acb prove --check`) compiles the sources with this machine's compiler and
   compares each program's SHA-256 with its pin. A different compiler is reported apart from a
   different program: a mismatch under another compiler may be the compiler's, not the source's.
2. **Live** reads an application's approval and clear programs from the network and compares their
   hashes with the pins. This needs no compiler.

With both, the application on the chain is the source on screen. A proof says the bytes come from
the source; it does not say the source is right.

## Verify links

```
https://<where the page is served>/#verify=<network>:<application id>:<proof id>
```

opens the shipped proof `<proof id>` (from `public/proofs/`), switches to the network, reads the
application from the chain and compares, then, where the compiler is installed, proves the source.
**Copy link** in the Live section writes one. It works pasted into a tab that already shows the page.

## The proofs that ship

`public/proofs/` holds one proof for each built-in kind, from its default settings, and an
`index.json` the Proofs view lists. `npm run proofs` writes them again with this machine's
compilers; `npm run proofs:check` proves each one and fails if any differs.

**Open a copy** puts a proof's source in the editor. Compile it and the page says, program by program,
whether it is still the pinned program or has become yours.
