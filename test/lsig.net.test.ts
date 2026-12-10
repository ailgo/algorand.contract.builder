// Asks TestNet what a compiled logic signature accepts. A simulation: nothing is signed by a key
// and nothing is sent. Run with ACB_NET_TESTS=1; needs puya-sol and a network.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { puyaSolPath } from '../companion/toolchain.ts';
import algosdk from 'algosdk';
import { compileSol } from '../companion/compile-sol.ts';
import { SOL_DEFAULTS, flagsForMode } from '../shared/flags.ts';
import { fromBase64 } from '../shared/hash.ts';
import { print, sampleOf } from '../src/kinds.ts';
import { MODES } from '../src/modes.ts';

const skip = process.env.ACB_NET_TESTS !== '1' ? 'set ACB_NET_TESTS=1 to ask TestNet' : !existsSync(puyaSolPath()) ? 'puya-sol is not built here' : false;
// The program's account holds nothing, so a payment its logic approves ends in "overspend",
// and one its logic refuses never gets that far.
test('RecurringPayment approves its one payment and nothing near it', { skip, timeout: 180_000 }, async () => {
  const k = MODES.flatMap((m) => m.kinds).find((x) => x.id === 'RecurringPayment')!;
  const c = new algosdk.Algodv2('', 'https://testnet-api.algonode.cloud', '');
  const sp = await c.getTransactionParams().do();
  // A period of 1,001 rounds, so that a window is open whenever this runs.
  const base = (BigInt(sp.firstValid) / 1001n) * 1001n;
  const o: Record<string, unknown> = { ...sampleOf(k), period: '1001', lastRound: String(base + 1000n) }; const entry = k.file(o);
  const source = print(k, o).source;
  const r = await compileSol({ sources: { [entry]: source }, entry, flags: { ...flagsForMode('logicsig-delegated', SOL_DEFAULTS) } });
  const a = r.artifacts[0]; assert.ok(a?.kind === 'lsig');
  const program = fromBase64(a.program.b64);
  const RECV = o.receiver as string; const OTHER = algosdk.generateAccount().addr.toString();
  const lease = algosdk.hexToBytes(/LEASE = 0x([0-9a-f]{64})/.exec(source)![1]);
  type T = { receiver?: string; arg?: string; amount?: number; fv?: bigint; lv?: bigint; lease?: Uint8Array; fee?: number; close?: string; rekey?: string };
  async function tryIt(label: string, t: T, want: 'logic passes' | 'logic refuses'): Promise<void> {
    const l = new algosdk.LogicSigAccount(program, [algosdk.decodeAddress(t.arg ?? RECV).publicKey]);
    const fv = t.fv ?? base;
    const txn = algosdk.makePaymentTxnWithSuggestedParamsFromObject({ sender: l.address(), receiver: t.receiver ?? RECV, amount: t.amount ?? 1_000_000, closeRemainderTo: t.close, rekeyTo: t.rekey, lease: t.lease ?? lease,
      suggestedParams: { ...sp, fee: t.fee ?? 1000, flatFee: true, firstValid: fv, lastValid: t.lv ?? fv + 1000n } });
    const stxn = algosdk.signLogicSigTransactionObject(txn, l).blob;
    const req = new algosdk.modelsv2.SimulateRequest({ txnGroups: [new algosdk.modelsv2.SimulateRequestTransactionGroup({ txns: [algosdk.decodeSignedTransaction(stxn)] })] });
    let msg = '';
    try { const res = await c.simulateTransactions(req).do(); msg = res.txnGroups[0].failureMessage ?? 'ok'; } catch (e) { msg = (e as Error).message; }
    const got = /rejected by logic|logic eval error|LogicSig.*reject|err opcode|assert failed/i.test(msg) ? 'logic refuses' : /overspend|ok$/.test(msg) ? 'logic passes' : `? ${msg.slice(0, 160)}`;
    assert.equal(got, want, `${label}: ${msg.slice(0, 300)}`);
  }
  await tryIt('the pinned receiver, exact amount, window, lease', {}, 'logic passes');
  await tryIt('another receiver, honest argument', { receiver: OTHER }, 'logic refuses');
  await tryIt('another receiver, argument naming them', { receiver: OTHER, arg: OTHER }, 'logic refuses');
  await tryIt('a larger amount', { amount: 1_000_001 }, 'logic refuses');
  await tryIt('a shorter validity (frees the lease early)', { lv: base + 500n }, 'logic refuses');
  await tryIt('a start off the period boundary', { fv: base - 1n, lv: base + 999n }, 'logic refuses');
  await tryIt('a different lease', { lease: new Uint8Array(32).fill(1) }, 'logic refuses');
  await tryIt('a higher fee', { fee: 2000 }, 'logic refuses');
  await tryIt('closing the account to the receiver', { close: RECV }, 'logic refuses');
  await tryIt('rekeying the account', { rekey: OTHER }, 'logic refuses');
});
