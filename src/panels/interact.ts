// Call: every method the ARC-56 description lists, with typed inputs. Read-only methods are
// answered by simulation and need no wallet; the rest are simulated, then signed and sent.
import algosdk from 'algosdk';
import { showValue } from '../../shared/arc4args.ts';
import { toBase64 } from '../../shared/hash.ts';
import { algos, microAlgos } from '../../shared/limits.ts';
import { isNetworkId } from '../../shared/networks.ts';
import { bareCall, methodCall, noResources, payment, withFee } from '../../shared/plan.ts';
import { checkLive } from '../../shared/proof.ts';
import type { Arc56, Arc56Method } from '../../shared/types.ts';
import { appState, balance, explain, liveApp, locate, params, simulate, type AppState } from '../chain/algod.ts';
import { sayWhere } from '../../shared/where.ts';
import { lastFailure } from './act.ts';
import { keyText, named, words, type Arc56Keys, type Shown } from '../../shared/state.ts';
import { forgetApp, loadApps, rememberApp } from '../store.ts';
import { S, artifact, explorer, h, input, kv, log, message, net, renderPanel, wallet, type Target } from '../ui.ts';
import { act } from './act.ts';
import { argInputs } from './args.ts';

const OC = algosdk.OnApplicationComplete;
const ACTIONS: Record<string, algosdk.OnApplicationComplete> = { NoOp: OC.NoOpOC, OptIn: OC.OptInOC, CloseOut: OC.CloseOutOC, ClearState: OC.ClearStateOC, UpdateApplication: OC.UpdateApplicationOC, DeleteApplication: OC.DeleteApplicationOC };
// A read is a simulation, and a simulation checks no signature: with no wallet connected it is sent as the
// application's own account, which exists and holds Algos once the application is funded.

function decodeReturn(m: Arc56Method, logs: Uint8Array[]): string {
  if (m.returns.type === 'void') return 'done';
  const last = logs.at(-1);
  if (!last || last.length < 4 || toBase64(last.subarray(0, 4)) !== toBase64(Uint8Array.from([0x15, 0x1f, 0x7c, 0x75]))) return 'no value returned';
  try { return showValue(algosdk.ABIType.from(m.returns.type).decode(last.subarray(4))); } catch { return `0x${Array.from(last.subarray(4), (b) => b.toString(16).padStart(2, '0')).join('')}`; }
}
/** ARC-28 events in the logs, matched by their 4-byte prefix. */
function decodeEvents(arc56: Arc56, logs: Uint8Array[]): string[] {
  const all = [...(arc56.events ?? []), ...arc56.methods.flatMap((m) => m.events ?? [])];
  const out: string[] = [];
  for (const l of logs) {
    for (const e of all) {
      const sig = `${e.name}(${e.args.map((a) => a.type).join(',')})`;
      const prefix = new Uint8Array(algosdk.ABIMethod.fromSignature(`${sig}void`).getSelector());
      if (l.length >= 4 && toBase64(l.subarray(0, 4)) === toBase64(prefix)) {
        try { const v = algosdk.ABIType.from(`(${e.args.map((a) => a.type).join(',')})`).decode(l.subarray(4)) as unknown[]; out.push(`${e.name}(${e.args.map((a, i) => `${a.name ?? i}: ${showValue(v[i])}`).join(', ')})`); } catch { /* not this event */ }
        break;
      }
    }
  }
  return out;
}
/** A failure's program counter, as the message the compiler recorded for it. */
function sourceError(arc56: Arc56, failure: string): string | null {
  const pc = Number(/pc=(\d+)/.exec(failure)?.[1] ?? NaN);
  const hit = arc56.sourceInfo?.approval?.sourceInfo?.find((s) => s.pc.includes(pc) && s.errorMessage);
  return hit?.errorMessage ?? null;
}

let maxFeeText = '0.02';
const programs = new Map<string, Uint8Array>();
/**
 * Where in the application a refusal happened, as a line to add under it. The TEAL comes from the
 * application's ARC-56 description; it is used only when it assembles to the program on the chain.
 */
async function whereIn(t: Target, failure: string): Promise<string | null> {
  const b64 = (t.arc56.source as { approval?: string } | undefined)?.approval;
  if (!b64 || !/pc[= ]\d+/.test(failure)) return null;
  const key = `${t.network}/${t.appId}`;
  try {
    if (!programs.has(key)) programs.set(key, (await liveApp(t.network, t.appId)).approval);
    const teal = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    const w = await locate(t.network, teal, programs.get(key)!, failure);
    return w ? `where: ${sayWhere(w)}` : null;
  } catch { return null; }
}
let state: { key: string; at: number; s?: AppState; error?: string; open: Set<string> } | null = null;
let live: { key: string; text: string; ok: boolean } | null = null;
let acct: { key: string; text: string } | null = null;

function card(t: Target, m: Arc56Method): HTMLElement {
  const actions = m.actions?.call ?? ['NoOp'];
  if (!actions.length) return h('div', { hidden: true });
  const readonly = !!m.readonly;
  const args = argInputs(m.args);
  const out = h('div', { class: 'out', hidden: true });
  const show = (text: string, bad = false): void => { out.hidden = false; out.textContent = text; out.classList.toggle('bad', bad); };
  const pay = input('Send with the call', { meta: 'Algos', placeholder: '0', help: 'A payment to the application account placed immediately before the call. In Solidity this is msg.value, in microAlgos.' });
  let action = actions[0];
  const run = async (asRead: boolean): Promise<void> => {
    let values: algosdk.ABIValue[]; let value = 0n;
    try { values = args.read(); value = pay.input.value.trim() ? microAlgos(pay.input.value) : 0n; } catch (e) { show(message(e), true); return; }
    const sender = wallet.account() ?? algosdk.getApplicationAddress(t.appId).toString();
    if (asRead) {
      try {
        const sp = await params(t.network);
        const txns = methodCall({ sender, appId: t.appId, method: m, args: values, sp: withFee(sp, 1000n * 16n), resources: noResources(), pay: value || undefined, onComplete: ACTIONS[action] });
        const sim = await simulate(t.network, txns, { discover: true, selfApp: t.appId });
        if (!sim.ok) {
          const said = sourceError(t.arc56, sim.failure) ?? explain(sim.failure);
          show(said, true);
          void whereIn(t, sim.failure).then((w) => { if (w && out.textContent === said) show(`${said}\n${w}`, true); });
          return;
        }
        const logs = sim.txns.at(-1)!.logs;
        show([decodeReturn(m, logs), ...decodeEvents(t.arc56, logs).map((e) => `event ${e}`)].join('\n'));
      } catch (e) { show(message(e), true); }
      return;
    }
    let fee: bigint;
    try { fee = microAlgos(maxFeeText); } catch (e) { show(message(e), true); return; }
    const sent = await act((sp, f, resources) => ({ txns: methodCall({ sender: wallet.account()!, appId: t.appId, method: m, args: values, sp: withFee(sp, f), resources, pay: value || undefined, onComplete: ACTIONS[action] }) }), {
      what: `${t.name}.${m.name}${action === 'NoOp' ? '' : ` (${action})`}`, maxFee: fee, selfApp: t.appId, unaudited: t.compiler === 'puya-sol',
      mainnet: action === 'DeleteApplication' ? ['This deletes the application. Anything left in its account stays there, out of reach.'] : [],
    });
    if (!sent) {
      const f = lastFailure();
      const said = f ? `Not sent: ${f.message}` : 'Not sent: see the output below.';
      show(said, true);
      if (f) void whereIn(t, f.message).then((w) => { if (w && out.textContent === said) { show(`${said}\n${w}`, true); log('info', `${t.name}.${m.name} stopped ${w.slice(7)}`); } });
      return;
    }
    const logs = sent.logs.at(-1) ?? [];
    show([`confirmed in round ${sent.round}`, decodeReturn(m, logs), ...decodeEvents(t.arc56, logs).map((e) => `event ${e}`)].join('\n'));
  };
  const simBtn = h('button', { class: 'btn small', type: 'button', onclick: () => void run(true) }, readonly ? 'Read' : 'Simulate');
  const sendBtn = readonly ? null : h('button', { class: 'btn small primary', type: 'button', disabled: !wallet.account() || S.busy, onclick: () => void run(false) }, 'Send');
  return h('div', { class: 'fn' },
    h('div', { class: 'fn-head' }, h('span', { class: 'fn-name' }, m.name), h('span', { class: `badge ${readonly ? '' : 'write'}` }, readonly ? 'read' : 'write'), h('span', { class: 'meta mono' }, `→ ${m.returns.type}`)),
    m.desc ? h('div', { class: 'help' }, m.desc) : null,
    args.empty ? null : args.el,
    readonly ? null : pay.el,
    actions.length > 1 ? h('div', { class: 'field' }, h('label', {}, 'Sent as'), h('select', { onchange: (e: Event) => { action = actions[(e.target as HTMLSelectElement).selectedIndex]; } }, ...actions.map((a) => h('option', {}, a)))) : actions[0] !== 'NoOp' ? kv('Sent as', actions[0]) : null,
    h('div', { class: 'row' }, simBtn, sendBtn), out);
}

/** Calls with no method: opt-in, close-out, clear, update and delete, where the description allows them. */
function bareCard(t: Target): HTMLElement | null {
  const bare = (t.arc56.bareActions?.call ?? []).filter((a) => a !== 'NoOp');
  const list = [...new Set([...bare, 'ClearState'])];
  const hasLocal = (t.arc56.state?.schema?.local?.ints ?? 0) + (t.arc56.state?.schema?.local?.bytes ?? 0) > 0;
  if (!bare.length && !hasLocal) return null;
  const go = async (a: string): Promise<void> => {
    let update: { approval: Uint8Array; clear: Uint8Array } | undefined;
    if (a === 'UpdateApplication') {
      const art = artifact();
      if (!art || art.kind !== 'app') { log('error', 'Compile the new version first: an update sends the programs from the current compile.'); return; }
      update = { approval: Uint8Array.from(atob(art.approval.b64), (c) => c.charCodeAt(0)), clear: Uint8Array.from(atob(art.clear.b64), (c) => c.charCodeAt(0)) };
    }
    await act((sp, fee, resources) => ({ txns: [bareCall({ sender: wallet.account()!, appId: t.appId, sp: withFee(sp, fee), onComplete: ACTIONS[a], resources, update })] }), {
      what: `${t.name}: ${a}`, maxFee: microAlgos(maxFeeText), selfApp: t.appId,
      mainnet: a === 'DeleteApplication' ? ['This deletes the application. Anything left in its account stays there, out of reach.'] : a === 'UpdateApplication' ? ['This replaces the application\'s programs with the ones compiled in this page.'] : [],
    });
  };
  return h('div', { class: 'group' }, h('h3', {}, 'Lifecycle'),
    h('p', { class: 'help', style: 'margin-bottom:8px' }, 'Calls with no method. ClearState always succeeds for the account that sends it: an application cannot keep an account opted in.'),
    h('div', { class: 'row', style: 'flex-wrap:wrap' }, ...list.map((a) => h('button', { class: 'btn small', type: 'button', disabled: !wallet.account() || S.busy, onclick: () => void go(a) }, a))));
}

function chooser(): HTMLElement {
  const known = loadApps().filter((k) => k.network === net());
  const id = input('Application id', { placeholder: 'an application on ' + net() });
  const file = h('input', { type: 'file', accept: '.json,application/json' });
  const open = async (): Promise<void> => {
    try {
      if (!/^\d+$/.test(id.input.value.trim())) throw new Error('Application id: a number');
      const f = file.files?.[0];
      const art = artifact();
      const arc56 = f ? JSON.parse(await f.text()) as Arc56 : art?.kind === 'app' ? art.arc56 : null;
      if (!arc56 || !Array.isArray(arc56.methods)) throw new Error('Choose the application\'s ARC-56 file, or compile its source first.');
      const t: Target = { name: arc56.name ?? 'Application', network: net(), appId: BigInt(id.input.value.trim()), arc56, compiler: f ? 'unknown' : art!.compiler };
      rememberApp({ name: t.name, network: t.network, appId: t.appId.toString(), arc56, compiler: t.compiler, at: Date.now() });
      S.target = t; renderPanel();
    } catch (e) { log('error', message(e)); }
  };
  return h('div', { class: 'group' }, h('h3', {}, 'Open an application'),
    known.length ? h('div', { class: 'list', style: 'margin-bottom:10px' }, ...known.map((k) => h('div', { class: 'row' },
      h('button', { class: 'item', type: 'button', style: 'flex:1', onclick: () => { S.target = { name: k.name, network: net(), appId: BigInt(k.appId), arc56: k.arc56 as Arc56, compiler: k.compiler }; renderPanel(); } }, h('span', { class: 'name' }, k.name), h('span', { class: 'meta mono' }, k.appId)),
      h('button', { class: 'link', type: 'button', onclick: () => { forgetApp(k.network, k.appId); renderPanel(); } }, 'forget')))) : null,
    id.el, h('div', { class: 'field' }, h('label', {}, 'ARC-56 file'), file, h('div', { class: 'help' }, 'Left empty, the description from the current compile is used.')),
    h('button', { class: 'btn', type: 'button', onclick: () => void open() }, 'Open'));
}

function rows(list: Shown[]): HTMLElement {
  if (!list.length) return h('p', { class: 'help' }, 'Nothing stored.');
  return h('table', { class: 'state' }, ...list.map((x) => h('tr', { title: `raw ${x.raw}` }, h('td', { class: 'mono' }, x.name), h('td', { class: 'meta' }, x.type), h('td', { class: 'mono' }, x.value))));
}
function stateGroup(t: Target): HTMLElement {
  const key = `${t.network}/${t.appId}`;
  const keys = ((t.arc56.state as { keys?: Arc56Keys } | undefined)?.keys) ?? {};
  const read = async (): Promise<void> => {
    state = { key, at: Date.now(), open: state?.key === key ? state.open : new Set() };
    renderPanel();
    try { state = { ...state, s: await appState(t.network, t.appId, wallet.account() ?? undefined) }; } catch (e) { state = { ...state, error: message(e) }; }
    renderPanel();
  };
  const st = state?.key === key ? state : null;
  const s = st?.s;
  const box = (b: AppState['boxes'][number]): HTMLElement => {
    const id = toBase64(b.name);
    const w = b.value ? words(b.value) : [];
    const named32 = Object.entries(keys.box ?? {}).find(([, k]) => k.key === id)?.[0];
    return h('details', { class: 'box', open: st!.open.has(id), ontoggle: (e: Event) => { if ((e.target as HTMLDetailsElement).open) st!.open.add(id); else st!.open.delete(id); } },
      h('summary', {}, h('span', { class: 'mono' }, named32 ?? keyText(b.name)), h('span', { class: 'meta' }, b.size < 0 ? ' · not read' : ` · ${b.size} bytes${b.value && b.size % 32 === 0 ? ` · ${w.length} word${w.length === 1 ? '' : 's'} not zero` : ''}`)),
      !b.value ? h('p', { class: 'help' }, 'Only the first boxes are read; this one is listed.') :
        b.size % 32 === 0 ? (w.length ? h('table', { class: 'state' }, ...w.map((x) => h('tr', {}, h('td', { class: 'meta' }, `word ${x.at}`), h('td', { class: 'mono' }, x.uint < 1n << 64n ? x.uint.toString() : `0x${x.hex}`)))) : h('p', { class: 'help' }, 'Every word is zero.'))
          : h('div', { class: 'mono', style: 'word-break:break-all;font-size:.74rem' }, Array.from(b.value.subarray(0, 256), (x) => x.toString(16).padStart(2, '0')).join('') + (b.size > 256 ? '…' : '')));
  };
  return h('div', { class: 'group' }, h('h3', {}, 'State'),
    h('div', { class: 'row', style: 'margin-bottom:8px' }, h('button', { class: 'btn small', type: 'button', onclick: () => void read() }, s || st?.error ? 'Read again' : 'Read state'),
      st ? h('span', { class: 'help' }, st.s || st.error ? `read ${new Date(st.at).toLocaleTimeString()}` : 'reading…') : h('span', { class: 'help' }, 'Straight from the chain. No wallet needed.')),
    st?.error ? h('div', { class: 'err' }, st.error) : null,
    s ? h('div', {},
      h('div', { class: 'help', style: 'margin:4px 0' }, 'Global'), rows(named(s.global, keys.global)),
      wallet.account() ? h('div', {}, h('div', { class: 'help', style: 'margin:8px 0 4px' }, `Local, for ${wallet.account()!.slice(0, 6)}…`), s.local ? rows(named(s.local, keys.local)) : h('p', { class: 'help' }, 'This account has not opted in.')) : null,
      h('div', { class: 'help', style: 'margin:8px 0 4px' }, `Boxes (${s.boxes.length}${s.moreBoxes ? '+' : ''})`),
      s.boxes.length ? h('div', {}, ...s.boxes.map(box)) : h('p', { class: 'help' }, 'None.'),
      t.compiler === 'puya-sol' ? h('p', { class: 'help', style: 'margin-top:6px' }, 'Solidity storage is kept in boxes named by a hash of the slot, in pages of 64 words; immutables are in global state.') : null) : null);
}

export function interactPanel(): HTMLElement[] {
  const body = h('div', { class: 'panel-body' });
  const t = S.target && S.target.network === net() && isNetworkId(S.target.network) ? S.target : null;
  if (!t) {
    if (S.target) body.append(h('div', { class: 'notice', style: 'margin:0 0 10px' }, `${S.target.name} is on ${S.target.network}; the page is on ${net()}.`));
    body.append(chooser());
    return [body];
  }
  const address = algosdk.getApplicationAddress(t.appId).toString();
  const key = `${t.network}/${t.appId}`;
  const verify = async (): Promise<void> => {
    const a = artifact();
    if (!a || a.kind !== 'app') { log('error', 'Compile the source first: the check compares the chain with the current compile.'); return; }
    try { const c = checkLive(a, await liveApp(t.network, t.appId)); live = { key, text: c.note, ok: c.ok }; log(c.ok ? 'ok' : 'warning', `Application ${t.appId}: ${c.note}`); }
    catch (e) { live = { key, text: message(e), ok: false }; }
    renderPanel();
  };
  const readAcct = async (): Promise<void> => {
    try { const b = await balance(t.network, address); acct = { key, text: `${algos(b.amount)} Algos; must keep ${algos(b.min)}` }; } catch (e) { acct = { key, text: message(e) }; }
    renderPanel();
  };
  const fund = input('Fund the account', { meta: 'Algos', placeholder: '0.5' });
  const sendFund = async (): Promise<void> => {
    let amt: bigint;
    try { amt = microAlgos(fund.input.value); } catch (e) { log('error', message(e)); return; }
    const sent = await act((sp, fee) => ({ txns: [payment({ sender: wallet.account()!, receiver: address, amount: amt, sp: withFee(sp, fee) })] }), { what: `Fund ${t.name}`, appCalls: false });
    if (sent) void readAcct();
  };
  const methods = t.arc56.methods.filter((m) => m.name !== '__postInit' && (m.actions?.call ?? ['NoOp']).length);
  const reads = methods.filter((m) => m.readonly);
  const writes = methods.filter((m) => !m.readonly);
  body.append(
    h('div', { class: 'group' }, h('h3', {}, t.name),
      kv('Application', h('a', { class: 'mono', href: explorer(t.network, 'app', t.appId.toString()), target: '_blank', rel: 'noopener' }, t.appId.toString())),
      kv('Account', address),
      kv('Balance', acct?.key === key ? acct.text : h('button', { class: 'link', type: 'button', onclick: () => void readAcct() }, 'read it')),
      kv('Is it this source?', live?.key === key ? h('span', { class: live.ok ? 'ok' : 'err' }, live.text) : h('button', { class: 'link', type: 'button', onclick: () => void verify() }, 'compare the chain with the current compile')),
      h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'link', type: 'button', onclick: () => { S.target = null; renderPanel(); } }, 'open another')),
      h('details', { style: 'margin-top:8px' }, h('summary', { class: 'help' }, 'Fund the application account'), fund.el,
        h('button', { class: 'btn small', type: 'button', disabled: !wallet.account() || S.busy, onclick: () => void sendFund() }, 'Simulate and fund')),
      input('Highest fee for a call', { value: maxFeeText, meta: 'Algos', onchange: (v) => { maxFeeText = v; } }).el),
    h('div', { class: 'group' }, h('h3', {}, `Read (${reads.length})`), ...reads.map((m) => card(t, m))),
    h('div', { class: 'group' }, h('h3', {}, `Write (${writes.length})`),
      writes.length && !wallet.account() ? h('p', { class: 'help', style: 'margin-bottom:8px' }, 'Sending needs a connected wallet. Simulate works without one.') : null,
      ...writes.map((m) => card(t, m))),
  );
  body.append(stateGroup(t));
  const bare = bareCard(t);
  if (bare) body.append(bare);
  return [body];
}
