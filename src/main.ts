// algorand.contract.builder: compose (block mode) or write (advanced mode) a contract for Algorand,
// compile it on this machine, deploy it with your own wallet, then call it.
import { readCeiling } from '../shared/ceiling.ts';
import './skin.css';
import './extra.css';
import { NETWORKS, type NetworkId } from '../shared/networks.ts';
import { ROUND_SECONDS, balance, customNode, localnetRunning, nodeOf, onStatus, refresh, setCustomNode, statusOf } from './chain/algod.ts';
import { algos } from '../shared/limits.ts';
import { health } from './companion.ts';
import { createEditor } from './editor.ts';
import { defaultsOf } from './kinds.ts';
import { MODES, modeById } from './modes.ts';
import { buildPanel, setSyncSource } from './panels/build.ts';
import { deployPanel } from './panels/deploy.ts';
import { interactPanel } from './panels/interact.ts';
import { openVerify, proofsPanel } from './panels/proofs.ts';
import { txnsPanel } from './panels/txns.ts';
import { faqPanel } from './panels/faq.ts';
import { clearHistory, decodeShare, encodeShare, loadHistory, loadWork, pushHistory, saveWork, type Work } from './store.ts';
import { openImport } from './importer.ts';
import { $, S, ceiling, keepImported, keptImported, closeDialog, copy, editorHook, input, kv, mainnet, currentSource, download, fileName, h, kind, log, message, openDialog, opts, optsKey, regenerate, setDraw, short, title, wallet, work, type Panel } from './ui.ts';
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
  S.copyOf = null; keepImported(null);
  S.undo.length = 0;
  S.panel = 'build';
  regenerate();
  persist();
  renderAll();
}

// ── top bar ──────────────────────────────────────────────────────────────────
const hostOf = (url: string): string => { try { return new URL(url).host; } catch { return url; } };
const ago = (at: number): string => { const s = Math.max(0, Math.round((Date.now() - at) / 1000)); return s < 5 ? 'just now' : s < 90 ? `${s} seconds ago` : `${Math.round(s / 60)} minutes ago`; };
/** MainNet's standing notice, once the participant has agreed to it this session. */
const mainBar = h('div', { class: 'notice main', hidden: true });
$('notice').after(mainBar);

function renderTop(): void {
  const id = wallet.activeNetwork();
  const st = statusOf(id);
  const chain = $('chainBtn');
  chain.replaceChildren(h('span', { class: `dot ${!st ? '' : !st.ok ? 'bad' : id === 'mainnet' ? 'main' : 'test'}` }), h('span', {}, NETWORKS[id].label),
    h('span', { class: 'meta mono' }, !st ? '…' : st.ok && st.round ? `round ${st.round}` : 'not reachable'));
  chain.title = !st ? 'Asking the network…' : st.ok ? `${hostOf(st.node)} · round ${st.round} · ${ago(st.at)}${st.movedFrom ? ` · ${st.movedFrom} did not answer` : ''}` : st.error;
  const a = wallet.account();
  const w = $('walletBtn');
  w.textContent = a ? `${wallet.walletName()} · ${short(a)}` : 'Connect wallet';
  w.title = a ? `${wallet.walletName()} · ${a} · click to manage` : 'Connect an Algorand wallet';
  w.classList.toggle('connected', !!a);
  const c = $('companionBtn');
  const hl = S.health;
  c.replaceChildren(h('span', { class: `dot ${hl?.ok ? 'main' : hl ? 'test' : ''}` }), h('span', {}, S.healthError ? 'companion offline' : hl ? (hl.puyaSol ? `puya-sol ${hl.puyaSol.version.slice(0, 7)}` : 'no compiler') : 'companion…'));
  $('versions').textContent = hl?.puyaSol ? `puya-sol ${hl.puyaSol.version.slice(0, 12)} · solc ${hl.puyaSol.solc} · Puya ${hl.puyaSol.puya}${hl.puyaTs ? ` · puya-ts ${hl.puyaTs.version}` : ''}` : '';
  mainBar.hidden = id !== 'mainnet';
  mainBar.textContent = id === 'mainnet' ? `MainNet: real funds. What is sent cannot be undone.${S.mode.compiler === 'puya-sol' ? ' puya-sol is pre-release and has not been audited.' : ''}${a ? ` Signing as ${short(a)}.` : ''}` : '';
}

/** Agreeing to MainNet: asked when it is chosen, once per session, naming the account that will pay. */
function agreeToMainnet(): Promise<boolean> {
  if (mainnet.agreed) return Promise.resolve(true);
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: boolean): void => { if (done) return; done = true; mainnet.agreed = v; closeDialog(); resolve(v); };
    const a = wallet.account();
    const bal = h('span', { class: 'mono' }, a ? 'asking…' : 'no wallet connected');
    if (a) void balance('mainnet', a).then((b) => { bal.textContent = `${algos(b.amount)} Algos, of which ${algos(b.spendable)} can be spent`; }, () => { bal.textContent = 'could not be read'; });
    const statements = ['MainNet spends real Algos. A transaction that is sent cannot be undone.',
      'puya-sol, which compiles Solidity here, is pre-release and has not been audited. I will read a program before I trust it with value.',
      'An application compiled from Solidity can never be updated or deleted.'];
    const boxes = statements.map((t) => ({ t, box: h('input', { type: 'checkbox' }) }));
    const go = h('button', { class: 'btn primary', type: 'button', disabled: true, onclick: () => finish(true) }, 'Use MainNet');
    for (const b of boxes) b.box.addEventListener('change', () => { go.disabled = !boxes.every((x) => x.box.checked); });
    openDialog('MainNet', h('div', { class: 'dlg-body' },
      a ? kv('Account', a) : null, kv('Balance on MainNet', bal),
      ...boxes.map((b) => h('label', { class: 'check', style: 'margin:8px 0' }, b.box, b.t)),
      kv('Ceiling per send', `${algos(ceiling.get())} Algos, payments and fees together; no close-out, no rekey. Raise it under Network.`),
      h('p', { class: 'help' }, 'Asked once in this session. Every send still shows what it will do and waits for you.'),
      h('div', { class: 'row', style: 'margin-top:12px' }, go, h('button', { class: 'btn', type: 'button', onclick: () => finish(false) }, 'Stay off MainNet'))));
    $('dialog').addEventListener('close', () => finish(false), { once: true });
  });
}
/** The MainNet ceiling: what one send may take from the signing account. Raised or lowered by hand, here only. */
function ceilingBlock(): HTMLElement {
  const f = input('Ceiling per send', { value: algos(ceiling.get()), meta: 'Algos', help: 'The most one MainNet send may take from the signing account, payments and fees together. A close-out or a rekey is always refused here. Kept in this browser.' });
  const save = (): void => {
    try { const v = readCeiling(f.input.value); ceiling.set(v); log('info', `MainNet ceiling: ${algos(v)} Algos per send.`); }
    catch (e) { log('error', message(e)); }
  };
  return h('details', { class: 'group' }, h('summary', {}, `Ceiling per send · ${algos(ceiling.get())} Algos`), f.el,
    h('button', { class: 'btn small', type: 'button', onclick: save }, 'Set the ceiling'));
}
function openNetworks(): void {
  const cur = wallet.activeNetwork();
  const pick = async (id: NetworkId): Promise<void> => {
    closeDialog();
    if (id === 'mainnet' && !(await agreeToMainnet())) { log('info', 'Still on ' + NETWORKS[wallet.activeNetwork()].label + '.'); return; }
    if (id === 'localnet' && !(await localnetRunning())) { log('error', `No LocalNet answers at ${nodeOf('localnet').url}. Start one with "algokit localnet start", then choose it again.`); return; }
    await wallet.setNetwork(id);
    renderAll();
    const st = await refresh(id);
    log(st.ok ? 'info' : 'error', st.ok ? `Network: ${NETWORKS[id].label}, through ${hostOf(st.node)}, at round ${st.round}.` : `Network: ${NETWORKS[id].label}. ${st.error}`);
    const problem = await wallet.networkProblem();
    if (problem) log('warning', problem);
    renderAll();
  };
  const st = statusOf(cur);
  const own = customNode(cur);
  const localBadge = h('span', { class: 'meta' }, 'on this machine · looking…');
  void localnetRunning().then((up) => { localBadge.textContent = up ? 'on this machine · running' : 'on this machine · not running (algokit localnet start)'; });
  const url = input('Node address', { value: own?.url ?? '', placeholder: NETWORKS[cur].algod[0].url, help: 'An algod of your own for this network. Empty: the public nodes. It is checked against the network\'s genesis hash before anything is sent through it.' });
  const token = input('Token', { value: own?.token ?? '', placeholder: 'empty for a public node' });
  const useNode = async (clear: boolean): Promise<void> => {
    try { setCustomNode(cur, clear || !url.input.value.trim() ? null : { url: url.input.value.trim(), token: token.input.value.trim() }); } catch (e) { log('error', message(e)); return; }
    closeDialog();
    const r = await refresh(cur);
    log(r.ok ? 'ok' : 'error', r.ok ? `${NETWORKS[cur].label} is now read through ${hostOf(r.node)}, at round ${r.round}.` : r.error);
    renderTop();
  };
  openDialog('Network', h('div', { class: 'dlg-body' },
    h('div', { class: 'group' }, h('h3', {}, `Connected to ${NETWORKS[cur].label}`),
      kv('Node', hostOf(nodeOf(cur).url) + (own ? ' (your own)' : '')),
      kv('State', !st ? 'asking…' : st.ok ? `answering · round ${st.round} · ${ago(st.at)}` : 'not reachable'),
      st && !st.ok ? h('div', { class: 'err' }, st.error) : null,
      st?.movedFrom && st.ok ? h('p', { class: 'help' }, `${st.movedFrom} did not answer, so ${hostOf(st.node)} is used.`) : null,
      NETWORKS[cur].genesisHash ? kv('Genesis hash', NETWORKS[cur].genesisHash) : h('p', { class: 'help' }, 'A LocalNet makes a new genesis each time it starts, so it cannot be checked.'),
      h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn small', type: 'button', onclick: () => { closeDialog(); void refresh(cur).then((r) => { log(r.ok ? 'ok' : 'error', r.ok ? `${NETWORKS[cur].label}: ${hostOf(r.node)} answers, round ${r.round}.` : r.error); openNetworks(); }); } }, 'Check again'))),
    h('div', { class: 'group' }, h('h3', {}, 'Change network'),
      h('div', { class: 'list' }, ...(['testnet', 'mainnet', 'localnet'] as NetworkId[]).map((id) => h('button', { class: 'item', type: 'button', 'aria-current': String(id === cur), onclick: () => void pick(id) },
        h('span', { class: 'name' }, NETWORKS[id].label), h('span', { class: 'meta mono' }, hostOf(nodeOf(id).url)),
        id === 'localnet' ? localBadge : h('span', { class: 'meta' }, id === 'testnet' ? 'free test Algos, nothing at stake' : 'real funds')))),
      h('p', { class: 'help', style: 'margin-top:10px' }, 'TestNet Algos are free from a dispenser: bank.testnet.algorand.network or lora.algokit.io/testnet/fund.')),
    cur === 'mainnet' ? ceilingBlock() : null,
    h('details', { class: 'group' }, h('summary', {}, `Your own node for ${NETWORKS[cur].label}`), url.el, token.el,
      h('div', { class: 'row' }, h('button', { class: 'btn small', type: 'button', onclick: () => void useNode(false) }, 'Use this node'), own ? h('button', { class: 'btn small', type: 'button', onclick: () => void useNode(true) }, 'Back to the public nodes') : null))), true);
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
  const id = wallet.activeNetwork();
  if (wallet.account()) {
    const me = wallet.account()!;
    const list = wallet.accounts();
    const bal = h('span', { class: 'mono' }, 'asking…');
    void balance(id, me).then((b) => { bal.textContent = `${algos(b.amount)} Algos · ${algos(b.min)} locked as minimum · ${algos(b.spendable)} to spend`; }, (e) => { bal.textContent = message(e); });
    const problem = h('div', { class: 'err', hidden: true });
    void wallet.networkProblem().then((p) => { problem.hidden = !p; problem.textContent = p; });
    openDialog('Wallet', h('div', { class: 'dlg-body' },
      kv('Wallet', wallet.walletName()), kv('Network', NETWORKS[id].label), kv('Balance', bal), problem,
      h('div', { class: 'group' }, h('h3', {}, list.length > 1 ? 'Account that signs' : 'Account'),
        h('div', { class: 'list' }, ...list.map((a) => h('button', { class: 'item', type: 'button', 'aria-current': String(a === me), onclick: () => { wallet.useAccount(a); closeDialog(); log('info', `Signing as ${short(a)}.`); } }, h('span', { class: 'name mono' }, a), a === me ? h('span', { class: 'badge' }, 'signs') : null)))),
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('button', { class: 'btn', type: 'button', onclick: () => void copy(me, 'Address') }, 'Copy address'),
        h('button', { class: 'btn', type: 'button', onclick: () => { closeDialog(); void wallet.disconnect().then(() => log('info', 'Wallet disconnected.')); } }, 'Disconnect'))));
    return;
  }
  try {
    const list = await wallet.wallets();
    if (!list.length) { log('error', `No wallet is available on ${NETWORKS[id].label}.`); return; }
    const badge: Record<string, string> = { ready: 'running', absent: 'not running', connected: 'connected', unknown: '' };
    openDialog(`Connect a wallet · ${NETWORKS[id].label}`, h('div', { class: 'dlg-body' }, h('div', { class: 'list' }, ...list.map((w) => h('button', {
      class: `item wallet ${w.state}`, type: 'button',
      onclick: () => { closeDialog(); log('info', `Connecting ${w.name}…${w.name === 'Parsec' ? ' Parsec shares its active account without asking; it asks before every signature.' : ''}`); void w.connect().then((a) => { log('ok', `Connected ${short(a)} with ${w.name} on ${NETWORKS[id].label}.`); void wallet.networkProblem().then((p) => { if (p) log('warning', p); }); }, (e) => log('error', `${w.name}: ${message(e)}`)); },
    }, h('img', { src: w.icon, alt: '', width: 26, height: 26, style: 'border-radius:6px;flex:none' }),
    h('span', { class: 'name', style: 'white-space:normal' }, w.name, h('span', { class: 'help', style: 'display:block;margin:2px 0 0' }, w.note)),
    badge[w.state] ? h('span', { class: `badge ${w.state === 'absent' ? '' : 'write'}` }, badge[w.state]) : null))),
    h('p', { class: 'help', style: 'margin-top:10px' }, 'The wallet signs; this page never sees a key. Before each signature the page shows what will be sent, and the wallet shows it again.'),
    h('div', { class: 'row' }, h('button', { class: 'btn small', type: 'button', onclick: () => { closeDialog(); void onWalletButton(); } }, 'Look again'))));
  } catch (e) { log('error', `The wallets did not load: ${message(e)}`); }
}

// ── modes, kinds and tools ───────────────────────────────────────────────────
function leaveAdvanced(): void {
  if (!S.advanced) return;
  if (S.advancedSource.trim()) { pushHistory(work(), title()); log('info', 'Your edited source was saved to History.'); }
  S.advanced = false; S.copyOf = null; keepImported(null);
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
    tool('Import', openImport),
    tool('Copy', () => void copy(currentSource(), 'Source')),
    tool('Download', () => download(fileName(), currentSource(), 'text/plain')),
    h('span', { class: 'sep' }),
    h('label', { class: 'switch', title: 'Edit the source freely' }, 'Advanced',
      h('input', { type: 'checkbox', checked: S.advanced, disabled: none, onchange: (e: Event) => setAdvanced((e.target as HTMLInputElement).checked) })),
  );
}
function setAdvanced(on: boolean): void {
  if (on === S.advanced) return;
  if (on) { S.advancedSource = S.blockSource; S.advanced = true; S.copyOf = null; keepImported(null); }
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
    S.advancedSource = ''; S.copyOf = null; keepImported(null);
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
  const steps: [Panel, string, string][] = [['build', '{ }', 'Build'], ['deploy', '↑', 'Deploy'], ['interact', 'ƒ', 'Call'], ['proofs', '▣', 'Proofs'], ['txns', '⇄', 'Txns'], ['faq', '?', 'FAQ']];
  $('rail').replaceChildren(...steps.map(([id, glyph, label]) => h('button', {
    type: 'button', 'aria-current': String(S.panel === id), title: label, onclick: () => { S.panel = id; renderRail(); renderPanel(); },
  }, h('b', {}, glyph), label)));
}
function renderPanel(): void {
  syncEditor();
  const views: Record<Panel, () => HTMLElement[]> = { build: buildPanel, deploy: deployPanel, interact: interactPanel, proofs: proofsPanel, txns: txnsPanel, faq: faqPanel };
  $('panel').replaceChildren(...views[S.panel]());
}
function renderAll(): void { renderTop(); renderModes(); renderKinds(); renderTools(); renderRail(); renderPanel(); }
setDraw({ all: renderAll, panel: renderPanel, tools: renderTools, persist });
setSyncSource(syncEditor);
editorHook.goto = (line) => editor.goto(line);

// ── start ────────────────────────────────────────────────────────────────────
$('chainBtn').addEventListener('click', openNetworks);
$('companionBtn').addEventListener('click', openCompanion);
$('walletBtn').addEventListener('click', () => void onWalletButton());
$('clearLog').addEventListener('click', () => $('log').replaceChildren());
$<HTMLDialogElement>('dialog').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeDialog(); });
wallet.onWalletChange(() => { renderTop(); if (S.panel !== 'build' || S.mode.id === 'asa') renderPanel(); });

// #verify=<network>:<application id>:<proof id> opens a shipped proof and checks the application against it.
const verifyHash = /^#verify=(localnet|testnet|mainnet):(\d+):([\w.-]+)$/.exec(location.hash);
if (verifyHash) history.replaceState(null, '', location.pathname + location.search);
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
  // An imported contract's other files are kept apart from the work; load() forgets them, so read them first.
  const kept = keptImported();
  if (saved) load(saved); else { regenerate(); renderAll(); }
  if (kept && S.advanced && S.mode.language === kept.language) { keepImported(kept); renderAll(); }
}
wallet.resume();
void checkHealth();
onStatus((st) => { if (st.net === wallet.activeNetwork()) renderTop(); });
void refresh(wallet.activeNetwork());
async function runVerifyLink(m: RegExpExecArray): Promise<void> {
  const [, n, appId, id] = m;
  const network = n as NetworkId;
  if (network !== wallet.activeNetwork()) { await wallet.setNetwork(network); renderAll(); }
  await checkHealth();
  await openVerify(network, appId, decodeURIComponent(id));
}
if (verifyHash) void runVerifyLink(verifyHash);
// A link pasted into a tab that already shows the page changes only the part after #: no reload.
window.addEventListener('hashchange', () => {
  const v = /^#verify=(localnet|testnet|mainnet):(\d+):([\w.-]+)$/.exec(location.hash);
  const sh = /^#s=(.+)$/.exec(location.hash)?.[1];
  if (!v && !sh) return;
  history.replaceState(null, '', location.pathname + location.search);
  if (v) { void runVerifyLink(v); return; }
  const w = decodeShare(sh!);
  if (!w) { log('error', 'That share link could not be read.'); return; }
  const mine = loadWork();
  if (mine) pushHistory(mine, 'Before shared link');
  load(w);
  log('info', 'Loaded a contract from a shared link. Read it before you deploy it: a link can carry any code.');
});
// Keeps the round on screen current while the page is in view; a network that stops answering shows within the minute.
setInterval(() => { if (!document.hidden) void refresh(wallet.activeNetwork()); }, Math.round(ROUND_SECONDS * 8) * 1000);
mainnet.ask = agreeToMainnet;
log('info', 'Ready. Sources are compiled on this machine by the companion. Nothing reaches a network until you simulate or send.');
