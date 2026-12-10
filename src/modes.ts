// The modes: one for each kind of thing Algorand calls a contract. A mode decides the language,
// the compiler, which options the compiler may be given, and how the result is deployed.
import type { ModeId } from '../shared/types.ts';
import type { Kind } from './kinds.ts';
import { asaToken } from './generators/asaToken.ts';
import { consensus } from './generators/consensus.ts';
import { counter, greeter } from './generators/counter.ts';
import { asaOptIn, callOneApp, hashLock, lowFee } from './generators/lsig.ts';
import { blankApp, optInApp, updatableApp } from './generators/native.ts';
import { vault } from './generators/vault.ts';

export type Mode = {
  id: ModeId; label: string; short: string;
  language: 'solidity' | 'typescript' | 'none';
  compiler: 'puya-sol' | 'puya-ts' | null;
  kinds: Kind[];
  about: string;
  /** What this mode cannot do, said before anyone builds on it. */
  limits: string[];
};

export const MODES: Mode[] = [
  {
    id: 'application', label: 'Application', short: 'App', language: 'solidity', compiler: 'puya-sol',
    kinds: [counter, greeter, asaToken, vault, consensus],
    about: 'A stateful smart contract, written in Solidity and compiled to the AVM by puya-sol. One application per contract; storage in boxes the application account pays for.',
    limits: [
      'It can never be updated or deleted, by anyone: its creator\'s minimum balance stays locked.',
      'No opt-in and no per-account state: use the Native mode for those.',
      'Both programs together must fit in 16 KiB.',
      'A failed inner call aborts the whole transaction: catch never runs.',
      'puya-sol is pre-release and has not been audited.',
    ],
  },
  {
    id: 'logicsig-account', label: 'Logic signature · contract account', short: 'Lsig account', language: 'solidity', compiler: 'puya-sol',
    kinds: [hashLock, asaOptIn, lowFee],
    about: 'A stateless program whose hash is an address. Transactions from that address carry the program instead of a signature, and the program alone decides which are valid.',
    limits: [
      'No storage, no logs, no inner transactions, no balances, no round and no time.',
      'A program that approves payments decides where the whole balance can go: check close-to and rekey.',
      'Whatever the program approves, anyone may send.',
    ],
  },
  {
    id: 'logicsig-delegated', label: 'Logic signature · delegated', short: 'Lsig delegated', language: 'solidity', compiler: 'puya-sol',
    // The recurring payment kind in generators/lsig.ts is not offered: it does not yet pin its receiver.
    kinds: [callOneApp, lowFee],
    about: 'The same kind of program, signed once by an account. Whoever holds the signed program can send, from that account, the transactions the program approves.',
    limits: [
      'Browser wallets do not sign programs. Signing is done on the command line (acb lsig sign), and the signed file is imported here.',
      'A delegation cannot be revoked: it ends at the round the program names, or when the account is rekeyed.',
      'Read every condition. What the program does not forbid, the holder may do with your account.',
    ],
  },
  {
    id: 'asa', label: 'Asset (ASA)', short: 'ASA', language: 'none', compiler: null, kinds: [],
    about: 'An Algorand Standard Asset: a token built into the protocol. Nothing is compiled; the asset is created and managed with ordinary transactions.',
    limits: [
      'Total supply and decimals are fixed at creation.',
      'A role address set to empty is gone for good.',
      'Every holder must opt in before it can receive the asset.',
    ],
  },
  {
    id: 'native-app', label: 'Native application', short: 'Native', language: 'typescript', compiler: 'puya-ts',
    kinds: [optInApp, updatableApp, blankApp],
    about: 'A stateful smart contract in Algorand TypeScript, compiled by puya-ts. For what Solidity on the AVM cannot express: opt-in and local state, and applications that can be updated or deleted.',
    limits: [
      'Both programs together must fit in 16 KiB.',
      'An updatable application is only as trustworthy as whoever may update it.',
    ],
  },
];

export const modeById = (id: string): Mode => MODES.find((m) => m.id === id) ?? MODES[0];
export const kindOf = (mode: Mode, id: string): Kind | undefined => mode.kinds.find((k) => k.id === id) ?? mode.kinds[0];
export const isLsig = (id: ModeId): boolean => id === 'logicsig-account' || id === 'logicsig-delegated';
