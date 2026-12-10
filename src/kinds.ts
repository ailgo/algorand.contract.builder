// A kind is one thing the form can build: its options, the fields that edit them, and the
// function that prints its source. Modes (src/modes.ts) group kinds by what they compile to.

export type Choice = [label: string, value: string | boolean];
export type Field = {
  key: string; // dotted for nested options (info.license)
  label: string;
  group: string;
  type: 'text' | 'number' | 'bool' | 'select';
  choices?: Choice[];
  help?: string;
};
export type Opts = Record<string, unknown>;
/** What deploying this kind costs beyond the ordinary, so the deploy panel can start from the right numbers. */
export type Hints = { fundMicroAlgos?: number; innerTxns?: number; note?: string };
export type Kind = {
  id: string; label: string;
  /** The file the source is compiled as. */
  file: (o: Opts) => string;
  api: { print: (o: never) => string; defaults: object };
  fields: Field[];
  hints?: (o: Opts) => Hints;
  /** A document served by this site that explains the kind. */
  doc?: string;
  about?: string;
  /** Settings that fill what the defaults leave empty on purpose: for tests and the shipped proofs. */
  sample?: Opts;
};

export const text = (group: string, key: string, label: string, help?: string): Field => ({ key, label, group, type: 'text', help });
export const num = (group: string, key: string, label: string, help?: string): Field => ({ key, label, group, type: 'number', help });
export const bool = (group: string, key: string, label: string, help?: string): Field => ({ key, label, group, type: 'bool', help });
export const pick = (group: string, key: string, label: string, choices: Choice[], help?: string): Field => ({ key, label, group, type: 'select', choices, help });
export const license: Field = text('Info', 'info.license', 'License', 'SPDX identifier written on the first line.');

/** Invalid options: one message per field, keyed by the last part of the field's key. */
export class OptionsError extends Error {
  messages: Record<string, string>;
  constructor(messages: Record<string, string>) { super('Invalid options'); this.messages = messages; }
}

const RESERVED = new Set(['address', 'contract', 'mapping', 'struct', 'enum', 'event', 'error', 'function', 'LogicSig', 'Asset', 'Txn', 'Group', 'Global', 'Account', 'Crypto', 'Bits', 'Scratch', 'ARC4', 'Contract', 'class']);
/** Collects option errors; throws them together. */
export class Check {
  errors: Record<string, string> = {};
  name(v: unknown, key = 'name'): string {
    const s = String(v ?? '');
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(s) || RESERVED.has(s)) this.errors[key] = 'An identifier: letters, digits and underscores, not starting with a digit.';
    return s;
  }
  license(o: { info?: { license?: string } }): string {
    const s = o.info?.license ?? '';
    if (!/^[A-Za-z0-9.+-]+$/.test(s)) this.errors.license = 'An SPDX identifier.';
    return s;
  }
  /** A whole number from min to max (inclusive), given as a number or as digits. */
  uint(v: unknown, key: string, max: bigint, min = 0n): bigint {
    const s = String(v ?? '').trim().replace(/_/g, '');
    if (!/^\d+$/.test(s)) { this.errors[key] = 'A whole number.'; return 0n; }
    const n = BigInt(s);
    if (n < min || n > max) this.errors[key] = `From ${min} to ${max}.`;
    return n;
  }
  /** Text that will sit inside a double-quoted literal. */
  str(v: unknown, key: string, maxBytes: number, required = true): string {
    const s = String(v ?? '');
    if (required && !s) this.errors[key] = 'Required.';
    else if (new TextEncoder().encode(s).length > maxBytes) this.errors[key] = `At most ${maxBytes} bytes.`;
    else if (/["\\\n\r]/.test(s) || /[^\x20-\x7e]/.test(s)) this.errors[key] = 'Printable ASCII, without quotes or backslashes.';
    return s;
  }
  hex(v: unknown, key: string, bytes: number): string {
    const s = String(v ?? '').trim().replace(/^0x/, '').toLowerCase();
    if (!new RegExp(`^[0-9a-f]{${bytes * 2}}$`).test(s)) this.errors[key] = `${bytes} bytes of hex.`;
    return s;
  }
  oneOf<T extends string>(v: unknown, key: string, allowed: readonly T[]): T {
    if (!allowed.includes(v as T)) this.errors[key] = 'Choose one.';
    return v as T;
  }
  done(): void { if (Object.keys(this.errors).length) throw new OptionsError(this.errors); }
}

export const U64 = (1n << 64n) - 1n;

export const defaultsOf = (k: Kind): Opts => structuredClone(k.api.defaults) as Opts;
export const sampleOf = (k: Kind): Opts => ({ ...defaultsOf(k), ...k.sample });
export function getOpt(o: Opts, key: string): unknown {
  return key.split('.').reduce<unknown>((v, part) => (v && typeof v === 'object' ? (v as Opts)[part] : undefined), o);
}
export function setOpt(o: Opts, key: string, value: unknown): void {
  const parts = key.split('.');
  let at = o;
  for (const part of parts.slice(0, -1)) at = (at[part] ??= {}) as Opts;
  at[parts[parts.length - 1]] = value;
}

export type Printed = { source: string; errors: Record<string, string> };
/** Generates the source. Invalid options come back as per-field messages, never as a throw. */
export function print(k: Kind, o: Opts): Printed {
  try {
    return { source: k.api.print(o as never), errors: {} };
  } catch (e) {
    if (e instanceof OptionsError) return { source: '', errors: e.messages };
    return { source: '', errors: { '': e instanceof Error ? e.message : String(e) } };
  }
}
