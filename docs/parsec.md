# Parsec

How this page talks to the Parsec wallet, read from the wallet's own source
(`src-tauri/src/parsec_connect/server.rs`, `src/views/connect-approve.ts`) on 2026-12-09.

## What Parsec Connect is

While Parsec is unlocked it listens on this machine only:

    ws://127.0.0.1:9876/parsec/v1/connect/ws      JSON-RPC 2.0

| Method | Params | Result | Asks its holder |
|---|---|---|---|
| `ping` | none | `{ pong: true }` | no |
| `parsec_accounts` | none | `{ accounts: [{ address, label, network }] }`: the one active account | no |
| `parsec_network` | none | `{ network, algodUrl }`: `mainnet`, `testnet` or `betanet` | no |
| `parsec_signTransactions` | `{ txns: base64[], origin, message }` | `{ signedTxns: base64[] }` | every time |

Errors: `4100` locked, or no active account; `4001` refused; `4002` no answer in 120 seconds;
`-32602` bad parameters (no `txns`, none, or more than 16); `-32601` unknown method.

## What follows from that

- **One account.** Parsec shares its active account. To use another, change it in Parsec and connect again.
- **Only its own transactions.** Parsec refuses a request that holds a transaction from any other
  sender. The page sends Parsec only the transactions it must sign; a group keeps its group id, so
  the rest (a logic signature's transaction, for one) are added back afterwards.
- **At most 16 at once.** An Algorand group holds 16, so one group always fits.
- **It does not switch networks.** The page asks which network Parsec is on and stops, saying
  which is which, when the two differ. Parsec has no LocalNet; it names a betanet this page does not use.
- **It does not sign programs.** There is no method for a logic signature, so a delegation is
  still signed with `acb lsig sign` and imported.
- **Its web requests are for listed origins.** `/health` and `/info` answer browsers only from
  origins on Parsec's list, and a page served on another port is not on it. The socket is not
  bound by that rule, so the page finds Parsec by opening the socket and sending `ping`.
- **The message is a claim.** `origin` and `message` are shown in Parsec as what the page says of
  itself. The page sets `message` to what it is about to do ("Create Counter"), and Parsec's
  holder should check it against the transactions Parsec shows.

## In this repository

- `src/chain/parsec.ts`: the client, the probe, and the provider registered with the wallet manager.
- `test/parsec.test.ts`: the protocol against a stand-in socket: accounts, a signed group, each refusal.

Not yet run against a real Parsec: every line above is from reading its source.
