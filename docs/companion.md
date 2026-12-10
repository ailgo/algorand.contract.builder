# The companion

The compilers are native programs, so they run on your machine. The companion is a small Node server,
with no dependencies, that runs them for the page and serves the built page itself.

```sh
npm start                          # builds the page, then serves it and the compilers on http://127.0.0.1:4041
node companion/server.ts --port 4041 --origin http://127.0.0.1:4040
```

## Endpoints

| Method | Path | Body | Answer |
|---|---|---|---|
| GET | `/api/health` | | `{ ok, puyaSol, puyaTs, problems }`: what is installed, whether puya-sol is the pinned build, and what is missing in words |
| POST | `/api/compile-sol` | `{ sources, entry, flags }` | `{ ok, exit, ms, diagnostics, artifacts, toolchain, argv }` |
| POST | `/api/compile-ts` | `{ sources, entry, flags }` | the same, from puya-ts |
| GET | `/api/library` | | `{ libraries: [{ name, about, files: [{ path, language, contracts, bytes }], truncated }] }`: the contract files in each library |
| GET | `/api/library/source?name=&path=` | | `{ entry, sources, language, library, from }`: one contract and every file it imports by a relative path |
| GET | anything else | | the built page from `dist/` |

`sources` maps relative file names to their text; `entry` names the file to compile; `flags` holds
compiler options by name (`optimizationLevel`, `revertStrings`, `storageHash`, `ensureBudget`,
`allowDivergence` for puya-sol; `optimizationLevel` for puya-ts). Each artifact carries its programs
base64 with their size and SHA-256, the TEAL, and for an application its ARC-56 description, schema
and extra pages. The types are in `shared/types.ts`.

A compile error is an answer, not a failure: `ok` is false and `diagnostics` holds the compiler's
messages. Status 400 means the request itself was refused.

## What it refuses, and why

| Guard | Against |
|---|---|
| Listens on 127.0.0.1 only, by number | anything on another machine |
| `Host` must be `127.0.0.1:<port>` or `localhost:<port>` | a page elsewhere that resolves its own name to 127.0.0.1 (DNS rebinding) |
| `Origin`, when sent, must be its own or one given with `--origin` | another site's page in your browser |
| Compiles only `application/json`, at most 2 MB | a form on another site, which can post plain text without asking first |
| File names relative, no `..`, no `libs/`, at most 64 files and 1 MB of source | writing outside the scratch directory; a copy of the compiler's own library, which would compile to reverting bodies |
| Options by name from a fixed list; unknown names refused | naming a path, or any option the page does not offer |
| The compiler runs with a fixed argument list, without a shell, in a scratch directory, one at a time, for at most 180 seconds | injection, a runaway compile, a machine brought to its knees |

| A library is read only inside its folder: a path may not climb, and a link that leads out of the folder is neither listed nor followed, nor is an import through one | reading other files on this machine through a library |
| A library lists only `.algo.ts` and `.sol` files that declare a contract, skipping `node_modules`, build output and hidden folders, at most 400 | listing what is not a contract |

It never sees a key: signing happens in your wallet, or in `acb` from your environment.

## Settings

| | |
|---|---|
| `--port`, `ACB_PORT` | Port. Default 4041 |
| `--library <Name=folder>`, `ACB_LIBRARIES` | Offer a folder of contracts to import from (repeatable; `ACB_LIBRARIES` takes `Name=folder;Name=folder`). Added to those in `libraries.json`; a later one with the same name wins |
| `--origin <url>` | Allow another page to use it, such as the Vite dev server (`http://127.0.0.1:4040` and `http://localhost:4040` are allowed by default) |
| `ACB_PUYA_SOL`, `ACB_PUYA`, `ACB_PUYA_TS`, `ACB_TIMEOUT_MS`, `ACB_KEEP` | as in [`acb.md`](acb.md) |

## Without it

The page still opens from any static host. The ASA mode needs no compiler. The other modes say
the companion is not answering and how to start it.
