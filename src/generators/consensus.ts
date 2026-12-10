// The consensus kind on the AVM: motions carried by M of N seats.
//
// The ratios are those of contract.builder's Consensus kind: 1:1 one director, 1:2 and 1:3 authority
// diffused over seats that each act alone, 2:2 and 3:3 everyone, 2:3 the majority, 12:13 the council
// of thirteen held at twelve, 51:100 democracy. The ladder holds three seats and takes the threshold
// from the class of each motion.
//
// What a motion does is not the same. On an EVM chain a motion is any call: target, value, data. On
// Algorand a failed inner call aborts the whole transaction, hand-packed calldata rarely reaches an
// ARC-4 method, and the caller must name every application and box the callee touches. So a motion
// here is one of four typed actions: pay Algos, opt in to an asset, transfer an asset, or signal.
import { Check, bool, license, pick, text, type Choice, type Kind } from '../kinds.ts';
import { MBR_ACCOUNT, solAppFunding } from '../../shared/limits.ts';

export const RATIOS = ['1:1', '1:2', '2:2', '1:3', '2:3', '3:3', '12:13', '51:100'] as const;
export type Ratio = (typeof RATIOS)[number];
export const RATIO_NAMES: Record<Ratio, string> = {
  '1:1': 'director', '1:2': 'either of two', '2:2': 'marriage', '1:3': 'diffusion', '2:3': 'majority', '3:3': 'unilateral',
  '12:13': 'council', '51:100': 'democracy',
};
/** The triumvirate ladder: what each class of motion needs, of three seats, and how long it waits once carried. */
export const LADDER = [
  { cls: 'OPERATIONAL', needs: 1, days: 1 },
  { cls: 'STRATEGIC', needs: 2, days: 7 },
  { cls: 'ECONOMIC', needs: 2, days: 3 },
  { cls: 'CONSTITUTIONAL', needs: 3, days: 14 },
] as const;
export const DELAYS = ['none', '1', '3', '7', '14', 'class'] as const;

export const EXPIRIES = ['none', '7', '30', '90', '365'] as const;
export type ConsensusOpts = { name: string; motion: Ratio | 'ladder'; delay: (typeof DELAYS)[number]; expiry?: (typeof EXPIRIES)[number]; withdraw?: boolean; info: { license: string } };
export const consensusDefaults: ConsensusOpts = { name: 'Consensus', motion: '2:3', delay: 'none', expiry: 'none', withdraw: false, info: { license: 'MIT' } };

export const seatsOf = (motion: string): number => (motion === 'ladder' ? 3 : Number(motion.split(':')[1]));

export function printConsensus(o: ConsensusOpts = consensusDefaults): string {
  const c = new Check();
  const name = c.name(o.name);
  const ladder = o.motion === 'ladder';
  if (!ladder && !(RATIOS as readonly string[]).includes(o.motion)) c.errors.motion = 'Choose one of the motions.';
  if (!(DELAYS as readonly string[]).includes(o.delay)) c.errors.delay = 'Choose a delay.';
  else if (!ladder && o.delay === 'class') c.errors.delay = 'Delays by class belong to the ladder. A single motion has one delay.';
  const expiry = o.expiry ?? 'none';
  if (!(EXPIRIES as readonly string[]).includes(expiry)) c.errors.expiry = 'Choose an expiry.';
  const expires = expiry !== 'none';
  const withdraw = o.withdraw === true;
  const lic = c.license(o);
  c.done();

  const [m, n] = ladder ? [0, 3] : o.motion.split(':').map(Number);
  const fixedDays = o.delay === 'none' || o.delay === 'class' ? 0 : Number(o.delay);
  const secs = (d: number): string => (d ? `${d} days` : '0');
  const title = ladder ? 'the triumvirate ladder, 1:3, 2:3 and 3:3 by class of motion' : `consensus ${o.motion}, ${RATIO_NAMES[o.motion as Ratio]}`;
  const L: string[] = [];
  const p = (...lines: string[]): void => { L.push(...lines); };

  p(`// SPDX-License-Identifier: ${lic}`, 'pragma solidity ^0.8.20;', '', 'import {Asset} from "libs/AVM.sol";', '', `/// @title ${name}: ${title}`);
  if (ladder) {
    p('/// @notice Three seats. A seat moves a motion and names its class; the class decides how many seats',
      `/// must say aye before it carries${o.delay === 'none' ? '.' : ' and how long it then waits.'}`);
    for (const r of LADDER) {
      const d = o.delay === 'class' ? r.days : fixedDays;
      p(`///   ${r.cls.padEnd(14)} ${r.needs}:3${o.delay === 'none' ? '' : ` · ${d} day${d === 1 ? '' : 's'}`}`);
    }
  } else {
    p(`/// @notice ${n === 1 ? 'One seat' : `${n} seats`}. A motion carries when ${m === n ? (n === 1 ? 'the seat moves it' : `all ${n} say aye`) : m === 1 ? 'any one seat moves it' : `${m} of ${n} say aye`}${fixedDays ? `, and can be executed ${fixedDays} day${fixedDays === 1 ? '' : 's'} later` : ''}.`);
  }
  p('/// @dev Seats, thresholds and delays are fixed at creation: no owner, no upgrade, no setter. To change',
    '/// any of them, deploy another and move there by motions of this one. A seat is named by its number,',
    '/// from 0, and a caller says which seat it holds: the contract checks that, so nothing is searched.',
    '/// A motion is one of four actions this application takes from its own account: pay Algos, opt in to',
    '/// an asset, transfer an asset, or signal. The mover\'s aye is counted when the motion is moved.',
    '/// Time is the timestamp of the previous block. Amounts are microAlgos or base units of the asset.',
    ...(expires ? [`/// A motion expires: it must carry within EXPIRY of being moved, and be executed within EXPIRY of`,
      '/// the moment it may be. An expired motion can never carry or be executed; move it again.'] : []),
    ...(withdraw ? ['/// Until a motion carries, a seat may withdraw its aye, the mover\'s included.'] : []),
    `contract ${name} {`,
    `    uint256 public constant SEATS = ${n};`);
  if (!ladder) p(`    uint256 public constant NEEDS = ${m};`, `    uint256 public constant DELAY = ${secs(fixedDays)};`);
  if (expires) p(`    uint256 public constant EXPIRY = ${expiry} days;`);
  p('',
    '    uint256 public constant PAY = 0;',
    '    uint256 public constant OPT_IN = 1;',
    '    uint256 public constant ASSET = 2;',
    '    uint256 public constant SIGNAL = 3;');
  if (ladder) p('', ...LADDER.map((r, i) => `    uint256 public constant ${r.cls} = ${i};`));
  p('',
    '    struct Motion {',
    '        uint256 action;',
    '        address to;',
    '        uint256 assetId;',
    '        uint256 amount;',
    '        bytes32 signal;',
    ...(ladder ? ['        uint256 class;'] : []),
    '        uint256 ayes; // one bit for each seat that said aye',
    '        uint256 count;',
    '        uint256 carriedAt; // 0 until carried',
    '        uint256 executed;',
    ...(expires ? ['        uint256 movedAt;'] : []),
    '    }',
    '',
    `    address[${n}] public seats;`,
    '    Motion[] private _motions;',
    '',
    `    event Moved(uint256 id, uint256 seat, uint256 action, address to, uint256 assetId, uint256 amount, bytes32 signal${ladder ? ', uint256 class' : ''});`,
    '    event Aye(uint256 id, uint256 seat, uint256 count);',
    '    event Carried(uint256 id, uint256 when);',
    '    event Executed(uint256 id);',
    '    event Signalled(uint256 id, bytes32 signal);',
    ...(withdraw ? ['    event Withdrawn(uint256 id, uint256 seat, uint256 count);'] : []),
    '',
    '    /// @param seats_ The account of each seat, in order. An account listed twice holds two seats.',
    '    constructor(address[] memory seats_) {',
    '        require(seats_.length == SEATS, "wrong number of seats");',
    '        for (uint256 i = 0; i < SEATS; i++) {',
    '            require(seats_[i] != address(0), "empty seat");',
    '            seats[i] = seats_[i];',
    '        }',
    '    }',
    '');
  if (ladder) {
    p('    function needs(uint256 class) public pure returns (uint256) {',
      '        require(class <= CONSTITUTIONAL, "no such class");',
      '        if (class == OPERATIONAL) return 1;',
      '        if (class == CONSTITUTIONAL) return 3;',
      '        return 2;',
      '    }',
      '',
      '    function delayOf(uint256 class) public pure returns (uint256) {',
      '        require(class <= CONSTITUTIONAL, "no such class");');
    if (o.delay === 'class') p(...LADDER.slice(0, 3).map((r) => `        if (class == ${r.cls}) return ${r.days} days;`), `        return ${LADDER[3].days} days;`);
    else p(`        return ${secs(fixedDays)};`);
    p('    }', '');
  }
  const need = ladder ? 'needs(m.class)' : 'NEEDS';
  const delay = ladder ? 'delayOf(m.class)' : 'DELAY';
  p('    modifier holds(uint256 seat) {',
    '        require(seat < SEATS && seats[seat] == msg.sender, "not your seat");',
    '        _;',
    '    }',
    '',
    '    /// Move a motion from `seat`. Returns its number.',
    `    function move(uint256 seat, uint256 action, address to, uint64 assetId, uint64 amount, bytes32 signal${ladder ? ', uint256 class' : ''}) external holds(seat) returns (uint256 id) {`,
    '        require(action <= SIGNAL, "no such action");',
    ...(ladder ? ['        require(class <= CONSTITUTIONAL, "no such class");'] : []),
    '        id = _motions.length;',
    '        _motions.push();',
    '        Motion storage m = _motions[id];',
    '        m.action = action;',
    '        m.to = to;',
    '        m.assetId = assetId;',
    '        m.amount = amount;',
    '        m.signal = signal;',
    ...(ladder ? ['        m.class = class;'] : []),
    '        m.ayes = 1 << seat;',
    '        m.count = 1;',
    ...(expires ? ['        m.movedAt = block.timestamp;'] : []),
    `        emit Moved(id, seat, action, to, assetId, amount, signal${ladder ? ', class' : ''});`,
    `        if (${need} == 1) {`,
    '            m.carriedAt = block.timestamp;',
    '            emit Carried(id, block.timestamp);',
    '        }',
    '    }',
    '',
    '    /// Say aye to motion `id` from `seat`.',
    '    function aye(uint256 id, uint256 seat) external holds(seat) {',
    '        Motion storage m = _motions[id];',
    '        require(m.carriedAt == 0, "already carried");',
    ...(expires ? ['        require(block.timestamp < m.movedAt + EXPIRY, "expired");'] : []),
    '        uint256 bit = 1 << seat;',
    '        require((m.ayes & bit) == 0, "already said aye");',
    '        m.ayes |= bit;',
    '        m.count += 1;',
    '        emit Aye(id, seat, m.count);',
    `        if (m.count >= ${need}) {`,
    '            m.carriedAt = block.timestamp;',
    '            emit Carried(id, block.timestamp);',
    '        }',
    '    }',
    '',
    ...(withdraw ? ['    /// Withdraw `seat`\'s aye from motion `id`, before it carries.',
      '    function withdraw(uint256 id, uint256 seat) external holds(seat) {',
      '        Motion storage m = _motions[id];',
      '        require(m.carriedAt == 0, "already carried");',
      '        uint256 bit = 1 << seat;',
      '        require((m.ayes & bit) != 0, "no aye to withdraw");',
      '        m.ayes &= ~bit;',
      '        m.count -= 1;',
      '        emit Withdrawn(id, seat, m.count);',
      '    }',
      ''] : []),
    '    /// Carry out a carried motion. Anyone may send this; the caller pays the inner transaction\'s fee.',
    '    function execute(uint256 id) external {',
    '        Motion storage m = _motions[id];',
    '        require(m.carriedAt != 0, "not carried");',
    `        require(block.timestamp >= m.carriedAt + ${delay}, "still waiting");`,
    ...(expires ? [`        require(block.timestamp < m.carriedAt + ${delay} + EXPIRY, "expired");`] : []),
    '        require(m.executed == 0, "already executed");',
    '        m.executed = 1;',
    '        if (m.action == PAY) {',
    '            payable(m.to).transfer(m.amount);',
    '        } else if (m.action == OPT_IN) {',
    '            Asset.optIn(uint64(m.assetId));',
    '        } else if (m.action == ASSET) {',
    '            Asset.transfer(uint64(m.assetId), address(this), m.to, uint64(m.amount));',
    '        } else {',
    '            emit Signalled(id, m.signal);',
    '        }',
    '        emit Executed(id);',
    '    }',
    '',
    '    function motions() external view returns (uint256) {',
    '        return _motions.length;',
    '    }',
    '',
    '    function motion(uint256 id) external view returns (uint256 action, address to, uint256 assetId, uint256 amount, bytes32 signal, uint256 count, uint256 carriedAt, uint256 executed) {',
    '        Motion storage m = _motions[id];',
    '        return (m.action, m.to, m.assetId, m.amount, m.signal, m.count, m.carriedAt, m.executed);',
    '    }',
    '',
    '    function saidAye(uint256 id, uint256 seat) external view returns (bool) {',
    '        return (_motions[id].ayes & (1 << seat)) != 0;',
    '    }',
    ...(expires ? ['',
      '    /// When motion `id` stops being able to carry (if it has not) or to be executed (if it has).',
      '    function expiresAt(uint256 id) external view returns (uint256) {',
      '        Motion storage m = _motions[id];',
      `        return m.carriedAt == 0 ? m.movedAt + EXPIRY : m.carriedAt + ${delay} + EXPIRY;`,
      '    }'] : []),
    '}', '');
  return L.join('\n');
}

export const consensus: Kind = {
  id: 'Consensus', label: 'Consensus', doc: 'docs/consensus.md', file: (o) => `${String(o.name)}.sol`,
  about: 'Motions carried by M of N seats, acting from the application\'s own account.',
  api: { print: printConsensus as never, defaults: consensusDefaults },
  // The seats fill whole storage pages, and each motion takes most of another.
  hints: (o) => ({ fundMicroAlgos: solAppFunding(1 + Math.ceil(seatsOf(String(o.motion)) / 64)) + MBR_ACCOUNT, note: 'The constructor takes the seats as one list of addresses, in seat order. Each motion moved adds storage the application account pays for.' }),
  fields: [
    text('Settings', 'name', 'Name'),
    pick('Motion', 'motion', 'Carries on', [
      ...RATIOS.map((r): Choice => [`${r} · ${RATIO_NAMES[r]}`, r]),
      ['Ladder · 1:3, 2:3, 3:3 by class', 'ladder'],
    ], 'M:N, M seats of N. 1:1 is one director. 1:2 and 1:3 are authority diffused: any seat acts alone. 2:2 and 3:3 need everyone. 2:3 is the majority. 12:13 is the council of thirteen held at twelve. 51:100 is democracy. The ladder holds three seats and takes the threshold from the class of each motion: operational 1:3, strategic and economic 2:3, constitutional 3:3.'),
    pick('Motion', 'delay', 'Wait before execution', DELAYS.map((d): Choice => [d === 'none' ? 'None' : d === 'class' ? 'By class: 1 · 7 · 3 · 14 days (ladder)' : `${d} day${d === '1' ? '' : 's'}`, d]),
      'A carried motion can be executed only after this long. It is notice, not a veto: nothing can stop a carried motion.'),
    pick('Motion', 'expiry', 'Expiry', EXPIRIES.map((d): Choice => [d === 'none' ? 'Never' : `${d} days`, d]),
      'A motion must carry within this long of being moved, and be executed within this long of the moment it may be. Never: a motion stays open, and a carried motion can be executed at any later time.'),
    bool('Motion', 'withdraw', 'A seat may withdraw its aye', 'Until a motion carries, a seat can take back its aye.'),
    license,
  ],
};
