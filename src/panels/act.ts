// One way to send anything: simulate it, say what it will do, ask again on MainNet, then sign.
import { algos } from '../../shared/limits.ts';
import { refCount } from '../../shared/plan.ts';
import { prepare, send, type Builder, type Prepared, type Sent } from '../chain/send.ts';
import { recordTx } from '../store.ts';
import { S, closeDialog, explorer, h, log, message, net, openDialog, renderPanel, wallet } from '../ui.ts';

export type ActOptions = {
  what: string;
  maxFee?: bigint;
  selfApp?: bigint;
  /** False for groups with no application call: nothing to discover, one simulation. */
  appCalls?: boolean;
  /** Extra things to agree to on MainNet, beyond the two that always apply. */
  mainnet?: string[];
  /** True when what is sent came out of puya-sol. */
  unaudited?: boolean;
  /** True when no wallet signs: every transaction carries a logic signature. */
  noWallet?: boolean;
};

/** Asks for each statement to be ticked. Resolves true only when all are and Send is pressed. */
function confirmMainnet(what: string, statements: string[], summary: string): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: boolean): void => { if (!done) { done = true; closeDialog(); resolve(v); } };
    const boxes = statements.map((s) => ({ s, box: h('input', { type: 'checkbox' }) }));
    const go = h('button', { class: 'btn primary', type: 'button', disabled: true, onclick: () => finish(true) }, 'Send on MainNet');
    for (const b of boxes) b.box.addEventListener('change', () => { go.disabled = !boxes.every((x) => x.box.checked); });
    openDialog(`MainNet: ${what}`, h('div', { class: 'dlg-body' },
      h('p', { class: 'note' }, summary),
      ...boxes.map((b) => h('label', { class: 'check', style: 'margin:8px 0' }, b.box, b.s)),
      h('div', { class: 'row', style: 'margin-top:12px' }, go, h('button', { class: 'btn', type: 'button', onclick: () => finish(false) }, 'Cancel'))));
    document.getElementById('dialog')!.addEventListener('close', () => finish(false), { once: true });
  });
}

export function summarize(p: Prepared): string {
  const fees = p.txns.reduce((n, t) => n + t.fee, 0n);
  const inner = p.sim.txns.reduce((n, t) => n + t.inner, 0);
  const parts = [`${p.txns.length} transaction${p.txns.length === 1 ? '' : 's'}`, `fees ${algos(fees)} Algos`];
  if (inner) parts.push(`${inner} inner transaction${inner === 1 ? '' : 's'}`);
  if (refCount(p.resources)) parts.push(`names ${p.resources.boxes.length} box${p.resources.boxes.length === 1 ? '' : 'es'}${p.resources.accounts.length + p.resources.apps.length + p.resources.assets.length ? ` and ${p.resources.accounts.length + p.resources.apps.length + p.resources.assets.length} other reference(s)` : ''}`);
  if (p.sim.budgetAdded) parts.push(`${p.sim.budgetUsed} of ${p.sim.budgetAdded} opcodes`);
  return parts.join(' · ');
}

/** Simulates, confirms and sends. Returns null when it was refused or cancelled; the reason is in the log. */
export async function act(build: Builder, o: ActOptions): Promise<(Sent & { prepared: Prepared }) | null> {
  if (S.busy) return null;
  const network = net();
  if (!o.noWallet && !wallet.account()) { log('error', 'Connect a wallet first.'); return null; }
  S.busy = true; renderPanel();
  try {
    const p = await prepare(network, build, { maxFee: o.maxFee ?? 20_000n, selfApp: o.selfApp, appCalls: o.appCalls });
    log('info', `${o.what}: simulated and accepted. ${summarize(p)}.`);
    if (network === 'mainnet') {
      const ok = await confirmMainnet(o.what, [
        'This is MainNet. It spends real Algos and cannot be undone.',
        ...(o.unaudited ? ['What is sent was compiled by puya-sol, which is pre-release and has not been audited. I have read the program, or accept the risk.'] : []),
        ...(o.mainnet ?? []),
      ], summarize(p));
      if (!ok) { log('info', `${o.what}: not sent.`); return null; }
    }
    const sent = await send(network, p);
    const id = sent.txIds.at(-1)!;
    recordTx({ id, network, what: o.what, at: Date.now(), status: 'confirmed', appId: sent.appId?.toString(), assetId: sent.assetId?.toString() });
    log('ok', `${o.what}: confirmed in round ${sent.round}.`, explorer(network, 'tx', id));
    return { ...sent, prepared: p };
  } catch (e) {
    log('error', `${o.what}: ${message(e)}`);
    return null;
  } finally {
    S.busy = false; renderPanel();
  }
}
