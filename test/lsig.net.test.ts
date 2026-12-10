// Asks TestNet what each compiled logic signature accepts. A simulation: nothing is signed by a
// key and nothing is sent. Run with ACB_NET_TESTS=1; needs puya-sol and a network.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import algosdk from 'algosdk';
import { compileSol } from '../companion/compile-sol.ts';
import { puyaSolPath } from '../companion/toolchain.ts';
import { SOL_DEFAULTS, flagsForMode } from '../shared/flags.ts';
import { fromBase64 } from '../shared/hash.ts';
import { print, sampleOf } from '../src/kinds.ts';
import { MODES } from '../src/modes.ts';

const skip = process.env.ACB_NET_TESTS !== '1' ? 'set ACB_NET_TESTS=1 to ask TestNet' : !existsSync(puyaSolPath()) ? 'puya-sol is not built here' : false;
const c = new algosdk.Algodv2('', 'https://testnet-api.algonode.cloud', '');
const OTHER = algosdk.generateAccount().addr.toString();
const u16 = (b: Uint8Array): Uint8Array => Uint8Array.from([b.length >> 8, b.length & 255, ...b]);

async function build(id: string, opts: Record<string, unknown>): Promise<{ program: Uint8Array; source: string }> {
  const k = MODES.flatMap((m) => m.kinds).find((x) => x.id === id)!;
  const o = { ...sampleOf(k), ...opts }; const entry = k.file(o);
  const p = print(k, o); assert.deepEqual(p.errors, {});
  const r = await compileSol({ sources: { [entry]: p.source }, entry, flags: { ...flagsForMode('logicsig-account', SOL_DEFAULTS) } });
  const a = r.artifacts[0]; assert.ok(a?.kind === 'lsig', JSON.stringify(r.diagnostics).slice(0, 400));
  return { program: fromBase64(a.program.b64), source: p.source };
}
// The program's account holds nothing. A transaction its logic approves goes on to fail for that
// reason (or another the ledger gives); one its logic refuses never gets that far.
async function ask(program: Uint8Array, args: Uint8Array[], make: (sender: string) => algosdk.Transaction, want: 'logic passes' | 'logic refuses', label: string): Promise<void> {
  const l = new algosdk.LogicSigAccount(program, args);
  const stxn = algosdk.signLogicSigTransactionObject(make(l.address().toString()), l).blob;
  const req = new algosdk.modelsv2.SimulateRequest({ txnGroups: [new algosdk.modelsv2.SimulateRequestTransactionGroup({ txns: [algosdk.decodeSignedTransaction(stxn)] })] });
  let msg = '';
  try { msg = (await c.simulateTransactions(req).do()).txnGroups[0].failureMessage ?? 'ok'; } catch (e) { msg = (e as Error).message; }
  const got = /rejected by logic|logic eval error/i.test(msg) ? 'logic refuses' : /txn dead|malformed|invalid/i.test(msg) ? `? ${msg.slice(0, 200)}` : 'logic passes';
  assert.equal(got, want, `${label}: ${msg.slice(0, 300)}`);
}

// A group in which a funded account pays the fee for the program's transaction (fee pooling). The
// payer's transaction is left unsigned: a simulation with empty signatures allowed.
const PAYER = 'AAALPIHQEMQTFZGOWNXSVL77J6KJA7MZUYI7GJQZZSQFYDSU4FGHYQUKOA';
async function askPooled(program: Uint8Array, make: (sender: string) => algosdk.Transaction, want: 'logic passes' | 'logic refuses', label: string): Promise<void> {
  const l = new algosdk.LogicSigAccount(program, []);
  const sp = await c.getTransactionParams().do();
  const mine = make(l.address().toString());
  const pay = algosdk.makePaymentTxnWithSuggestedParamsFromObject({ sender: PAYER, receiver: PAYER, amount: 0, suggestedParams: { ...sp, fee: 2000, flatFee: true } });
  algosdk.assignGroupID([mine, pay]);
  const signed = algosdk.decodeSignedTransaction(algosdk.signLogicSigTransactionObject(mine, l).blob);
  const req = new algosdk.modelsv2.SimulateRequest({ allowEmptySignatures: true, txnGroups: [new algosdk.modelsv2.SimulateRequestTransactionGroup({ txns: [signed, new algosdk.SignedTransaction({ txn: pay })] })] });
  let msg = '';
  try { msg = (await c.simulateTransactions(req).do()).txnGroups[0].failureMessage ?? 'ok'; } catch (e) { msg = (e as Error).message; }
  const got = /rejected by logic|logic eval error/i.test(msg) ? 'logic refuses' : /txn dead|malformed|invalid/i.test(msg) ? `? ${msg.slice(0, 200)}` : 'logic passes';
  assert.equal(got, want, `${label}: ${msg.slice(0, 300)}`);
}

test('RecurringPayment approves its one payment and nothing near it', { skip, timeout: 180_000 }, async () => {
  const sp = await c.getTransactionParams().do();
  // A period of 1,001 rounds, so that a window is open whenever this runs.
  const base = (BigInt(sp.firstValid) / 1001n) * 1001n;
  const RECV = 'AAALPIHQEMQTFZGOWNXSVL77J6KJA7MZUYI7GJQZZSQFYDSU4FGHYQUKOA';
  const { program, source } = await build('RecurringPayment', { receiver: RECV, period: '1001', lastRound: String(base + 1000n) });
  const lease = algosdk.hexToBytes(/LEASE = 0x([0-9a-f]{64})/.exec(source)![1]);
  type T = { receiver?: string; arg?: string; amount?: number; fv?: bigint; lv?: bigint; lease?: Uint8Array; fee?: number; close?: string; rekey?: string };
  const tryIt = (label: string, t: T, want: 'logic passes' | 'logic refuses'): Promise<void> => {
    const fv = t.fv ?? base;
    return ask(program, [algosdk.decodeAddress(t.arg ?? RECV).publicKey], (sender) => algosdk.makePaymentTxnWithSuggestedParamsFromObject({ sender, receiver: t.receiver ?? RECV, amount: t.amount ?? 1_000_000, closeRemainderTo: t.close, rekeyTo: t.rekey, lease: t.lease ?? lease,
      suggestedParams: { ...sp, fee: t.fee ?? 1000, flatFee: true, firstValid: fv, lastValid: t.lv ?? fv + 1000n } }), want, label);
  };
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
  // Past its last round: the same program, compiled to have ended already.
  const ended = await build('RecurringPayment', { receiver: RECV, period: '1001', lastRound: String(base + 999n) });
  await ask(ended.program, [algosdk.decodeAddress(RECV).publicKey], (sender) => algosdk.makePaymentTxnWithSuggestedParamsFromObject({ sender, receiver: RECV, amount: 1_000_000, lease, suggestedParams: { ...sp, fee: 1000, flatFee: true, firstValid: base, lastValid: base + 1000n } }), 'logic refuses', 'after the last round');
});

test('HashLock pays for the preimage and for nothing else', { skip, timeout: 180_000 }, async () => {
  const sp = await c.getTransactionParams().do();
  const { program } = await build('HashLock', {}); // the default digest is sha256("open sesame")
  const pay = (o: { fee?: number; close?: string; rekey?: string }) => (sender: string) => algosdk.makePaymentTxnWithSuggestedParamsFromObject({ sender, receiver: OTHER, amount: 1, closeRemainderTo: o.close, rekeyTo: o.rekey, suggestedParams: { ...sp, fee: o.fee ?? 1000, flatFee: true } });
  const key = u16(new TextEncoder().encode('open sesame'));
  await ask(program, [key], pay({}), 'logic passes', 'the preimage');
  await ask(program, [u16(new TextEncoder().encode('open sesamf'))], pay({}), 'logic refuses', 'a wrong preimage');
  await ask(program, [new TextEncoder().encode('open sesame')], pay({}), 'logic refuses', 'the preimage without its length prefix');
  await ask(program, [], pay({}), 'logic refuses', 'no argument');
  await ask(program, [key], pay({ close: OTHER }), 'logic refuses', 'closing the account');
  await ask(program, [key], pay({ rekey: OTHER }), 'logic refuses', 'rekeying the account');
  await ask(program, [key], pay({ fee: 2001 }), 'logic refuses', 'a fee above the cap');
  await ask(program, [key], (sender) => algosdk.makeAssetTransferTxnWithSuggestedParamsFromObject({ sender, receiver: OTHER, assetIndex: 10458941, amount: 1, suggestedParams: { ...sp, fee: 1000, flatFee: true } }), 'logic refuses', 'an asset transfer');
});

test('OptInOnly opts its own account in to the one asset, pays no fee, and does nothing else', { skip, timeout: 180_000 }, async () => {
  const sp = await c.getTransactionParams().do();
  const ASSET = 10458941;
  const { program, source } = await build('AsaOptIn', { assetId: String(ASSET) });
  assert.match(source, /MAX_FEE = 0;/, 'the default lets the account pay no fee');
  const ax = (o: { asset?: number; to?: string; amount?: number; close?: string; rekey?: string; fee?: number }) => (sender: string) => algosdk.makeAssetTransferTxnWithSuggestedParamsFromObject({ sender, receiver: o.to ?? sender, assetIndex: o.asset ?? ASSET, amount: o.amount ?? 0, closeRemainderTo: o.close, rekeyTo: o.rekey, suggestedParams: { ...sp, fee: o.fee ?? 0, flatFee: true } });
  await askPooled(program, ax({}), 'logic passes', 'the opt-in, its fee paid by another');
  await askPooled(program, ax({ fee: 1 }), 'logic refuses', 'any fee paid by the account');
  await askPooled(program, ax({ asset: ASSET + 1 }), 'logic refuses', 'another asset');
  await askPooled(program, ax({ to: OTHER }), 'logic refuses', 'a transfer to someone else');
  await askPooled(program, ax({ amount: 1 }), 'logic refuses', 'a transfer of an amount');
  await askPooled(program, ax({ close: OTHER }), 'logic refuses', 'closing the holding out');
  await askPooled(program, ax({ rekey: OTHER }), 'logic refuses', 'rekeying the account');
  await askPooled(program, (sender) => algosdk.makePaymentTxnWithSuggestedParamsFromObject({ sender, receiver: OTHER, amount: 1, suggestedParams: { ...sp, fee: 0, flatFee: true } }), 'logic refuses', 'a payment');
});

test('CallOneApp calls the one application, as NoOp, until its last round', { skip, timeout: 180_000 }, async () => {
  const sp = await c.getTransactionParams().do();
  const APP = 12174882;
  const last = BigInt(sp.lastValid) - 1n; // one short of the widest window, so a later round still fits
  const { program } = await build('CallOneApp', { appId: String(APP), lastRound: String(last) });
  const call = (o: { app?: number; oc?: algosdk.OnApplicationComplete; rekey?: string; fee?: number; lv?: bigint }) => (sender: string) => algosdk.makeApplicationCallTxnFromObject({ sender, appIndex: o.app ?? APP, onComplete: o.oc ?? algosdk.OnApplicationComplete.NoOpOC, rekeyTo: o.rekey,
    ...(o.oc === algosdk.OnApplicationComplete.UpdateApplicationOC ? { approvalProgram: Uint8Array.from([13, 0x81, 1]), clearProgram: Uint8Array.from([13, 0x81, 1]) } : {}), suggestedParams: { ...sp, fee: o.fee ?? 1000, flatFee: true, lastValid: o.lv ?? last } });
  await ask(program, [], call({}), 'logic passes', 'a call to the application');
  await ask(program, [], call({ app: APP + 1 }), 'logic refuses', 'another application');
  await ask(program, [], call({ oc: algosdk.OnApplicationComplete.OptInOC }), 'logic refuses', 'an opt-in');
  await ask(program, [], call({ oc: algosdk.OnApplicationComplete.DeleteApplicationOC }), 'logic refuses', 'a delete');
  await ask(program, [], call({ oc: algosdk.OnApplicationComplete.UpdateApplicationOC }), 'logic refuses', 'an update');
  await ask(program, [], call({ rekey: OTHER }), 'logic refuses', 'rekeying the account');
  await ask(program, [], call({ fee: 2001 }), 'logic refuses', 'a fee above the cap');
  await ask(program, [], call({ lv: last + 1n }), 'logic refuses', 'valid past the last round');
  await ask(program, [], (sender) => algosdk.makePaymentTxnWithSuggestedParamsFromObject({ sender, receiver: OTHER, amount: 1, suggestedParams: { ...sp, fee: 1000, flatFee: true } }), 'logic refuses', 'a payment');
});
