// The wallet: Pera, Defly and Lute on the public networks, and KMD on a LocalNet. The wallet code
// is loaded only when a wallet is first asked for, so the page opens without it.
import type algosdk from 'algosdk';
import type { BaseWallet, WalletManager } from '@txnlab/use-wallet';
import { DEFAULT_NETWORK, NETWORKS, isNetworkId, type NetworkId } from '../../shared/networks.ts';

const KEY = 'algorand.contract.builder:network:v1';
let network: NetworkId = (() => { try { const v = localStorage.getItem(KEY); return isNetworkId(v) ? v : DEFAULT_NETWORK; } catch { return DEFAULT_NETWORK; } })();
let manager: WalletManager | null = null;
let loading: Promise<WalletManager> | null = null;
const listeners = new Set<() => void>();
const changed = (): void => { for (const l of listeners) l(); };
export const onWalletChange = (f: () => void): void => { listeners.add(f); };

export const activeNetwork = (): NetworkId => network;

async function load(): Promise<WalletManager> {
  return (loading ??= (async () => {
    const [{ WalletManager }, { pera }, { defly }, { lute }, { kmd }] = await Promise.all([
      import('@txnlab/use-wallet'), import('@perawallet/use-wallet-pera'), import('@txnlab/use-wallet-defly'), import('@galaxypay/use-wallet-lute'), import('@txnlab/use-wallet-kmd'),
    ]);
    const net = (id: NetworkId) => ({ algod: { baseServer: NETWORKS[id].algod[0].url, token: NETWORKS[id].algod[0].token, port: '' }, ...(NETWORKS[id].genesisHash ? { genesisHash: NETWORKS[id].genesisHash } : {}), isTestnet: id !== 'mainnet' });
    const local = { supportedNetworks: ['localnet'] };
    const m = new WalletManager({
      wallets: [pera(), defly(), lute({ siteName: 'algorand.contract.builder' }), { ...kmd(), capabilities: local }],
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
export const resume = (): void => { try { if (Object.keys(localStorage).some((k) => k.includes('txnlab-use-wallet'))) void load().catch(() => undefined); } catch { /* no storage */ } };

export async function setNetwork(id: NetworkId): Promise<void> {
  network = id;
  try { localStorage.setItem(KEY, id); } catch { /* not kept */ }
  if (manager) await manager.setActiveNetwork(id);
  changed();
}

export type WalletChoice = { id: string; name: string; icon: string; connect: () => Promise<string> };
/** The wallets that work on the chosen network. */
export async function wallets(): Promise<WalletChoice[]> {
  const m = await load();
  return m.availableWallets.map((w: BaseWallet) => ({
    id: w.id, name: w.metadata.name, icon: w.metadata.icon,
    connect: async () => {
      const accounts = await w.connect();
      w.setActive();
      changed();
      if (!accounts.length) throw new Error('The wallet shared no account.');
      return m.activeAddress ?? accounts[0].address;
    },
  }));
}
export const account = (): string | null => manager?.activeAddress ?? null;
export const walletName = (): string => manager?.activeWallet?.metadata.name ?? '';
export const accounts = (): string[] => manager?.activeWalletAddresses ?? [];
export function useAccount(address: string): void { manager?.activeWallet?.setActiveAccount(address); changed(); }
export async function disconnect(): Promise<void> { await manager?.activeWallet?.disconnect(); changed(); }

/** Asks the wallet to sign the transactions at `indexes` of the group. The rest come back untouched. */
export async function sign(txns: algosdk.Transaction[], indexes: number[]): Promise<(Uint8Array | null)[]> {
  const m = await load();
  if (!m.activeWallet || !m.activeAddress) throw new Error('Connect a wallet first.');
  return m.activeWallet.signTransactions(txns, indexes);
}
