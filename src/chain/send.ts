// Simulate, then sign, then send. Nothing is sent that did not first pass a simulation of exactly
// the transactions about to be signed.
import algosdk from 'algosdk';
import type { NetworkId } from '../../shared/networks.ts';
import { MAX_REFS, group, minFeeOf, noResources, refCount, withFee, type Params, type Resources } from '../../shared/plan.ts';
import { algod, confirmed, explain, params, simulate, type Sim } from './algod.ts';
import * as wallet from './wallet.ts';

export type Built = { txns: algosdk.Transaction[]; lsigs?: (algosdk.LogicSigAccount | null)[] };
/** Builds the group for the given fee of its paying call and the resources it must name. */
export type Builder = (sp: Params, fee: bigint, resources: Resources) => Built;

export type Prepared = Built & { sim: Sim; fee: bigint; resources: Resources; sp: Params };

/**
 * Works out what a group needs, by simulating it twice. First with a generous fee and no named
 * resources, to learn what it touches and how many inner transactions it makes; then exactly as it
 * will be signed. `maxFee` is the most the caller agreed to pay for the call.
 */
export async function prepare(net: NetworkId, build: Builder, o: { maxFee: bigint; selfApp?: bigint; appCalls?: boolean }): Promise<Prepared> {
  const sp = await params(net);
  const min = minFeeOf(sp);
  if (o.appCalls === false) {
    const b = build(sp, min, noResources());
    b.txns = group(b.txns);
    const sim = await simulate(net, b.txns, { lsigs: b.lsigs });
    if (!sim.ok) throw new Error(explain(sim.failure));
    return { ...b, sim, fee: min, resources: noResources(), sp };
  }
  const probe = build(sp, o.maxFee > min ? o.maxFee : min, noResources());
  const first = await simulate(net, group(probe.txns), { discover: true, lsigs: probe.lsigs, selfApp: o.selfApp });
  if (!first.ok) throw new Error(explain(first.failure));
  if (refCount(first.resources) > MAX_REFS || first.resources.accounts.length > 4) throw new Error(`This call touches ${refCount(first.resources)} boxes, accounts, applications and assets; one transaction can name ${MAX_REFS}. It needs to be split over several calls, which this page does not do yet.`);
  const inner = first.txns.reduce((n, t) => n + t.inner, 0);
  const fee = min * BigInt(1 + inner);
  if (fee > o.maxFee) throw new Error(`The call makes ${inner} inner transaction${inner === 1 ? '' : 's'} and needs a fee of ${fee} microAlgos; the highest fee allowed is ${o.maxFee}.`);
  const b = build(sp, fee, first.resources);
  b.txns = group(b.txns);
  const sim = await simulate(net, b.txns, { lsigs: b.lsigs, selfApp: o.selfApp });
  if (!sim.ok) throw new Error(explain(sim.failure));
  return { ...b, sim, fee, resources: first.resources, sp };
}

export type Sent = { txIds: string[]; round: bigint; appId?: bigint; assetId?: bigint; logs: Uint8Array[][] };
/** Signs with the wallet (or with the attached logic signatures) and sends. Resolves when the group is in a block. */
export async function send(net: NetworkId, p: Built, what = ''): Promise<Sent> {
  if (wallet.activeNetwork() !== net) throw new Error('The wallet is on another network.');
  const mine = p.txns.map((_, i) => i).filter((i) => !p.lsigs?.[i]);
  if (mine.length) { const problem = await wallet.networkProblem(); if (problem) throw new Error(problem); }
  const signed: (Uint8Array | null)[] = mine.length ? await wallet.sign(p.txns, mine, what) : p.txns.map(() => null);
  const blobs = p.txns.map((t, i) => {
    const l = p.lsigs?.[i];
    if (l) return algosdk.signLogicSigTransactionObject(t, l).blob;
    const s = signed[i] ?? signed[mine.indexOf(i)];
    if (!s) throw new Error('The wallet did not sign every transaction.');
    return s;
  });
  await algod(net).sendRawTransaction(blobs).do();
  const ids = p.txns.map((t) => t.txID());
  const results = await Promise.all(ids.map((id) => confirmed(net, id)));
  const made = results.find((r) => r.appId || r.assetId);
  return { txIds: ids, round: results[0].round, appId: made?.appId, assetId: made?.assetId, logs: results.map((r) => r.logs) };
}

export { withFee };
