// What can be checked without a compiler or a network.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import algosdk from 'algosdk';
import { appAddress32, appIdOf, parseArg, showValue } from '../shared/arc4args.ts';
import { lsigEntryArgs, readArtifacts, solToArc4 } from '../shared/artifact.ts';
import { SOL_DEFAULTS, checkSources, flagsForMode, readSolFlags, solArgv } from '../shared/flags.ts';
import { sha256Hex, toBase64 } from '../shared/hash.ts';
import { APP_LIMIT, algos, boxMbr, creatorMbr, extraPagesFor, microAlgos } from '../shared/limits.ts';
import { lintLsig } from '../shared/lint.ts';
import { NETWORKS } from '../shared/networks.ts';
import { appCreate, assetCreate, assetOptIn, describe, group, lsigAddress, lsigSurcharge, methodCall, noResources, payment, withFee } from '../shared/plan.ts';
import { checkLive, checkProof, isProof, makeProof } from '../shared/proof.ts';
import type { AppArtifact, CompileResult } from '../shared/types.ts';
import { print, sampleOf } from '../src/kinds.ts';
import { MODES } from '../src/modes.ts';
import { decodeShare, encodeShare } from '../src/store.ts';

const SENDER = algosdk.encodeAddress(new Uint8Array(32).fill(7));
const OTHER = algosdk.encodeAddress(new Uint8Array(32).fill(9));
const SP: algosdk.SuggestedParams = { fee: 0n, minFee: 1000n, flatFee: false, firstValid: 1000n, lastValid: 2000n, genesisID: 'testnet-v1.0', genesisHash: Uint8Array.from(atob(NETWORKS.testnet.genesisHash), (c) => c.charCodeAt(0)) };

test('flags: defaults give no arguments, and every option maps to its own', () => {
  assert.deepEqual(solArgv(readSolFlags({})), []);
  assert.deepEqual(solArgv(readSolFlags({ optimizationLevel: 1, revertStrings: 'strip', storageHash: 'sha256', ensureBudget: { aye: 2000 }, allowDivergence: ['try-catch', 'gasleft'] })),
    ['--optimization-level', '1', '--revert-strings', 'strip', '--storage-hash', 'sha256', '--ensure-budget', 'aye:2000', '--allow-divergence', 'gasleft', '--allow-divergence', 'try-catch']);
});
test('flags: nothing a request sends can name a path or an unknown option', () => {
  for (const bad of [{ puyaPath: '/bin/sh' }, { 'output-dir': '/tmp' }, { optimizationLevel: 3 }, { allowDivergence: ['--puya-path'] }, { allowDivergence: ['delegatecall'] }, { ensureBudget: { '--source': 1 } }, { ensureBudget: { f: -1 } }, { revertStrings: '--no-puya' }])
    assert.throws(() => readSolFlags(bad as Record<string, unknown>), Error, JSON.stringify(bad));
});
test('flags: a logic signature is always built under ARC-4', () => {
  const f = flagsForMode('logicsig-account', { ...SOL_DEFAULTS, contractAbi: 'evm', events: 'evm', ensureBudget: { f: 1 } });
  assert.equal(f.contractAbi, 'arc4'); assert.equal(f.events, 'arc28'); assert.deepEqual(f.ensureBudget, {});
});
test('sources: paths that climb, repeat, or shadow the compiler library are refused', () => {
  const ok = { 'A.sol': 'x', 'lib/B.sol': 'y' };
  checkSources(ok, 'A.sol', '.sol');
  for (const p of ['../A.sol', '/etc/A.sol', 'a//B.sol', './A.sol', 'libs/AVM.sol', 'libs/x/Y.sol', 'A.txt', 'a b.sol', '-x.sol', 'a/../../B.sol'])
    assert.throws(() => checkSources({ [p]: 'x' }, p, '.sol'), Error, p);
  assert.throws(() => checkSources(ok, 'C.sol', '.sol'));
  assert.throws(() => checkSources({ 'A.sol': 'x'.repeat(1_000_001) }, 'A.sol', '.sol'));
  assert.throws(() => checkSources(Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`F${i}.sol`, ''])), 'F0.sol', '.sol'));
  checkSources({ 'A.algo.ts': 'x' }, 'A.algo.ts', '.algo.ts');
  assert.throws(() => checkSources({ 'A.ts': 'x' }, 'A.ts', '.algo.ts'));
});

test('generators: every kind prints from its defaults, and names its file', () => {
  for (const m of MODES) for (const k of m.kinds) {
    const p = print(k, sampleOf(k));
    assert.deepEqual(p.errors, {}, `${m.id}/${k.id}`);
    assert.ok(p.source.includes('SPDX-License-Identifier: MIT'), k.id);
    assert.match(k.file(sampleOf(k)), m.language === 'typescript' ? /^\w+\.algo\.ts$/ : /^\w+\.sol$/);
    if (m.id.startsWith('logicsig')) assert.match(p.source, /is LogicSig/);
  }
});
test('generators: invalid options come back as messages for their fields, not as a throw', () => {
  for (const m of MODES) for (const k of m.kinds) {
    const p = print(k, { ...sampleOf(k), name: '9 bad name' });
    assert.equal(p.source, ''); assert.ok(p.errors.name, k.id);
  }
  const asa = MODES[0].kinds.find((k) => k.id === 'AsaToken')!;
  assert.ok(print(asa, { ...asa.api.defaults, total: '18446744073709551615', decimals: '6' }).errors.total);
  assert.ok(print(asa, { ...asa.api.defaults, unit: 'TOOLONGUNIT' }).errors.unit);
  assert.ok(print(asa, { ...asa.api.defaults, assetName: 'a"b' }).errors.assetName, 'a quote cannot end the literal');
  const con = MODES[0].kinds.find((k) => k.id === 'Consensus')!;
  assert.ok(print(con, { ...con.api.defaults, delay: 'class' }).errors.delay);
  assert.deepEqual(print(con, { ...con.api.defaults, motion: 'ladder', delay: 'class' }).errors, {});
});
test('generators: the consensus contract holds the seats and threshold that were asked for', () => {
  const con = MODES[0].kinds.find((k) => k.id === 'Consensus')!;
  for (const [motion, seats, needs] of [['1:1', 1, 1], ['2:3', 3, 2], ['12:13', 13, 12], ['51:100', 100, 51]] as const) {
    const s = print(con, { ...con.api.defaults, motion }).source;
    assert.ok(s.includes(`uint256 public constant SEATS = ${seats};`) && s.includes(`uint256 public constant NEEDS = ${needs};`) && s.includes(`address[${seats}] public seats;`), motion);
  }
});

test('lint: a bare fee cap is told everything it leaves open; the hash lock is not', () => {
  const src = (id: string): string => { const k = MODES.flatMap((m) => m.kinds).find((x) => x.id === id)!; return print(k, sampleOf(k)).source; };
  assert.ok(lintLsig(src('LowFeeOnly')).length >= 3);
  assert.deepEqual(lintLsig(src('HashLock')), []);
  assert.deepEqual(lintLsig(src('CallOneApp')), []);
  assert.deepEqual(lintLsig(src('AsaOptIn')), []);
  assert.deepEqual(lintLsig(src('RecurringPayment')), []);
  const rec = MODES.flatMap((m) => m.kinds).find((x) => x.id === 'RecurringPayment')!;
  assert.ok(print(rec, { ...rec.api.defaults }).errors.receiver, 'no receiver, no program');
  assert.ok(print(rec, { ...rec.api.defaults, receiver: algosdk.ALGORAND_ZERO_ADDRESS_STRING }).errors.receiver);
  assert.ok(lintLsig('contract X is LogicSig { function f() external returns (bool) { require(Txn.fee() < 2, "no"); return Txn.typeEnum() == 6 && Txn.rekeyTo() == address(0); } }').some((l) => /message/.test(l.message)));
  assert.deepEqual(lintLsig('contract NotOne { }'), []);
});

test('arguments: text becomes ARC-4 values, and refuses what does not fit', () => {
  assert.equal(parseArg('uint64', ' 1_000 '), 1000n);
  assert.equal(parseArg('uint256', '0xff'), 255n);
  assert.throws(() => parseArg('uint8', '256'));
  assert.throws(() => parseArg('uint64', '-1'));
  assert.equal(parseArg('bool', 'true'), true);
  assert.equal(parseArg('string', ' kept as typed '), ' kept as typed ');
  assert.equal(parseArg('address', SENDER), SENDER);
  assert.throws(() => parseArg('address', '0x1234'));
  assert.deepEqual(parseArg('byte[]', '0x0102'), Uint8Array.from([1, 2]));
  assert.throws(() => parseArg('byte[32]', '0x0102'));
  assert.deepEqual(parseArg('address[]', JSON.stringify([SENDER, OTHER])), [SENDER, OTHER]);
  assert.deepEqual(parseArg('(uint64,bool)', '["18446744073709551615", true]'), [18446744073709551615n, true]);
  assert.throws(() => parseArg('address[2]', JSON.stringify([SENDER])));
});
test('arguments: an application is addressed as 24 zero bytes and its id', () => {
  const a = parseArg('address', 'app:1234') as string;
  assert.equal(appIdOf(algosdk.decodeAddress(a).publicKey), 1234n);
  assert.deepEqual(appAddress32(1n).slice(24), Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 1]));
  assert.equal(appIdOf(algosdk.decodeAddress(SENDER).publicKey), null);
  assert.match(showValue(a), /application 1234/);
  assert.equal(showValue([1n, Uint8Array.from([255])]), '[1, 0xff]');
});

test('limits: pages, minimum balances and amounts', () => {
  assert.equal(extraPagesFor(2000, 48), 0); assert.equal(extraPagesFor(2000, 49), 1); assert.equal(extraPagesFor(8192, 0), 3); assert.equal(extraPagesFor(16000, 384), 7);
  assert.equal(creatorMbr(0, 1, 0), 128_500); assert.equal(creatorMbr(2, 0, 1), 350_000);
  assert.equal(boxMbr(32, 2048), 834_500);
  assert.equal(algos(1_500_000), '1.5'); assert.equal(algos(1), '0.000001'); assert.equal(microAlgos('0.02'), 20_000n);
  assert.throws(() => microAlgos('1.0000001')); assert.throws(() => microAlgos('-1')); assert.throws(() => microAlgos('1e6'));
  assert.equal(lsigSurcharge(1507, 1), 51); assert.equal(lsigSurcharge(900, 1), 0); assert.equal(lsigSurcharge(1507, 2), 0);
});

const bytes = (n: number, fill: number): Uint8Array => new Uint8Array(n).fill(fill);
async function fixture(approvalSize = 300): Promise<AppArtifact> {
  const arc56 = { name: 'Counter', methods: [
    { name: '__postInit', args: [{ name: 'start', type: 'uint256' }], returns: { type: 'void' }, actions: { create: [], call: ['NoOp'] } },
    { name: 'count', args: [], returns: { type: 'uint256' }, readonly: true, actions: { create: [], call: ['NoOp'] } },
  ], state: { schema: { global: { ints: 1, bytes: 1 }, local: { ints: 0, bytes: 0 } } }, bareActions: { create: ['NoOp'], call: [] } };
  const files = new Map<string, Uint8Array>([
    ['Counter.approval.bin', bytes(approvalSize, 1)], ['Counter.clear.bin', bytes(4, 2)], ['Counter.arc56.json', new TextEncoder().encode(JSON.stringify(arc56))],
    ['Counter.approval.teal', new TextEncoder().encode('#pragma version 13')], ['Lock.bin', bytes(50, 3)], ['awst.json', bytes(3, 0)],
  ]);
  const arts = await readArtifacts(files, 'puya-sol', { 'Lock.sol': 'contract Lock is LogicSig { function approve(bytes memory preimage, uint64 n, address who) external view logicsig returns (bool) {} }' });
  assert.equal(arts.length, 2);
  const lsig = arts.find((a) => a.kind === 'lsig')!;
  assert.deepEqual(lsig.kind === 'lsig' && lsig.entryArgs, [{ name: 'preimage', type: 'byte[]' }, { name: 'n', type: 'uint64' }, { name: 'who', type: 'address' }]);
  return arts.find((a): a is AppArtifact => a.kind === 'app')!;
}
test('artifacts: programs are measured, hashed and given their pages', async () => {
  const a = await fixture(5000);
  assert.equal(a.totalSize, 5004); assert.equal(a.extraPages, 2); assert.equal(a.overLimit, false);
  assert.deepEqual(a.schema, { globalInts: 1, globalBytes: 1, localInts: 0, localBytes: 0 });
  assert.equal(a.approval.sha256, await sha256Hex(bytes(5000, 1)));
  assert.equal((await fixture(APP_LIMIT)).overLimit, true);
  assert.equal(solToArc4('uint8'), 'uint64'); assert.equal(solToArc4('uint256'), 'uint256'); assert.equal(solToArc4('bytes32'), 'byte[32]'); assert.equal(solToArc4('address[]'), 'address[]');
  assert.deepEqual(lsigEntryArgs('contract A is LogicSig { function approve() external view logicsig returns (bool) {} }', 'A'), []);
});

test('plan: the create carries the programs, the schema and the pages, and nothing else', async () => {
  const a = await fixture(5000);
  const t = appCreate({ sender: SENDER, artifact: a, sp: withFee(SP, 1000n) });
  const d = describe([t])[0];
  assert.equal(d.type, 'appl'); assert.equal(d.appId, '0'); assert.equal(d.fee, '1000'); assert.equal(d.approvalBytes, 5000); assert.equal(d.clearBytes, 4); assert.equal(d.extraPages, 2);
  assert.deepEqual(d.schema, { globalInts: 1, globalBytes: 1, localInts: 0, localBytes: 0 });
  assert.deepEqual(d.args, []); assert.equal(d.onComplete, 0);
  assert.equal(toBase64(t.genesisHash!), NETWORKS.testnet.genesisHash);
});
test('plan: the constructor is one group, a payment to the application account and then __postInit', async () => {
  const a = await fixture();
  const m = a.arc56!.methods[0];
  const box = { app: 77n, name: bytes(32, 5) };
  const txns = methodCall({ sender: SENDER, appId: 77n, method: m, args: [5n], sp: withFee(SP, 3000n), resources: { ...noResources(), boxes: [box] }, fund: 934_500n });
  assert.equal(txns.length, 2);
  const [pay, call] = describe(txns);
  assert.equal(pay.type, 'pay'); assert.equal(pay.receiver, algosdk.getApplicationAddress(77n).toString()); assert.equal(pay.amount, '934500'); assert.equal(pay.fee, '1000');
  assert.equal(call.appId, '77'); assert.equal(call.fee, '3000');
  assert.equal((call.args as string[])[0], Buffer.from(algosdk.ABIMethod.fromSignature('__postInit(uint256)void').getSelector()).toString('hex'));
  assert.equal((call.args as string[])[1], '5'.padStart(64, '0'));
  assert.deepEqual(call.boxes, [{ app: '0', name: '05'.repeat(32) }], 'a box of the called application is named by index 0');
  assert.ok(pay.group && pay.group === call.group);
  // Built twice from the same inputs, it is the same group: a plan can be checked before it is signed.
  assert.equal(describe(methodCall({ sender: SENDER, appId: 77n, method: m, args: [5n], sp: withFee(SP, 3000n), resources: { ...noResources(), boxes: [box] }, fund: 934_500n }))[1].id, call.id);
  assert.equal(describe(methodCall({ sender: SENDER, appId: 77n, method: m, args: [5n], sp: withFee(SP, 3000n), pay: 10n, fund: 20n })).length, 3);
});
test('plan: assets, payments, regrouping and the address of a program', () => {
  const c = describe([assetCreate({ sender: SENDER, sp: withFee(SP, 1000n), spec: { total: 1_000_000_000_000n, decimals: 6, defaultFrozen: false, unitName: 'MYT', assetName: 'My Token', url: '', manager: SENDER, reserve: SENDER } })])[0];
  assert.equal(c.type, 'acfg'); assert.equal(c.total, '1000000000000'); assert.equal(c.unit, 'MYT');
  const o = describe([assetOptIn({ sender: SENDER, assetId: 5n, sp: withFee(SP, 1000n) })])[0];
  assert.equal(o.receiver, SENDER); assert.equal(o.amount, '0');
  const g = group([payment({ sender: SENDER, receiver: OTHER, amount: 1n, sp: withFee(SP, 1000n) }), payment({ sender: SENDER, receiver: OTHER, amount: 2n, sp: withFee(SP, 1000n) })]);
  assert.ok(g[0].group && toBase64(g[0].group) === toBase64(g[1].group!));
  assert.equal(group(g).length, 2, 'regrouping a grouped plan does not throw');
  const program = Uint8Array.from([13, 0x81, 1]); // #pragma version 13; pushint 1
  assert.equal(lsigAddress(program), new algosdk.LogicSigAccount(program).address().toString());
});

test('proof: pins what was compiled, and a different program fails it', async () => {
  const a = await fixture();
  const result: CompileResult = { ok: true, exit: 0, ms: 1, diagnostics: [], artifacts: [a], argv: [], toolchain: { compiler: 'puya-sol', version: 'abc', solc: '0.8.39', puya: '5.10.1' } };
  const p = makeProof({ id: 'counter', title: 'Counter', about: '', mode: 'application', entry: 'Counter.sol', sources: { 'Counter.sol': 'x' }, flags: {}, result });
  assert.ok(isProof(JSON.parse(JSON.stringify(p))));
  assert.equal(p.programs.length, 2);
  assert.ok(checkProof(p, result).ok);
  const other = await fixture(301);
  const c = checkProof(p, { ...result, artifacts: [other] });
  assert.equal(c.ok, false); assert.equal(c.programs[0].ok, false); assert.equal(c.programs[1].ok, true); assert.equal(c.sameCompiler, true);
  const elsewhere = checkProof(p, { ...result, toolchain: { compiler: 'puya-sol', version: 'def', solc: '0.8.39', puya: '5.10.1' } });
  assert.equal(elsewhere.sameCompiler, false); assert.match(elsewhere.compilerNote, /abc/);
  assert.equal(checkProof(p, { ...result, artifacts: [] }).ok, false);
  assert.throws(() => makeProof({ id: 'x', title: 'x', about: '', mode: 'application', entry: 'x', sources: {}, flags: {}, result: { ...result, ok: false } }));
  assert.equal(isProof({ format: 'something/else' }), false);
});
test('proof: the chain is compared byte for byte', async () => {
  const a = await fixture();
  const live = { approval: bytes(300, 1), clear: bytes(4, 2), extraPages: 0, schema: a.schema };
  assert.ok(checkLive(a, live).ok);
  const tampered = checkLive(a, { ...live, approval: Uint8Array.from([...bytes(299, 1), 0]) });
  assert.equal(tampered.ok, false); assert.equal(tampered.approval, false); assert.equal(tampered.clear, true);
});

test('share: a link round-trips the work and refuses anything else', () => {
  const w = { mode: 'application', kind: 'Counter', advanced: true, source: 'contract A {} // ünïcode', opts: { name: 'A' }, flags: { optimizationLevel: 1 } };
  assert.deepEqual(decodeShare(encodeShare(w)), w);
  assert.equal(decodeShare('v1.not-base64!'), null);
  assert.equal(decodeShare('v2.' + encodeShare(w).slice(3)), null);
  assert.equal(decodeShare('v1.' + btoa(JSON.stringify({ kind: 'x' }))), null);
});

test('nodes: a node of your own is https, or http on this machine, and nothing else', async () => {
  const { customNode, nodeOf, nodesOf, setCustomNode } = await import('../src/chain/algod.ts');
  assert.equal(nodeOf('testnet').url, NETWORKS.testnet.algod[0].url);
  for (const bad of ['not a url', 'http://example.com:4001', 'ftp://node', 'javascript:alert(1)']) assert.throws(() => setCustomNode('testnet', { url: bad, token: '' }), Error, bad);
  setCustomNode('testnet', { url: 'https://my.node.example/', token: 't' });
  assert.deepEqual(customNode('testnet'), { url: 'https://my.node.example', token: 't' });
  assert.deepEqual(nodesOf('testnet'), [{ url: 'https://my.node.example', token: 't' }], 'the public nodes are not a fallback for your own');
  assert.equal(nodeOf('mainnet').url, NETWORKS.mainnet.algod[0].url, 'one network\'s node is not another\'s');
  setCustomNode('testnet', { url: 'http://127.0.0.1:4001', token: '' });
  setCustomNode('testnet', null);
  assert.equal(customNode('testnet'), null); assert.equal(nodesOf('testnet').length, 2);
});

test('state: values are named and typed from the description, and the rest shown as they are', async () => {
  const { decodeAs, keyText, named, words } = await import('../shared/state.ts');
  const enc = (t: string): Uint8Array => new TextEncoder().encode(t);
  const owner = new Uint8Array(32).fill(7);
  const keys = { owner: { keyType: 'AVMString', valueType: 'address', key: Buffer.from('owner').toString('base64') }, n: { keyType: 'AVMString', valueType: 'AVMUint64', key: Buffer.from('n').toString('base64') } };
  const shown = named([{ key: enc('zz'), bytes: enc('hello') }, { key: enc('n'), uint: 5n }, { key: enc('owner'), bytes: owner }, { key: Uint8Array.from([0, 1, 255]), uint: 9n }], keys);
  assert.deepEqual(shown.map((x) => x.name), ['owner', 'n', '0x0001ff', 'zz'], 'described keys first, in their order');
  assert.equal(shown[0].value, algosdk.encodeAddress(owner)); assert.equal(shown[1].value, '5'); assert.equal(shown[3].value, '"hello"');
  assert.equal(decodeAs('uint256', { key: enc('x'), bytes: Uint8Array.from([...new Uint8Array(31), 42]) }), '42');
  assert.equal(decodeAs('AVMBytes', { key: enc('x'), bytes: Uint8Array.from([1, 2]) }), '0x0102');
  assert.equal(decodeAs('uint64', { key: enc('x'), uint: 3n }), '3');
  assert.equal(keyText(enc('a'.repeat(70))).length, 65);
  const page = new Uint8Array(64 * 32); page[31] = 1; page[5 * 32 + 31] = 2;
  assert.deepEqual(words(page).map((w) => [w.at, w.uint]), [[0, 1n], [5, 2n]]);
  assert.deepEqual(words(new Uint8Array(64)), []);
});

test('where: a failure counter becomes a function or method and a TEAL line', async () => {
  const { functionAt, methodAt, pcOf, sayWhere } = await import('../shared/where.ts');
  const teal = ['#pragma version 13', '', '// A.sol:A.approval_program() -> uint64:', 'main:', '    txn ApplicationID', 'main_increment_route@11:', '    +', '    assert // overflow', '', '// A.sol:A.helper(x: uint64) -> void:', 'helper:', '    assert // too big'].join('\n');
  assert.equal(pcOf('logic eval error: assert failed pc=196. Details: app=5, pc=196'), 196);
  assert.equal(pcOf('rejected by logic err=assert failed pc 12'), 12);
  assert.equal(pcOf('no counter here'), null);
  assert.equal(functionAt(teal, 7), 'A.approval_program()');
  assert.equal(methodAt(teal, 7), 'increment');
  assert.equal(functionAt(teal, 11), 'A.helper(x: uint64)');
  assert.equal(methodAt(teal, 11), null);
  assert.equal(sayWhere({ line: 8, text: 'assert // overflow', fn: 'A.approval_program()', method: 'increment', message: 'overflow' }), 'in increment, TEAL line 8: assert // overflow');
  assert.equal(sayWhere({ line: 12, text: 'assert // too big', fn: 'A.helper(x: uint64)', method: null, message: 'too big' }), 'in helper(x: uint64), TEAL line 12: assert // too big');
  assert.equal(sayWhere({ line: 5, text: 'txn ApplicationID', fn: 'A.approval_program()', method: null, message: null }), "in the program's entry, TEAL line 5: txn ApplicationID");
});

test('ceiling: a MainNet send is held to what it takes from the signing account', async () => {
  const { CEILING_DEFAULT, outflow, overCeiling, readCeiling } = await import('../shared/ceiling.ts');
  const me = algosdk.generateAccount().addr.toString();
  const other = algosdk.generateAccount().addr.toString();
  const sp = { fee: 1000n, minFee: 1000n, firstValid: 1n, lastValid: 1000n, genesisID: 'mainnet-v1.0', genesisHash: new Uint8Array(32), flatFee: true };
  const pay = (from: string, amount: number, extra: Record<string, unknown> = {}): algosdk.Transaction => algosdk.makePaymentTxnWithSuggestedParamsFromObject({ sender: from, receiver: other, amount, suggestedParams: sp, ...extra });
  assert.equal(overCeiling(outflow([pay(me, 4_000_000)], me), CEILING_DEFAULT), null);
  assert.match(overCeiling(outflow([pay(me, 3_000_000), pay(me, 2_000_000)], me), CEILING_DEFAULT)!, /takes 5002000 microAlgos/);
  assert.equal(overCeiling(outflow([pay(other, 90_000_000), pay(me, 1)], me), CEILING_DEFAULT), null, 'another sender is not counted');
  assert.match(overCeiling(outflow([pay(me, 1, { closeRemainderTo: other })], me), CEILING_DEFAULT)!, /closes/);
  assert.match(overCeiling(outflow([pay(me, 1, { rekeyTo: other })], me), CEILING_DEFAULT)!, /rekeys/);
  assert.equal(readCeiling('12.5'), 12_500_000n);
  assert.throws(() => readCeiling('0'), /more than 0/);
  assert.throws(() => readCeiling('1e3'), /amount of Algos/);
});

test('where: a native contract names its TypeScript line', async () => {
  const { sourceAt, sayWhere } = await import('../shared/where.ts');
  const teal = ['main:', '    // src/Managed.algo.ts:19', "    // assert(Txn.sender === Global.creatorAddress, 'only the creator')", '    txn Sender', '    global CreatorAddress', '    ==', '    assert // only the creator', 'other:', '    err'].join('\n');
  assert.deepEqual(sourceAt(teal, 6), { file: 'Managed.algo.ts', line: 19, code: "assert(Txn.sender === Global.creatorAddress, 'only the creator')" });
  assert.equal(sourceAt(teal, 8), null, 'a label ends the search');
  assert.equal(sayWhere({ line: 7, text: 'assert // only the creator', fn: null, method: null, message: 'only the creator', source: sourceAt(teal, 6) }),
    "Managed.algo.ts line 19: assert(Txn.sender === Global.creatorAddress, 'only the creator') (TEAL line 7: assert // only the creator)");
});

test('consensus: expiry and withdrawal change nothing unless chosen', async () => {
  const { printConsensus, consensusDefaults } = await import('../src/generators/consensus.ts');
  const { readFileSync } = await import('node:fs');
  const proof = JSON.parse(readFileSync(new URL('../public/proofs/consensus.json', import.meta.url), 'utf8')) as { sources: Record<string, string> };
  assert.equal(printConsensus(consensusDefaults), proof.sources['Consensus.sol'], 'the default is the proven source');
  const { expiry: _e, withdraw: _w, ...old } = consensusDefaults;
  assert.equal(printConsensus(old as never), proof.sources['Consensus.sol'], 'settings saved before the options existed');
  const both = printConsensus({ ...consensusDefaults, expiry: '30', withdraw: true, delay: '7' });
  assert.match(both, /EXPIRY = 30 days;/);
  assert.match(both, /require\(block\.timestamp < m\.movedAt \+ EXPIRY, "expired"\);/);
  assert.match(both, /require\(block\.timestamp < m\.carriedAt \+ DELAY \+ EXPIRY, "expired"\);/);
  assert.match(both, /function withdraw\(uint256 id, uint256 seat\) external holds\(seat\)/);
  assert.match(both, /function expiresAt\(uint256 id\)/);
  const ladder = printConsensus({ ...consensusDefaults, motion: 'ladder', delay: 'class', expiry: '7' });
  assert.match(ladder, /m\.carriedAt \+ delayOf\(m\.class\) \+ EXPIRY/);
  assert.throws(() => printConsensus({ ...consensusDefaults, expiry: '2' as never }), /Invalid options/);
});

test('imports: a contract is gathered with every file it imports, and nothing outside', async () => {
  const { contractsIn, gather, importsOf, normal } = await import('../shared/imports.ts');
  const fs: Record<string, string> = {
    'repo/contracts/feed/axia.algo.ts': "import { Contract } from '@algorandfoundation/algorand-typescript'\nimport { Vat } from '../vat/vat.algo'\n// import { Gone } from './gone.algo'\nexport class Axia extends Contract {}",
    'repo/contracts/vat/vat.algo.ts': "import type { uint64 } from '@algorandfoundation/algorand-typescript'\nimport { helper } from './util'\nexport class Vat extends Contract {}",
    'repo/contracts/vat/util.ts': 'export const helper = 1',
    'repo/sol/A.sol': 'import {LogicSig} from "libs/AVM.sol";\nimport "./B.sol";\ncontract A {}',
    'repo/sol/B.sol': 'import {X} from "./lib/X.sol";\nabstract contract B {}',
    'repo/sol/lib/X.sol': 'library X {}',
    'repo/bad/esc.algo.ts': "import { Y } from '../../../etc/y.algo'\nexport class Esc extends Contract {}",
    'repo/bad/missing.algo.ts': "import { Y } from './nope.algo'\nexport class M extends Contract {}",
  };
  const read = (p: string): string | null => fs[p] ?? null;
  assert.deepEqual(importsOf(fs['repo/contracts/feed/axia.algo.ts'], 'typescript'), ['../vat/vat.algo'], 'packages and commented-out imports are not followed');
  const g = gather('repo/contracts/feed/axia.algo.ts', read);
  assert.equal(g.entry, 'feed/axia.algo.ts');
  assert.deepEqual(Object.keys(g.sources).sort(), ['feed/axia.algo.ts', 'vat/util.ts', 'vat/vat.algo.ts']);
  const s = gather('repo/sol/A.sol', read);
  assert.equal(s.entry, 'A.sol');
  assert.deepEqual(Object.keys(s.sources).sort(), ['A.sol', 'B.sol', 'lib/X.sol']);
  assert.ok(!Object.keys(s.sources).some((f) => f.startsWith('libs/')), "the compiler's own library is left to it");
  assert.throws(() => gather('repo/bad/esc.algo.ts', read), /outside the folder/);
  assert.throws(() => gather('repo/bad/missing.algo.ts', read), /no such file/);
  assert.equal(normal('a/b/../c'), 'a/c'); assert.equal(normal('../x'), null);
  assert.deepEqual(contractsIn(fs['repo/contracts/feed/axia.algo.ts'], 'typescript'), ['Axia']);
  assert.deepEqual(contractsIn('contract A {}\nabstract contract B {}\nlibrary L {}', 'solidity'), ['A', 'B']);
  const loop: Record<string, string> = { 'a.sol': 'import "./b.sol"; contract A {}', 'b.sol': 'import "./a.sol"; contract B {}' };
  assert.deepEqual(Object.keys(gather('a.sol', (p) => loop[p] ?? null).sources).sort(), ['a.sol', 'b.sol'], 'a cycle is gathered once');
});
