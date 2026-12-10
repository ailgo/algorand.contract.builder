// Text typed into a form → the value an ARC-4 method takes, and back again for display.
import algosdk from 'algosdk';
import { fromBase64, fromHex, toHex } from './hash.ts';

/** The Solidity address of application `id` under puya-sol: 24 zero bytes, then the id. */
export function appAddress32(id: bigint): Uint8Array {
  const out = new Uint8Array(32);
  new DataView(out.buffer).setBigUint64(24, id);
  return out;
}
/** If these 32 bytes are an application's Solidity address, its id. */
export function appIdOf(pk: Uint8Array): bigint | null {
  if (pk.length !== 32 || pk.subarray(0, 24).some((b) => b) || pk.subarray(24).every((b) => !b)) return null;
  return new DataView(pk.buffer, pk.byteOffset + 24, 8).getBigUint64(0);
}

function bytesOf(text: string, exact?: number): Uint8Array {
  const t = text.trim();
  const b = /^0x/i.test(t) ? fromHex(t) : t.startsWith('b64:') ? fromBase64(t.slice(4)) : new TextEncoder().encode(text);
  if (exact !== undefined && b.length !== exact) throw new Error(`${exact} bytes, as 0x… hex or b64:…`);
  return b;
}
function uintOf(v: unknown, bits: number): bigint {
  const s = typeof v === 'string' ? v.trim().replace(/_/g, '') : String(v);
  if (!/^(0x[0-9a-fA-F]+|\d+)$/.test(s)) throw new Error('a whole number');
  const n = BigInt(s);
  if (n >= 1n << BigInt(bits)) throw new Error(`does not fit in ${bits} bits`);
  return n;
}
function addressOf(v: unknown): string {
  const s = String(v).trim();
  const app = /^app:(\d+)$/.exec(s);
  if (app) return algosdk.encodeAddress(appAddress32(BigInt(app[1])));
  if (!algosdk.isValidAddress(s)) throw new Error('an Algorand address (58 characters), or app:<id> for an application');
  return s;
}

function convert(type: algosdk.ABIType, v: unknown): algosdk.ABIValue {
  if (type instanceof algosdk.ABIUintType) return uintOf(v, type.bitSize);
  if (type instanceof algosdk.ABIUfixedType) return uintOf(v, type.bitSize);
  if (type instanceof algosdk.ABIAddressType) return addressOf(v);
  if (type instanceof algosdk.ABIBoolType) {
    if (v === true || v === 'true') return true;
    if (v === false || v === 'false') return false;
    throw new Error('true or false');
  }
  if (type instanceof algosdk.ABIByteType) return Number(uintOf(v, 8));
  if (type instanceof algosdk.ABIStringType) return String(v);
  if (type instanceof algosdk.ABIArrayStaticType || type instanceof algosdk.ABIArrayDynamicType) {
    const fixed = type instanceof algosdk.ABIArrayStaticType ? type.staticLength : undefined;
    if (type.childType instanceof algosdk.ABIByteType && typeof v === 'string') return bytesOf(v, fixed);
    if (!Array.isArray(v)) throw new Error('a JSON list, for example ["…", "…"]');
    if (fixed !== undefined && v.length !== fixed) throw new Error(`a list of exactly ${fixed}`);
    return v.map((x) => convert(type.childType, x));
  }
  if (type instanceof algosdk.ABITupleType) {
    if (!Array.isArray(v) || v.length !== type.childTypes.length) throw new Error(`a JSON list of ${type.childTypes.length} values`);
    return v.map((x, i) => convert(type.childTypes[i], x));
  }
  throw new Error(`type ${type.toString()} is not supported here`);
}

const REFERENCE = new Set(['account', 'asset', 'application']);
/** Parses what was typed for one argument of ARC-4 type `type`. */
export function parseArg(type: string, text: string): algosdk.ABIValue {
  if (type === 'account') return addressOf(text);
  if (type === 'asset' || type === 'application') return uintOf(text, 64);
  const abi = algosdk.ABIType.from(type);
  const scalar = !(abi instanceof algosdk.ABITupleType) && !((abi instanceof algosdk.ABIArrayStaticType || abi instanceof algosdk.ABIArrayDynamicType) && !(abi.childType instanceof algosdk.ABIByteType));
  if (scalar) return convert(abi, abi instanceof algosdk.ABIStringType ? text : text.trim());
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw new Error('JSON, for example ["…", "…"]; write large numbers as strings'); }
  return convert(abi, json);
}
export const isReference = (type: string): boolean => REFERENCE.has(type);
export const isTxnType = (type: string): boolean => ['txn', 'pay', 'keyreg', 'acfg', 'axfer', 'afrz', 'appl'].includes(type);

/** One argument of a logic signature, as the bytes the program reads. */
export function encodeLsigArg(type: string, text: string): Uint8Array {
  return algosdk.ABIType.from(type).encode(parseArg(type, text));
}

export function showValue(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (typeof v === 'bigint') return v.toString();
  if (v instanceof Uint8Array) return `0x${toHex(v)}`;
  if (Array.isArray(v)) return `[${v.map(showValue).join(', ')}]`;
  if (typeof v === 'string') {
    if (algosdk.isValidAddress(v)) { const id = appIdOf(algosdk.decodeAddress(v).publicKey); if (id !== null) return `${v} (application ${id})`; }
    return v;
  }
  if (typeof v === 'object') return JSON.stringify(v, (_k, x: unknown) => (typeof x === 'bigint' ? x.toString() : x));
  return String(v);
}
