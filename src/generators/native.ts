// Algorand TypeScript, compiled by puya-ts. These are the applications Solidity on the AVM cannot
// express: per-account state that an account opts in to, and applications that can be updated or deleted.
import { Check, bool, license, text, type Kind } from '../kinds.ts';

const head = (lic: string): string => `// SPDX-License-Identifier: ${lic}\n`;

export type OptInOpts = { name: string; closeOut: boolean; info: { license: string } };
const optInDefaults: OptInOpts = { name: 'Membership', closeOut: true, info: { license: 'MIT' } };
export function printOptIn(o: OptInOpts = optInDefaults): string {
  const c = new Check();
  const name = c.name(o.name);
  const lic = c.license(o);
  c.done();
  return `${head(lic)}import { Contract, GlobalState, LocalState, Txn, Uint64, abimethod, type uint64 } from '@algorandfoundation/algorand-typescript'

/**
 * ${name}: per-account state.
 *
 * An account opts in to the application, which sets aside local state for it: the account, not the
 * application, holds the minimum balance for that state. Each member has a count only it can raise.
 */
export class ${name} extends Contract {
  /** How many accounts are opted in. */
  members = GlobalState<uint64>({ initialValue: Uint64(0) })
  /** The sum of every member's count. */
  total = GlobalState<uint64>({ initialValue: Uint64(0) })
  /** This account's count. */
  count = LocalState<uint64>()

  /** Join: sent as an OptIn call. */
  @abimethod({ allowActions: 'OptIn' })
  join(): void {
    this.count(Txn.sender).value = Uint64(0)
    this.members.value = this.members.value + 1
  }

  /** Raise the sender's own count. The sender must have joined. */
  add(amount: uint64): uint64 {
    const next: uint64 = this.count(Txn.sender).value + amount
    this.count(Txn.sender).value = next
    this.total.value = this.total.value + amount
    return next
  }

  @abimethod({ readonly: true })
  countOf(): uint64 {
    return this.count(Txn.sender).value
  }
${o.closeOut ? `
  /** Leave: sent as a CloseOut call. The account's local state is removed and its minimum balance freed. */
  @abimethod({ allowActions: 'CloseOut' })
  leave(): void {
    this.total.value = this.total.value - this.count(Txn.sender).value
    this.members.value = this.members.value - 1
  }
` : ''}
  /**
   * ClearState: an account can always leave this way, whatever the approval program says, and only
   * this program runs. It keeps the counts true when a member clears instead of${o.closeOut ? ' closing out' : ' leaving'}.
   */
  clearStateProgram(): boolean {
    this.total.value = this.total.value - this.count(Txn.sender).value
    this.members.value = this.members.value - 1
    return true
  }
}
`;
}
export const optInApp: Kind = {
  id: 'OptInApp', label: 'Opt-in app (local state)', file: (o) => `${String(o.name)}.algo.ts`,
  about: 'Local state: each account that opts in gets its own values, and pays their minimum balance itself.',
  api: { print: printOptIn as never, defaults: optInDefaults },
  fields: [text('Settings', 'name', 'Name'), bool('Features', 'closeOut', 'Members can leave', 'Adds a CloseOut method. Without it a member leaves only by ClearState, which the application cannot refuse.'), license],
};

export type UpdatableOpts = { name: string; updatable: boolean; deletable: boolean; info: { license: string } };
const updatableDefaults: UpdatableOpts = { name: 'Managed', updatable: true, deletable: true, info: { license: 'MIT' } };
export function printUpdatable(o: UpdatableOpts = updatableDefaults): string {
  const c = new Check();
  const name = c.name(o.name);
  const lic = c.license(o);
  c.done();
  const guard = "assert(Txn.sender === Global.creatorAddress, 'only the creator')";
  return `${head(lic)}import { Contract, GlobalState, Global, Txn, Uint64, abimethod, assert, baremethod, type uint64 } from '@algorandfoundation/algorand-typescript'

/**
 * ${name}: an application its creator can ${[o.updatable && 'update', o.deletable && 'delete'].filter(Boolean).join(' and ') || 'neither update nor delete'}.
 *
 * Update replaces both programs and keeps the application id, its account and its state. Delete
 * removes the application and frees the creator's minimum balance; anything left in the
 * application account stays there, out of reach, so empty it first.
 */
export class ${name} extends Contract {
  version = GlobalState<uint64>({ initialValue: Uint64(1) })
  value = GlobalState<uint64>({ initialValue: Uint64(0) })

  set(value: uint64): void {
    ${guard}
    this.value.value = value
  }

  @abimethod({ readonly: true })
  get(): uint64 {
    return this.value.value
  }
${o.updatable ? `
  /** Sent as an UpdateApplication call carrying the new programs. */
  @baremethod({ allowActions: 'UpdateApplication' })
  update(): void {
    ${guard}
    this.version.value = this.version.value + 1
  }
` : ''}${o.deletable ? `
  /** Sent as a DeleteApplication call. */
  @baremethod({ allowActions: 'DeleteApplication' })
  destroy(): void {
    ${guard}
  }
` : ''}}
`;
}
export const updatableApp: Kind = {
  id: 'UpdatableApp', label: 'Updatable / deletable app', file: (o) => `${String(o.name)}.algo.ts`,
  about: 'An application whose creator can replace its programs or remove it. An application compiled from Solidity can do neither.',
  api: { print: printUpdatable as never, defaults: updatableDefaults },
  fields: [text('Settings', 'name', 'Name'), bool('Lifecycle', 'updatable', 'Creator can update'), bool('Lifecycle', 'deletable', 'Creator can delete'), license],
};

export type BlankOpts = { name: string; info: { license: string } };
const blankDefaults: BlankOpts = { name: 'HelloWorld', info: { license: 'MIT' } };
export function printBlank(o: BlankOpts = blankDefaults): string {
  const c = new Check();
  const name = c.name(o.name);
  const lic = c.license(o);
  c.done();
  return `${head(lic)}import { Contract } from '@algorandfoundation/algorand-typescript'

/** ${name}: one ARC-4 method. */
export class ${name} extends Contract {
  hello(name: string): string {
    return \`Hello, \${name}\`
  }
}
`;
}
export const blankApp: Kind = {
  id: 'BlankApp', label: 'ARC-4 contract', file: (o) => `${String(o.name)}.algo.ts`,
  about: 'The smallest Algorand TypeScript contract.',
  api: { print: printBlank as never, defaults: blankDefaults },
  fields: [text('Settings', 'name', 'Name'), license],
};
