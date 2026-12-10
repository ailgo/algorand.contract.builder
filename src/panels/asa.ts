// Assets: a token built into the protocol. No program, no compiler: each action is one transaction.
import algosdk from 'algosdk';
import { fromHex } from '../../shared/hash.ts';
import { MBR_ASSET, algos } from '../../shared/limits.ts';
import { assetConfig, assetCreate, assetDestroy, assetFreeze, assetOptIn, assetTransfer, withFee, type AssetSpec } from '../../shared/plan.ts';
import { algod } from '../chain/algod.ts';
import { S, explorer, h, input, kv, log, message, net, renderPanel, wallet } from '../ui.ts';
import { act } from './act.ts';

type Action = 'create' | 'optin' | 'transfer' | 'config' | 'freeze' | 'clawback' | 'destroy';
const ACTIONS: [Action, string][] = [['create', 'Create'], ['optin', 'Opt in'], ['transfer', 'Transfer'], ['config', 'Roles'], ['freeze', 'Freeze'], ['clawback', 'Clawback'], ['destroy', 'Destroy']];
let action: Action = 'create';
let assetIdText = '';
type Info = { id: bigint; name: string; unit: string; total: bigint; decimals: number; manager: string; reserve: string; freeze: string; clawback: string; creator: string; defaultFrozen: boolean };
let info: Info | null = null;

const addr = (text: string, what: string, optional = false): string => {
  const t = text.trim();
  if (!t && optional) return '';
  if (!algosdk.isValidAddress(t)) throw new Error(`${what}: an Algorand address`);
  return t;
};
const uint = (text: string, what: string, max = (1n << 64n) - 1n): bigint => {
  const t = text.trim().replace(/_/g, '');
  if (!/^\d+$/.test(t) || BigInt(t) > max) throw new Error(`${what}: a whole number`);
  return BigInt(t);
};
const assetId = (): bigint => { const id = uint(assetIdText, 'Asset id'); if (id === 0n) throw new Error('Asset id: the id of an asset'); return id; };

async function lookup(): Promise<void> {
  try {
    const id = assetId();
    const a = await algod(net()).getAssetByID(id).do();
    const p = a.params;
    if (!p) throw new Error('it has been destroyed');
    info = { id, name: p.name ?? '', unit: p.unitName ?? '', total: p.total, decimals: p.decimals, manager: p.manager ?? '', reserve: p.reserve ?? '', freeze: p.freeze ?? '', clawback: p.clawback ?? '', creator: p.creator, defaultFrozen: !!p.defaultFrozen };
  } catch (e) { info = null; log('error', `Asset not found on ${net()}: ${message(e)}`); }
  renderPanel();
}

function idGroup(): HTMLElement {
  const f = input('Asset id', { value: assetIdText, placeholder: 'for example 10458941', onchange: (v) => { assetIdText = v; info = null; } });
  return h('div', { class: 'group' }, h('h3', {}, 'Asset'), f.el,
    h('button', { class: 'btn small', type: 'button', onclick: () => { assetIdText = f.input.value; void lookup(); } }, 'Look it up'),
    info ? h('div', { style: 'margin-top:8px' },
      kv('Name', `${info.name} (${info.unit})`), kv('Total', `${info.total} base units · ${info.decimals} decimals`),
      kv('Manager', info.manager || 'none: the roles can never change'), kv('Reserve', info.reserve || 'none'),
      kv('Freeze', info.freeze || 'none: holdings can never be frozen'), kv('Clawback', info.clawback || 'none: holdings can never be taken'),
      info.defaultFrozen ? kv('Default', 'frozen') : null) : null);
}

function createForm(): HTMLElement[] {
  const me = wallet.account() ?? '';
  const f = {
    assetName: input('Asset name', { value: 'My Token', help: 'At most 32 bytes.' }),
    unit: input('Unit name', { value: 'MYT', help: 'The ticker. At most 8 bytes.' }),
    total: input('Total supply', { value: '1000000', help: 'In whole tokens. Fixed for ever.' }),
    decimals: input('Decimals', { value: '6', help: '0 to 19. Fixed for ever.' }),
    url: input('URL', { placeholder: 'https://… or ipfs://…', help: 'At most 96 bytes. Where the asset is described.' }),
    hash: input('Metadata hash', { placeholder: '32 bytes of hex, optional' }),
    manager: input('Manager', { value: me, help: 'May change the four role addresses, and destroy the asset. Empty: the roles are fixed for ever.' }),
    reserve: input('Reserve', { value: me, help: 'Where uncirculated units are said to be held. A label: it grants nothing.' }),
    freeze: input('Freeze', { placeholder: 'empty: nobody can freeze', help: 'May freeze and unfreeze any holding.' }),
    clawback: input('Clawback', { placeholder: 'empty: nobody can claw back', help: 'May move units out of any holding.' }),
  };
  const frozen = h('input', { type: 'checkbox' });
  const go = async (): Promise<void> => {
    let spec: AssetSpec;
    try {
      const decimals = Number(uint(f.decimals.input.value, 'Decimals', 19n));
      const total = uint(f.total.input.value, 'Total supply') * 10n ** BigInt(decimals);
      if (total > (1n << 64n) - 1n || total === 0n) throw new Error('Total supply times 10^decimals must be from 1 to 2^64 - 1');
      const bytes = (s: string): number => new TextEncoder().encode(s).length;
      if (bytes(f.assetName.input.value) > 32) throw new Error('Asset name: at most 32 bytes');
      if (bytes(f.unit.input.value) > 8) throw new Error('Unit name: at most 8 bytes');
      if (bytes(f.url.input.value) > 96) throw new Error('URL: at most 96 bytes');
      const hash = f.hash.input.value.trim() ? fromHex(f.hash.input.value.trim()) : undefined;
      if (hash && hash.length !== 32) throw new Error('Metadata hash: 32 bytes of hex');
      spec = {
        total, decimals, defaultFrozen: frozen.checked, assetName: f.assetName.input.value, unitName: f.unit.input.value, url: f.url.input.value.trim(), metadataHash: hash,
        manager: addr(f.manager.input.value, 'Manager', true), reserve: addr(f.reserve.input.value, 'Reserve', true), freeze: addr(f.freeze.input.value, 'Freeze', true), clawback: addr(f.clawback.input.value, 'Clawback', true),
      };
    } catch (e) { log('error', message(e)); return; }
    const sender = wallet.account()!;
    const sent = await act((sp, fee) => ({ txns: [assetCreate({ sender, spec, sp: withFee(sp, fee) })] }), {
      what: `Create asset ${spec.unitName}`, appCalls: false,
      mainnet: ['Total supply and decimals can never be changed.', ...(spec.manager ? [] : ['With no manager, no role can ever be changed and the asset can never be destroyed.'])],
    });
    if (sent?.assetId) {
      assetIdText = sent.assetId.toString();
      log('ok', `Asset ${sent.assetId} created. The creator holds the whole supply.`, explorer(net(), 'asset', assetIdText));
      void lookup();
    }
  };
  return [
    h('div', { class: 'group' }, h('h3', {}, 'The asset'), f.assetName.el, f.unit.el, f.total.el, f.decimals.el, f.url.el, f.hash.el,
      h('label', { class: 'check' }, frozen, 'Frozen by default'), h('div', { class: 'help' }, 'Every holding starts frozen; the freeze address unfreezes holders one by one.')),
    h('div', { class: 'group' }, h('h3', {}, 'Roles'), f.manager.el, f.reserve.el, f.freeze.el, f.clawback.el),
    h('div', { class: 'group' }, h('p', { class: 'help' }, `Creating an asset adds ${algos(MBR_ASSET)} Algos to the creator's minimum balance.`),
      h('button', { class: 'btn primary', type: 'button', disabled: S.busy || !wallet.account(), onclick: () => void go() }, S.busy ? 'Working…' : 'Simulate and create')),
  ];
}

function simple(label: string, fields: Record<string, ReturnType<typeof input>>, note: string, run: () => Promise<void>, extra: HTMLElement[] = []): HTMLElement[] {
  return [idGroup(), h('div', { class: 'group' }, h('h3', {}, label), h('p', { class: 'help', style: 'margin-bottom:8px' }, note), ...Object.values(fields).map((f) => f.el), ...extra,
    h('button', { class: 'btn primary', type: 'button', disabled: S.busy || !wallet.account(), onclick: () => void run().catch((e) => log('error', message(e))) }, S.busy ? 'Working…' : `Simulate and ${label.toLowerCase()}`))];
}

function forms(): HTMLElement[] {
  const me = (): string => wallet.account()!;
  switch (action) {
    case 'create': return createForm();
    case 'optin': return simple('Opt in', {}, `An account must opt in before it can receive an asset. It is a transfer of zero units to yourself, and adds ${algos(MBR_ASSET)} Algos to your minimum balance.`, async () => {
      const id = assetId();
      await act((sp, fee) => ({ txns: [assetOptIn({ sender: me(), assetId: id, sp: withFee(sp, fee) })] }), { what: `Opt in to asset ${id}`, appCalls: false });
    });
    case 'transfer': {
      const f = { to: input('To'), amount: input('Amount', { meta: 'base units', help: 'Whole base units: for an asset with 6 decimals, 1000000 is one token.' }) };
      return simple('Transfer', f, 'The receiver must have opted in.', async () => {
        const id = assetId(); const to = addr(f.to.input.value, 'To'); const amount = uint(f.amount.input.value, 'Amount');
        await act((sp, fee) => ({ txns: [assetTransfer({ sender: me(), receiver: to, assetId: id, amount, sp: withFee(sp, fee) })] }), { what: `Send ${amount} of asset ${id}`, appCalls: false });
      });
    }
    case 'config': {
      const f = {
        manager: input('Manager', { value: info?.manager ?? '' }), reserve: input('Reserve', { value: info?.reserve ?? '' }),
        freeze: input('Freeze', { value: info?.freeze ?? '' }), clawback: input('Clawback', { value: info?.clawback ?? '' }),
      };
      return simple('Set roles', f, 'Only the manager can do this. All four are set at once: look the asset up first so the fields start from what is there. An address left empty is removed, and can never be set again.', async () => {
        const id = assetId();
        const next = { manager: addr(f.manager.input.value, 'Manager', true), reserve: addr(f.reserve.input.value, 'Reserve', true), freeze: addr(f.freeze.input.value, 'Freeze', true), clawback: addr(f.clawback.input.value, 'Clawback', true) };
        const gone = (Object.keys(next) as (keyof typeof next)[]).filter((k) => !next[k]);
        await act((sp, fee) => ({ txns: [assetConfig({ sender: me(), assetId: id, sp: withFee(sp, fee), ...next })] }), {
          what: `Set roles of asset ${id}`, appCalls: false,
          mainnet: gone.length ? [`This removes ${gone.join(', ')} for good.`] : [],
        });
        void lookup();
      });
    }
    case 'freeze': {
      const f = { target: input('Holder') };
      const frozen = h('input', { type: 'checkbox', checked: true });
      return simple('Freeze', f, 'Only the freeze address can do this.', async () => {
        const id = assetId(); const target = addr(f.target.input.value, 'Holder');
        await act((sp, fee) => ({ txns: [assetFreeze({ sender: me(), assetId: id, target, frozen: frozen.checked, sp: withFee(sp, fee) })] }), { what: `${frozen.checked ? 'Freeze' : 'Unfreeze'} ${target.slice(0, 6)}… for asset ${id}`, appCalls: false });
      }, [h('label', { class: 'check', style: 'margin-bottom:8px' }, frozen, 'Frozen (untick to unfreeze)')]);
    }
    case 'clawback': {
      const f = { from: input('From'), to: input('To'), amount: input('Amount', { meta: 'base units' }) };
      return simple('Claw back', f, 'Only the clawback address can do this. It moves units out of one holding into another without the holder\'s signature.', async () => {
        const id = assetId(); const from = addr(f.from.input.value, 'From'); const to = addr(f.to.input.value, 'To'); const amount = uint(f.amount.input.value, 'Amount');
        await act((sp, fee) => ({ txns: [assetTransfer({ sender: me(), receiver: to, assetId: id, amount, clawbackFrom: from, sp: withFee(sp, fee) })] }), { what: `Claw back ${amount} of asset ${id}`, appCalls: false });
      });
    }
    case 'destroy': return simple('Destroy', {}, 'Only the manager can do this, and only while the creator holds every unit. The asset is gone for good.', async () => {
      const id = assetId();
      await act((sp, fee) => ({ txns: [assetDestroy({ sender: me(), assetId: id, sp: withFee(sp, fee) })] }), { what: `Destroy asset ${id}`, appCalls: false, mainnet: ['The asset will no longer exist.'] });
    });
  }
}

export function asaPanel(): HTMLElement[] {
  return [h('div', { class: 'panel-body' },
    h('div', { class: 'group' }, h('h3', {}, S.mode.label), h('p', { class: 'note' }, S.mode.about),
      h('p', { class: 'help' }, 'To put rules on a token in code, use the Application mode\'s "ASA token" kind: an application that creates the asset and holds its roles.')),
    !wallet.account() ? h('div', { class: 'notice', style: 'margin:0 0 10px' }, 'Connect a wallet to send any of these.') : null,
    h('div', { class: 'seg', style: 'margin-bottom:10px;flex-wrap:wrap' }, ...ACTIONS.map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(action === id), onclick: () => { action = id; renderPanel(); } }, label))),
    ...forms())];
}
