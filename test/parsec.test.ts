// Parsec Connect, against a stand-in for the wallet's socket that answers as its server does.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import algosdk from 'algosdk';
import { ParsecError, parsecClient, parsecProvider, parsecSays, probeParsec, type SocketFactory } from '../src/chain/parsec.ts';

type Handler = (method: string, params: Record<string, unknown> | undefined) => { result?: unknown; error?: { code: number; message: string } } | 'silent' | 'drop';
/** A socket that opens on the next tick and answers each request with what `handler` says. */
function wallet(handler: Handler, o: { refuse?: boolean } = {}): { socket: SocketFactory; seen: { method: string; params?: Record<string, unknown> }[]; opened: number } {
  const state = { seen: [] as { method: string; params?: Record<string, unknown> }[], opened: 0, socket: null as unknown as SocketFactory };
  state.socket = () => {
    const on: Record<string, ((ev: { data?: unknown }) => void)[]> = {};
    const emit = (t: string, ev: { data?: unknown } = {}): void => { for (const f of on[t] ?? []) f(ev); };
    const s = {
      readyState: 0,
      addEventListener: (t: string, f: (ev: { data?: unknown }) => void) => { (on[t] ??= []).push(f); },
      send: (data: string) => {
        const m = JSON.parse(data) as { id: number; method: string; params?: Record<string, unknown> };
        assert.equal((m as { jsonrpc?: string }).jsonrpc, '2.0');
        state.seen.push({ method: m.method, params: m.params });
        const r = handler(m.method, m.params);
        if (r === 'silent') return;
        if (r === 'drop') { s.readyState = 3; queueMicrotask(() => emit('close')); return; }
        queueMicrotask(() => emit('message', { data: JSON.stringify({ jsonrpc: '2.0', id: m.id, ...r }) }));
      },
      close: () => { s.readyState = 3; queueMicrotask(() => emit('close')); },
    };
    queueMicrotask(() => { if (o.refuse) { emit('error'); emit('close'); } else { s.readyState = 1; state.opened++; emit('open'); } });
    return s;
  };
  return state;
}
const ME = algosdk.generateAccount();
const OTHER = algosdk.generateAccount();
const SP: algosdk.SuggestedParams = { fee: 1000n, minFee: 1000n, flatFee: true, firstValid: 1n, lastValid: 1000n, genesisID: 'testnet-v1.0', genesisHash: new Uint8Array(32).fill(1) };
const pay = (from: algosdk.Account): algosdk.Transaction => algosdk.makePaymentTxnWithSuggestedParamsFromObject({ sender: from.addr, receiver: OTHER.addr, amount: 1, suggestedParams: SP });
const b64 = (b: Uint8Array): string => Buffer.from(b).toString('base64');
/** Signs as Parsec's approval view does: only its own account's transactions, or the whole request is refused. */
const honest: Handler = (method, params) => {
  if (method === 'ping') return { result: { pong: true } };
  if (method === 'parsec_network') return { result: { network: 'testnet', algodUrl: 'https://testnet-api.4160.nodely.dev' } };
  if (method === 'parsec_accounts') return { result: { accounts: [{ address: ME.addr.toString(), label: 'PARSEC', network: 'testnet' }] } };
  if (method === 'parsec_signTransactions') {
    const txns = (params!.txns as string[]).map((t) => algosdk.decodeUnsignedTransaction(Buffer.from(t, 'base64')));
    if (txns.some((t) => t.sender.toString() !== ME.addr.toString())) return { error: { code: 4001, message: 'User rejected: the dApp asked to sign a transaction from another account' } };
    return { result: { signedTxns: txns.map((t) => b64(t.signTxn(ME.sk))) } };
  }
  return { error: { code: -32601, message: `Unknown method: ${method}` } };
};

test('probe: a running Parsec says so and names its network; an absent one is simply absent', async () => {
  assert.deepEqual(await probeParsec({ socket: wallet(honest).socket }), { running: true, network: 'testnet' });
  assert.deepEqual(await probeParsec({ socket: wallet(honest, { refuse: true }).socket }), { running: false, network: '' });
  assert.deepEqual(await probeParsec({ socket: () => { throw new Error('blocked'); } }), { running: false, network: '' });
});
test('connect shares the one active account, over one socket', async () => {
  const w = wallet(honest);
  const p = parsecProvider({ socket: w.socket });
  assert.deepEqual(await p.connect(), [{ name: 'PARSEC', address: ME.addr.toString() }]);
  assert.deepEqual(await p.resumeSession(), [{ name: 'PARSEC', address: ME.addr.toString() }]);
  assert.equal(w.opened, 1);
});
test('a group is signed: only the wallet\'s own transactions are sent, and they come back in place', async () => {
  const w = wallet(honest);
  const p = parsecProvider({ socket: w.socket, origin: 'http://127.0.0.1:4041', message: () => 'Create Counter' });
  const group = algosdk.assignGroupID([pay(ME), pay(OTHER), pay(ME)]);
  const out = await p.signTransactions(group, [0, 2]);
  assert.equal(out.length, 3); assert.equal(out[1], null);
  for (const i of [0, 2]) {
    const st = algosdk.decodeSignedTransaction(out[i]!);
    assert.equal(st.txn.txID(), group[i].txID(), 'the signed transaction is the one that was sent, group id and all');
  }
  const sent = w.seen.find((x) => x.method === 'parsec_signTransactions')!.params!;
  assert.equal((sent.txns as string[]).length, 2, 'the transaction from another account never reaches Parsec');
  assert.equal(sent.origin, 'http://127.0.0.1:4041'); assert.equal(sent.message, 'Create Counter');
  // Asked to sign all three, Parsec refuses the lot, and the page says why.
  await assert.rejects(p.signTransactions(group), (e) => parsecSays(e) === 'The request was refused in Parsec.');
});
test('each way Parsec says no has a sentence of its own', async () => {
  const says = async (handler: Handler): Promise<string> => { try { await parsecProvider({ socket: wallet(handler).socket }).connect(); return 'connected'; } catch (e) { return parsecSays(e); } };
  assert.match(await says(() => ({ error: { code: 4100, message: 'Wallet is locked' } })), /locked/);
  assert.match(await says(() => ({ error: { code: 4100, message: 'No active account' } })), /no active Algorand account/);
  assert.match(await says(() => ({ result: { accounts: [] } })), /no active Algorand account/);
  assert.match(await says(() => 'drop'), /closed before it answered/);
  assert.match(parsecSays(new ParsecError(4002, 'Request timed out (120s)')), /two minutes/);
  assert.match(parsecSays(new ParsecError(-32601, 'Unknown method: x')), /Update Parsec/);
  const absent = parsecProvider({ socket: wallet(honest, { refuse: true }).socket });
  await assert.rejects(absent.connect(), (e) => /not running, or is locked/.test(parsecSays(e)));
  assert.equal(await absent.resumeSession(), undefined, 'a session that cannot resume is not an error');
});
test('a wallet that never answers is given up on, and a short answer is not taken for a full one', async () => {
  const quiet = parsecClient({ socket: wallet((m) => (m === 'ping' ? { result: { pong: true } } : 'silent')).socket, timeoutMs: 30 });
  await assert.rejects(quiet.accounts(), (e) => e instanceof ParsecError && e.code === -3);
  const short = parsecClient({ socket: wallet(() => ({ result: { signedTxns: ['AA=='] } })).socket });
  await assert.rejects(short.sign(['AA==', 'AA=='], ''), /did not sign every transaction/);
  await assert.rejects(short.sign(Array.from({ length: 17 }, () => 'AA=='), ''), /at most 16/);
});
test('after the socket closes, the next request opens another', async () => {
  const w = wallet(honest);
  const c = parsecClient({ socket: w.socket });
  assert.equal(await c.ping(), true);
  c.close();
  assert.equal(await c.network(), 'testnet');
  assert.equal(w.opened, 2);
});
