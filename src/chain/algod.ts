// Reading the chain and simulating. No wallet is needed for anything here.
import algosdk from 'algosdk';
import { NETWORKS, type NetworkId } from '../../shared/networks.ts';
import { noResources, type Resources } from '../../shared/plan.ts';
import type { LiveApp } from '../../shared/proof.ts';
import { toBase64 } from '../../shared/hash.ts';
import type { RawValue } from '../../shared/state.ts';
import { pcOf, whereFrom, type Where } from '../../shared/where.ts';

const clients = new Map<string, algosdk.Algodv2>();
const which: Partial<Record<NetworkId, number>> = {};

// A node of the participant's own, per network, kept in this browser. It is used in place of the
// public ones and is held to the same genesis check.
export type Node = { url: string; token: string };
const NODES = 'algorand.contract.builder:nodes:v1';
let custom: Partial<Record<NetworkId, Node>> = (() => { try { return JSON.parse(localStorage.getItem(NODES) ?? '{}') as Partial<Record<NetworkId, Node>>; } catch { return {}; } })();
export const customNode = (net: NetworkId): Node | null => custom[net] ?? null;
export function setCustomNode(net: NetworkId, node: Node | null): void {
  if (node) {
    let u: URL;
    try { u = new URL(node.url); } catch { throw new Error('A node address looks like https://host or http://localhost:4001.'); }
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname))) throw new Error('A node is reached over https, or over http on this machine.');
    custom = { ...custom, [net]: { url: node.url.replace(/\/+$/, ''), token: node.token } };
  } else { custom = { ...custom }; delete custom[net]; }
  which[net] = 0;
  try { localStorage.setItem(NODES, JSON.stringify(custom)); } catch { /* not kept */ }
  statuses.delete(net);
}
/** The nodes for a network, in the order they are tried. */
export const nodesOf = (net: NetworkId): Node[] => (custom[net] ? [custom[net]!] : NETWORKS[net].algod);
export const nodeOf = (net: NetworkId): Node => nodesOf(net)[(which[net] ?? 0) % nodesOf(net).length];
export function algod(net: NetworkId): algosdk.Algodv2 {
  const e = nodeOf(net);
  const key = `${e.url}\n${e.token}`;
  let c = clients.get(key);
  if (!c) { c = new algosdk.Algodv2(e.token, e.url, ''); clients.set(key, c); }
  return c;
}

/** What is known of the connection to a network: who answered last, and what they said. */
export type NetStatus = { net: NetworkId; node: string; round: bigint | null; at: number; ok: boolean; error: string; movedFrom: string };
const statuses = new Map<NetworkId, NetStatus>();
const watchers = new Set<(s: NetStatus) => void>();
export const onStatus = (f: (s: NetStatus) => void): void => { watchers.add(f); };
export const statusOf = (net: NetworkId): NetStatus | null => statuses.get(net) ?? null;
function note(net: NetworkId, patch: Partial<NetStatus>): NetStatus {
  const prev = statuses.get(net);
  const s: NetStatus = { net, node: nodeOf(net).url, round: prev?.round ?? null, at: Date.now(), ok: true, error: '', movedFrom: prev?.movedFrom ?? '', ...patch };
  statuses.set(net, s);
  for (const w of watchers) w(s);
  return s;
}
const host = (url: string): string => { try { return new URL(url).host; } catch { return url; } };
const unreachable = (e: unknown): boolean => {
  const status = (e as { status?: number; response?: { status?: number } }).status ?? (e as { response?: { status?: number } }).response?.status;
  // A refusal from the node is an answer. Only a node that cannot be reached is worth a second try.
  return status === undefined || status >= 500;
};
async function withFailover<T>(net: NetworkId, f: (c: algosdk.Algodv2) => Promise<T>): Promise<T> {
  const nodes = nodesOf(net);
  const first = nodeOf(net).url;
  try { return await f(algod(net)); } catch (e) {
    if (!unreachable(e)) throw e;
    if (nodes.length < 2) { note(net, { ok: false, error: `${host(first)} cannot be reached.` }); throw new Error(`${NETWORKS[net].label} cannot be reached: ${host(first)} did not answer. Check the connection.`); }
    which[net] = ((which[net] ?? 0) + 1) % nodes.length;
    try {
      const r = await f(algod(net));
      note(net, { movedFrom: host(first) });
      return r;
    } catch (e2) {
      if (!unreachable(e2)) throw e2;
      note(net, { ok: false, error: `Neither ${host(first)} nor ${host(nodeOf(net).url)} can be reached.` });
      throw new Error(`${NETWORKS[net].label} cannot be reached: neither ${host(first)} nor ${host(nodeOf(net).url)} answered. Check the connection.`);
    }
  }
}

export async function params(net: NetworkId): Promise<algosdk.SuggestedParams> {
  const sp = await withFailover(net, (c) => c.getTransactionParams().do());
  const want = NETWORKS[net].genesisHash;
  if (want && toBase64(sp.genesisHash!) !== want) {
    const error = `${host(nodeOf(net).url)} answers for another network (${sp.genesisID ?? 'unnamed'}), not ${NETWORKS[net].label}.`;
    note(net, { ok: false, error });
    throw new Error(`${error} Nothing is sent through it.`);
  }
  note(net, { round: BigInt(sp.firstValid), ok: true, error: '' });
  return sp;
}
/** Asks the network where it is. Never throws: the answer, good or bad, is the status. */
export async function refresh(net: NetworkId): Promise<NetStatus> {
  try { await params(net); } catch (e) { if (statusOf(net)?.ok !== false) note(net, { ok: false, error: (e as Error).message }); }
  return statusOf(net)!;
}
/** Seconds a round takes, near enough to tell a participant what day a round falls on. */
export const ROUND_SECONDS = 2.8;
export function roundDate(net: NetworkId, round: bigint): Date | null {
  const s = statusOf(net);
  if (!s?.round) return null;
  return new Date(s.at + Number(round - s.round) * ROUND_SECONDS * 1000);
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

/** What an application holds: its global state, the boxes it keeps, and one account's local state. */
export type AppState = { global: RawValue[]; local: RawValue[] | null; boxes: { name: Uint8Array; size: number; value?: Uint8Array }[]; moreBoxes: boolean };
const kv = (list: { key: Uint8Array; value: { type: number; bytes: Uint8Array; uint: bigint } }[] | undefined): RawValue[] =>
  (list ?? []).map((x) => (x.value.type === 1 ? { key: x.key, bytes: x.value.bytes } : { key: x.key, uint: BigInt(x.value.uint) }));
export async function appState(net: NetworkId, appId: bigint, account?: string, o: { boxes?: number; values?: number } = {}): Promise<AppState> {
  const app = await withFailover(net, (c) => c.getApplicationByID(appId).do());
  if (!app.params) throw new Error(`Application ${appId} has been deleted.`);
  let local: RawValue[] | null = null;
  if (account) {
    try { local = kv((await withFailover(net, (c) => c.accountApplicationInformation(account, appId).do())).appLocalState?.keyValue as never); }
    catch (e) { if ((e as { status?: number }).status !== 404) throw e; }
  }
  const want = o.boxes ?? 50;
  const listed = await withFailover(net, (c) => c.getApplicationBoxes(appId).max(want + 1).do());
  const names = listed.boxes.map((b) => b.name);
  const boxes = await Promise.all(names.slice(0, want).map(async (name, i) => {
    if (i >= (o.values ?? 12)) return { name, size: -1 };
    const b = await withFailover(net, (c) => c.getApplicationBoxByName(appId, name).do());
    return { name, size: b.value.length, value: b.value };
  }));
  return { global: kv(app.params.globalState as never), local, boxes, moreBoxes: names.length > want };
}

/** Whether a LocalNet answers on this machine, asked briefly: a LocalNet that is not running is the usual case. */
export async function localnetRunning(ms = 1500): Promise<boolean> {
  const n = nodeOf('localnet');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(`${n.url}/health`, { signal: ctl.signal }); return r.ok; } catch { return false; } finally { clearTimeout(t); }
}

/**
 * The TEAL line and function for a failure's program counter. Asks the node to assemble the TEAL with a
 * source map, and uses the map only when the node's bytes are the program that failed. Null when any of
 * that is not so: the failure is then shown as the network said it.
 */
export async function locate(net: NetworkId, teal: string, program: Uint8Array, failure: string): Promise<Where | null> {
  const pc = pcOf(failure);
  if (pc === null || !teal) return null;
  try {
    // Asked directly: algosdk parses the answer into a model that drops the map's fields.
    const n = nodeOf(net);
    const res = await fetch(`${n.url}/v2/teal/compile?sourcemap=true`, { method: 'POST', body: teal, headers: { 'content-type': 'text/plain', ...(n.token ? { 'X-Algo-API-Token': n.token } : {}) } });
    if (!res.ok) return null;
    const r = await res.json() as { result: string; sourcemap?: { version: number; sources: string[]; names: string[]; mappings: string } };
    const bytes = Uint8Array.from(atob(r.result), (ch) => ch.charCodeAt(0));
    if (bytes.length !== program.length || bytes.some((b, i) => b !== program[i]) || !r.sourcemap) return null;
    return whereFrom(teal, r.sourcemap as never, pc);
  } catch { return null; }
}
