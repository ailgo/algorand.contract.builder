// Builds the transactions. Pure: given the network's parameters it returns unsigned transactions,
// so the same plan can be read, simulated, signed by a wallet, or checked in a test.
import algosdk from 'algosdk';
import { fromBase64, toBase64, toHex } from './hash.ts';
import { MIN_FEE } from './limits.ts';
import type { AppArtifact, Arc56Method } from './types.ts';

export type Params = algosdk.SuggestedParams;
/** What a call touches beyond its own application and sender; found by simulating. */
export type Resources = { boxes: { app: bigint; name: Uint8Array }[]; accounts: string[]; apps: bigint[]; assets: bigint[] };
export const noResources = (): Resources => ({ boxes: [], accounts: [], apps: [], assets: [] });
/** A transaction may name eight things in all, and four accounts. */
export const MAX_REFS = 8;
export const refCount = (r: Resources): number => r.boxes.length + r.accounts.length + r.apps.length + r.assets.length;

/** The network's parameters with an exact fee in microAlgos. */
export const withFee = (sp: Params, fee: number | bigint): Params => ({ ...sp, fee: BigInt(fee), flatFee: true });
export const minFeeOf = (sp: Params): bigint => BigInt(sp.minFee ?? MIN_FEE);

export const abiMethod = (m: Arc56Method): algosdk.ABIMethod => new algosdk.ABIMethod({
  name: m.name, args: m.args.map((a) => ({ type: a.type, name: a.name })), returns: { type: m.returns.type },
});
export const signatureOf = (m: Arc56Method): string => abiMethod(m).getSignature();

const refs = (r: Resources | undefined, self: bigint) => ({
  accounts: r?.accounts ?? [],
  foreignApps: r?.apps ?? [],
  foreignAssets: r?.assets ?? [],
  boxes: (r?.boxes ?? []).map((b) => ({ appIndex: b.app === self ? 0n : b.app, name: b.name })),
});

/** Creates the application from its two programs. For a puya-sol application no constructor runs yet. */
export function appCreate(a: { sender: string; artifact: AppArtifact; sp: Params; note?: Uint8Array }): algosdk.Transaction {
  const { artifact: art } = a;
  return algosdk.makeApplicationCreateTxnFromObject({
    sender: a.sender, suggestedParams: a.sp, onComplete: algosdk.OnApplicationComplete.NoOpOC,
    approvalProgram: fromBase64(art.approval.b64), clearProgram: fromBase64(art.clear.b64),
    numGlobalInts: art.schema.globalInts, numGlobalByteSlices: art.schema.globalBytes,
    numLocalInts: art.schema.localInts, numLocalByteSlices: art.schema.localBytes,
    extraPages: art.extraPages, note: a.note,
  });
}

export function payment(a: { sender: string; receiver: string; amount: number | bigint; sp: Params; closeTo?: string; rekeyTo?: string; note?: Uint8Array; lease?: Uint8Array }): algosdk.Transaction {
  return algosdk.makePaymentTxnWithSuggestedParamsFromObject({
    sender: a.sender, receiver: a.receiver, amount: BigInt(a.amount), suggestedParams: a.sp,
    closeRemainderTo: a.closeTo, rekeyTo: a.rekeyTo, note: a.note, lease: a.lease,
  });
}

export type MethodCall = {
  sender: string; appId: bigint; method: Arc56Method; args: algosdk.ABIValue[]; sp: Params;
  onComplete?: algosdk.OnApplicationComplete;
  resources?: Resources;
  /** A payment to the application account placed immediately before the call: how Solidity's msg.value arrives. */
  pay?: bigint;
  /** A payment placed first in the group that funds the application account's minimum balance. */
  fund?: bigint;
  /** For a create: the artifact. For an update: the new programs. */
  create?: AppArtifact;
  update?: { approval: Uint8Array; clear: Uint8Array };
  /** Fee of the payments, when the call's fee is not meant to cover them. */
  paySp?: Params;
};
/** One ARC-4 method call, with the payments that go before it, as a group ready to sign. */
export function methodCall(c: MethodCall): algosdk.Transaction[] {
  const atc = new algosdk.AtomicTransactionComposer();
  const signer = algosdk.makeEmptyTransactionSigner();
  const appAddr = algosdk.getApplicationAddress(c.appId);
  const paySp = c.paySp ?? withFee(c.sp, minFeeOf(c.sp));
  if (c.fund !== undefined && c.fund > 0n) atc.addTransaction({ txn: payment({ sender: c.sender, receiver: appAddr.toString(), amount: c.fund, sp: paySp }), signer });
  if (c.pay !== undefined && c.pay > 0n) atc.addTransaction({ txn: payment({ sender: c.sender, receiver: appAddr.toString(), amount: c.pay, sp: paySp }), signer });
  const r = refs(c.resources, c.appId);
  const art = c.create;
  atc.addMethodCall({
    appID: c.appId, method: abiMethod(c.method), methodArgs: c.args, sender: c.sender, suggestedParams: c.sp, signer,
    onComplete: c.onComplete ?? algosdk.OnApplicationComplete.NoOpOC,
    appAccounts: r.accounts, appForeignApps: r.foreignApps, appForeignAssets: r.foreignAssets, boxes: r.boxes,
    ...(art ? {
      approvalProgram: fromBase64(art.approval.b64), clearProgram: fromBase64(art.clear.b64),
      numGlobalInts: art.schema.globalInts, numGlobalByteSlices: art.schema.globalBytes,
      numLocalInts: art.schema.localInts, numLocalByteSlices: art.schema.localBytes, extraPages: art.extraPages,
    } : {}),
    ...(c.update ? { approvalProgram: c.update.approval, clearProgram: c.update.clear } : {}),
  });
  return atc.buildGroup().map((t) => t.txn);
}

/** A call with no method: a bare create, opt-in, close-out, clear, update or delete. */
export function bareCall(c: { sender: string; appId: bigint; sp: Params; onComplete: algosdk.OnApplicationComplete; resources?: Resources; create?: AppArtifact; update?: { approval: Uint8Array; clear: Uint8Array } }): algosdk.Transaction {
  if (c.create) return appCreate({ sender: c.sender, artifact: c.create, sp: c.sp });
  const r = refs(c.resources, c.appId);
  return algosdk.makeApplicationCallTxnFromObject({
    sender: c.sender, appIndex: c.appId, suggestedParams: c.sp, onComplete: c.onComplete,
    accounts: r.accounts, foreignApps: r.foreignApps, foreignAssets: r.foreignAssets, boxes: r.boxes,
    ...(c.update ? { approvalProgram: c.update.approval, clearProgram: c.update.clear } : {}),
  });
}

/** Gives the transactions one group id, in place of any they had. */
export function group(txns: algosdk.Transaction[]): algosdk.Transaction[] {
  if (txns.length < 2) return txns;
  for (const t of txns) (t as { group?: Uint8Array }).group = undefined;
  return algosdk.assignGroupID(txns);
}

// ── assets ───────────────────────────────────────────────────────────────────
export type AssetSpec = {
  total: bigint; decimals: number; defaultFrozen: boolean; unitName: string; assetName: string; url: string;
  metadataHash?: Uint8Array; manager?: string; reserve?: string; freeze?: string; clawback?: string;
};
export function assetCreate(a: { sender: string; spec: AssetSpec; sp: Params }): algosdk.Transaction {
  const s = a.spec;
  return algosdk.makeAssetCreateTxnWithSuggestedParamsFromObject({
    sender: a.sender, suggestedParams: a.sp, total: s.total, decimals: s.decimals, defaultFrozen: s.defaultFrozen,
    unitName: s.unitName || undefined, assetName: s.assetName || undefined, assetURL: s.url || undefined, assetMetadataHash: s.metadataHash,
    manager: s.manager || undefined, reserve: s.reserve || undefined, freeze: s.freeze || undefined, clawback: s.clawback || undefined,
  });
}
/** Sets all four role addresses at once. An address left empty is removed for good. */
export function assetConfig(a: { sender: string; assetId: bigint; sp: Params; manager?: string; reserve?: string; freeze?: string; clawback?: string }): algosdk.Transaction {
  return algosdk.makeAssetConfigTxnWithSuggestedParamsFromObject({
    sender: a.sender, assetIndex: a.assetId, suggestedParams: a.sp,
    manager: a.manager || undefined, reserve: a.reserve || undefined, freeze: a.freeze || undefined, clawback: a.clawback || undefined,
    strictEmptyAddressChecking: false,
  });
}
export function assetTransfer(a: { sender: string; receiver: string; assetId: bigint; amount: bigint; sp: Params; clawbackFrom?: string; closeTo?: string }): algosdk.Transaction {
  return algosdk.makeAssetTransferTxnWithSuggestedParamsFromObject({
    sender: a.sender, receiver: a.receiver, assetIndex: a.assetId, amount: a.amount, suggestedParams: a.sp,
    assetSender: a.clawbackFrom, closeRemainderTo: a.closeTo,
  });
}
export const assetOptIn = (a: { sender: string; assetId: bigint; sp: Params }): algosdk.Transaction =>
  assetTransfer({ sender: a.sender, receiver: a.sender, assetId: a.assetId, amount: 0n, sp: a.sp });
export function assetFreeze(a: { sender: string; assetId: bigint; target: string; frozen: boolean; sp: Params }): algosdk.Transaction {
  return algosdk.makeAssetFreezeTxnWithSuggestedParamsFromObject({ sender: a.sender, assetIndex: a.assetId, freezeTarget: a.target, frozen: a.frozen, suggestedParams: a.sp });
}
export function assetDestroy(a: { sender: string; assetId: bigint; sp: Params }): algosdk.Transaction {
  return algosdk.makeAssetDestroyTxnWithSuggestedParamsFromObject({ sender: a.sender, assetIndex: a.assetId, suggestedParams: a.sp });
}

// ── logic signatures ─────────────────────────────────────────────────────────
/** The address of a program used as a contract account: the hash of its bytes. */
export const lsigAddress = (program: Uint8Array): string => new algosdk.LogicSigAccount(program).address().toString();
/** What a group must pay for the bytes of its logic signatures above 1,000 per transaction, in microAlgos. */
export function lsigSurcharge(programBytes: number, groupSize: number, minFee = MIN_FEE): number {
  const over = programBytes - 1000 * groupSize;
  return over > 0 ? Math.ceil((over * minFee) / 10_000) : 0;
}

/** A plan as plain data, for reading and for the command line. */
export function describe(txns: algosdk.Transaction[]): Record<string, unknown>[] {
  return txns.map((t) => {
    const o: Record<string, unknown> = { type: t.type, sender: t.sender.toString(), fee: t.fee.toString(), firstValid: t.firstValid.toString(), lastValid: t.lastValid.toString(), id: t.txID() };
    if (t.group) o.group = toBase64(t.group);
    if (t.payment) Object.assign(o, { receiver: t.payment.receiver.toString(), amount: t.payment.amount.toString() });
    if (t.applicationCall) {
      const a = t.applicationCall;
      Object.assign(o, {
        appId: a.appIndex.toString(), onComplete: a.onComplete, args: a.appArgs.map((x) => toHex(x)),
        approvalBytes: a.approvalProgram?.length ?? 0, clearBytes: a.clearProgram?.length ?? 0, extraPages: a.extraPages,
        schema: { globalInts: a.numGlobalInts, globalBytes: a.numGlobalByteSlices, localInts: a.numLocalInts, localBytes: a.numLocalByteSlices },
        boxes: a.boxes.map((b) => ({ app: b.appIndex.toString(), name: toHex(b.name) })),
        accounts: a.accounts.map(String), apps: a.foreignApps.map(String), assets: a.foreignAssets.map(String),
      });
    }
    if (t.assetConfig) Object.assign(o, { assetId: t.assetConfig.assetIndex.toString(), total: t.assetConfig.total?.toString(), unit: t.assetConfig.unitName, name: t.assetConfig.assetName });
    if (t.assetTransfer) Object.assign(o, { assetId: t.assetTransfer.assetIndex.toString(), receiver: t.assetTransfer.receiver.toString(), amount: t.assetTransfer.amount.toString() });
    return o;
  });
}
