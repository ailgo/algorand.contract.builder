// The wallet: Parsec, Pera, Defly and Lute on the public networks, and KMD on a LocalNet. The wallet
// code is loaded only when a wallet is first asked for, so the page opens without it.
import type algosdk from 'algosdk';
import type { BaseWallet, WalletManager } from '@txnlab/use-wallet';
import { DEFAULT_NETWORK, NETWORKS, isNetworkId, type NetworkId } from '../../shared/networks.ts';
import { nodeOf } from './algod.ts';
import { PARSEC_ICON, parsecProvider, parsecSays, probeParsec } from './parsec.ts';

const KEY = 'algorand.contract.builder:network:v1';
let network: NetworkId = (() => { try { const v = localStorage.getItem(KEY); return isNetworkId(v) ? v : DEFAULT_NETWORK; } catch { return DEFAULT_NETWORK; } })();
let manager: WalletManager | null = null;
let loading: Promise<WalletManager> | null = null;
const listeners = new Set<() => void>();
/** What the page is about to do, said to a wallet that shows a message with its request. */
let asking = '';
const parsec = parsecProvider({ message: () => (asking ? `algorand.contract.builder: ${asking}` : 'algorand.contract.builder asks for a signature.') });
const PARSEC_NAME = 'Parsec';
const changed = (): void => { for (const l of listeners) l(); };
export const onWalletChange = (f: () => void): void => { listeners.add(f); };

export const activeNetwork = (): NetworkId => network;

async function load(): Promise<WalletManager> {
  return (loading ??= (async () => {
    const [{ WalletManager, custom }, { pera }, { defly }, { lute }, { kmd }] = await Promise.all([
      import('@txnlab/use-wallet'), import('@perawallet/use-wallet-pera'), import('@txnlab/use-wallet-defly'), import('@galaxypay/use-wallet-lute'), import('@txnlab/use-wallet-kmd'),
    ]);
    const net = (id: NetworkId) => ({ algod: { baseServer: nodeOf(id).url, token: nodeOf(id).token, port: '' }, ...(NETWORKS[id].genesisHash ? { genesisHash: NETWORKS[id].genesisHash } : {}), isTestnet: id !== 'mainnet' });
    const local = { supportedNetworks: ['localnet'] };
    const m = new WalletManager({
      wallets: [custom({ provider: parsec as never, metadata: { name: PARSEC_NAME, icon: PARSEC_ICON }, capabilities: { supportedNetworks: ['mainnet', 'testnet'] } } as never), pera(), defly(), lute({ siteName: 'algorand.contract.builder' }), { ...kmd(), capabilities: local }],
      networks: { mainnet: net('mainnet'), testnet: net('testnet'), localnet: { ...net('localnet'), algod: { baseServer: 'http://localhost', port: 4001, token: NETWORKS.localnet.algod[0].token } } },
      defaultNetwork: network,
      options: { persistNetwork: false },
    });
    m.subscribe(changed);
    await m.setActiveNetwork(network);
    await m.resumeSessions().catch(() => undefined);
    manager = m;
    changed();
    return m;
  })());
}
/** Restores a wallet session from an earlier visit, if there was one. */
export const resume = (): void => { try { if (Object.keys(localStorage).some((k) => k.includes('use-wallet'))) void load().catch(() => undefined); } catch { /* no storage */ } };

export async function setNetwork(id: NetworkId): Promise<void> {
  network = id;
  try { localStorage.setItem(KEY, id); } catch { /* not kept */ }
  if (manager) await manager.setActiveNetwork(id);
  changed();
}

export type WalletChoice = {
  id: string; name: string; icon: string;
  /** ready: it can be asked now. absent: it is not running or not installed. unknown: it is found only by asking. */
  state: 'ready' | 'absent' | 'unknown' | 'connected';
  note: string;
  connect: () => Promise<string>;
};
const ABOUT: Record<string, string> = {
  pera: 'Phone app or Pera Web. Connects by QR code.', defly: 'Phone app. Connects by QR code.', lute: 'Browser extension or web wallet.', kmd: 'The wallet of a LocalNet on this machine.',
};
/** The wallets that work on the chosen network, and whether each can be asked now. */
export async function wallets(): Promise<WalletChoice[]> {
  const m = await load();
  const there = await probeParsec();
  return m.availableWallets.map((w: BaseWallet): WalletChoice => {
    const isParsec = w.metadata.name === PARSEC_NAME;
    const wrongNet = isParsec && there.running && there.network && there.network !== network;
    return {
      id: w.id, name: w.metadata.name, icon: w.metadata.icon,
      state: w.isConnected ? 'connected' : isParsec ? (there.running ? 'ready' : 'absent') : 'unknown',
      note: isParsec
        ? (!there.running ? 'Not running, or locked. Open Parsec and unlock it; it listens on this machine only while unlocked.'
          : wrongNet ? `Running, and set to ${there.network}: set Parsec to ${NETWORKS[network].label}, or change the network here.`
            : `Desktop wallet, running${there.network ? ` on ${there.network}` : ''}. Every request is approved in its own window.`)
        : ABOUT[String(w.id).toLowerCase()] ?? '',
      connect: async () => {
        let accounts;
        try { accounts = await w.connect(); } catch (e) { throw isParsec ? new Error(parsecSays(e)) : e; }
        w.setActive();
        changed();
        if (!accounts.length) throw new Error('The wallet shared no account.');
        return m.activeAddress ?? accounts[0].address;
      },
    };
  });
}
/**
 * What stands between the connected wallet and a send on the page's network, or '' when nothing
 * does. Only a wallet that says which network it is on can be checked; the others refuse a
 * transaction for another network themselves, by its genesis hash.
 */
export async function networkProblem(): Promise<string> {
  if (!manager?.activeWallet || manager.activeWallet.metadata.name !== PARSEC_NAME) return '';
  try {
    const theirs = await parsec.client.network();
    if (theirs && theirs !== network) return `Parsec is on ${theirs} and this page is on ${NETWORKS[network].label}. Set them to the same network; nothing was sent.`;
    const [a] = await parsec.client.accounts();
    if (a && manager.activeAddress && a.address !== manager.activeAddress) return `Parsec's active account is now ${a.address.slice(0, 6)}…, not the ${manager.activeAddress.slice(0, 6)}… connected here. Disconnect and connect again.`;
    return '';
  } catch (e) { return parsecSays(e); }
}
export const account = (): string | null => manager?.activeAddress ?? null;
export const walletName = (): string => manager?.activeWallet?.metadata.name ?? '';
export const accounts = (): string[] => manager?.activeWalletAddresses ?? [];
export function useAccount(address: string): void { manager?.activeWallet?.setActiveAccount(address); changed(); }
export async function disconnect(): Promise<void> { await manager?.activeWallet?.disconnect(); changed(); }

/** Asks the wallet to sign the transactions at `indexes` of the group. The rest come back untouched. */
export async function sign(txns: algosdk.Transaction[], indexes: number[], what = ''): Promise<(Uint8Array | null)[]> {
  const m = await load();
  if (!m.activeWallet || !m.activeAddress) throw new Error('Connect a wallet first.');
  const name = m.activeWallet.metadata.name;
  asking = what;
  try { return await m.activeWallet.signTransactions(txns, indexes); } catch (e) {
    if (name === PARSEC_NAME) throw new Error(parsecSays(e));
    const text = (e as Error)?.message ?? String(e);
    if (/reject|cancel|denied|closed|4001/i.test(text)) throw new Error(`The request was refused in ${name}.`);
    if (/network|genesis/i.test(text)) throw new Error(`${name} is on another network than this page (${NETWORKS[network].label}). Change one of them. (${text})`);
    if (/session|expired|not connected|disconnected/i.test(text)) throw new Error(`The session with ${name} has ended. Disconnect and connect again. (${text})`);
    throw new Error(`${name} did not sign: ${text}`);
  } finally { asking = ''; }
}
