// algorand.contract.builder: compose (block mode) or write (advanced mode) a contract for Algorand,
// compile it on this machine, deploy it with your own wallet, then call it.
import './skin.css';
import './extra.css';
import { NETWORKS, type NetworkId } from '../shared/networks.ts';
import { health } from './companion.ts';
import { createEditor } from './editor.ts';
import { defaultsOf } from './kinds.ts';
import { MODES, modeById } from './modes.ts';
import { buildPanel, setSyncSource } from './panels/build.ts';
import { deployPanel } from './panels/deploy.ts';
import { interactPanel } from './panels/interact.ts';
import { proofsPanel } from './panels/proofs.ts';
import { txnsPanel } from './panels/txns.ts';
import { clearHistory, decodeShare, encodeShare, loadHistory, loadWork, pushHistory, saveWork, type Work } from './store.ts';
import { $, S, closeDialog, copy, currentSource, download, fileName, h, kind, log, message, openDialog, opts, optsKey, regenerate, setDraw, short, title, wallet, work, type Panel } from './ui.ts';
import { SOL_DEFAULTS, TS_DEFAULTS, readSolFlags, readTsFlags } from '../shared/flags.ts';

const editor = createEditor($('editor'), (text) => {
  if (!S.advanced || (S.panel === 'proofs' && S.viewing)) return;
  S.advancedSource = text;
  persist();
  renderTools();
  if (S.panel === 'deploy') renderPanel();
});

/** Puts the right text in the code pane: a pinned file while the Proofs view shows one, otherwise the work. */
function syncEditor(): void {
  const lock = S.panel === 'proofs' ? S.viewing : null;
  editor.setLanguage(lock ? lock.language : S.mode.language);
  editor.setEditable(S.advanced && !lock);
  editor.set(lock ? lock.text : S.mode.id === 'asa' ? '// An asset is created with a transaction, not compiled from source.\n// Use the form on the left.\n' : currentSource());
  const bar = $('lockbar');
  bar.hidden = !lock;
  bar.textContent = lock ? `pinned · ${lock.title} · read-only` : '';
}
const persist = (): void => saveWork(work());

function load(w: Work): void {
  S.mode = modeById(w.mode);
  const k = S.mode.kinds.find((x) => x.id === w.kind) ?? S.mode.kinds[0];
  if (k) { S.kindBy[S.mode.id] = k.id; S.optsBy[optsKey()] = { ...defaultsOf(k), ...structuredClone(w.opts) }; }
  try { if (S.mode.compiler === 'puya-ts') S.ts = readTsFlags(w.flags); else S.sol = readSolFlags(w.flags); } catch { S.sol = structuredClone(SOL_DEFAULTS); S.ts = structuredClone(TS_DEFAULTS); }
  S.advanced = w.advanced && S.mode.id !== 'asa';
  S.advancedSource = S.advanced ? w.source : '';
  S.copyOf = null;
  S.undo.length = 0;
  S.panel = 'build';
  regenerate();
  persist();
  renderAll();
}

// ── top bar ──────────────────────────────────────────────────────────────────
function renderTop(): void {
  const id = wallet.activeNetwork();
  $('chainBtn').replaceChildren(h('span', { class: `dot ${id === 'mainnet' ? 'main' : 'test'}` }), h('span', {}, NETWORKS[id].label));
  const a = wallet.account();
  const w = $('walletBtn');
  w.textContent = a ? short(a) : 'Connect wallet';
  w.title = a ? `${wallet.walletName()} · ${a} · click to manage` : 'Connect an Algorand wallet';
  w.classList.toggle('connected', !!a);
  const c = $('companionBtn');
  const hl = S.health;
  c.replaceChildren(h('span', { class: `dot ${hl?.ok ? 'main' : hl ? 'test' : ''}` }), h('span', {}, S.healthError ? 'companion offline' : hl ? (hl.puyaSol ? `puya-sol ${hl.puyaSol.version.slice(0, 7)}` : 'no compiler') : 'companion…'));
  $('versions').textContent = hl?.puyaSol ? `puya-sol ${hl.puyaSol.version.slice(0, 12)} · solc ${hl.puyaSol.solc} · Puya ${hl.puyaSol.puya}${hl.puyaTs ? ` · puya-ts ${hl.puyaTs.version}` : ''}` : '';
}
function openNetworks(): void {
  const pick = async (id: NetworkId): Promise<void> => { closeDialog(); await wallet.setNetwork(id); log('info', `Network: ${NETWORKS[id].label}.`); renderAll(); };
  openDialog('Network', h('div', { class: 'dlg-body' },
    h('div', { class: 'list' }, ...(['testnet', 'mainnet', 'localnet'] as NetworkId[]).map((id) => h('button', { class: 'item', type: 'button', onclick: () => void pick(id) },
      h('span', { class: 'name' }, NETWORKS[id].label), h('span', { class: 'meta mono' }, NETWORKS[id].algod[0].url),
      h('span', { class: 'meta' }, id === 'testnet' ? 'free test Algos, nothing at stake' : id === 'mainnet' ? 'real funds: every send asks again' : 'a network on this machine (algokit localnet)')))),
    h('p', { class: 'help', style: 'margin-top:10px' }, 'TestNet Algos are free from a dispenser: bank.testnet.algorand.network or lora.algokit.io/testnet/fund.')));
}
function openCompanion(): void {
  const hl = S.health;
  openDialog('Companion', h('div', { class: 'dlg-body' },
    h('p', { class: 'note' }, 'The compilers are native programs, so they run on your machine, behind a small service that answers only this page.'),
    S.healthError ? h('div', { class: 'err' }, S.healthError) : null,
    hl?.puyaSol ? h('div', {}, h('div', { class: 'kv' }, 'puya-sol', h('span', { class: 'mono' }, hl.puyaSol.version)), h('div', { class: 'kv' }, 'solc', h('span', { class: 'mono' }, hl.puyaSol.solc ?? '')), h('div', { class: 'kv' }, 'Puya', h('span', { class: 'mono' }, hl.puyaSol.puya ?? '')),
      h('div', { class: 'kv' }, 'Binary SHA-256', h('span', { class: 'mono', style: 'word-break:break-all' }, hl.puyaSol.binarySha256 ?? '')), h('div', { class: 'kv' }, 'Pinned', h('span', {}, hl.puyaSol.pinned ? 'yes: the commits in toolchain/pins.json' : 'no'))) : null,
    hl?.puyaTs ? h('div', { class: 'kv' }, 'puya-ts', h('span', { class: 'mono' }, hl.puyaTs.version)) : null,
    ...(hl?.problems ?? []).map((p) => h('div', { class: 'err' }, p)),
    h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn', type: 'button', onclick: () => { closeDialog(); void checkHealth(); } }, 'Check again'))));
}
async function checkHealth(): Promise<void> {
  try { S.health = await health(); S.healthError = ''; }
  catch (e) { S.health = null; S.healthError = message(e); }
  renderTop();
  if (S.panel === 'build') renderPanel();
}

async function onWalletButton(): Promise<void> {
  if (wallet.account()) {
    const list = wallet.accounts();
    openDialog('Wallet', h('div', { class: 'dlg-body' },
      h('div', { class: 'list' }, ...list.map((a) => h('button', { class: 'item', type: 'button', 'aria-current': String(a === wallet.account()), onclick: () => { wallet.useAccount(a); closeDialog(); } }, h('span', { class: 'name mono' }, a)))),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn', type: 'button', onclick: () => { closeDialog(); void wallet.disconnect().then(() => log('info', 'Wallet disconnected.')); } }, 'Disconnect'))));
    return;
  }
  try {
    const list = await wallet.wallets();
    if (!list.length) { log('error', `No wallet is available on ${NETWORKS[wallet.activeNetwork()].label}.`); return; }
    openDialog(`Connect a wallet · ${NETWORKS[wallet.activeNetwork()].label}`, h('div', { class: 'dlg-body' }, h('div', { class: 'list' }, ...list.map((w) => h('button', {
      class: 'item', type: 'button', onclick: () => { closeDialog(); void w.connect().then((a) => log('ok', `Connected ${short(a)} with ${w.name}.`), (e) => log('error', `Wallet connection failed: ${message(e)}`)); },
    }, h('img', { src: w.icon, alt: '', width: 22, height: 22, style: 'border-radius:5px' }), h('span', { class: 'name' }, w.name)))),
    h('p', { class: 'help', style: 'margin-top:10px' }, 'The wallet signs; this page never sees a key. Pera and Defly connect by QR code from the phone app; Lute is a browser extension; KMD is the wallet of a LocalNet.')));
  } catch (e) { log('error', `The wallets did not load: ${message(e)}`); }
}

// ── modes, kinds and tools ───────────────────────────────────────────────────
function leaveAdvanced(): void {
  if (!S.advanced) return;
  if (S.advancedSource.trim()) { pushHistory(work(), title()); log('info', 'Your edited source was saved to History.'); }
  S.advanced = false; S.copyOf = null;
}
function renderModes(): void {
  $('modes').replaceChildren(...MODES.map((m) => h('button', {
    class: 'tab', type: 'button', role: 'tab', 'aria-selected': String(m.id === S.mode.id), title: m.about,
    onclick: () => { if (m.id === S.mode.id) return; leaveAdvanced(); S.mode = m; S.undo.length = 0; S.panel = 'build'; regenerate(); persist(); renderAll(); },
  }, m.label)));
}
function renderKinds(): void {
  const box = $('kinds');
  box.classList.toggle('off', S.advanced);
  box.hidden = !S.mode.kinds.length;
  box.replaceChildren(...S.mode.kinds.map((k) => h('button', {
    class: 'tab', type: 'button', role: 'tab', 'aria-selected': String(!S.advanced && k.id === kind()?.id), title: k.about ?? '',
    onclick: () => { leaveAdvanced(); S.kindBy[S.mode.id] = k.id; S.undo.length = 0; regenerate(); persist(); renderAll(); },
  }, k.label)));
}
function renderTools(): void {
  const none = S.mode.id === 'asa';
  const canUndo = S.advanced ? editor.canUndo() : S.undo.length > 0;
  const tool = (label: string, onclick: () => void, disabled = false): HTMLElement => h('button', { class: 'tool', type: 'button', onclick, disabled: disabled || none }, label);
  $('tools').replaceChildren(
    tool('Undo', undo, !canUndo),
    tool('Reset', clear),
    tool('Share', () => void copy(`${location.origin}${location.pathname}#s=${encodeShare(work())}`, 'Share link')),
    tool('History', openHistory),
    tool('Copy', () => void copy(currentSource(), 'Source')),
    tool('Download', () => download(fileName(), currentSource(), 'text/plain')),
    h('span', { class: 'sep' }),
    h('label', { class: 'switch', title: 'Edit the source freely' }, 'Advanced',
      h('input', { type: 'checkbox', checked: S.advanced, disabled: none, onchange: (e: Event) => setAdvanced((e.target as HTMLInputElement).checked) })),
  );
}
function setAdvanced(on: boolean): void {
  if (on === S.advanced) return;
  if (on) { S.advancedSource = S.blockSource; S.advanced = true; S.copyOf = null; }
  else leaveAdvanced();
  if (!on) regenerate();
  persist(); renderAll();
}
function undo(): void {
  if (S.advanced) { editor.undo(); renderTools(); return; }
  const prev = S.undo.pop();
  if (!prev) return;
  S.optsBy[optsKey()] = JSON.parse(prev) as Record<string, unknown>;
  regenerate(); persist(); renderAll();
}
function clear(): void {
  if (S.advanced) {
    if (S.advancedSource.trim()) pushHistory(work(), title());
    S.advancedSource = ''; S.copyOf = null;
  } else if (kind()) {
    S.undo.push(JSON.stringify(opts()));
    S.optsBy[optsKey()] = defaultsOf(kind()!);
    regenerate();
  }
  persist(); renderAll();
}
function openHistory(): void {
  const list = loadHistory();
  openDialog('History', h('div', { class: 'dlg-body' },
    list.length
      ? h('div', { class: 'row' }, h('span', { class: 'help' }, 'Kept in this browser only.'), h('span', { class: 'grow' }), h('button', { class: 'link', type: 'button', onclick: () => { clearHistory(); openHistory(); } }, 'clear history'))
      : h('p', { class: 'help' }, 'Nothing yet. A version is saved each time you compile.'),
    h('div', { class: 'list' }, ...list.map((e) => h('button', {
      class: 'item', type: 'button', onclick: () => { load(e); closeDialog(); log('info', `Loaded "${e.title}" from History.`); },
    }, h('span', { class: 'name' }, e.title), h('span', { class: 'meta' }, `${modeById(e.mode).short} · ${e.advanced ? 'advanced' : e.kind}`), h('span', { class: 'meta' }, new Date(e.at).toLocaleString()))))));
}

// ── frame ────────────────────────────────────────────────────────────────────
function renderRail(): void {
  const steps: [Panel, string, string][] = [['build', '{ }', 'Build'], ['deploy', '↑', 'Deploy'], ['interact', 'ƒ', 'Call'], ['proofs', '▣', 'Proofs'], ['txns', '⇄', 'Txns']];
  $('rail').replaceChildren(...steps.map(([id, glyph, label]) => h('button', {
    type: 'button', 'aria-current': String(S.panel === id), title: label, onclick: () => { S.panel = id; renderRail(); renderPanel(); },
  }, h('b', {}, glyph), label)));
}
function renderPanel(): void {
  syncEditor();
  const views: Record<Panel, () => HTMLElement[]> = { build: buildPanel, deploy: deployPanel, interact: interactPanel, proofs: proofsPanel, txns: txnsPanel };
  $('panel').replaceChildren(...views[S.panel]());
}
function renderAll(): void { renderTop(); renderModes(); renderKinds(); renderTools(); renderRail(); renderPanel(); }
setDraw({ all: renderAll, panel: renderPanel, tools: renderTools, persist });
setSyncSource(syncEditor);

// ── start ────────────────────────────────────────────────────────────────────
$('chainBtn').addEventListener('click', openNetworks);
$('companionBtn').addEventListener('click', openCompanion);
$('walletBtn').addEventListener('click', () => void onWalletButton());
$('clearLog').addEventListener('click', () => $('log').replaceChildren());
$<HTMLDialogElement>('dialog').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeDialog(); });
wallet.onWalletChange(() => { renderTop(); if (S.panel !== 'build' || S.mode.id === 'asa') renderPanel(); });

const sharedHash = /^#s=(.+)$/.exec(location.hash)?.[1];
const shared = sharedHash ? decodeShare(sharedHash) : null;
if (sharedHash) history.replaceState(null, '', location.pathname + location.search);
if (shared) {
  const mine = loadWork();
  if (mine) pushHistory(mine, 'Before shared link');
  load(shared);
  const notice = $('notice');
  notice.hidden = false;
  notice.replaceChildren('This contract came from a shared link. Read it before you deploy it: a link can carry any code. ',
    h('button', { class: 'link', type: 'button', onclick: () => { notice.hidden = true; } }, 'dismiss'));
} else {
  if (sharedHash) log('error', 'That share link could not be read.');
  const saved = loadWork();
  if (saved) load(saved); else { regenerate(); renderAll(); }
}
wallet.resume();
void checkHealth();
log('info', 'Ready. Sources are compiled on this machine by the companion. Nothing reaches a network until you simulate or send.');
