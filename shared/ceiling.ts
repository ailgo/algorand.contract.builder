// A ceiling on what one MainNet send may take from the account that signs it. It starts low, so a
// first use of an unaudited compiler on MainNet risks little, and is raised by hand.

export const CEILING_DEFAULT = 5_000_000n; // 5 Algos
export const CEILING_MAX = 1_000_000_000_000n; // 1,000,000 Algos: a typo guard, not a policy

/** What leaves the account in a group: its payments, its fees, and anything closed to another account is unknown, so refused. */
export type Outflow = { amount: bigint; fees: bigint; closes: boolean; rekeys: boolean };
type TxnLike = { sender: { toString(): string }; fee: bigint; type: string; payment?: { amount: bigint; closeRemainderTo?: unknown }; assetTransfer?: { closeRemainderTo?: unknown }; rekeyTo?: unknown };
export function outflow(txns: TxnLike[], account: string): Outflow {
  let amount = 0n, fees = 0n, closes = false, rekeys = false;
  for (const t of txns) {
    if (t.sender.toString() !== account) continue;
    fees += t.fee;
    if (t.type === 'pay' && t.payment) { amount += t.payment.amount; if (t.payment.closeRemainderTo) closes = true; }
    if (t.type === 'axfer' && t.assetTransfer?.closeRemainderTo) closes = true;
    if (t.rekeyTo) rekeys = true;
  }
  return { amount, fees, closes, rekeys };
}
/** Null when the send is within the ceiling; otherwise why it is not. */
export function overCeiling(o: Outflow, ceiling: bigint): string | null {
  if (o.closes) return 'it closes the account out to another, which sends everything it holds';
  if (o.rekeys) return 'it rekeys the account, handing control of it to another key';
  const total = o.amount + o.fees;
  return total > ceiling ? `it takes ${total} microAlgos from the account; the ceiling is ${ceiling}` : null;
}
/** A ceiling typed by a person, in Algos. */
export function readCeiling(text: string): bigint {
  const t = text.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(t)) throw new Error('Ceiling: an amount of Algos, such as 5 or 12.5');
  const [w, f = ''] = t.split('.');
  const v = BigInt(w) * 1_000_000n + BigInt(f.padEnd(6, '0'));
  if (v <= 0n || v > CEILING_MAX) throw new Error('Ceiling: more than 0 and at most 1,000,000 Algos');
  return v;
}
