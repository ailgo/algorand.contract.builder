// An application that holds Algos: anyone deposits, the owner withdraws.
import { Check, license, text, type Kind } from '../kinds.ts';

export type VaultOpts = { name: string; info: { license: string } };
const defaults: VaultOpts = { name: 'Vault', info: { license: 'MIT' } };

export function printVault(o: VaultOpts = defaults): string {
  const c = new Check();
  const name = c.name(o.name);
  const lic = c.license(o);
  c.done();
  return `// SPDX-License-Identifier: ${lic}
pragma solidity ^0.8.20;

/// @title ${name}: Algos anyone can deposit and the owner can withdraw
/// @dev msg.value is in microAlgos. A deposit is a payment to the application account placed
/// immediately before the call, in the same group. A withdrawal is an inner payment, whose fee
/// the caller's transaction pays. Only deposits are counted, and only what is counted can be
/// withdrawn: Algos sent to the application account any other way, the funding paid when it is
/// deployed included, stay there for good.
contract ${name} {
    address public immutable owner;
    uint256 public deposited;

    event Deposited(address from, uint256 amount);
    event Withdrawn(address to, uint256 amount);

    constructor() {
        owner = msg.sender;
    }

    function deposit() external payable {
        deposited += msg.value;
        emit Deposited(msg.sender, msg.value);
    }

    function withdraw(address payable to, uint256 amount) external {
        require(msg.sender == owner, "not the owner");
        deposited -= amount;
        to.transfer(amount);
        emit Withdrawn(to, amount);
    }
}
`;
}

export const vault: Kind = {
  id: 'Vault', label: 'Owned vault', file: (o) => `${String(o.name)}.sol`,
  about: 'Payments in and out of an application account: the payable convention and inner payments.',
  api: { print: printVault as never, defaults },
  fields: [text('Settings', 'name', 'Name'), license],
};
