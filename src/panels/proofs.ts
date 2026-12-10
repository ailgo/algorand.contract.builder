// Proofs: sources pinned to the programs they compile to. Nothing in a proof file is trusted:
// the check is a fresh compile on this machine, compared hash by hash.
import { sha256Hex } from '../../shared/hash.ts';
import { NETWORKS, isNetworkId, type NetworkId } from '../../shared/networks.ts';
import { checkProof, isProof, type Check, type Proof } from '../../shared/proof.ts';
import { liveApp } from '../chain/algod.ts';
import { compileSol, compileTs } from '../companion.ts';
import { modeById } from '../modes.ts';
import { pushHistory } from '../store.ts';
import { S, keepImported, copy, explorer, h, input, kv, log, message, net, openDialog, renderAll, renderPanel, title, work } from '../ui.ts';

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

// ── live ─────────────────────────────────────────────────────────────────────
// Whether an application on a network holds the programs a proof pins. That needs no compiler: the
// chain's programs are hashed and compared with the pins. Whether the pins come from the source is
// the other half, "Prove it here"; with both, the application is the source on screen.
type Live = { network: NetworkId; appId: string; state: 'checking' | 'same' | 'different' | 'error'; note: string };
const lives = new Map<string, Live>();
const liveKey = (p: Proof, network: string, appId: string): string => `${p.id}/${network}/${appId}`;
async function checkOnChain(p: Proof, network: NetworkId, appId: string): Promise<void> {
  const k = liveKey(p, network, appId);
  lives.set(k, { network, appId, state: 'checking', note: '' }); renderPanel();
  try {
    const app = await liveApp(network, BigInt(appId));
    const [a, c] = await Promise.all([sha256Hex(app.approval), sha256Hex(app.clear)]);
    const match = p.programs.filter((g) => g.file === 'approval.bin').map((g) => ({ g, clear: p.programs.find((x) => x.contract === g.contract && x.file === 'clear.bin') }))
      .find(({ g, clear }) => g.sha256 === a && clear?.sha256 === c);
    const note = match ? `holds ${match.g.contract} exactly: approval ${a.slice(0, 12)}…, clear ${c.slice(0, 12)}…` : `holds other programs: approval ${a.slice(0, 12)}…, clear ${c.slice(0, 12)}…`;
    lives.set(k, { network, appId, state: match ? 'same' : 'different', note });
    log(match ? 'ok' : 'error', `${NETWORKS[network].label} application ${appId} ${note}.${match ? ' Prove the source here to close the loop.' : ''}`, explorer(network, 'app', appId));
  } catch (e) { lives.set(k, { network, appId, state: 'error', note: message(e) }); }
  renderPanel();
}
const verifyLink = (p: Proof, network: string, appId: string): string => `${location.origin}${location.pathname}#verify=${network}:${appId}:${encodeURIComponent(p.id)}`;
/** Opens a shipped proof and checks an application against it: what a #verify= link asks for. */
export async function openVerify(network: NetworkId, appId: string, id: string): Promise<void> {
  try {
    const r = await fetch(`proofs/${encodeURIComponent(id)}.json`);
    if (!r.ok) throw new Error(`There is no proof named "${id}" here.`);
    const p: unknown = await r.json();
    if (!isProof(p)) throw new Error('not a proof file');
    S.panel = 'proofs';
    show(p);
    renderAll();
    await checkOnChain(p, network, appId);
    if (S.health && (p.toolchain.compiler === 'puya-sol' ? S.health.puyaSol : S.health.puyaTs)) await verify(p);
    else log('info', `Only the chain was checked: compiling "${p.title}" needs ${p.toolchain.compiler} on this machine.`);
  } catch (e) { log('error', `Verify link: ${message(e)}`); }
}
function liveGroup(p: Proof): HTMLElement | null {
  if (p.mode === 'logicsig-account' || p.mode === 'logicsig-delegated') return null;
  const said = (p.record ?? []).filter((r) => r.appId && isNetworkId(r.network));
  const id = input('Application id', { placeholder: `an application on ${NETWORKS[net()].label}` });
  const row = (network: NetworkId, appId: string, claim: string): HTMLElement => {
    const l = lives.get(liveKey(p, network, appId));
    return h('div', { class: 'live-row' },
      h('div', { class: 'row' }, h('span', { class: 'mono' }, `${NETWORKS[network].label} · ${appId}`), claim ? h('span', { class: 'meta' }, claim) : null, h('span', { class: 'grow' }),
        h('button', { class: 'btn small', type: 'button', disabled: l?.state === 'checking', onclick: () => void checkOnChain(p, network, appId) }, l?.state === 'checking' ? 'Reading…' : l ? 'Check again' : 'Check the chain'),
        h('button', { class: 'link', type: 'button', onclick: () => void copy(verifyLink(p, network, appId), 'Verify link') }, 'copy link')),
      l && l.state !== 'checking' ? h('div', { class: l.state === 'same' ? 'ok' : 'err' }, `${l.state === 'same' ? '✓' : '✕'} ${l.note}`) : null);
  };
  const extra = [...lives.entries()].filter(([k, l]) => k.startsWith(`${p.id}/`) && !said.some((r) => r.network === l.network && r.appId === l.appId)).map(([, l]) => l);
  return h('div', { class: 'group' }, h('h3', {}, 'Live'),
    h('p', { class: 'help', style: 'margin-bottom:8px' }, 'Reads an application\'s programs from the chain and compares them with the pins. A link carries the check to anyone: it opens this proof, reads the chain, and compiles the source on their machine.'),
    ...said.map((r) => row(r.network as NetworkId, r.appId!, 'as its author says')),
    ...extra.map((l) => row(l.network, l.appId, '')),
    h('div', { class: 'row', style: 'align-items:flex-end' }, h('div', { class: 'grow' }, id.el),
      h('button', { class: 'btn small', type: 'button', style: 'margin-bottom:12px', onclick: () => { const v = id.input.value.trim(); if (!/^\d+$/.test(v)) { log('error', 'Application id: a number.'); return; } void checkOnChain(p, net(), v); } }, 'Check')));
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
  keepImported(null);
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
    liveGroup(p),
    p.record?.some((r) => !r.appId) ? h('div', { class: 'group' }, h('h3', {}, 'Said to be live at'), h('p', { class: 'help' }, 'As the proof\'s author says. Open the application in the Call view and compare it with the chain.'), ...p.record.map((r) => kv(r.network, `${r.appId ? `application ${r.appId}` : r.address ?? ''}${r.note ? ` · ${r.note}` : ''}`))) : null,
  ].filter((x): x is HTMLElement => !!x));
  return [body];
}
