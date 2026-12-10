// Build: the form (or the free editor), the compiler's options, and Compile.
import { NETWORKS } from '../../shared/networks.ts';
import { ROUND_SECONDS, roundDate, statusOf } from '../chain/algod.ts';
import { DIVERGENCES, SOL_DEFAULTS, flagsForMode, type SolFlags } from '../../shared/flags.ts';
import { lintLsig } from '../../shared/lint.ts';
import { checkProof } from '../../shared/proof.ts';
import type { CompileRequest } from '../../shared/types.ts';
import { compileSol, compileTs } from '../companion.ts';
import { getOpt, setOpt, type Field, type Opts } from '../kinds.ts';
import { isLsig } from '../modes.ts';
import { pushHistory } from '../store.ts';
import { S, currentSource, fileName, flags, flagsKey, h, kind, log, message, opts, persist, regenerate, renderAll, renderPanel, renderTools, title, work, $  , net } from '../ui.ts';
import { asaPanel } from './asa.ts';

function remember(): void {
  S.undo.push(JSON.stringify(opts()));
  if (S.undo.length > 100) S.undo.shift();
}

function fieldRow(f: Field, o: Opts, errEls: Map<string, HTMLElement>): HTMLElement {
  const value = getOpt(o, f.key);
  const id = `f-${f.key}`;
  const err = h('div', { class: 'err', hidden: true });
  errEls.set(f.key.split('.').pop()!, err);
  const change = (v: unknown): void => { remember(); setOpt(o, f.key, v); regenerate(); persist(); paintErrors(errEls); renderTools(); syncSource(); };
  const help = f.help ? h('div', { class: 'help' }, f.help) : null;
  if (f.type === 'bool') {
    return h('div', { class: 'field' }, h('label', { class: 'check' },
      h('input', { type: 'checkbox', id, checked: !!value, onchange: (e: Event) => change((e.target as HTMLInputElement).checked) }), f.label), help, err);
  }
  if (f.type === 'select') {
    const choices = f.choices!;
    const at = Math.max(0, choices.findIndex(([, v]) => v === value));
    return h('div', { class: 'field' }, h('label', { for: id }, f.label),
      h('select', { id, onchange: (e: Event) => change(choices[(e.target as HTMLSelectElement).selectedIndex][1]) },
        ...choices.map(([label], i) => h('option', { selected: i === at }, label))), help, err);
  }
  // A field that takes a round says where the network is now and what day the round falls on.
  const clock = /round$/i.test(f.key) ? h('div', { class: 'help mono' }) : null;
  const tell = (v: string): void => {
    if (!clock) return;
    const now = statusOf(net())?.round;
    if (!now) { clock.textContent = `${NETWORKS[net()].label}'s current round is not known yet.`; return; }
    let text = `${NETWORKS[net()].label} is at round ${now}.`;
    if (/^\d+$/.test(v.trim())) {
      const r = BigInt(v.trim());
      const when = roundDate(net(), r);
      text += r <= now ? ' That round has passed: a program ending there approves nothing.' : when ? ` Round ${r} is around ${when.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}, at ${ROUND_SECONDS} seconds a round.` : '';
    }
    clock.textContent = text;
    clock.classList.toggle('warn', /has passed/.test(text));
  };
  tell(value === undefined || value === null ? '' : String(value));
  return h('div', { class: 'field' }, h('label', { for: id }, f.label),
    h('input', {
      type: 'text', id, value: value === undefined || value === null ? '' : String(value), inputmode: f.type === 'number' ? 'decimal' : undefined, spellcheck: false, autocomplete: 'off',
      oninput: (e: Event) => { const v = (e.target as HTMLInputElement).value; change(v); tell(v); },
    }), help, clock, err);
}
function paintErrors(errEls: Map<string, HTMLElement>): void {
  for (const [key, el] of errEls) {
    const msg = S.errors[key];
    el.hidden = !msg;
    el.textContent = msg ?? '';
    el.parentElement?.classList.toggle('bad', !!msg);
  }
  const general = $('general-error');
  if (general) { general.hidden = !S.errors['']; general.textContent = S.errors[''] ?? ''; }
}
/** The editor shows the work; the frame owns the editor, so ask it to put the text back. */
let syncSource: () => void = () => undefined;
export const setSyncSource = (f: () => void): void => { syncSource = f; };

function select<T extends string | number>(label: string, value: T, choices: [string, T][], set: (v: T) => void, help?: string): HTMLElement {
  return h('div', { class: 'field' }, h('label', {}, label),
    h('select', { onchange: (e: Event) => { set(choices[(e.target as HTMLSelectElement).selectedIndex][1]); persist(); renderPanel(); } },
      ...choices.map(([l, v]) => h('option', { selected: v === value }, l))),
    help ? h('div', { class: 'help' }, help) : null);
}

function budgetText(f: SolFlags): string { return Object.entries(f.ensureBudget).map(([k, v]) => `${k}:${v}`).join(', '); }
function readBudget(text: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of text.split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = /^([A-Za-z_]\w*(?:\([\w,\[\]]*\))?)\s*:\s*(\d+)$/.exec(part);
    if (!m) throw new Error(`"${part}" is not function:budget`);
    out[m[1]] = Number(m[2]);
  }
  return out;
}

function compilerOptions(): HTMLElement | null {
  if (S.mode.compiler === 'puya-ts') {
    return h('details', { class: 'group' }, h('summary', {}, 'Compiler options'),
      select('Optimization', S.ts.optimizationLevel, [['0 · none', 0], ['1 · normal', 1], ['2 · intensive', 2]], (v) => { S.ts.optimizationLevel = v; }));
  }
  if (S.mode.compiler !== 'puya-sol') return null;
  const f = S.sol;
  const lsig = isLsig(S.mode.id);
  const changed = JSON.stringify(flagsForMode(S.mode.id, f)) !== JSON.stringify(flagsForMode(S.mode.id, SOL_DEFAULTS));
  const budgetErr = h('div', { class: 'err', hidden: true });
  const body: (HTMLElement | null)[] = [
    select('Optimization', f.optimizationLevel, [['0 · none', 0], ['1 · normal', 1], ['2 · intensive (default)', 2]], (v) => { f.optimizationLevel = v; }, 'Level 2 gives the smallest program and takes longest. Programs compiled at different levels are different programs.'),
    select('Revert strings', f.revertStrings, [['Keep (default)', 'default'], ['Strip', 'strip']], (v) => { f.revertStrings = v; }, lsig ? 'A logic signature cannot log, so require with a message compiles only when strings are stripped.' : 'Stripped, a failed require gives no reason; the program is smaller.'),
  ];
  if (!lsig) {
    body.push(
      select('Storage slots', f.storageHash, [['keccak (default, solc\'s slot numbers)', 'keccak'], ['sha256 (cheaper per key)', 'sha256']], (v) => { f.storageHash = v; }),
      h('div', { class: 'field' }, h('label', {}, 'Ensure budget'),
        h('input', { type: 'text', spellcheck: false, autocomplete: 'off', value: budgetText(f), placeholder: 'aye:2000, execute:1400',
          onchange: (e: Event) => { try { f.ensureBudget = readBudget((e.target as HTMLInputElement).value); budgetErr.hidden = true; persist(); renderPanel(); } catch (x) { budgetErr.hidden = false; budgetErr.textContent = message(x); } } }),
        h('div', { class: 'help' }, 'function:opcodes, separated by commas. A call gets 700 opcodes; a function named here buys more as it starts, by inner transactions the caller\'s fee pays for.'), budgetErr),
      h('details', {}, h('summary', { class: 'help' }, `EVM behaviour to accept as different (${f.allowDivergence.length})`),
        h('div', { class: 'help', style: 'margin:6px 0' }, 'Where the AVM cannot do what the EVM does, the compiler stops unless the difference is accepted by name.'),
        ...DIVERGENCES.map(([name, accepts]) => h('label', { class: 'check', title: accepts },
          h('input', { type: 'checkbox', checked: f.allowDivergence.includes(name), onchange: (e: Event) => { f.allowDivergence = (e.target as HTMLInputElement).checked ? [...f.allowDivergence, name].sort() : f.allowDivergence.filter((d) => d !== name); persist(); renderPanel(); } }),
          h('span', {}, h('span', { class: 'mono' }, name), ' ', h('span', { class: 'help' }, accepts))))),
      h('details', {}, h('summary', { class: 'help' }, 'Call interface'),
        select('ABI', f.contractAbi, [['ARC-4 (default)', 'arc4'], ['EVM selectors and calldata', 'evm']], (v) => { f.contractAbi = v; }, 'Under the EVM profile an address is 160 bits and callers send keccak selectors. This page deploys and calls ARC-4 applications only; an EVM-profile build is for your own tooling.'),
        select('Events', f.events, [['ARC-28 (default)', 'arc28'], ['EVM topics and data', 'evm']], (v) => { f.events = v; })),
    );
  }
  return h('details', { class: 'group', open: changed }, h('summary', {}, `Compiler options${changed ? ' · changed' : ''}`), ...body,
    changed ? h('button', { class: 'link', type: 'button', onclick: () => { S.sol = structuredClone(SOL_DEFAULTS); persist(); renderPanel(); } }, 'reset to defaults') : null);
}

function companionNote(): HTMLElement | null {
  if (S.healthError) return h('div', { class: 'notice', style: 'margin:0 0 10px' }, S.healthError);
  const hl = S.health;
  if (!hl) return null;
  const need = S.mode.compiler;
  if (need === 'puya-sol' && !hl.puyaSol) return h('div', { class: 'notice', style: 'margin:0 0 10px' }, 'puya-sol is not built on this machine, so Solidity cannot be compiled yet. In the repository, run "npm run toolchain".');
  if (need === 'puya-sol' && hl.puyaSol && !hl.puyaSol.pinned) return h('div', { class: 'notice', style: 'margin:0 0 10px' }, 'The compiler on this machine is not the pinned one. What it produces will not match the shipped proofs.');
  if (need === 'puya-ts' && !hl.puyaTs) return h('div', { class: 'notice', style: 'margin:0 0 10px' }, 'puya-ts is not installed, so Algorand TypeScript cannot be compiled yet. In the repository, run "npm install".');
  return null;
}

function compileButton(): HTMLElement {
  return h('div', { class: 'panel-foot' }, h('button', { class: 'btn primary', type: 'button', disabled: S.compiling, onclick: () => void runCompile() }, S.compiling ? 'Compiling…' : 'Compile'));
}

function modeGroup(): HTMLElement {
  return h('div', { class: 'group' }, h('h3', {}, S.mode.label),
    h('p', { class: 'note' }, S.mode.about),
    h('details', {}, h('summary', { class: 'help' }, 'What this mode cannot do'), h('ul', { class: 'help', style: 'margin:6px 0 0 18px' }, ...S.mode.limits.map((l) => h('li', {}, l)))));
}

export function buildPanel(): HTMLElement[] {
  if (S.mode.id === 'asa') return asaPanel();
  const body = h('div', { class: 'panel-body' }, companionNote(), modeGroup());
  if (S.advanced) {
    const c = S.copyOf;
    const im = S.imported;
    body.append(im
      ? h('div', { class: 'group' }, h('h3', {}, 'Imported'),
        h('p', { class: 'note' }, `${im.from}${im.library ? ` from ${im.library}` : ' from this computer'}. The original is untouched: this is a copy in your editor.`),
        Object.keys(im.sources).length > 1 ? h('div', {}, h('p', { class: 'help', style: 'margin:6px 0 4px' }, 'Sent with it, as imported:'),
          ...Object.keys(im.sources).filter((f) => f !== im.entry).map((f) => h('button', { class: 'item', type: 'button', onclick: () => { S.viewing = { title: f, text: im.sources[f], language: im.language }; renderPanel(); } }, h('span', { class: 'name mono' }, f), h('span', { class: 'meta' }, 'view')))) : null,
        h('p', { class: 'help', style: 'margin-top:6px' }, 'Compile builds it with the options below; Deploy and Call work as for any compile.'))
      : c
      ? h('div', { class: 'group' }, h('h3', {}, 'Editing a copy'),
        h('p', { class: 'note' }, `${c.entry} from "${c.title}". The pinned source is untouched: this is a copy in your editor.`),
        h('p', { class: 'help' }, 'Compile builds it with the proof\'s options, then says whether it still compiles to the pinned programs.'))
      : h('div', { class: 'group' }, h('h3', {}, 'Advanced mode'),
        h('p', { class: 'note' }, S.mode.language === 'typescript'
          ? 'The editor is yours. One file, importing from @algorandfoundation/algorand-typescript.'
          : 'The editor is yours. One file. import {…} from "libs/AVM.sol" resolves to the compiler\'s own library, which is the only copy treated as AVM operations.'),
        h('p', { class: 'help' }, 'Switch Advanced off, or pick a kind above, to return to the form. Your text is saved to History first.')));
  } else {
    const k = kind();
    if (k) {
      const o = opts();
      const errEls = new Map<string, HTMLElement>();
      const groups = new Map<string, HTMLElement>();
      body.append(h('div', { class: 'err', id: 'general-error', hidden: true }));
      if (k.about) body.append(h('p', { class: 'help', style: 'margin:0 0 10px' }, k.about));
      for (const f of k.fields) {
        let g = groups.get(f.group);
        if (!g) { g = h('div', { class: 'group' }, h('h3', {}, f.group)); groups.set(f.group, g); body.append(g); }
        g.append(fieldRow(f, o, errEls));
      }
      if (k.doc) body.append(h('div', { class: 'group' }, h('h3', {}, 'Document'), h('a', { class: 'btn small', href: k.doc, target: '_blank', rel: 'noopener' }, 'Read the document')));
      queueMicrotask(() => paintErrors(errEls));
    }
  }
  if (isLsig(S.mode.id)) {
    const lint = lintLsig(currentSource(), S.sol.revertStrings);
    body.append(h('div', { class: 'group' }, h('h3', {}, 'What this program leaves open'),
      lint.length ? h('ul', { class: 'err', style: 'margin:0 0 0 18px' }, ...lint.map((l) => h('li', {}, l.message)))
        : h('p', { class: 'help' }, 'It checks the transaction type, the fee, rekeying and closing. That is the least a program must check; whether it checks enough is for you to read.')));
  }
  const co = compilerOptions();
  if (co) body.append(co);
  return [body, compileButton()];
}

export function compileRequest(): CompileRequest {
  const file = fileName();
  const c = S.advanced ? S.copyOf : null;
  if (c) return { sources: { ...c.sources, [c.entry]: currentSource() }, entry: c.entry, flags: c.flags };
  const i = S.advanced ? S.imported : null;
  if (i) return { sources: { ...i.sources, [i.entry]: currentSource() }, entry: i.entry, flags: S.mode.compiler === 'puya-ts' ? flags() : { ...flagsForMode(S.mode.id, S.sol) } };
  return { sources: { [file]: currentSource() }, entry: file, flags: S.mode.compiler === 'puya-ts' ? flags() : { ...flagsForMode(S.mode.id, S.sol) } };
}

export async function runCompile(o: { stay?: boolean; quiet?: boolean } = {}): Promise<boolean> {
  if (S.compiling) return false;
  const source = currentSource();
  if (!source.trim()) { log('error', 'Nothing to compile: the editor is empty.'); return false; }
  if (!S.advanced && Object.keys(S.errors).length) { log('error', 'Fix the highlighted options first; the source shown is the last valid one.'); return false; }
  S.compiling = true; renderPanel();
  if (!o.quiet) log('info', `Compiling with ${S.mode.compiler}…`);
  let ok = false;
  try {
    const req = compileRequest();
    const result = await (S.mode.compiler === 'puya-ts' ? compileTs(req) : compileSol(req));
    S.said = { source, flagsKey: flagsKey(), diagnostics: result.diagnostics, ms: result.ms };
    for (const d of result.diagnostics) if (!o.quiet || d.severity === 'error') log(d.severity, d.message);
    if (!result.ok) {
      S.compiled = null;
      if (!result.diagnostics.some((d) => d.severity === 'error')) log('error', 'It compiled, and the file has no contract to deploy.');
    } else {
      S.compiled = { source, flagsKey: flagsKey(), mode: S.mode.id, file: req.entry, result };
      S.picked = result.artifacts.at(-1)!.name;
      pushHistory(work(), title());
      const t = result.toolchain;
      log('ok', `Compiled ${result.artifacts.map((a) => `${a.name} (${a.kind === 'app' ? `${a.totalSize} bytes` : `${a.program.size} bytes`})`).join(', ')} in ${(result.ms / 1000).toFixed(1)}s with ${t?.compiler} ${t?.version.slice(0, 8)}${t?.puya ? ` · Puya ${t.puya}` : ''}.`);
      const wantLsig = isLsig(S.mode.id);
      for (const a of result.artifacts) {
        if (wantLsig && a.kind !== 'lsig') log('warning', `${a.name} is an application, not a logic signature: a logic signature inherits LogicSig. Deploy it from the Application mode.`);
        if (!wantLsig && a.kind === 'lsig') log('warning', `${a.name} is a logic signature. Use it from one of the Logic signature modes.`);
        if (a.overLimit) log('error', `${a.name} is over the size limit. It compiled, and no network will accept it.`);
      }
      if (S.advanced && S.copyOf) {
        const check = checkProof(S.copyOf, result);
        if (!check.sameCompiler) log('warning', `${check.compilerNote} A difference below may be the compiler's, not yours.`);
        for (const p of check.programs) log(p.ok ? 'ok' : 'warning', p.ok ? `${p.contract} ${p.file}: unchanged, ${p.sha256}.` : `${p.contract} ${p.file}: changed. It is ${p.got ?? 'missing'}, not the pinned ${p.sha256}. This is now your program.`);
      }
      ok = true;
      if (!o.stay) S.panel = 'deploy';
    }
  } catch (e) {
    S.compiled = null;
    S.said = { source, flagsKey: flagsKey(), diagnostics: [{ severity: 'error', message: message(e) }], ms: 0 };
    log('error', message(e));
  }
  S.compiling = false;
  renderAll();
  return ok;
}
