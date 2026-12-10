// Inputs for a list of ARC-4 arguments, and the values read back from them.
import type algosdk from 'algosdk';
import { parseArg } from '../../shared/arc4args.ts';
import { h, message, wallet } from '../ui.ts';

const HINT: Record<string, string> = { address: '58-character address, or app:<id>', string: 'text', bool: 'true or false', 'byte[]': '0x… hex, b64:…, or text' };
function hint(type: string): string {
  if (HINT[type]) return HINT[type];
  if (/^uint\d+$/.test(type)) return 'whole number';
  if (/^byte\[\d+\]$/.test(type)) return '0x… hex';
  if (type.endsWith(']') || type.startsWith('(')) return 'JSON, for example ["…", "…"]';
  return type;
}
export type ArgInputs = { el: HTMLElement; read: () => algosdk.ABIValue[]; empty: boolean };
export function argInputs(args: { name?: string; type: string; desc?: string }[]): ArgInputs {
  const rows = args.map((a, i) => {
    const me = h('button', { class: 'link', type: 'button', hidden: !(a.type === 'address' || a.type === 'account') }, 'me');
    const field = h('input', { type: 'text', spellcheck: false, autocomplete: 'off', placeholder: hint(a.type) });
    me.addEventListener('click', () => { const w = wallet.account(); if (w) field.value = w; });
    return { a, field, el: h('div', { class: 'field' }, h('label', {}, `${a.name || `arg${i}`} `, h('span', { class: 'meta mono' }, a.type), ' ', me), field, a.desc ? h('div', { class: 'help' }, a.desc) : null) };
  });
  return {
    empty: !rows.length,
    el: h('div', {}, ...rows.map((r) => r.el)),
    read: () => rows.map((r, i) => {
      try { return parseArg(r.a.type, r.field.value); }
      catch (e) { throw new Error(`${r.a.name || `argument ${i}`}: ${message(e)}`); }
    }),
  };
}
