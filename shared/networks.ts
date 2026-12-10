// The three networks. The public endpoints are free and need no token; either can be replaced in the page.

export type NetworkId = 'localnet' | 'testnet' | 'mainnet';
export type Network = {
  id: NetworkId; label: string;
  algod: { url: string; token: string }[];
  indexer: string;
  /** base64, as algod reports it. Checked before anything is sent. */
  genesisHash: string;
  explorer: { tx: string; app: string; asset: string; account: string } | null;
};

const lora = (net: string): NonNullable<Network['explorer']> => ({
  tx: `https://lora.algokit.io/${net}/transaction/`, app: `https://lora.algokit.io/${net}/application/`,
  asset: `https://lora.algokit.io/${net}/asset/`, account: `https://lora.algokit.io/${net}/account/`,
});

export const NETWORKS: Record<NetworkId, Network> = {
  testnet: {
    id: 'testnet', label: 'TestNet',
    algod: [{ url: 'https://testnet-api.algonode.cloud', token: '' }, { url: 'https://testnet-api.4160.nodely.dev', token: '' }],
    indexer: 'https://testnet-idx.algonode.cloud',
    genesisHash: 'SGO1GKSzyE7IEPItTxCByw9x8FmnrCDexi9/cOUJOiI=',
    explorer: lora('testnet'),
  },
  mainnet: {
    id: 'mainnet', label: 'MainNet',
    algod: [{ url: 'https://mainnet-api.algonode.cloud', token: '' }, { url: 'https://mainnet-api.4160.nodely.dev', token: '' }],
    indexer: 'https://mainnet-idx.algonode.cloud',
    genesisHash: 'wGHE2Pwdvd7S12BL5FaOP20EGYesN73ktiC1qzkkit8=',
    explorer: lora('mainnet'),
  },
  localnet: {
    id: 'localnet', label: 'LocalNet',
    algod: [{ url: 'http://localhost:4001', token: 'a'.repeat(64) }],
    indexer: 'http://localhost:8980',
    genesisHash: '', // made fresh by every LocalNet
    explorer: lora('localnet'),
  },
};
export const DEFAULT_NETWORK: NetworkId = 'testnet';
export const isNetworkId = (v: unknown): v is NetworkId => v === 'localnet' || v === 'testnet' || v === 'mainnet';
