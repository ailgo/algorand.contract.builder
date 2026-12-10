// An application that issues an Algorand Standard Asset and is all four of its roles. The token is
// a native asset: wallets, explorers and exchanges see it as any other ASA, and holders opt in to it.
import { Check, U64, bool, license, text, type Kind } from '../kinds.ts';
import { MBR_ACCOUNT, MBR_ASSET, solAppFunding } from '../../shared/limits.ts';

export type AsaTokenOpts = {
  name: string; assetName: string; unit: string; total: string; decimals: string;
  defaultFrozen: boolean; freezable: boolean; clawback: boolean; destroyable: boolean; info: { license: string };
};
const defaults: AsaTokenOpts = {
  name: 'Issuer', assetName: 'My Token', unit: 'MYT', total: '1000000', decimals: '6',
  defaultFrozen: false, freezable: false, clawback: false, destroyable: false, info: { license: 'MIT' },
};

export function printAsaToken(o: AsaTokenOpts = defaults): string {
  const c = new Check();
  const name = c.name(o.name);
  const assetName = c.str(o.assetName, 'assetName', 32);
  const unit = c.str(o.unit, 'unit', 8);
  const decimals = c.uint(o.decimals, 'decimals', 19n);
  const whole = c.uint(o.total, 'total', U64, 1n);
  const total = whole * 10n ** decimals;
  if (!c.errors.total && !c.errors.decimals && total > U64) c.errors.total = 'Total times 10^decimals must fit in 64 bits.';
  const lic = c.license(o);
  c.done();
  const fns: string[] = [];
  if (o.freezable || o.defaultFrozen) fns.push(`
    /// Freeze or unfreeze one holder.
    function freeze(address holder, bool frozen) external onlyOwner {
        Asset.freeze(assetId, holder, frozen);
    }`);
  if (o.clawback) fns.push(`
    /// Move units from any holder to any other: both must have opted in.
    function clawback(address from, address to, uint64 amount) external onlyOwner {
        Asset.transfer(assetId, from, to, amount);
    }`);
  if (o.destroyable) fns.push(`
    /// Destroy the asset. Every unit must be back in this application's account.
    function destroy() external onlyOwner {
        Asset.destroy(assetId);
    }`);
  return `// SPDX-License-Identifier: ${lic}
pragma solidity ^0.8.20;

import {Asset} from "libs/AVM.sol";

/// @title ${name}: issues the ${assetName} (${unit}) asset
/// @notice The constructor creates a native Algorand asset of ${whole} ${unit} with ${decimals} decimals${o.defaultFrozen ? ', frozen by default,' : ''}
/// held by this application, which is its manager, reserve, freeze and clawback address.
/// @dev The application account must hold the asset's minimum balance before the constructor runs,
/// and the constructor's call must pay the fee of the inner transaction that creates the asset.
contract ${name} {
    address public immutable owner;
    uint64 public assetId;

    event Issued(uint64 assetId);
    event Sent(address to, uint64 amount);

    modifier onlyOwner() {
        require(msg.sender == owner, "not the owner");
        _;
    }

    constructor() {
        owner = msg.sender;
        assetId = Asset.create(${total}, ${decimals}, "${assetName}", "${unit}"${o.defaultFrozen ? ', true' : ''});
        emit Issued(assetId);
    }

    /// Send units from this application's holding. The receiver must have opted in to the asset.
    function send(address to, uint64 amount) external onlyOwner {
        Asset.transfer(assetId, address(this), to, amount);
        emit Sent(to, amount);
    }

    /// What \`holder\` holds, in base units. Zero when it has not opted in.
    function balanceOf(address holder) external view returns (uint64) {
        return Asset.balance(holder, assetId);
    }
${fns.join('\n')}${fns.length ? '\n' : ''}}
`;
}

export const asaToken: Kind = {
  id: 'AsaToken', label: 'ASA token', file: (o) => `${String(o.name)}.sol`,
  about: 'A token on Algorand is a native asset, not a contract. This application creates one and holds its roles, so the rules for sending, freezing and clawback are the code you read here.',
  api: { print: printAsaToken as never, defaults },
  hints: () => ({ fundMicroAlgos: solAppFunding(1) + MBR_ASSET + MBR_ACCOUNT, innerTxns: 1, note: 'The constructor creates the asset: the application account needs the asset\'s minimum balance first, and the call pays for one inner transaction.' }),
  fields: [
    text('Settings', 'name', 'Contract name'),
    text('Asset', 'assetName', 'Asset name', 'At most 32 bytes.'),
    text('Asset', 'unit', 'Unit name', 'The ticker. At most 8 bytes.'),
    text('Asset', 'total', 'Total supply', 'In whole tokens. Fixed for ever: an asset\'s total cannot be changed.'),
    text('Asset', 'decimals', 'Decimals', '0 to 19.'),
    bool('Features', 'defaultFrozen', 'Frozen by default', 'Every holder starts frozen, so units move only by this application\'s clawback.'),
    bool('Features', 'freezable', 'Freeze'), bool('Features', 'clawback', 'Clawback'), bool('Features', 'destroyable', 'Destroy'),
    license,
  ],
};
