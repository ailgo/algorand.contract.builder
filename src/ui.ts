// What every panel shares: the DOM helper, the output log, and the state of the work.
import { CEILING_DEFAULT } from '../shared/ceiling.ts';
import type { NetworkId } from '../shared/networks.ts';
import { NETWORKS } from '../shared/networks.ts';
import { SOL_DEFAULTS, TS_DEFAULTS, type SolFlags, type TsFlags } from '../shared/flags.ts';
import type { Proof } from '../shared/proof.ts';
import type { Arc56, Artifact, CompileResult, Diagnostic, Health, ModeId } from '../shared/types.ts';
import { showValue } from '../shared/arc4args.ts';
import { MODES, type Mode } from './modes.ts';
import { defaultsOf, print, type Kind, type Opts } from './kinds.ts';
import type { Work } from './store.ts';
import * as wallet from './chain/wallet.ts';

// ── dom ──────────────────────────────────────────────────────────────────────
export type Kid = Node | string | null | undefined | false;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k in el && k !== 'list') (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids) if (kid) el.append(kid);
  return el;
}
export const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
export const short = (a: string): string => (a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);
export const message = (e: unknown): string => {
  const x = e as { message?: string; response?: { body?: { message?: string } }; data?: { type?: string } };
  const m = x?.response?.body?.message || x?.message || String(e);
  if (/cancel|reject|denied|closed/i.test(m) && m.length < 120) return 'cancelled in the wallet';
  return m;
};
export { showValue };

// ── output ───────────────────────────────────────────────────────────────────
export type Level = 'ok' | 'info' | 'warning' | 'error';
export function log(level: Level, text: string, link?: string): void {
  const box = $('log');
  const line = h('div', { class: level }, text);
  if (link) line.append(' ', h('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, 'view'));
  box.append(line);
  box.scrollTop = box.scrollHeight;
}
export async function copy(text: string, what: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); log('info', `${what} copied.`); }
  catch { log('error', `Could not copy ${what}: the browser refused clipboard access.`); }
}
export function download(name: string, data: string | Uint8Array, type: string): void {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function explorer(net: NetworkId, what: 'tx' | 'app' | 'asset' | 'account', id: string): string | undefined {
  const e = NETWORKS[net].explorer;
  return e ? `${e[what]}${id}` : undefined;
}

// ── dialog ───────────────────────────────────────────────────────────────────
export function openDialog(heading: string, body: HTMLElement, wide = false): void {
  const dialog = $<HTMLDialogElement>('dialog');
  dialog.replaceChildren(
    h('div', { class: 'dlg-head' }, h('h2', {}, heading), h('button', { class: 'btn small', type: 'button', onclick: () => dialog.close() }, 'Close')),
    body,
  );
  dialog.classList.toggle('wide', wide);
  if (!dialog.open) dialog.showModal();
}
export const closeDialog = (): void => $<HTMLDialogElement>('dialog').close();

// ── state ────────────────────────────────────────────────────────────────────
export type Panel = 'build' | 'deploy' | 'interact' | 'proofs' | 'txns' | 'faq';
/** An application to call. `solidity` applications take their constructor through __postInit and carry addresses as 32 bytes. */
export type Target = { name: string; network: NetworkId; appId: bigint; arc56: Arc56; compiler: string };
export type Compiled = { source: string; flagsKey: string; mode: ModeId; file: string; result: CompileResult };

export const S = {
  mode: MODES[0] as Mode,
  kindBy: Object.fromEntries(MODES.map((m) => [m.id, m.kinds[0]?.id ?? ''])) as Record<string, string>,
  optsBy: Object.fromEntries(MODES.flatMap((m) => m.kinds.map((k) => [`${m.id}/${k.id}`, defaultsOf(k)]))) as Record<string, Opts>,
  advanced: false,
  advancedSource: '',
  /** The last valid source the form generated. */
  blockSource: '',
  errors: {} as Record<string, string>,
  panel: 'build' as Panel,
  sol: structuredClone(SOL_DEFAULTS) as SolFlags,
  ts: structuredClone(TS_DEFAULTS) as TsFlags,
  compiled: null as Compiled | null,
  compiling: false,
  /** What the last compile said, and of which source: kept when it failed, so Deploy can show why. */
  said: null as { source: string; flagsKey: string; diagnostics: Diagnostic[]; ms: number } | null,
  picked: '',
  health: null as Health | null,
  healthError: '',
  target: null as Target | null,
  /** A proof on screen in place of the work, while the Proofs view is open. */
  viewing: null as { title: string; text: string; language: 'solidity' | 'typescript' } | null,
  /** Set while the work is a copy of a proof's source: Compile then says whether it still is that program. */
  copyOf: null as Proof | null,
  /** A contract imported with the files it imports: the entry is in the editor, the rest are sent with it. */
  imported: null as Imported | null,
  busy: false,
  undo: [] as string[],
};

export const kind = (): Kind | undefined => S.mode.kinds.find((k) => k.id === S.kindBy[S.mode.id]) ?? S.mode.kinds[0];
export const optsKey = (): string => `${S.mode.id}/${kind()?.id ?? ''}`;
export const opts = (): Opts => (S.optsBy[optsKey()] ??= kind() ? defaultsOf(kind()!) : {});
export type Imported = { library: string | null; from: string; entry: string; sources: Record<string, string>; language: 'typescript' | 'solidity' };
const IMPORTED_KEY = 'algorand.contract.builder:imported:v1';
/** Kept in this browser so an imported contract's other files survive a reload. */
export function keepImported(i: Imported | null): void {
  S.imported = i;
  try { if (i) localStorage.setItem(IMPORTED_KEY, JSON.stringify(i)); else localStorage.removeItem(IMPORTED_KEY); } catch { /* private window */ }
}
export function keptImported(): Imported | null {
  try { const v = JSON.parse(localStorage.getItem(IMPORTED_KEY) ?? 'null') as Imported | null; return v && typeof v.entry === 'string' && v.sources && typeof v.sources === 'object' ? v : null; } catch { return null; }
}
export const currentSource = (): string => (S.advanced ? S.advancedSource : S.blockSource);
export const flags = (): Record<string, unknown> => (S.mode.compiler === 'puya-ts' ? { ...S.ts } : { ...S.sol });
export const flagsKey = (): string => JSON.stringify(flags());
/** The file the source is compiled as: the kind's name in block mode, the first contract's name otherwise. */
export function fileName(): string {
  const ext = S.mode.language === 'typescript' ? '.algo.ts' : '.sol';
  if (!S.advanced && kind()) return kind()!.file(opts());
  const m = S.mode.language === 'typescript' ? /\bclass\s+(\w+)/.exec(S.advancedSource) : /\bcontract\s+(\w+)/.exec(S.advancedSource);
  return `${m?.[1] ?? 'Contract'}${ext}`;
}
export const title = (): string => fileName().replace(/\.(sol|algo\.ts)$/, '');
export const fresh = (): boolean => !!S.compiled && S.compiled.source === currentSource() && S.compiled.flagsKey === flagsKey() && S.compiled.mode === S.mode.id;
export const artifact = (): Artifact | undefined => (fresh() ? S.compiled!.result.artifacts.find((a) => a.name === S.picked) ?? S.compiled!.result.artifacts.at(-1) : undefined);
export const work = (): Work => ({ mode: S.mode.id, kind: kind()?.id ?? '', advanced: S.advanced, source: S.advanced ? S.advancedSource : '', opts: opts(), flags: flags() });

/** Regenerates from the options. On invalid options the last valid source of the same kind stays
 * on screen; another kind's source never does. */
let printedFor = '';
export function regenerate(): void {
  if (S.advanced) return;
  const k = kind();
  if (!k) { S.blockSource = ''; S.errors = {}; printedFor = ''; return; }
  const p = print(k, opts());
  S.errors = p.errors;
  const key = `${S.mode.id}/${k.id}`;
  if (p.source) { S.blockSource = p.source; printedFor = key; }
  else if (printedFor !== key) { S.blockSource = `// ${k.label}: fill in the highlighted settings and the source appears here.\n`; printedFor = ''; }
}

// The frame registers how to redraw; panels ask for it without importing the frame.
const draw = { all: (): void => undefined, panel: (): void => undefined, tools: (): void => undefined, persist: (): void => undefined };
export const setDraw = (d: typeof draw): void => { Object.assign(draw, d); };
export const renderAll = (): void => draw.all();
export const renderPanel = (): void => draw.panel();
export const renderTools = (): void => draw.tools();
export const persist = (): void => draw.persist();

export const net = (): NetworkId => wallet.activeNetwork();
/** Set by the frame: moves the code pane to a line. */
export const editorHook = { goto: (_line: number): void => undefined };
/** MainNet is agreed to once per session; the frame owns the dialog that asks. */
const CEILING_KEY = 'algorand.contract.builder:mainnet-ceiling:v1';
/** The most one MainNet send may take from the signing account, in microAlgos. Kept in this browser. */
export const ceiling = {
  get(): bigint { try { const v = localStorage.getItem(CEILING_KEY); return v && /^\d+$/.test(v) ? BigInt(v) : CEILING_DEFAULT; } catch { return CEILING_DEFAULT; } },
  set(v: bigint): void { try { localStorage.setItem(CEILING_KEY, v.toString()); } catch { /* private window */ } },
};
export const mainnet = { agreed: false, ask: (): Promise<boolean> => Promise.resolve(false) };
export { wallet };

/** A labelled text input. */
export function input(label: string, o: { value?: string; placeholder?: string; meta?: string; help?: string; onchange?: (v: string) => void } = {}): { el: HTMLElement; input: HTMLInputElement } {
  const i = h('input', { type: 'text', spellcheck: false, autocomplete: 'off', value: o.value ?? '', placeholder: o.placeholder ?? '' });
  if (o.onchange) i.addEventListener('change', () => o.onchange!(i.value));
  return { input: i, el: h('div', { class: 'field' }, h('label', {}, `${label} `, o.meta ? h('span', { class: 'meta mono' }, o.meta) : null), i, o.help ? h('div', { class: 'help' }, o.help) : null) };
}
export const kv = (k: string, v: Kid): HTMLElement => h('div', { class: 'kv' }, k, typeof v === 'string' ? h('span', { class: 'mono' }, v) : v);
