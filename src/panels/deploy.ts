// Deploy: what the compile produced, measured against what the network allows, and then the way
// onto the chain that this kind of program takes.
import algosdk from 'algosdk';
import { fromBase64, toBase64 } from '../../shared/hash.ts';
import { APP_LIMIT, LSIG_FREE_BYTES, LSIG_LIMIT, PAGE, algos, creatorMbr, microAlgos, optInMbr, solAppFunding } from '../../shared/limits.ts';
import { appCreate, assetOptIn, assetTransfer, bareCall, lsigAddress, lsigSurcharge, methodCall, payment, withFee } from '../../shared/plan.ts';
import { makeProof } from '../../shared/proof.ts';
import type { AppArtifact, Arc56Method, LsigArtifact } from '../../shared/types.ts';
import { balance } from '../chain/algod.ts';
import { rememberApp } from '../store.ts';
import { S, artifact, copy, download, explorer, fresh, h, input, kind, kv, log, message, net, opts, renderAll, renderPanel, title, wallet } from '../ui.ts';
import { act } from './act.ts';
import { argInputs, type ArgInputs } from './args.ts';
import { compileRequest } from './build.ts';

/** Applications created in this session, by network and approval program. */
const created = new Map<string, { appId: bigint; constructed: boolean }>();
const keyOf = (a: AppArtifact): string => `${net()}/${a.approval.sha256}`;
let maxFeeText = '0.02';
let fundText = '';
let fundFor = '';

const meter = (used: number, limit: number): HTMLElement => {
  const pct = Math.min(100, Math.round((used / limit) * 100));
  return h('div', { class: 'meter', title: `${used} of ${limit} bytes` }, h('div', { class: `meter-fill ${used > limit ? 'over' : pct > 85 ? 'near' : ''}`, style: `width:${pct}%` }));
};
const hash = (label: string, sha: string): HTMLElement => h('div', { class: 'kv' }, label, h('span', { class: 'mono', style: 'word-break:break-all' }, sha), h('button', { class: 'link', type: 'button', onclick: () => void copy(sha, 'Hash') }, 'copy'));
const maxFee = (): bigint => microAlgos(maxFeeText);

function downloads(a: AppArtifact | LsigArtifact): HTMLElement {
  const b = (label: string, f: () => void): HTMLElement => h('button', { class: 'btn small', type: 'button', onclick: f }, label);
  const bin = (name: string, b64: string): void => download(name, fromBase64(b64), 'application/octet-stream');
  const proof = (): void => {
    try {
      const c = S.compiled!;
      const req = compileRequest();
      const p = makeProof({ id: title().toLowerCase(), title: title(), about: kind()?.about ?? '', mode: S.mode.id, entry: req.entry, sources: req.sources, flags: req.flags, result: c.result });
      download(`${title()}.proof.json`, JSON.stringify(p, null, 2), 'application/json');
      log('info', 'Proof written: the source, the options, the compiler and the hash of each program. Anyone with the same compiler can check it.');
    } catch (e) { log('error', message(e)); }
  };
  return h('div', { class: 'row', style: 'flex-wrap:wrap;margin-top:8px' },
    ...(a.kind === 'app'
      ? [b('approval.bin', () => bin(`${a.name}.approval.bin`, a.approval.b64)), b('clear.bin', () => bin(`${a.name}.clear.bin`, a.clear.b64)),
        b('TEAL', () => download(`${a.name}.approval.teal`, a.teal.approval, 'text/plain')),
        a.arc56 ? b('ARC-56', () => download(`${a.name}.arc56.json`, JSON.stringify(a.arc56, null, 2), 'application/json')) : null]
      : [b('.bin', () => bin(`${a.name}.bin`, a.program.b64)), b('TEAL', () => download(`${a.name}.teal`, a.teal, 'text/plain'))]).filter((x): x is HTMLElement => !!x),
    b('Proof', proof));
}

function appCard(a: AppArtifact): HTMLElement {
  const s = a.schema;
  return h('div', { class: 'group' }, h('h3', {}, `${a.name} · application`),
    kv('Programs', `${a.approval.size} + ${a.clear.size} = ${a.totalSize} of ${APP_LIMIT} bytes`), meter(a.totalSize, APP_LIMIT),
    a.overLimit ? h('div', { class: 'err' }, `Over the limit by ${a.totalSize - APP_LIMIT} bytes. No network will accept it. Lower the size: strip revert strings, raise the optimization level, or split the contract.`) : null,
    kv('Extra pages', `${a.extraPages} (${PAGE} bytes each beyond the first)`),
    kv('State', `global ${s.globalInts} uint · ${s.globalBytes} bytes; local ${s.localInts} uint · ${s.localBytes} bytes`),
    kv('Creator keeps', `${algos(creatorMbr(a.extraPages, s.globalInts, s.globalBytes))} Algos locked while the application exists`),
    s.localInts + s.localBytes ? kv('Each member keeps', `${algos(optInMbr(s.localInts, s.localBytes))} Algos locked while opted in`) : null,
    hash('Approval', a.approval.sha256), hash('Clear', a.clear.sha256),
    a.runtime ? h('div', { class: 'err' }, 'This contract was built as two programs (creation and runtime). This page does not deploy that form.') : null,
    downloads(a));
}

function feeField(): HTMLElement {
  return input('Highest fee', { value: maxFeeText, meta: 'Algos', help: 'The most one call may pay. A call pays the minimum fee for itself and for each inner transaction it makes; the exact fee is found by simulating.', onchange: (v) => { maxFeeText = v; } }).el;
}
const walletNote = (): HTMLElement | null => (wallet.account() ? null : h('div', { class: 'notice', style: 'margin:0 0 10px' }, 'Connect a wallet to deploy.'));

function remember(a: AppArtifact, appId: bigint): void {
  if (a.arc56) rememberApp({ name: a.name, network: net(), appId: appId.toString(), arc56: a.arc56, compiler: a.compiler, at: Date.now() });
  if (a.arc56) S.target = { name: a.name, network: net(), appId, arc56: a.arc56, compiler: a.compiler };
}

// ── application compiled from Solidity ───────────────────────────────────────
let ctor: { key: string; args: ArgInputs } | null = null;
function solidityDeploy(a: AppArtifact): HTMLElement[] {
  const state = created.get(keyOf(a));
  const postInit = a.arc56?.methods.find((m) => m.name === '__postInit');
  const hints = (!S.advanced && kind()?.hints?.(opts())) || {};
  if (fundFor !== keyOf(a)) { fundFor = keyOf(a); fundText = algos(hints.fundMicroAlgos ?? solAppFunding(1)); }
  if (postInit && ctor?.key !== keyOf(a)) ctor = { key: keyOf(a), args: argInputs(postInit.args) };
  const blocked = a.overLimit || !!a.runtime || S.busy || !wallet.account();

  const create = async (): Promise<void> => {
    const sender = wallet.account()!;
    const sent = await act((sp, fee) => ({ txns: [appCreate({ sender, artifact: a, sp: withFee(sp, fee) })] }), {
      what: `Create ${a.name}`, maxFee: maxFee(), unaudited: true,
      mainnet: ['This application can never be updated or deleted. Its minimum balance stays locked in my account for good.'],
    });
    if (!sent?.appId) return;
    created.set(keyOf(a), { appId: sent.appId, constructed: !postInit });
    remember(a, sent.appId);
    log('ok', `${a.name} is application ${sent.appId}, at ${algosdk.getApplicationAddress(sent.appId).toString()}.${postInit ? ' It refuses every call until its constructor has run: step 2.' : ''}`, explorer(net(), 'app', sent.appId.toString()));
    renderAll();
  };
  const construct = async (): Promise<void> => {
    if (!state) return;
    let args: algosdk.ABIValue[] = [];
    let fund: bigint;
    try { args = postInit ? ctor!.args.read() : []; fund = microAlgos(fundText); } catch (e) { log('error', message(e)); return; }
    const sender = wallet.account()!;
    const sent = await act((sp, fee, resources) => ({
      txns: postInit
        ? methodCall({ sender, appId: state.appId, method: postInit, args, sp: withFee(sp, fee), resources, fund })
        : [payment({ sender, receiver: algosdk.getApplicationAddress(state.appId).toString(), amount: fund, sp: withFee(sp, fee) })],
    }), { what: postInit ? `Fund ${a.name} and run its constructor` : `Fund ${a.name}`, maxFee: maxFee(), selfApp: state.appId, appCalls: !!postInit, unaudited: true });
    if (!sent) return;
    created.set(keyOf(a), { appId: state.appId, constructed: true });
    log('ok', `${a.name} is live as application ${state.appId}. Call it from the Call view.`);
    S.panel = 'interact';
    renderAll();
  };

  const step = (n: number, label: string, done: boolean, on: boolean, ...kids: (HTMLElement | null)[]): HTMLElement =>
    h('div', { class: `group step ${done ? 'done' : on ? 'on' : 'off'}` }, h('h3', {}, `${done ? '✓' : n} · ${label}`), ...kids);

  return [
    walletNote(),
    h('div', { class: 'group' }, h('h3', {}, 'Before you deploy'),
      h('ul', { class: 'help', style: 'margin:0 0 0 18px' },
        h('li', {}, 'An application compiled from Solidity can never be updated or deleted.'),
        h('li', {}, 'Its storage is in boxes, paid for from the application\'s own account. That is what step 2 funds.'),
        h('li', {}, 'Deploying takes two submissions: a transaction cannot call an application made earlier in its own group.'),
        hints.note ? h('li', {}, hints.note) : null),
      feeField()),
    step(1, 'Create the application', !!state, !state,
      state ? kv('Application', h('a', { href: explorer(net(), 'app', state.appId.toString()), target: '_blank', rel: 'noopener', class: 'mono' }, state.appId.toString())) : h('p', { class: 'help' }, 'Sends the two programs. No constructor runs yet.'),
      state ? kv('Account', algosdk.getApplicationAddress(state.appId).toString()) : null,
      !state ? h('button', { class: 'btn primary', type: 'button', disabled: blocked, onclick: () => void create() }, S.busy ? 'Working…' : 'Simulate and create') : null),
    step(2, postInit ? 'Fund it and run the constructor' : 'Fund it', !!state?.constructed, !!state && !state.constructed,
      h('p', { class: 'help' }, postInit ? 'One group: a payment to the application account, then __postInit with the constructor\'s arguments. Only the creator can send it, and only once.' : 'This contract has no constructor. Its account still needs a balance before it can store anything.'),
      input('Fund the application account with', { value: fundText, meta: 'Algos', help: 'Covers the account\'s minimum balance and its first storage. If the simulation says an account would fall below its minimum, raise this by what it names.', onchange: (v) => { fundText = v; } }).el,
      postInit && !ctor!.args.empty ? h('div', {}, h('div', { class: 'help', style: 'margin:6px 0' }, 'Constructor arguments'), ctor!.args.el) : null,
      state && !state.constructed ? h('button', { class: 'btn primary', type: 'button', disabled: S.busy || !wallet.account(), onclick: () => void construct() }, S.busy ? 'Working…' : 'Simulate and send') : null),
  ].filter((x): x is HTMLElement => !!x);
}

// ── application compiled from Algorand TypeScript ────────────────────────────
let nativeArgs: { key: string; method: Arc56Method | null; args: ArgInputs } | null = null;
function nativeDeploy(a: AppArtifact): HTMLElement[] {
  const creates = (a.arc56?.methods ?? []).filter((m) => (m.actions?.create ?? []).length);
  const bare = (a.arc56?.bareActions?.create ?? []).length > 0;
  if (nativeArgs?.key !== keyOf(a)) nativeArgs = { key: keyOf(a), method: creates[0] ?? null, args: argInputs(creates[0]?.args ?? []) };
  const state = created.get(keyOf(a));
  const na = nativeArgs;
  const create = async (): Promise<void> => {
    let args: algosdk.ABIValue[] = [];
    try { args = na.args.read(); } catch (e) { log('error', message(e)); return; }
    const sender = wallet.account()!;
    const sent = await act((sp, fee, resources) => ({
      txns: na.method ? methodCall({ sender, appId: 0n, method: na.method, args, sp: withFee(sp, fee), resources, create: a }) : [bareCall({ sender, appId: 0n, sp: withFee(sp, fee), onComplete: algosdk.OnApplicationComplete.NoOpOC, create: a })],
    }), { what: `Create ${a.name}`, maxFee: maxFee() });
    if (!sent?.appId) return;
    created.set(keyOf(a), { appId: sent.appId, constructed: true });
    remember(a, sent.appId);
    log('ok', `${a.name} is application ${sent.appId}, at ${algosdk.getApplicationAddress(sent.appId).toString()}. Its account holds nothing yet: fund it from the Call view if it makes inner transactions or uses boxes.`, explorer(net(), 'app', sent.appId.toString()));
    S.panel = 'interact';
    renderAll();
  };
  const actions = a.arc56 ? [...new Set([...(a.arc56.bareActions?.call ?? []), ...a.arc56.methods.flatMap((m) => m.actions?.call ?? [])])] : [];
  return [
    walletNote(),
    h('div', { class: 'group' }, h('h3', {}, 'Create the application'),
      !creates.length && !bare ? h('div', { class: 'err' }, 'The ARC-56 description lists no way to create this application.') : null,
      kv('Lifecycle', actions.length ? actions.join(' · ') : 'NoOp'),
      actions.includes('UpdateApplication') ? h('p', { class: 'help' }, 'Whoever the program lets update it can replace it with any other program.') : null,
      !actions.includes('DeleteApplication') ? h('p', { class: 'help' }, 'It has no delete action: the creator\'s minimum balance for it stays locked for good.') : null,
      na.method ? kv('Create with', `${na.method.name}(${na.method.args.map((x) => x.type).join(',')})`) : kv('Create with', 'a bare call'),
      na.args.empty ? null : na.args.el,
      feeField(),
      state ? kv('Application', h('a', { href: explorer(net(), 'app', state.appId.toString()), target: '_blank', rel: 'noopener', class: 'mono' }, state.appId.toString()))
        : h('button', { class: 'btn primary', type: 'button', disabled: a.overLimit || S.busy || !wallet.account() || (!creates.length && !bare), onclick: () => void create() }, S.busy ? 'Working…' : 'Simulate and create')),
  ].filter((x): x is HTMLElement => !!x);
}

// ── logic signatures ─────────────────────────────────────────────────────────
type Spend = 'pay' | 'optin' | 'axfer' | 'appl';
let spend: Spend = 'pay';
let delegated: { program: string; lsig: algosdk.LogicSigAccount; signer: string } | null = null;
let lsigBalance: { address: string; network: string; text: string } | null = null;

function lsigCard(a: LsigArtifact, address: string): HTMLElement {
  return h('div', { class: 'group' }, h('h3', {}, `${a.name} · logic signature`),
    kv('Program', `${a.program.size} of ${LSIG_LIMIT} bytes`), meter(a.program.size, LSIG_LIMIT),
    a.overLimit ? h('div', { class: 'err' }, 'Over the limit: no network will accept a transaction that carries it.') : null,
    a.program.size > LSIG_FREE_BYTES ? kv('Fee', `+${lsigSurcharge(a.program.size, 1)} microAlgos when it is alone in its group: bytes above ${LSIG_FREE_BYTES} per transaction are charged`) : null,
    hash('SHA-256', a.program.sha256),
    h('div', { class: 'kv' }, 'As an account', h('span', { class: 'mono', style: 'word-break:break-all' }, address), h('button', { class: 'link', type: 'button', onclick: () => void copy(address, 'Address') }, 'copy')),
    a.entryArgs.length ? kv('Arguments', a.entryArgs.map((x) => `${x.name}: ${x.type}`).join(', ')) : null,
    downloads(a));
}

/** A form that builds one transaction from `sender`, attaches the program, simulates and sends. No wallet signs. */
function spendForm(a: LsigArtifact, lsigOf: (args: Uint8Array[]) => algosdk.LogicSigAccount, sender: string): HTMLElement {
  const kinds: [Spend, string][] = [['pay', 'Payment'], ['optin', 'Asset opt-in'], ['axfer', 'Asset transfer'], ['appl', 'Application call']];
  const f = {
    to: input('To', { placeholder: 'receiver' }), amount: input('Amount', { meta: spend === 'pay' ? 'Algos' : 'base units' }),
    asset: input('Asset id'), app: input('Application id'), fee: input('Fee', { value: '0.001', meta: 'Algos' }),
    first: input('First valid round', { placeholder: 'empty: now', help: 'Set this when the program requires a round, for example a multiple of its period.' }),
    lease: input('Lease', { placeholder: '32 bytes of hex, when the program requires one' }),
  };
  const args = argInputs(a.entryArgs);
  const go = async (): Promise<void> => {
    let build: (sp: algosdk.SuggestedParams) => algosdk.Transaction;
    let lsig: algosdk.LogicSigAccount;
    try {
      const raw = args.read();
      lsig = lsigOf(a.entryArgs.map((x, i) => algosdk.ABIType.from(x.type).encode(raw[i])));
      const fee = microAlgos(f.fee.input.value);
      const first = f.first.input.value.trim() ? BigInt(f.first.input.value.trim()) : null;
      const leaseText = f.lease.input.value.trim().replace(/^0x/, '');
      const lease = leaseText ? Uint8Array.from(leaseText.match(/../g) ?? [], (b) => parseInt(b, 16)) : undefined;
      if (lease && lease.length !== 32) throw new Error('Lease: 32 bytes of hex');
      const at = (sp: algosdk.SuggestedParams): algosdk.SuggestedParams => { const p = withFee(sp, fee); return first === null ? p : { ...p, firstValid: first, lastValid: first + 1000n }; };
      const to = (): string => { const t = f.to.input.value.trim(); if (!algosdk.isValidAddress(t)) throw new Error('To: an Algorand address'); return t; };
      const id = (i: HTMLInputElement, what: string): bigint => { if (!/^\d+$/.test(i.value.trim())) throw new Error(`${what}: a number`); return BigInt(i.value.trim()); };
      if (spend === 'pay') { const r = to(); const amt = microAlgos(f.amount.input.value); build = (sp) => payment({ sender, receiver: r, amount: amt, sp: at(sp), lease }); }
      else if (spend === 'optin') { const asset = id(f.asset.input, 'Asset id'); build = (sp) => assetOptIn({ sender, assetId: asset, sp: at(sp) }); }
      else if (spend === 'axfer') { const r = to(); const asset = id(f.asset.input, 'Asset id'); const amt = id(f.amount.input, 'Amount'); build = (sp) => assetTransfer({ sender, receiver: r, assetId: asset, amount: amt, sp: at(sp) }); }
      else { const app = id(f.app.input, 'Application id'); build = (sp) => bareCall({ sender, appId: app, sp: at(sp), onComplete: algosdk.OnApplicationComplete.NoOpOC }); }
    } catch (e) { log('error', message(e)); return; }
    await act((sp) => ({ txns: [build(sp)], lsigs: [lsig] }), { what: `Send from ${sender.slice(0, 6)}… by ${a.name}`, appCalls: false, noWallet: true, unaudited: true });
  };
  return h('div', { class: 'group' }, h('h3', {}, 'Send a transaction it approves'),
    h('p', { class: 'help', style: 'margin-bottom:8px' }, 'The program signs, so no wallet is asked. The transaction is simulated first: if the program rejects it, nothing is sent.'),
    h('div', { class: 'seg', style: 'margin-bottom:8px;flex-wrap:wrap' }, ...kinds.map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(spend === id), onclick: () => { spend = id; renderPanel(); } }, label))),
    spend === 'pay' || spend === 'axfer' ? f.to.el : null,
    spend === 'optin' || spend === 'axfer' ? f.asset.el : null,
    spend === 'pay' || spend === 'axfer' ? f.amount.el : null,
    spend === 'appl' ? f.app.el : null,
    f.fee.el, f.first.el, spend === 'pay' ? f.lease.el : null,
    args.empty ? null : h('div', { class: 'lsig-args' }, h('div', { class: 'help', style: 'margin:6px 0' }, 'Arguments for the program'), args.el),
    h('button', { class: 'btn primary', type: 'button', disabled: S.busy || a.overLimit, onclick: () => void go() }, S.busy ? 'Working…' : 'Simulate and send'));
}

function lsigAccountDeploy(a: LsigArtifact): HTMLElement[] {
  const program = fromBase64(a.program.b64);
  const address = lsigAddress(program);
  const amount = input('Amount', { value: '1', meta: 'Algos' });
  const refresh = async (): Promise<void> => {
    try { const b = await balance(net(), address); lsigBalance = { address, network: net(), text: `${algos(b.amount)} Algos, of which ${algos(b.spendable)} can be spent` }; }
    catch (e) { lsigBalance = { address, network: net(), text: `not read: ${message(e)}` }; }
    renderPanel();
  };
  const fund = async (): Promise<void> => {
    let amt: bigint;
    try { amt = microAlgos(amount.input.value); } catch (e) { log('error', message(e)); return; }
    const sender = wallet.account()!;
    const sent = await act((sp, fee) => ({ txns: [payment({ sender, receiver: address, amount: amt, sp: withFee(sp, fee) })] }), {
      what: `Fund ${a.name}`, appCalls: false, unaudited: true,
      mainnet: ['Whatever this program approves, anyone may send. I have read what it approves.'],
    });
    if (sent) void refresh();
  };
  const known = lsigBalance && lsigBalance.address === address && lsigBalance.network === net() ? lsigBalance.text : null;
  return [
    lsigCard(a, address),
    h('div', { class: 'group' }, h('h3', {}, 'The account'),
      h('p', { class: 'help', style: 'margin-bottom:8px' }, 'There is nothing to deploy. The address above exists as soon as it holds Algos, and from then on the program decides what leaves it. Anyone who has the program can send what it approves.'),
      kv('Balance', known ?? h('button', { class: 'link', type: 'button', onclick: () => void refresh() }, 'read it')),
      amount.el,
      h('button', { class: 'btn primary', type: 'button', disabled: S.busy || !wallet.account() || a.overLimit, onclick: () => void fund() }, wallet.account() ? 'Simulate and fund' : 'Connect a wallet to fund it')),
    spendForm(a, (args) => new algosdk.LogicSigAccount(program, args), address),
  ];
}

function lsigDelegatedDeploy(a: LsigArtifact): HTMLElement[] {
  const program = fromBase64(a.program.b64);
  const mine = delegated && delegated.program === a.program.sha256 ? delegated : null;
  const file = h('input', { type: 'file', accept: '.lsig,.json,.txt,application/octet-stream' });
  file.addEventListener('change', () => void (async () => {
    const f = file.files?.[0];
    if (!f) return;
    try {
      const raw = new Uint8Array(await f.arrayBuffer());
      const text = new TextDecoder().decode(raw).trim();
      // acb lsig sign writes base64 of the signed program; goal writes the bytes themselves.
      const bytes = /^[A-Za-z0-9+/=\s]+$/.test(text) ? fromBase64(text.replace(/\s/g, '')) : raw;
      let acct: algosdk.LogicSigAccount;
      try { acct = algosdk.LogicSigAccount.fromByte(bytes); } catch { acct = new algosdk.LogicSigAccount(new Uint8Array()); acct.lsig = algosdk.decodeMsgpack(bytes, algosdk.LogicSig); }
      if (toBase64(acct.lsig.logic) !== a.program.b64) throw new Error('That file signs a different program from the one compiled here.');
      if (!acct.lsig.sig && !acct.lsig.msig) throw new Error('That file holds the program without a signature.');
      if (!acct.sigkey && acct.lsig.sig) throw new Error('That file does not name the account that signed. Sign it with "acb lsig sign", which records it.');
      const signer = acct.address().toString();
      if (!acct.verify()) throw new Error('The signature in that file does not verify.');
      delegated = { program: a.program.sha256, lsig: acct, signer };
      log('ok', `Signed program loaded: ${signer} has delegated to ${a.name}.`);
    } catch (e) { delegated = null; log('error', message(e)); }
    renderPanel();
  })());
  return [
    lsigCard(a, lsigAddress(program)),
    h('div', { class: 'group' }, h('h3', {}, '1 · Sign it'),
      h('p', { class: 'help', style: 'margin-bottom:8px' }, 'Signing a program lets anyone who holds the signed copy send, from your account, whatever the program approves. Browser wallets will not sign a program, and that is deliberate. It is signed on the command line, with the key in your environment:'),
      h('pre', { class: 'doc', style: 'max-height:none' }, `# download ${a.name}.bin above, then, in the repository:\nALGORAND_DEPLOYER_MNEMONIC="…25 words…" \\\n  node companion/cli.ts lsig sign ${a.name}.bin --out ${a.name}.lsig`),
      h('p', { class: 'help' }, 'A delegation cannot be withdrawn. It ends when the program says so, or when the account is rekeyed.')),
    h('div', { class: 'group' }, h('h3', {}, '2 · Load the signed program'), file,
      mine ? kv('Signed by', mine.signer) : h('p', { class: 'help' }, 'The file stays in this page: it is not uploaded.')),
    mine ? spendForm(a, (args) => { const l = new algosdk.LogicSigAccount(program, args); l.lsig.sig = mine.lsig.lsig.sig; l.lsig.msig = mine.lsig.lsig.msig; l.sigkey = mine.lsig.sigkey; return l; }, mine.signer) : null,
  ].filter((x): x is HTMLElement => !!x);
}

export function deployPanel(): HTMLElement[] {
  const body = h('div', { class: 'panel-body' });
  if (S.mode.id === 'asa') { body.append(h('p', { class: 'note' }, 'An asset is not compiled or deployed: create and manage it from the Build view.')); return [body]; }
  if (!fresh()) {
    body.append(h('div', { class: 'group' }, h('h3', {}, 'Nothing compiled'), h('p', { class: 'note' }, S.compiled ? 'The source or the compiler options changed since the last compile. Compile again: what is deployed is exactly what was compiled.' : 'Compile first. What is deployed is exactly what the compile produced.'),
      h('button', { class: 'btn', type: 'button', onclick: () => { S.panel = 'build'; renderAll(); } }, 'Back to Build')));
    return [body];
  }
  const list = S.compiled!.result.artifacts;
  const a = artifact()!;
  if (list.length > 1) body.append(h('div', { class: 'seg', style: 'margin-bottom:10px;flex-wrap:wrap' }, ...list.map((x) => h('button', { type: 'button', 'aria-pressed': String(x.name === a.name), onclick: () => { S.picked = x.name; renderPanel(); } }, x.name))));
  const t = S.compiled!.result.toolchain;
  body.append(h('div', { class: 'group' }, h('h3', {}, 'Compiled by'),
    kv('Compiler', `${t?.compiler} ${t?.version.slice(0, 12)}${t?.solc ? ` · solc ${t.solc}` : ''}${t?.puya ? ` · Puya ${t.puya}` : ''}`),
    kv('Options', S.compiled!.result.argv.join(' ') || 'defaults'),
    t?.compiler === 'puya-sol' ? h('p', { class: 'help' }, 'puya-sol is pre-release and has not been audited. Read the TEAL before you trust the program with value.') : null));
  if (a.kind === 'app') {
    body.append(appCard(a));
    if (S.mode.id !== 'application' && S.mode.id !== 'native-app') body.append(h('p', { class: 'note' }, 'This is an application. Switch to the Application mode to deploy it.'));
    else body.append(...(a.compiler === 'puya-sol' ? solidityDeploy(a) : nativeDeploy(a)));
  } else {
    body.append(...(S.mode.id === 'logicsig-delegated' ? lsigDelegatedDeploy(a) : lsigAccountDeploy(a)));
  }
  return [body];
}
