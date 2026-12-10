// Logic signatures: programs that approve or reject one transaction. Used as a contract account
// (the program's hash is the address, and the program alone signs) or as a delegated signature
// (an account signs the program once, and whoever holds it can send what it approves).
import { Check, U64, license, text, type Kind } from '../kinds.ts';

const head = (lic: string, imports: string): string => `// SPDX-License-Identifier: ${lic}\npragma solidity ^0.8.20;\n\nimport {${imports}} from "libs/AVM.sol";\n`;
const me = 'Txn.groupIndex()';

// ── contract accounts ────────────────────────────────────────────────────────
export type HashLockOpts = { name: string; digest: string; maxFee: string; info: { license: string } };
const hashLockDefaults: HashLockOpts = { name: 'HashLock', digest: '41ef4bb0b23661e66301aac36066912dac037827b4ae63a7b1165a5aa93ed4eb', maxFee: '2000', info: { license: 'MIT' } };
export function printHashLock(o: HashLockOpts = hashLockDefaults): string {
  const c = new Check();
  const name = c.name(o.name);
  const digest = c.hex(o.digest, 'digest', 32);
  const maxFee = c.uint(o.maxFee, 'maxFee', U64, 1000n);
  const lic = c.license(o);
  c.done();
  return `${head(lic, 'LogicSig, Txn')}
/// @title ${name}: an account that pays whoever knows a secret
/// @notice Approves a payment from this account when the first argument hashes (SHA-256) to DIGEST.
/// The payment may not close the account or rekey it, and its fee is capped.
/// @dev The preimage is public the moment it is used: this account is spent by the first
/// transaction that reveals it, and anyone watching can race that transaction.
contract ${name} is LogicSig {
    bytes32 constant DIGEST = 0x${digest};
    uint64 constant MAX_FEE = ${maxFee};

    function approve(bytes memory preimage) external view logicsig returns (bool) {
        return Txn.typeEnum() == 1 // pay
            && Txn.closeRemainderTo() == address(0)
            && Txn.rekeyTo() == address(0)
            && Txn.fee() <= MAX_FEE
            && sha256(preimage) == DIGEST;
    }
}
`;
}
export const hashLock: Kind = {
  id: 'HashLock', label: 'Hash lock', file: (o) => `${String(o.name)}.sol`,
  about: 'An account opened by a preimage.',
  api: { print: printHashLock as never, defaults: hashLockDefaults },
  fields: [text('Settings', 'name', 'Name'), text('Lock', 'digest', 'SHA-256 digest', '32 bytes of hex: the SHA-256 of the secret. The default is the digest of "open sesame".'), text('Limits', 'maxFee', 'Highest fee', 'In microAlgos. The account pays the fee, so an uncapped fee can drain it.'), license],
};

export type AsaOptInOpts = { name: string; assetId: string; maxFee: string; info: { license: string } };
const asaOptInDefaults: AsaOptInOpts = { name: 'OptInOnly', assetId: '31566704', maxFee: '1000', info: { license: 'MIT' } };
export function printAsaOptIn(o: AsaOptInOpts = asaOptInDefaults): string {
  const c = new Check();
  const name = c.name(o.name);
  const assetId = c.uint(o.assetId, 'assetId', U64, 1n);
  const maxFee = c.uint(o.maxFee, 'maxFee', U64, 1000n);
  const lic = c.license(o);
  c.done();
  return `${head(lic, 'LogicSig, Txn, Group')}
/// @title ${name}: an account that anyone may opt in to one asset, and nothing else
/// @notice Approves only a transfer of zero units of asset ${assetId} from this account to itself,
/// which is how an account opts in. It can never send the asset, close or rekey.
contract ${name} is LogicSig {
    uint64 constant ASSET_ID = ${assetId};
    uint64 constant MAX_FEE = ${maxFee};

    function approve() external view logicsig returns (bool) {
        uint64 i = ${me};
        return Txn.typeEnum() == 4 // axfer
            && Group.txnAssetId(i) == ASSET_ID
            && Group.txnAssetAmount(i) == 0
            && Group.txnAssetReceiver(i) == Txn.sender()
            && Txn.assetCloseTo() == address(0)
            && Txn.rekeyTo() == address(0)
            && Txn.fee() <= MAX_FEE;
    }
}
`;
}
export const asaOptIn: Kind = {
  id: 'AsaOptIn', label: 'Asset opt-in only', file: (o) => `${String(o.name)}.sol`,
  about: 'An account that can receive one asset and can never spend it.',
  api: { print: printAsaOptIn as never, defaults: asaOptInDefaults },
  fields: [text('Settings', 'name', 'Name'), text('Asset', 'assetId', 'Asset id', 'The default is USDC on MainNet.'), text('Limits', 'maxFee', 'Highest fee', 'In microAlgos.'), license],
};

export type LowFeeOpts = { name: string; maxFee: string; info: { license: string } };
const lowFeeDefaults: LowFeeOpts = { name: 'LowFeeOnly', maxFee: '1000', info: { license: 'MIT' } };
export function printLowFee(o: LowFeeOpts = lowFeeDefaults): string {
  const c = new Check();
  const name = c.name(o.name);
  const maxFee = c.uint(o.maxFee, 'maxFee', U64, 1000n);
  const lic = c.license(o);
  c.done();
  return `${head(lic, 'LogicSig, Txn')}
/// @title ${name}: the smallest logic signature
/// @notice Approves ANY transaction whose fee is at most MAX_FEE. It checks nothing else.
/// @dev This is the shape of a logic signature, not a safe one: as a contract account anyone can
/// empty it, and as a delegated signature it hands the whole account to whoever holds it. Add the
/// conditions you mean before you fund or sign it.
contract ${name} is LogicSig {
    uint64 constant MAX_FEE = ${maxFee};

    function approve() external view logicsig returns (bool) {
        return Txn.fee() <= MAX_FEE;
    }
}
`;
}
export const lowFee: Kind = {
  id: 'LowFeeOnly', label: 'Fee cap (unsafe example)', file: (o) => `${String(o.name)}.sol`,
  about: 'The minimal program, to read. It approves anything with a low fee.',
  api: { print: printLowFee as never, defaults: lowFeeDefaults },
  fields: [text('Settings', 'name', 'Name'), text('Limits', 'maxFee', 'Highest fee', 'In microAlgos.'), license],
};

// ── delegated signatures ─────────────────────────────────────────────────────
export type CallOneAppOpts = { name: string; appId: string; maxFee: string; lastRound: string; info: { license: string } };
const callOneAppDefaults: CallOneAppOpts = { name: 'CallOneApp', appId: '1234', maxFee: '2000', lastRound: '60000000', info: { license: 'MIT' } };
export function printCallOneApp(o: CallOneAppOpts = callOneAppDefaults): string {
  const c = new Check();
  const name = c.name(o.name);
  const appId = c.uint(o.appId, 'appId', U64, 1n);
  const maxFee = c.uint(o.maxFee, 'maxFee', U64, 1000n);
  const lastRound = c.uint(o.lastRound, 'lastRound', U64, 1n);
  const lic = c.license(o);
  c.done();
  return `${head(lic, 'LogicSig, Txn')}
/// @title ${name}: lets a holder call one application from your account
/// @notice Approves NoOp calls of application ${appId} that do not rekey the account, pay a fee of at
/// most MAX_FEE and expire by round LAST_ROUND. Signed by an account, it lets whoever holds the
/// signed program send those calls from that account, and nothing else.
/// @dev An application call has no close-out field: with its type, application, completion and
/// rekey field checked, the only amount it takes from the account is its fee, once per call, for
/// as many calls as the holder sends until LAST_ROUND.
contract ${name} is LogicSig {
    uint64 constant APP_ID = ${appId};
    uint64 constant MAX_FEE = ${maxFee};
    uint64 constant LAST_ROUND = ${lastRound};

    function approve() external view logicsig returns (bool) {
        return Txn.typeEnum() == 6 // appl: an application call
            && Txn.applicationId() == APP_ID
            && Txn.onCompletion() == 0 // NoOp
            && Txn.rekeyTo() == address(0)
            && Txn.fee() <= MAX_FEE
            && Txn.lastValid() <= LAST_ROUND;
    }
}
`;
}
export const callOneApp: Kind = {
  id: 'CallOneApp', label: 'Call one application', file: (o) => `${String(o.name)}.sol`,
  about: 'A session key for one application.',
  api: { print: printCallOneApp as never, defaults: callOneAppDefaults },
  fields: [text('Settings', 'name', 'Name'), text('Scope', 'appId', 'Application id'), text('Limits', 'maxFee', 'Highest fee', 'In microAlgos, per call.'), text('Limits', 'lastRound', 'Last round', 'No call is valid after this round. Set it: a delegation with no end cannot be revoked except by rekeying the account.'), license],
};

export type RecurringOpts = { name: string; amount: string; period: string; maxFee: string; lastRound: string; info: { license: string } };
const recurringDefaults: RecurringOpts = { name: 'RecurringPayment', amount: '1000000', period: '100000', maxFee: '1000', lastRound: '60000000', info: { license: 'MIT' } };
export function printRecurring(o: RecurringOpts = recurringDefaults): string {
  const c = new Check();
  const name = c.name(o.name);
  const amount = c.uint(o.amount, 'amount', U64, 1n);
  const period = c.uint(o.period, 'period', 1_000_000_000n, 1001n);
  const maxFee = c.uint(o.maxFee, 'maxFee', U64, 1000n);
  const lastRound = c.uint(o.lastRound, 'lastRound', U64, 1n);
  const lic = c.license(o);
  c.done();
  return `${head(lic, 'LogicSig, Txn, Group')}
/// @title ${name}: lets one receiver collect a fixed payment once per period
/// @notice Approves a payment of exactly AMOUNT microAlgos from the signing account to the receiver
/// given as the first argument, whose address must hash (SHA-256) to RECEIVER_DIGEST. At most one
/// payment fits in each window of PERIOD rounds: the payment must start on a multiple of PERIOD, be
/// valid for at most 1,000 rounds, and carry a lease, which the network holds until it expires.
/// @dev Without the lease the same window could be paid many times with different notes.
/// RECEIVER_DIGEST is set after generation: the page fills it from the receiver's address.
contract ${name} is LogicSig {
    bytes32 constant RECEIVER_DIGEST = 0x0000000000000000000000000000000000000000000000000000000000000000;
    uint64 constant AMOUNT = ${amount};
    uint64 constant PERIOD = ${period};
    uint64 constant MAX_FEE = ${maxFee};
    uint64 constant LAST_ROUND = ${lastRound};

    function approve(bytes32 receiver) external view logicsig returns (bool) {
        uint64 i = ${me};
        return Txn.typeEnum() == 1 // pay
            && sha256(abi.encodePacked(receiver)) == RECEIVER_DIGEST
            && Group.txnReceiver(i) == address(uint160(0)) == false
            && Group.txnAmount(i) == AMOUNT
            && Txn.closeRemainderTo() == address(0)
            && Txn.rekeyTo() == address(0)
            && Txn.fee() <= MAX_FEE
            && Txn.firstValid() % PERIOD == 0
            && Txn.lastValid() <= Txn.firstValid() + 1000
            && Txn.lastValid() <= LAST_ROUND
            && Txn.lease() != bytes32(0);
    }
}
`;
}
export const recurring: Kind = {
  id: 'RecurringPayment', label: 'Recurring payment', file: (o) => `${String(o.name)}.sol`,
  about: 'A standing order: a fixed amount, to one receiver, once per period.',
  api: { print: printRecurring as never, defaults: recurringDefaults },
  fields: [text('Settings', 'name', 'Name'), text('Payment', 'amount', 'Amount', 'In microAlgos, exactly, per period.'), text('Payment', 'period', 'Period', 'In rounds. A round is about 2.8 seconds: 100,000 rounds is a little over three days.'), text('Limits', 'maxFee', 'Highest fee', 'In microAlgos.'), text('Limits', 'lastRound', 'Last round'), license],
};
