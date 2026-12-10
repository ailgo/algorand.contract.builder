// Proofs: sources pinned to the programs they compile to. Nothing in a proof file is trusted:
// the check is a fresh compile on this machine, compared hash by hash.
import { checkProof, isProof, type Check, type Proof } from '../../shared/proof.ts';
import { compileSol, compileTs } from '../companion.ts';
import { modeById } from '../modes.ts';
import { pushHistory } from '../store.ts';
import { S, h, kv, log, message, openDialog, renderAll, renderPanel, title, work } from '../ui.ts';

type Entry = { id: string; title: string; about: string; mode: string };
let index: Entry[] | null = null;
let indexError = '';
let open: Proof | null = null;
let checked: { id: string; check: Check } | null = null;
let checking = false;

async function loadIndex(): Promise<void> {
  try {
    const r = await fetch('proofs/index.json');
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    index = await r.json() as Entry[];
  } catch (e) { index = []; indexError = message(e); }
  renderPanel();
}
async function openProof(id: string): Promise<void> {
  try {
    const r = await fetch(`proofs/${id}.json`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const p: unknown = await r.json();
    if (!isProof(p)) throw new Error('not a proof file');
    show(p);
  } catch (e) { log('error', `The proof did not load: ${message(e)}`); }
}
function show(p: Proof): void {
  open = p; checked = null;
  S.viewing = { title: `${p.title} · ${p.entry}`, text: p.sources[p.entry] ?? '', language: p.entry.endsWith('.ts') ? 'typescript' : 'solidity' };
  renderPanel();
}

async function verify(p: Proof): Promise<void> {
  if (checking) return;
  checking = true; renderPanel();
  log('info', `Compiling "${p.title}" from its source to compare…`);
  try {
    const req = { sources: p.sources, entry: p.entry, flags: p.flags };
    const result = await (p.toolchain.compiler === 'puya-ts' ? compileTs(req) : compileSol(req));
    for (const d of result.diagnostics) if (d.severity === 'error') log('error', d.message);
    const check = checkProof(p, result);
    checked = { id: p.id, check };
    if (check.ok) log('ok', `"${p.title}": proven. ${check.programs.length} program${check.programs.length === 1 ? '' : 's'} compiled from the source on screen match the pinned hashes.`);
    else log(check.sameCompiler ? 'error' : 'warning', `"${p.title}": not proven. ${check.sameCompiler ? 'The source does not compile to the pinned programs.' : check.compilerNote}`);
  } catch (e) { log('error', message(e)); }
  checking = false; renderPanel();
}

function copyOut(p: Proof): void {
  pushHistory(work(), title());
  S.mode = modeById(p.mode);
  S.advanced = true;
  S.advancedSource = p.sources[p.entry] ?? '';
  S.copyOf = p;
  S.viewing = null;
  S.compiled = null;
  S.panel = 'build';
  log('info', `A copy of ${p.entry} is in the editor. Compile it to deploy it; the page will say whether it is still the pinned program.`);
  renderAll();
}

export function proofsPanel(): HTMLElement[] {
  const body = h('div', { class: 'panel-body' });
  if (index === null) { void loadIndex(); body.append(h('p', { class: 'help' }, 'Loading…')); return [body]; }
  const file = h('input', { type: 'file', accept: '.json,application/json' });
  file.addEventListener('change', () => void (async () => {
    try { const p: unknown = JSON.parse(await file.files![0].text()); if (!isProof(p)) throw new Error('That file is not a proof.'); show(p); } catch (e) { log('error', message(e)); }
  })());
  if (!open) {
    body.append(
      h('div', { class: 'group' }, h('h3', {}, 'Proven sources'),
        h('p', { class: 'note' }, 'Each of these is a source pinned to the exact programs it compiles to. Open one to read it, check it on your own machine, and deploy a copy.'),
        indexError ? h('p', { class: 'help' }, `The list did not load (${indexError}).`) : null,
        h('div', { class: 'list' }, ...index.map((e) => h('button', { class: 'item', type: 'button', onclick: () => void openProof(e.id) }, h('span', { class: 'name' }, e.title), h('span', { class: 'meta' }, modeById(e.mode).short), h('span', { class: 'meta' }, e.about))))),
      h('div', { class: 'group' }, h('h3', {}, 'A proof file'), h('p', { class: 'help', style: 'margin-bottom:8px' }, 'The Deploy view writes one for anything you compile. Load one here to check it.'), file));
    return [body];
  }
  const p = open;
  const c = checked?.id === p.id ? checked.check : null;
  body.append(...[
    h('div', { class: 'group' }, h('h3', {}, p.title),
      h('p', { class: 'note' }, p.about),
      kv('Mode', modeById(p.mode).label), kv('Entry', p.entry),
      kv('Compiler', `${p.toolchain.compiler} ${p.toolchain.version.slice(0, 12)}${p.toolchain.solc ? ` · solc ${p.toolchain.solc}` : ''}${p.toolchain.puya ? ` · Puya ${p.toolchain.puya}` : ''}`),
      kv('Options', JSON.stringify(p.flags)),
      p.provenance ? kv('From', p.provenance) : null,
      h('div', { class: 'row', style: 'margin-top:10px;flex-wrap:wrap' },
        h('button', { class: 'btn primary', type: 'button', disabled: checking, onclick: () => void verify(p) }, checking ? 'Compiling…' : 'Prove it here'),
        h('button', { class: 'btn', type: 'button', onclick: () => copyOut(p) }, 'Open a copy'),
        h('button', { class: 'link', type: 'button', onclick: () => { open = null; S.viewing = null; renderPanel(); } }, 'back to the list'))),
    h('div', { class: 'group' }, h('h3', {}, 'Pinned programs'),
      c && !c.sameCompiler ? h('div', { class: 'notice', style: 'margin:0 0 8px' }, c.compilerNote) : null,
      ...p.programs.map((g) => {
        const v = c?.programs.find((x) => x.contract === g.contract && x.file === g.file);
        return h('div', { class: 'kv' }, `${g.contract} ${g.file}`, h('span', { class: 'mono', style: 'word-break:break-all' }, g.sha256), h('span', { class: v ? (v.ok ? 'ok' : 'err') : 'meta' }, v ? (v.ok ? '✓ proven' : `✗ got ${v.got ?? 'nothing'}`) : `${g.size} bytes`));
      })),
    Object.keys(p.sources).length > 1 ? h('div', { class: 'group' }, h('h3', {}, 'Files'), ...Object.keys(p.sources).map((f) => h('button', { class: 'item', type: 'button', onclick: () => { S.viewing = { title: `${p.title} · ${f}`, text: p.sources[f], language: f.endsWith('.ts') ? 'typescript' : 'solidity' }; renderPanel(); } }, h('span', { class: 'name mono' }, f)))) : null,
    p.docs?.length ? h('div', { class: 'group' }, h('h3', {}, 'Documents'), ...p.docs.map((d) => h('button', { class: 'item', type: 'button', onclick: () => openDialog(d.title, h('div', { class: 'dlg-body' }, h('pre', { class: 'doc' }, d.content)), true) }, h('span', { class: 'name' }, d.title)))) : null,
    p.record?.length ? h('div', { class: 'group' }, h('h3', {}, 'Said to be live at'), h('p', { class: 'help' }, 'As the proof\'s author says. Open the application in the Call view and compare it with the chain.'), ...p.record.map((r) => kv(r.network, `${r.appId ? `application ${r.appId}` : r.address ?? ''}${r.note ? ` · ${r.note}` : ''}`))) : null,
  ].filter((x): x is HTMLDivElement => !!x));
  return [body];
}
