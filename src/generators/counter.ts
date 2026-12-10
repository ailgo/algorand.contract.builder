// The smallest useful application: a number anyone can raise, and a greeting its owner can change.
import { Check, bool, license, text, type Kind } from '../kinds.ts';

export type CounterOpts = { name: string; ownerReset: boolean; info: { license: string } };
const counterDefaults: CounterOpts = { name: 'Counter', ownerReset: false, info: { license: 'MIT' } };

export function printCounter(o: CounterOpts = counterDefaults): string {
  const c = new Check();
  const name = c.name(o.name);
  const lic = c.license(o);
  c.done();
  return `// SPDX-License-Identifier: ${lic}
pragma solidity ^0.8.20;

/// @title ${name}: a count anyone can raise
/// @dev On Algorand the constructor runs in a second call, __postInit(start), which only the
/// creator can send and only once. Until then every other call is refused.
contract ${name} {
    uint256 public count;
    address public immutable owner;

    event Incremented(address caller, uint256 count);${o.ownerReset ? '\n    event Reset(uint256 count);' : ''}

    constructor(uint256 start) {
        count = start;
        owner = msg.sender;
    }

    function increment(uint256 amount) external returns (uint256) {
        count += amount;
        emit Incremented(msg.sender, count);
        return count;
    }
${o.ownerReset ? `
    function reset(uint256 to) external {
        require(msg.sender == owner, "not the owner");
        count = to;
        emit Reset(to);
    }
` : ''}}
`;
}

export const counter: Kind = {
  id: 'Counter', label: 'Counter', file: (o) => `${String(o.name)}.sol`,
  about: 'A count kept in a box, a constructor argument, an event and a method that returns a value: every part of the deploy and call flow in one small contract.',
  api: { print: printCounter as never, defaults: counterDefaults },
  fields: [text('Settings', 'name', 'Name'), bool('Features', 'ownerReset', 'Owner can reset', 'Adds reset(to), which only the creator may call.'), license],
};

export type GreeterOpts = { name: string; greeting: string; info: { license: string } };
const greeterDefaults: GreeterOpts = { name: 'Greeter', greeting: 'Hello, Algorand', info: { license: 'MIT' } };
export function printGreeter(o: GreeterOpts = greeterDefaults): string {
  const c = new Check();
  const name = c.name(o.name);
  const greeting = c.str(o.greeting, 'greeting', 200);
  const lic = c.license(o);
  c.done();
  return `// SPDX-License-Identifier: ${lic}
pragma solidity ^0.8.20;

/// @title ${name}: a line of text its owner can change
contract ${name} {
    string public greeting = "${greeting}";
    address public immutable owner;

    event Changed(string greeting);

    constructor() {
        owner = msg.sender;
    }

    function setGreeting(string calldata to) external {
        require(msg.sender == owner, "not the owner");
        greeting = to;
        emit Changed(to);
    }
}
`;
}
export const greeter: Kind = {
  id: 'Greeter', label: 'Storage', file: (o) => `${String(o.name)}.sol`,
  about: 'Text in storage. The application account pays for the box that holds it, so a longer greeting needs a larger balance.',
  api: { print: printGreeter as never, defaults: greeterDefaults },
  fields: [text('Settings', 'name', 'Name'), text('Settings', 'greeting', 'Greeting', 'The text the contract starts with.'), license],
};
