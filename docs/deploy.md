# Deploying

Everything that reaches a network goes the same way: it is built in the page, simulated against the
network exactly as it will be signed, shown, signed by your wallet, sent, and recorded. Nothing is
sent that did not first pass a simulation.

## The ladder

**Deploy** shows the way from a form to a live program as a ladder of stages. Each stage has a state:
waiting, running, done, failed, or stale (the source changed since). A stage that fails says what
failed and what to do; the stages after it stay waiting.

**Compile and prepare** runs every stage that needs no signature. Then the page asks for your signature,
one step at a time.

| # | Stage | What it checks | When it fails |
|---|---|---|---|
| 1 | Settings valid | Every field of the form | The field and why; the editor keeps the last valid source |
| 2 | Compiled | The compiler on this machine, through the companion | The compiler's messages; click one to go to its line |
| 3 | Within the limits | Program size, extra pages, state schema | How far over, and what makes a program smaller |
| 4 | Network reachable | The node answers, for the right network (genesis hash) | Which node did not answer, or which network it is really on |
| 5 | Account connected and funded | A wallet is connected, on the page's network, and can spend what the deploy costs, itemised | What it holds, what it needs, where TestNet Algos come from |
| 6 | Create simulated | The network would accept the create | The network's reason, in words |
| 7 | Created | Signed and sent | The wallet's refusal, by name |
| 8 | Constructor simulated | The fund-and-construct group would be accepted; finds its boxes and fee | The reason; the application waits |
| 9 | Funded and constructed | Signed and sent | The reason; the application waits |
| 10 | Verified live | The chain holds exactly the programs compiled | Which program differs |

Stages 8 and 9 are for applications compiled from Solidity. A native application has stages 1 to 7
and 10. A logic signature has stages 1 to 4 and then its own: *program account funded* for a contract
account, *signed by the delegating account* for a delegation.

A change to the source marks stage 2 stale and compiles again by itself after a pause, while Deploy
is open and the companion is running. The programs from an older compile are never shown as current.

`acb deploy` prints the same ten stages in the same words.

## An application compiled from Solidity

Two submissions, because a transaction cannot call an application made earlier in its own group:

1. **Create.** A bare application call carrying the approval and clear programs, the state schema
   and the extra pages. No constructor runs. The creator's account keeps a minimum balance for the
   application for as long as it exists, which is for ever: it can never be deleted.
2. **Fund and construct.** One atomic group: a payment to the application's account, then
   `__postInit(...)` with the constructor's arguments. Solidity storage lives in boxes the
   application's account pays for; that is what the payment covers. Only the creator can send it,
   and only once.

Between the two the application exists and refuses everything else. If step 2 fails, nothing is
lost: the application waits. The page remembers it, in this browser, by network and program, so the
ladder reopens at stage 8 after a reload. If the simulation names a minimum balance, raise the
funding by what it names.

The fee and box references of step 2 are found by simulating it twice: once with a generous fee and
nothing named, to learn what it touches and how many inner transactions it makes, then exactly as it
will be signed. "Highest fee" is the most a call may pay; a call that needs more is refused before it
is signed.

## A native application

One create, with a bare call or the creation method the ARC-56 description lists. An updatable or
deletable application says who may update or delete it; read that before you deploy it. Fund its
account from **Call** if it makes inner transactions or keeps boxes.

## A logic signature

- **Contract account.** The program's hash is an address. Fund it, then spend from it with the form
  under the ladder: the page builds the transaction, attaches the program and its arguments,
  simulates and sends. No wallet signs, unless *Pay the fee from my wallet* is ticked: then the
  program's transaction pays no fee and a payment of nothing from your wallet to itself, in the same
  group, pays for both. A program that allows its account no fee, such as OptInOnly, needs this.
- **Delegated.** An account signs the program once; whoever holds the signed copy can send, from that
  account, whatever the program approves, until the program's last round or a rekey. Browser
  wallets, Parsec included, do not sign programs. Sign it with `acb lsig sign` and load the file.
  The file stays in the page.

Fields that take a round show the network's current round and what date a round falls on, and say
when a round has already passed.

## Wallets

Parsec, Pera, Defly and Lute on TestNet and MainNet; KMD on a LocalNet. The page asks Parsec which
network it is on and which account is active before every signature, and stops when they differ from
the page's. The other wallets refuse a transaction for another network by its genesis hash; the page
names that refusal. See [`parsec.md`](parsec.md).

## MainNet

Choosing MainNet asks you, once a session, to agree to three things: it spends real Algos; puya-sol
is pre-release and unaudited; an application compiled from Solidity can never be updated or deleted.
It names the account and its balance. A banner stays up while MainNet is chosen, and every send still
shows what it will do and waits for you.

On MainNet a send may take at most a ceiling from the signing account, payments and fees together:
5 Algos to start, raised or lowered under **Network → Ceiling per send**, kept in this browser. A
close-out or a rekey of the signing account is always refused there. The ceiling bounds what the
wallet's account sends; what a contract account spends under its own program is bounded by that
program.

From the command line, MainNet needs `ALGORAND_DEPLOY_MAINNET=true` and
`--i-accept-unaudited-compiler`, and a deploy may send at most `ACB_MAINNET_CEILING` Algos (default 5).

## Where a refusal happened

When the network refuses a call, it names a program counter. The page asks the node to assemble the
program's TEAL with a source map, checks that the bytes it gets back are the program that refused, and
adds the method or function and the TEAL line: *in increment, TEAL line 87: assert // overflow*. This is
shown in Deploy, under a failed stage, and in Call, under the refusal. For a native contract the
TypeScript line is shown too, from the source comments puya-ts writes into its TEAL. puya-sol writes no
map from TEAL to Solidity lines, so for Solidity the line shown is TEAL's.

## The record

**Txns** lists what this browser sent, with links to the explorer, and what it tried and why it
stopped. It is kept in this browser only.
