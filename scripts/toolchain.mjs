#!/usr/bin/env node
// Builds the compiler this repository pins: puya-sol at toolchain/puya-sol, with the solc and Puya
// it names. Nothing is downloaded but the pinned sources and Puya's Python packages.
//
//   node scripts/toolchain.mjs [--jobs N] [--boost-root DIR] [--check]
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { freemem, cpus, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOL = join(ROOT, 'toolchain', 'puya-sol');
const BUILD = join(SOL, 'build');
const pins = JSON.parse(readFileSync(join(ROOT, 'toolchain', 'pins.json'), 'utf8'));
const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i < 0 ? undefined : argv[i + 1]; };
const fail = (msg) => { console.error(`\ntoolchain: ${msg}`); process.exit(1); };
const out = (bin, args, o = {}) => { try { return execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...o }).trim(); } catch { return ''; } };
const run = (bin, args, o = {}) => { const r = spawnSync(bin, args, { stdio: 'inherit', ...o }); if (r.status !== 0) fail(`${bin} ${args.slice(0, 3).join(' ')} … stopped with status ${r.status}.`); };
const newer = (have, want) => { const a = have.split('.').map(Number), b = want.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0); } return true; };
const step = (s) => console.log(`\n── ${s}`);

// 1 ── what the build needs
step('Checking the tools');
// A broken `cmake` shim earlier on PATH is common where pip has installed one; prefer the system's.
const cmake = [process.env.CMAKE, '/usr/bin/cmake', 'cmake'].filter(Boolean).find((c) => /cmake version/.test(out(c, ['--version'])));
if (!cmake) fail('CMake 3.21.3 or newer is needed (apt install cmake).');
const cmakeV = /(\d+\.\d+\.\d+)/.exec(out(cmake, ['--version']))[1];
if (!newer(cmakeV, '3.21.3')) fail(`CMake ${cmakeV} is too old: 3.21.3 or newer is needed.`);
const gxxV = out('g++', ['-dumpfullversion']);
if (!gxxV || !newer(gxxV, '13.3.0')) fail(`g++ 13.3 or newer is needed for C++23 (found ${gxxV || 'none'}).`);
const uv = [process.env.UV, 'uv', join(process.env.HOME ?? '', '.local', 'bin', 'uv')].filter(Boolean).find((u) => /^uv /.test(out(u, ['--version'])));
if (!uv) fail('uv is needed to install the Puya backend: https://docs.astral.sh/uv/');
const ninja = !!out('ninja', ['--version']);

// Boost 1.83+, with static libraries. A root given here, a copy unpacked under toolchain/.deps, or the system's.
const local = join(ROOT, 'toolchain', '.deps', 'boost', 'usr');
const boostRoot = opt('--boost-root') ?? (existsSync(join(local, 'include', 'boost', 'version.hpp')) ? local : undefined);
const inc = boostRoot ? join(boostRoot, 'include') : '/usr/include';
const hpp = join(inc, 'boost', 'version.hpp');
if (!existsSync(hpp)) {
  fail(`Boost 1.83 or newer (headers and static libraries) was not found.
  With root:     sudo apt install libboost-filesystem-dev libboost-program-options-dev libboost-test-dev
  Without root:  mkdir -p toolchain/.deps/debs && cd toolchain/.deps/debs &&
                 apt-get download libboost1.83-dev libboost-filesystem1.83-dev libboost-program-options1.83-dev \\
                                  libboost-test1.83-dev libboost-system1.83-dev libboost-atomic1.83-dev &&
                 for d in *.deb; do dpkg -x "$d" ../boost; done
  Or pass --boost-root <dir> for a Boost built elsewhere.`);
}
const boostV = /BOOST_LIB_VERSION "(\d+)_(\d+)/.exec(readFileSync(hpp, 'utf8'));
if (!boostV || !newer(`${boostV[1]}.${boostV[2]}.0`, '1.83.0')) fail(`Boost ${boostV?.[1]}.${boostV?.[2]} is too old: 1.83 or newer is needed.`);
const boostLib = boostRoot ? [join(boostRoot, 'lib', 'x86_64-linux-gnu'), join(boostRoot, 'lib'), join(boostRoot, 'lib64')].find((d) => existsSync(join(d, 'libboost_filesystem.a'))) : undefined;
if (boostRoot && !boostLib) fail(`${boostRoot} has Boost's headers and no static libraries (libboost_filesystem.a).`);

const fs = statfsSync(ROOT);
const freeGb = (fs.bavail * fs.bsize) / 1e9;
const built = existsSync(join(BUILD, 'puya-sol'));
if (!built && freeGb < 3.5) fail(`${freeGb.toFixed(1)} GB of disk is free here; the build needs about 3.5 GB.`);
// Each compile job peaks near 1.2 GB.
const jobs = Number(opt('--jobs')) || Math.max(1, Math.min(cpus().length, Math.floor(freemem() / 1.5e9)));
console.log(`cmake ${cmakeV} · g++ ${gxxV} · Boost ${boostV[1]}.${boostV[2]}${boostRoot ? ` (${boostRoot})` : ''} · ${ninja ? 'ninja' : 'make'} · ${jobs} job${jobs === 1 ? '' : 's'} · ${freeGb.toFixed(1)} GB free`);
if (argv.includes('--check')) process.exit(0);

// 2 ── the pinned sources
step('Fetching the pinned sources');
const head = (dir) => out('git', ['-C', dir, 'rev-parse', 'HEAD']);
if (head(SOL) !== pins.puyaSol) {
  run('git', ['-C', ROOT, 'submodule', 'update', '--init', '--depth', '1', 'toolchain/puya-sol']);
  if (head(SOL) !== pins.puyaSol) fail(`toolchain/puya-sol is at ${head(SOL) || 'nothing'}, not the pinned ${pins.puyaSol}.`);
}
if (head(join(SOL, 'solidity')) !== pins.solidity || head(join(SOL, 'puya')) !== pins.puya) {
  // A shallow fetch of an exact commit is refused by some servers; a full one is not.
  const shallow = spawnSync('git', ['-C', SOL, 'submodule', 'update', '--init', '--recursive', '--depth', '1'], { stdio: 'inherit' });
  if (shallow.status !== 0) run('git', ['-C', SOL, 'submodule', 'update', '--init', '--recursive']);
}
if (head(join(SOL, 'solidity')) !== pins.solidity) fail(`solidity is not at the pinned ${pins.solidity}.`);
if (head(join(SOL, 'puya')) !== pins.puya) fail(`puya is not at the pinned ${pins.puya}.`);
console.log(`puya-sol ${pins.puyaSol.slice(0, 12)} · solidity ${pins.solidity.slice(0, 12)} (solc ${pins.solc}) · puya ${pins.puya.slice(0, 12)} (${pins.puyaVersion})`);

// 3 ── build
step(`Building puya-sol (Release, ${jobs} job${jobs === 1 ? '' : 's'}). The first build takes a long while.`);
// The Solidity libraries are built by a nested build that takes its job count from the environment.
const env = { ...process.env, CMAKE_BUILD_PARALLEL_LEVEL: String(jobs) };
run(cmake, ['-S', SOL, '-B', BUILD, '-DCMAKE_BUILD_TYPE=Release', '-DCMAKE_CXX_COMPILER=g++', '-DCMAKE_C_COMPILER=gcc', ...(ninja ? ['-G', 'Ninja'] : []),
  ...(boostRoot ? [`-DBOOST_ROOT=${boostRoot}`, `-DBOOST_INCLUDEDIR=${inc}`, `-DBOOST_LIBRARYDIR=${boostLib}`] : []), '-Wno-dev'], { env });
run(cmake, ['--build', BUILD, '-j', String(jobs)], { env });
const bin = join(BUILD, 'puya-sol');
if (!existsSync(bin)) fail('The build finished and left no puya-sol.');

// 4 ── the backend
step('Installing the Puya backend');
run(uv, ['sync', '--python', '3.12'], { cwd: join(SOL, 'puya') });
const puya = join(SOL, 'puya', '.venv', 'bin', 'puya');
if (!existsSync(puya)) fail('uv sync finished and left no puya.');

// 5 ── prove it compiles
step('Compiling the Counter example');
const work = mkdtempSync(join(tmpdir(), 'acb-smoke-'));
const smoke = spawnSync(bin, ['--source', join(SOL, 'examples', 'counter', 'Counter.sol'), '--output-dir', work, '--puya-path', puya], { encoding: 'utf8', env: { ...process.env, PYTHONPATH: '' } });
let phase = '';
try { phase = JSON.parse(readFileSync(join(work, 'artifact-manifest.json'), 'utf8')).phase; } catch { /* reported below */ }
const ok = smoke.status === 0 && phase === 'backend-complete' && existsSync(join(work, 'Counter.approval.bin'));
const counterSha = ok ? createHash('sha256').update(readFileSync(join(work, 'Counter.approval.bin'))).digest('hex') : '';
rmSync(work, { recursive: true, force: true });
if (!ok) fail(`The built compiler did not compile its own example (status ${smoke.status}, phase "${phase}").\n${smoke.stderr}`);

// 6 ── record what was built
const manifest = {
  puyaSol: pins.puyaSol, solidity: pins.solidity, puya: pins.puya, solc: pins.solc,
  version: out(bin, ['--version']),
  puyaVersion: /(\d+\.\d+\.\d+)/.exec(out(puya, ['--version']))?.[1] ?? pins.puyaVersion,
  binarySha256: createHash('sha256').update(readFileSync(bin)).digest('hex'),
  stdlibSha256: createHash('sha256').update(readFileSync(join(SOL, 'src', 'libs', 'AVM.sol'))).digest('hex'),
  counterApprovalSha256: counterSha,
  buildManifest: existsSync(join(BUILD, 'puya-sol-build-manifest.txt')) ? readFileSync(join(BUILD, 'puya-sol-build-manifest.txt'), 'utf8') : '',
  compiler: `g++ ${gxxV}`, boost: `${boostV[1]}.${boostV[2]}`, cmake: cmakeV, platform: `${process.platform} ${process.arch}`, builtAt: new Date().toISOString(),
};
writeFileSync(join(ROOT, 'toolchain', 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`\nBuilt. puya-sol ${pins.puyaSol.slice(0, 12)} · binary sha256 ${manifest.binarySha256}\nRecorded in toolchain/manifest.json. Start the page with "npm start".`);
