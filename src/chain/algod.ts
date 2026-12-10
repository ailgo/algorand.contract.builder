// Reading the chain and simulating. No wallet is needed for anything here.
import algosdk from 'algosdk';
import { NETWORKS, type NetworkId } from '../../shared/networks.ts';
import { noResources, type Resources } from '../../shared/plan.ts';
import type { LiveApp } from '../../shared/proof.ts';
import { toBase64 } from '../../shared/hash.ts';

const clients = new Map<string, algosdk.Algodv2>();
const which: Partial<Record<NetworkId, number>> = {};
export function algod(net: NetworkId): algosdk.Algodv2 {
  const e = NETWORKS[net].algod[which[net] ?? 0];
  let c = clients.get(e.url);
  if (!c) { c = new algosdk.Algodv2(e.token, e.url, ''); clients.set(e.url, c); }
  return c;
}
/** Tries the next public endpoint of the network, if it has one. */
function failover(net: NetworkId): boolean {
  const n = NETWORKS[net].algod.length;
  if (n < 2) return false;
  which[net] = ((which[net] ?? 0) + 1) % n;
  return true;
}
async function withFailover<T>(net: NetworkId, f: (c: algosdk.Algodv2) => Promise<T>): Promise<T> {
  try { return await f(algod(net)); } catch (e) {
    const status = (e as { status?: number; response?: { status?: number } }).status ?? (e as { response?: { status?: number } }).response?.status;
    // A refusal from the node is an answer. Only a node that cannot be reached is worth a second try.
    if (status !== undefined && status < 500) throw e;
    if (!failover(net)) throw e;
    return f(algod(net));
  }
}

export async function params(net: NetworkId): Promise<algosdk.SuggestedParams> {
  const sp = await withFailover(net, (c) => c.getTransactionParams().do());
  const want = NETWORKS[net].genesisHash;
  if (want && toBase64(sp.genesisHash!) !== want) throw new Error(`The node answering for ${NETWORKS[net].label} is on another network.`);
  return sp;
}

export type Balance = { amount: bigint; min: bigint; spendable: bigint };
export async function balance(net: NetworkId, address: string): Promise<Balance> {
  const a = await withFailover(net, (c) => c.accountInformation(address).do());
  return { amount: a.amount, min: a.minBalance, spendable: a.amount > a.minBalance ? a.amount - a.minBalance : 0n };
}

export async function liveApp(net: NetworkId, appId: bigint): Promise<LiveApp & { creator: string }> {
  const a = await withFailover(net, (c) => c.getApplicationByID(appId).do());
  const p = a.params;
  if (!p) throw new Error(`Application ${appId} has been deleted.`);
  return {
    approval: p.approvalProgram, clear: p.clearStateProgram, extraPages: p.extraProgramPages ?? 0, creator: p.creator.toString(),
    schema: { globalInts: Number(p.globalStateSchema?.numUint ?? 0), globalBytes: Number(p.globalStateSchema?.numByteSlice ?? 0), localInts: Number(p.localStateSchema?.numUint ?? 0), localBytes: Number(p.localStateSchema?.numByteSlice ?? 0) },
  };
}

export type SimTxn = { logs: Uint8Array[]; appId?: bigint; assetId?: bigint; inner: number };
export type Sim = {
  ok: boolean; failure: string; failedAt: number[];
  resources: Resources; txns: SimTxn[];
  /** Opcodes the application calls used, of the budget the group pools. */
  budgetUsed: number; budgetAdded: number;
};
const countInner = (r: algosdk.modelsv2.PendingTransactionResponse): number => (r.innerTxns ?? []).reduce((n, i) => n + 1 + countInner(i), 0);

function gather(into: Resources, u: algosdk.modelsv2.SimulateUnnamedResourcesAccessed | undefined, selfApp: bigint): void {
  if (!u) return;
  for (const b of u.boxes ?? []) if (!into.boxes.some((x) => x.app === (b.app || selfApp) && toBase64(x.name) === toBase64(b.name))) into.boxes.push({ app: b.app || selfApp, name: b.name });
  for (const a of u.accounts ?? []) if (!into.accounts.includes(a.toString())) into.accounts.push(a.toString());
  for (const a of u.apps ?? []) if (a !== selfApp && !into.apps.includes(a)) into.apps.push(a);
  for (const a of u.assets ?? []) if (!into.assets.includes(a)) into.assets.push(a);
}

/**
 * Runs a group against the node without sending it. Signatures are not checked, so nothing needs
 * signing; a logic signature is attached and run. With `discover`, the node also reports what the
 * group touched without naming it, so the real transactions can name it.
 */
export async function simulate(net: NetworkId, txns: algosdk.Transaction[], o: { discover?: boolean; lsigs?: (algosdk.LogicSigAccount | null)[]; selfApp?: bigint } = {}): Promise<Sim> {
  const stxns = txns.map((t, i) => {
    const l = o.lsigs?.[i];
    if (l) return algosdk.decodeSignedTransaction(algosdk.signLogicSigTransactionObject(t, l).blob);
    return new algosdk.SignedTransaction({ txn: t });
  });
  const req = new algosdk.modelsv2.SimulateRequest({
    txnGroups: [new algosdk.modelsv2.SimulateRequestTransactionGroup({ txns: stxns })],
    allowEmptySignatures: true, allowUnnamedResources: !!o.discover, fixSigners: true,
  });
  const res = await withFailover(net, (c) => c.simulateTransactions(req).do());
  const g = res.txnGroups[0];
  const resources = noResources();
  gather(resources, g.unnamedResourcesAccessed, o.selfApp ?? 0n);
  for (const t of g.txnResults) gather(resources, t.unnamedResourcesAccessed, o.selfApp ?? 0n);
  return {
    ok: !g.failureMessage, failure: g.failureMessage ?? '', failedAt: (g.failedAt ?? []).map(Number),
    resources,
    txns: g.txnResults.map((t) => ({ logs: t.txnResult.logs ?? [], appId: t.txnResult.applicationIndex, assetId: t.txnResult.assetIndex, inner: countInner(t.txnResult) })),
    budgetUsed: Number(g.appBudgetConsumed ?? 0), budgetAdded: Number(g.appBudgetAdded ?? 0),
  };
}

/** A node's refusal, in words a person can act on. */
export function explain(failure: string): string {
  const f = failure;
  let m = /balance (\d+) below min (\d+)/.exec(f);
  if (m) return `An account would fall below its minimum balance: it would hold ${Number(m[1]) / 1e6} Algos and must keep ${Number(m[2]) / 1e6}. Fund it with at least ${(Number(m[2]) - Number(m[1])) / 1e6} more.`;
  m = /overspend \(account ([A-Z2-7]{58})[\s\S]*?MicroAlgos:([\d.]+)A?[\s\S]*?tried to spend \{(\d+)\}/.exec(f) ?? /overspend \(account ([A-Z2-7]{58})()()/.exec(f);
  if (m) return m[3] ? `Account ${m[1].slice(0, 6)}… holds ${m[2]} Algos and this needs ${Number(m[3]) / 1e6}. Fund it first.` : `Account ${m[1].slice(0, 6)}… does not hold enough Algos for this. Fund it first.`;
  if (/dynamic cost budget exceeded|budget exceeded/.test(f)) return 'The call ran out of opcode budget. Compile with "ensure budget" set for this function (Build → Compiler options), which makes the contract buy more as it runs.';
  if (/fee too small|fees? .*less than/.test(f)) return 'The fee is too small for the inner transactions this call makes. Raise the highest fee.';
  if (/unavailable (Account|App|Asset|Box)|invalid (Box|Account|App|Asset) reference/.test(f)) return `The call touches something it does not name: ${f.slice(0, 200)}`;
  if (/logic eval error/.test(f)) {
    const msg = /logic eval error: (.*?)(?:\. Details|$)/s.exec(f)?.[1] ?? f;
    return `The program refused: ${msg.slice(0, 300)}`;
  }
  if (/rejected by logic/.test(f)) return 'The program rejected the transaction.';
  return f.slice(0, 400);
}

/** Waits until the transaction is in a block, and says what it made. */
export async function confirmed(net: NetworkId, txId: string): Promise<{ round: bigint; appId?: bigint; assetId?: bigint; logs: Uint8Array[] }> {
  const r = await algosdk.waitForConfirmation(algod(net), txId, 12);
  return { round: r.confirmedRound ?? 0n, appId: r.applicationIndex, assetId: r.assetIndex, logs: r.logs ?? [] };
}
