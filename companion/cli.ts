#!/usr/bin/env node
// acb: the same compile, proof and plan as the page, from a terminal.
import { CEILING_DEFAULT, readCeiling } from '../shared/ceiling.ts';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { gather } from '../shared/imports.ts';
import { basename, join, resolve } from 'node:path';
import algosdk from 'algosdk';
import { parseArg } from '../shared/arc4args.ts';
import { readSolFlags, flagsForMode } from '../shared/flags.ts';
import { fromBase64, toBase64 } from '../shared/hash.ts';
import { APP_LIMIT, LSIG_LIMIT, algos, creatorMbr, microAlgos, solAppFunding } from '../shared/limits.ts';
import { DEFAULT_NETWORK, NETWORKS, isNetworkId, type NetworkId } from '../shared/networks.ts';
import { appCreate, describe, group, lsigAddress, methodCall, minFeeOf, noResources, payment, withFee } from '../shared/plan.ts';
import { checkLive, checkProof, isProof, makeProof } from '../shared/proof.ts';
import type { AppArtifact, Arc56Method, Artifact, CompileRequest, CompileResult, ModeId } from '../shared/types.ts';
import { balance, confirmed, explain, liveApp, params, simulate, algod } from '../src/chain/algod.ts';
import { compileSol } from './compile-sol.ts';
import { compileTs } from './compile-ts.ts';
import { ROOT, health } from './toolchain.ts';

const USAGE = `acb <command>

  build-toolchain [--jobs N]            build puya-sol and install Puya (npm run toolchain)
  doctor                                say what compilers this machine has
  compile <file> [options] [--out dir]  compile a .sol or .algo.ts file; write its programs
  prove <file> [options] --out p.json   compile and pin: write a proof  [--id --title --about]
  prove --check <proof.json>            compile a proof's sources again and compare
  verify <file|proof.json> --app <id>   compare an application on the chain with a compile
  plan <file> --sender <addr> [--args '[…]'] [--fund <Algos>]   print the deploy transactions, unsigned
  simulate <file> --sender <addr>       run the create against the network; nothing is signed or sent
  deploy <file> [--args '[…]'] [--fund <Algos>] [--max-fee <Algos>] [--dry-run]
                                        create, fund and construct, in ten stages; signs with the environment's key
  lsig sign <program.bin> --out f.lsig  sign a logic signature for delegation

Compiler options (Solidity): --optimization-level 0|1|2  --revert-strings default|strip
  --storage-hash keccak|sha256  --ensure-budget fn:N  --allow-divergence name   --logicsig
Compiler options (Algorand TypeScript): --optimization-level 0|1|2
Network: --network localnet|testnet|mainnet, or ALGORAND_NETWORK (default testnet).
Signing: ALGORAND_DEPLOYER_MNEMONIC. MainNet also needs ALGORAND_DEPLOY_MAINNET=true and
  --i-accept-unaudited-compiler; a deploy may send at most ACB_MAINNET_CEILING Algos (default 5).
Reference: docs/acb.md`;

class Usage extends Error {}
type Args = { _: string[]; flags: Record<string, string[]> };
const BOOL = new Set(['check', 'logicsig', 'i-accept-unaudited-compiler', 'dry-run', 'help']);
function parse(argv: string[]): Args {
  const a: Args = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (!x.startsWith('--')) { a._.push(x); continue; }
    const k = x.slice(2);
    if (BOOL.has(k)) (a.flags[k] ??= []).push('true');
    else { if (i + 1 >= argv.length) throw new Usage(`--${k} needs a value`); (a.flags[k] ??= []).push(argv[++i]); }
  }
  return a;
}
const one = (a: Args, k: string): string | undefined => a.flags[k]?.at(-1);
const need = (a: Args, k: string): string => { const v = one(a, k); if (v === undefined) throw new Usage(`--${k} is required`); return v; };
function network(a: Args): NetworkId {
  const n = one(a, 'network') ?? process.env.ALGORAND_NETWORK ?? DEFAULT_NETWORK;
  if (!isNetworkId(n)) throw new Usage(`network: localnet, testnet or mainnet, not "${n}"`);
  return n;
}

function request(a: Args, file: string): { req: CompileRequest; ts: boolean; mode: ModeId } {
  const name0 = basename(file);
  const ts = name0.endsWith('.ts');
  if (!ts && !name0.endsWith('.sol')) throw new Usage(`${name0}: a .sol or .algo.ts file`);
  // The file and every file it imports by a relative path, keyed from the folder that holds them all.
  const abs = resolve(file);
  const g = gather(abs.slice(1), (p) => { try { return statSync(`/${p}`).isFile() ? readFileSync(`/${p}`, 'utf8') : null; } catch { return null; } });
  const name = g.entry;
  const source = g.sources[name];
  const files = g.sources;
  if (Object.keys(files).length > 1) console.error(`with ${Object.keys(files).length - 1} imported file${Object.keys(files).length === 2 ? '' : 's'}: ${Object.keys(files).filter((f) => f !== name).join(', ')}`);
  const lsig = !!one(a, 'logicsig') || /\bis\s+LogicSig\b/.test(source);
  const mode: ModeId = ts ? 'native-app' : lsig ? 'logicsig-account' : 'application';
  if (ts) return { ts, mode, req: { sources: files, entry: name, flags: one(a, 'optimization-level') ? { optimizationLevel: Number(one(a, 'optimization-level')) } : {} } };
  const raw: Record<string, unknown> = {};
  if (one(a, 'optimization-level')) raw.optimizationLevel = Number(one(a, 'optimization-level'));
  if (one(a, 'revert-strings')) raw.revertStrings = one(a, 'revert-strings');
  if (one(a, 'storage-hash')) raw.storageHash = one(a, 'storage-hash');
  if (a.flags['allow-divergence']) raw.allowDivergence = a.flags['allow-divergence'];
  if (a.flags['ensure-budget']) raw.ensureBudget = Object.fromEntries(a.flags['ensure-budget'].map((s) => { const i = s.lastIndexOf(':'); return [s.slice(0, i), Number(s.slice(i + 1))]; }));
  return { ts, mode, req: { sources: files, entry: name, flags: { ...flagsForMode(mode, readSolFlags(raw)) } } };
}
async function compile(req: CompileRequest, ts: boolean): Promise<CompileResult> {
  const r = await (ts ? compileTs(req) : compileSol(req));
  for (const d of r.diagnostics) console.error(new RegExp(`\\b${d.severity}\\b`, "i").test(d.message.slice(0, 200)) ? d.message : `${d.severity}: ${d.message}`);
  return r;
}
function table(arts: Artifact[]): void {
  for (const x of arts) {
    if (x.kind === 'app') console.log(`${x.name}  application  approval ${x.approval.size} + clear ${x.clear.size} = ${x.totalSize}/${APP_LIMIT} bytes  extra pages ${x.extraPages}${x.overLimit ? '  OVER THE LIMIT' : ''}\n  approval sha256 ${x.approval.sha256}\n  clear    sha256 ${x.clear.sha256}`);
    else console.log(`${x.name}  logic signature  ${x.program.size}/${LSIG_LIMIT} bytes${x.overLimit ? '  OVER THE LIMIT' : ''}\n  sha256  ${x.program.sha256}\n  address ${lsigAddress(fromBase64(x.program.b64))}`);
  }
}
function writeOut(dir: string, arts: Artifact[]): void {
  mkdirSync(dir, { recursive: true });
  const w = (n: string, d: string | Uint8Array): void => writeFileSync(join(dir, n), d);
  for (const x of arts) {
    if (x.kind === 'app') {
      w(`${x.name}.approval.bin`, fromBase64(x.approval.b64)); w(`${x.name}.clear.bin`, fromBase64(x.clear.b64));
      w(`${x.name}.approval.teal`, x.teal.approval); w(`${x.name}.clear.teal`, x.teal.clear);
      if (x.arc56) w(`${x.name}.arc56.json`, JSON.stringify(x.arc56, null, 2));
    } else { w(`${x.name}.bin`, fromBase64(x.program.b64)); w(`${x.name}.teal`, x.teal); }
  }
}
function appOf(r: CompileResult): AppArtifact {
  const a = r.artifacts.filter((x): x is AppArtifact => x.kind === 'app').at(-1);
  if (!a) throw new Error('The file has no application to deploy.');
  if (a.overLimit) throw new Error(`${a.name} is over the ${APP_LIMIT}-byte limit.`);
  return a;
}
function ctorArgs(a: Args, art: AppArtifact): { method: Arc56Method; args: algosdk.ABIValue[] } | null {
  const m = art.arc56?.methods.find((x) => x.name === '__postInit');
  if (!m) return null;
  const given: unknown = JSON.parse(one(a, 'args') ?? '[]');
  if (!Array.isArray(given) || given.length !== m.args.length) throw new Usage(`--args: a JSON list of ${m.args.length} value(s) for ${m.name}(${m.args.map((x) => x.type).join(',')})`);
  return { method: m, args: m.args.map((x, i) => parseArg(x.type, typeof given[i] === 'string' ? given[i] as string : JSON.stringify(given[i]))) };
}

function signer(net: NetworkId, a: Args): algosdk.Account {
  const words = process.env.ALGORAND_DEPLOYER_MNEMONIC;
  if (!words) throw new Error('Set ALGORAND_DEPLOYER_MNEMONIC to the 25 words of the account that signs.');
  if (net === 'mainnet') {
    if (process.env.ALGORAND_DEPLOY_MAINNET !== 'true') throw new Error('MainNet is refused unless ALGORAND_DEPLOY_MAINNET=true.');
    if (!one(a, 'i-accept-unaudited-compiler')) throw new Error('MainNet is refused without --i-accept-unaudited-compiler: puya-sol is pre-release and has not been audited.');
  }
  return algosdk.mnemonicToSecretKey(words.trim());
}
async function sendSigned(net: NetworkId, txns: algosdk.Transaction[], acct: algosdk.Account): Promise<{ appId?: bigint; round: bigint }> {
  await algod(net).sendRawTransaction(txns.map((t) => t.signTxn(acct.sk))).do();
  const rs = await Promise.all(txns.map((t) => confirmed(net, t.txID())));
  return { appId: rs.find((r) => r.appId)?.appId, round: rs[0].round };
}

async function main(argv: string[]): Promise<number> {
  const a = parse(argv);
  const cmd = a._[0];
  if (!cmd || one(a, 'help')) { console.log(USAGE); return cmd ? 0 : 2; }

  if (cmd === 'build-toolchain') return spawnSync(process.execPath, [join(ROOT, 'scripts', 'toolchain.mjs'), ...argv.slice(1)], { stdio: 'inherit' }).status ?? 1;
  if (cmd === 'doctor') {
    const h = await health();
    console.log(h.puyaSol ? `puya-sol  ${h.puyaSol.version}\n  solc ${h.puyaSol.solc} · Puya ${h.puyaSol.puya}\n  binary sha256 ${h.puyaSol.binarySha256}\n  pinned: ${h.puyaSol.pinned ? 'yes' : 'NO'}` : 'puya-sol  not built');
    console.log(h.puyaTs ? `puya-ts   ${h.puyaTs.version}` : 'puya-ts   not installed');
    for (const p of h.problems) console.log(`! ${p}`);
    return h.ok ? 0 : 1;
  }
  if (cmd === 'lsig' && a._[1] === 'sign') {
    const program = new Uint8Array(readFileSync(a._[2] ?? (() => { throw new Usage('lsig sign <program.bin>'); })()));
    const net = network(a);
    const acct = signer(net, a);
    const l = new algosdk.LogicSigAccount(program);
    l.sign(acct.sk);
    const out = need(a, 'out');
    writeFileSync(out, toBase64(l.toByte()) + '\n');
    console.log(`Signed by ${acct.addr.toString()}.\nWhoever holds ${out} can send, from that account, every transaction this program approves.\nIt cannot be withdrawn: it ends when the program says so, or when the account is rekeyed.`);
    return 0;
  }
  if (cmd === 'prove' && one(a, 'check')) {
    const p: unknown = JSON.parse(readFileSync(a._[1] ?? (() => { throw new Usage('prove --check <proof.json>'); })(), 'utf8'));
    if (!isProof(p)) throw new Error('That file is not a proof.');
    const r = await compile({ sources: p.sources, entry: p.entry, flags: p.flags }, p.toolchain.compiler === 'puya-ts');
    const c = checkProof(p, r);
    if (!c.sameCompiler) console.log(`! ${c.compilerNote}`);
    for (const g of c.programs) console.log(`${g.ok ? 'proven ' : 'DIFFERS'}  ${g.contract} ${g.file}  ${g.sha256}${g.ok ? '' : `  got ${g.got ?? 'nothing'}`}`);
    return c.ok ? 0 : 1;
  }

  const file = a._[1];
  if (!file) throw new Usage(`${cmd} <file>`);
  let r: CompileResult; let mode: ModeId = 'application';
  if (file.endsWith('.json') && cmd === 'verify') {
    const p: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (!isProof(p)) throw new Error('That file is not a proof.');
    r = await compile({ sources: p.sources, entry: p.entry, flags: p.flags }, p.toolchain.compiler === 'puya-ts');
  } else {
    const q = request(a, resolve(file)); mode = q.mode;
    r = await compile(q.req, q.ts);
    if (cmd === 'prove' && r.ok) {
      const name = basename(file).replace(/\.(sol|algo\.ts)$/, '');
      writeFileSync(need(a, 'out'), JSON.stringify(makeProof({ id: one(a, 'id') ?? name.toLowerCase(), title: one(a, 'title') ?? name, about: one(a, 'about') ?? '', mode, entry: q.req.entry, sources: q.req.sources, flags: q.req.flags, result: r }), null, 2) + '\n');
    }
  }
  if (!r.ok) return r.exit || 1;

  if (cmd === 'compile' || cmd === 'prove') { table(r.artifacts); if (cmd === 'compile' && one(a, 'out')) writeOut(one(a, 'out')!, r.artifacts); return 0; }

  const net = network(a);
  if (cmd === 'verify') {
    const id = BigInt(need(a, 'app'));
    const c = checkLive(appOf(r), await liveApp(net, id));
    console.log(`${NETWORKS[net].label} application ${id}: ${c.note}`);
    return c.ok ? 0 : 1;
  }

  const art = appOf(r);
  if (cmd === 'plan' || cmd === 'simulate') {
    const sender = need(a, 'sender');
    if (!algosdk.isValidAddress(sender)) throw new Usage('--sender: an Algorand address');
    const sp = await params(net);
    const create = appCreate({ sender, artifact: art, sp: withFee(sp, minFeeOf(sp)) });
    if (cmd === 'plan') {
      const ctor = ctorArgs(a, art);
      const fund = microAlgos(one(a, 'fund') ?? algos(solAppFunding(1)));
      console.log(JSON.stringify({
        network: net, creatorKeeps: creatorMbr(art.extraPages, art.schema.globalInts, art.schema.globalBytes),
        step1: describe([create]),
        step2: ctor ? { note: 'Built with a placeholder application id: the real id is known once step 1 is in a block. Box references are added after a simulation.', txns: describe(methodCall({ sender, appId: 1n, method: ctor.method, args: ctor.args, sp: withFee(sp, minFeeOf(sp)), resources: noResources(), fund })) } : null,
      }, null, 2));
      return 0;
    }
    const sim = await simulate(net, [create]);
    if (!sim.ok) { console.error(`${NETWORKS[net].label} refused the create: ${explain(sim.failure)}`); return 1; }
    console.log(`${NETWORKS[net].label} accepted the create of ${art.name} in simulation. Nothing was signed or sent.\nFee ${create.fee} microAlgos; the creator keeps ${algos(creatorMbr(art.extraPages, art.schema.globalInts, art.schema.globalBytes))} Algos locked.`);
    return 0;
  }

  if (cmd === 'deploy') {
    // The stages the page's Deploy view shows, in the same order and the same words.
    const STAGES = ['Settings valid', 'Compiled', 'Within the limits', 'Network reachable', 'Account connected and funded', 'Create simulated', 'Created', 'Constructor simulated', 'Funded and constructed', 'Verified live'];
    const stage = (n: number, note: string, ok = true): void => console.log(`${ok ? '✓' : '✕'} ${String(n).padStart(2)}/10  ${STAGES[n - 1]}${note ? `  ·  ${note}` : ''}`);
    const stop = (n: number, note: string, fix = ''): never => { stage(n, note, false); throw new Error(`Stopped at stage ${n}: ${STAGES[n - 1]}.${fix ? ` ${fix}` : ''}`); };
    if (art.compiler !== 'puya-sol') throw new Error('acb deploy handles applications compiled from Solidity. Deploy a native application from the page.');
    stage(1, basename(file));
    stage(2, `${r.toolchain?.compiler} ${r.toolchain?.version.slice(0, 8)} · ${(r.ms / 1000).toFixed(1)}s`);
    stage(3, `${art.totalSize} of ${APP_LIMIT} bytes · ${art.extraPages} extra page${art.extraPages === 1 ? '' : 's'}`);
    const acct = signer(net, a);
    const sender = acct.addr.toString();
    const ctor = ctorArgs(a, art);
    const fund = microAlgos(one(a, 'fund') ?? algos(solAppFunding(1)));
    const maxFee = microAlgos(one(a, 'max-fee') ?? '0.02');
    let sp: algosdk.SuggestedParams;
    try { sp = await params(net); } catch (e) { return stop(4, (e as Error).message, 'Check the connection.'); }
    stage(4, `${NETWORKS[net].label} · round ${sp.firstValid}`);
    const mbr = BigInt(creatorMbr(art.extraPages, art.schema.globalInts, art.schema.globalBytes));
    const need = mbr + fund + maxFee + 2000n;
    const bal = await balance(net, sender);
    if (net === 'mainnet') {
      const limit = process.env.ACB_MAINNET_CEILING ? readCeiling(process.env.ACB_MAINNET_CEILING) : CEILING_DEFAULT;
      const out = fund + maxFee + 2000n;
      if (out > limit) stop(5, `this sends ${algos(out)} Algos from ${sender.slice(0, 6)}… (funding and fees); the MainNet ceiling is ${algos(limit)}`, 'Set ACB_MAINNET_CEILING to a higher amount of Algos if this is meant.');
    }
    if (bal.spendable < need) stop(5, `${sender.slice(0, 6)}… can spend ${algos(bal.spendable)} Algos; this needs about ${algos(need)}: ${algos(mbr)} locked for the application + ${algos(fund)} to fund its account + fees`, net === 'testnet' ? 'TestNet Algos are free: bank.testnet.algorand.network.' : 'Fund the account.');
    stage(5, `${sender.slice(0, 6)}…${sender.slice(-4)} · ${algos(bal.spendable)} Algos to spend · needs about ${algos(need)}`);
    const create = appCreate({ sender, artifact: art, sp: withFee(sp, minFeeOf(sp)) });
    const s1 = await simulate(net, [create]);
    if (!s1.ok) stop(6, explain(s1.failure), 'Nothing was sent.');
    stage(6, `accepted · fee ${algos(create.fee)} Algos · ${algos(mbr)} Algos stay locked in your account`);
    if (one(a, 'dry-run')) { console.log('Dry run: stopped before anything was signed or sent.'); return 0; }
    let made: { appId?: bigint; round: bigint };
    try { made = await sendSigned(net, [create], acct); } catch (e) { return stop(7, (e as Error).message, 'Nothing was created.'); }
    if (!made.appId) return stop(7, 'confirmed, and no application id was reported');
    const appId = made.appId;
    stage(7, `application ${appId} · ${algosdk.getApplicationAddress(appId).toString()}`);
    const again = `Application ${appId} exists and is waiting. Open it in the page's Call view to send this step again.`;
    const sp2 = await params(net);
    const build = (fee: bigint, resources = noResources()): algosdk.Transaction[] => group(ctor
      ? methodCall({ sender, appId, method: ctor.method, args: ctor.args, sp: withFee(sp2, fee), resources, fund })
      : [payment({ sender, receiver: algosdk.getApplicationAddress(appId).toString(), amount: fund, sp: withFee(sp2, fee) })]);
    let txns: algosdk.Transaction[];
    if (ctor) {
      const first = await simulate(net, build(maxFee), { discover: true, selfApp: appId });
      if (!first.ok) stop(8, explain(first.failure), again);
      const fee = minFeeOf(sp2) * BigInt(1 + first.txns.reduce((n, t) => n + t.inner, 0));
      if (fee > maxFee) stop(8, `needs a fee of ${fee} microAlgos; the highest allowed is ${maxFee}`, `Raise --max-fee. ${again}`);
      txns = build(fee, first.resources);
      const second = await simulate(net, txns, { selfApp: appId });
      if (!second.ok) stop(8, explain(second.failure), again);
      stage(8, `accepted · names ${first.resources.boxes.length} box${first.resources.boxes.length === 1 ? '' : 'es'} · fee ${algos(fee)} Algos`);
    } else { txns = build(minFeeOf(sp2)); stage(8, 'no constructor: the account is funded'); }
    try { const done = await sendSigned(net, txns, acct); stage(9, `${algos(fund)} Algos · round ${done.round}`); } catch (e) { return stop(9, (e as Error).message, again); }
    const live = checkLive(art, await liveApp(net, appId));
    if (!live.ok) stop(10, live.note);
    stage(10, `application ${appId} holds exactly the programs compiled here`);
    return 0;
  }
  throw new Usage(`Unknown command "${cmd}".`);
}

main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
  console.error(e instanceof Usage ? `${e.message}\n\n${USAGE}` : `error: ${(e as Error).message}`);
  process.exit(e instanceof Usage ? 2 : 1);
});
