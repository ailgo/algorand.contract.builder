// An application's state, as the chain returns it, named and decoded from its ARC-56 description
// where the description says what a key holds, and shown raw where it does not.
import algosdk from 'algosdk';
import { showValue } from './arc4args.ts';
import { toBase64, toHex } from './hash.ts';

export type RawValue = { key: Uint8Array; uint?: bigint; bytes?: Uint8Array };
export type KeyInfo = { keyType: string; valueType: string; key: string };
export type Arc56Keys = { global?: Record<string, KeyInfo>; local?: Record<string, KeyInfo>; box?: Record<string, KeyInfo> };
export type Shown = { name: string; type: string; value: string; raw: string };

const printable = (b: Uint8Array): boolean => b.length > 0 && b.every((x) => x >= 0x20 && x < 0x7f);
/** A key as a person reads it: its text when it is text, otherwise hex. */
export const keyText = (k: Uint8Array): string => (printable(k) ? k.length > 64 ? `${new TextDecoder().decode(k.subarray(0, 64))}…` : new TextDecoder().decode(k) : `0x${toHex(k)}`);

/** A value of an ARC-56 type, or of one of the AVM's own (AVMUint64, AVMBytes, AVMString). */
export function decodeAs(type: string, v: RawValue): string {
  if (type === 'AVMUint64') return (v.uint ?? 0n).toString();
  const b = v.bytes ?? new Uint8Array();
  if (type === 'AVMString') return printable(b) || b.length === 0 ? JSON.stringify(new TextDecoder().decode(b)) : `0x${toHex(b)}`;
  if (type === 'AVMBytes') return `0x${toHex(b)}`;
  if (type === 'address' && b.length === 32) return algosdk.encodeAddress(b);
  try {
    // An ARC-4 type kept as bytes; a uint64 kept as a native integer.
    if (v.bytes === undefined && v.uint !== undefined) return v.uint.toString();
    return showValue(algosdk.ABIType.from(type).decode(b));
  } catch { return v.uint !== undefined && v.bytes === undefined ? v.uint.toString() : `0x${toHex(b)}`; }
}
/** Each value, under the name its description gives the key, in the order the description lists them, then the rest. */
export function named(values: RawValue[], keys: Record<string, KeyInfo> | undefined): Shown[] {
  const byKey = new Map(Object.entries(keys ?? {}).map(([name, k]) => [k.key, { name, ...k }]));
  const out: Shown[] = values.map((v) => {
    const info = byKey.get(toBase64(v.key));
    const raw = v.bytes !== undefined ? `0x${toHex(v.bytes)}` : (v.uint ?? 0n).toString();
    if (!info) return { name: keyText(v.key), type: v.bytes !== undefined ? 'bytes' : 'uint64', value: v.bytes !== undefined ? (printable(v.bytes) ? JSON.stringify(new TextDecoder().decode(v.bytes)) : raw) : raw, raw };
    return { name: info.name, type: info.valueType, value: decodeAs(info.valueType, v), raw };
  });
  const order = Object.keys(keys ?? {});
  return out.sort((a, b) => { const i = order.indexOf(a.name), j = order.indexOf(b.name); return (i < 0 ? 1e9 : i) - (j < 0 ? 1e9 : j) || a.name.localeCompare(b.name); });
}
/**
 * A box as words. Storage compiled from Solidity lives in boxes of 32-byte words; most of a page
 * is zero, so only the words that are not are listed, by index.
 */
export function words(b: Uint8Array, max = 16): { at: number; hex: string; uint: bigint }[] {
  const out: { at: number; hex: string; uint: bigint }[] = [];
  for (let i = 0; i + 32 <= b.length && out.length < max; i += 32) {
    const w = b.subarray(i, i + 32);
    if (w.some((x) => x !== 0)) out.push({ at: i / 32, hex: toHex(w), uint: BigInt(`0x${toHex(w)}`) });
  }
  return out;
}
