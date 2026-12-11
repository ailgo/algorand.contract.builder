// Questions people ask first, each answered briefly with a link to the document that says more.
import { h } from '../ui.ts';

const REPO = 'https://github.com/ailgo/algorand.contract.builder';
const doc = (path: string): string => `${REPO}/blob/main/${path}`;
const PUYA_SOL = 'https://github.com/ailgo/puya-sol';
const PIN = '5eed4d440299d930244420621a71035005fbffff';
const upstream = (page: string): string => `${PUYA_SOL}/blob/${PIN}/docs/src/content/docs/${page}`;

type Link = [label: string, href: string];
const DOCS: [Link, string][] = [
  [['Using it', doc('docs/usage.md')], 'Start to TestNet, in the page and from a terminal, with real output'],
  [['puya-sol, the Solidity compiler', doc('docs/puya-sol.md')], 'Its pipeline, options, what Solidity means on the AVM, limits, trusting its output'],
  [['Deploying', doc('docs/deploy.md')], 'The Deploy ladder, each mode\'s path, MainNet, recovering a deploy that stopped'],
  [['acb, the command line', doc('docs/acb.md')], 'Every command, option, environment variable and exit status'],
  [['The companion', doc('docs/companion.md')], 'The local compile service: endpoints, libraries, what it refuses and why'],
  [['Proofs', doc('docs/proofs.md')], 'The proof format, checking one, verify links'],
  [['Review', doc('docs/review.md')], 'The TEAL of each shipped kind, read against its source'],
  [['Parsec', doc('docs/parsec.md')], 'What the Parsec wallet offers over Parsec Connect'],
  [['All documents', doc('docs/README.md')], 'The index'],
  [['Changelog', doc('CHANGELOG.md')], 'What changed, release by release'],
  [['Roadmap', doc('ROADMAP.md')], 'What comes next'],
];
const REPOS: Link[] = [
  ['ailgo/algorand.contract.builder', REPO],
  ['ailgo/puya-sol', PUYA_SOL],
  ['puya-sol documents at the pin', `${PUYA_SOL}/tree/${PIN}/docs/src/content/docs`],
  ['Release v0.0.2', `${REPO}/releases/tag/v0.0.2`],
];

const a = ([label, href]: Link): HTMLElement => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label);
const qa = (q: string, ...answer: (string | HTMLElement)[]): HTMLElement =>
  h('details', { class: 'faq' }, h('summary', {}, q), h('p', { class: 'help' }, ...answer));

const QUESTIONS: HTMLElement[] = [
  qa('What is this?', 'A builder for Algorand contracts: write one in a form or by hand, compile it on this machine, prove what was compiled, and deploy it from your own wallet. Solidity goes through puya-sol; Algorand TypeScript through puya-ts; an asset needs no compiler. ', a(['Read more', doc('README.md')]), '.'),
  qa('Which mode do I want?', 'Application: a stateful program with its own account, from Solidity. Logic signature: a program that approves transactions, as an account of its own or signed by yours. ASA: a token. Native: an application that needs opt-in, per-account state, update or delete, which Solidity cannot express here.'),
  qa('Is anything sent without me?', 'No. Compiling happens on this machine. Simulation asks the network with an empty signature. Only your wallet signs, and only when you press the button on a rung that says so. Keys never reach the page or the companion.'),
  qa('Why is the compiler "unaudited"?', 'puya-sol is pre-release and its authors say it has not been audited. Read the TEAL, test on TestNet, prove what you deploy. MainNet asks you to accept this and caps each send at 5 Algos unless you raise it. ', a(['Trusting what it produced', `${doc('docs/puya-sol.md')}#trusting-what-it-produced`]), '.'),
  qa('Why does a Solidity deploy take two signatures?', 'The create installs the program; the constructor runs in a second call, __postInit, because a group cannot call an application created in the same group. That second group also pays the application\'s account for the boxes its storage will use. ', a(['Deploying', doc('docs/deploy.md')]), '.'),
  qa('Can I update or delete an application compiled from Solidity?', 'No, nobody can, the creator included: it answers NoOp calls only. Use the Native mode for an application that can be updated or deleted.'),
  qa('The compiler refused my code with a divergence. What now?', 'The construct runs differently on the AVM (msg.value is in microAlgos, a failed call aborts the whole transaction, …). Read what differs; if it is harmless for your contract, accept it by name under Compiler options. ', a(['Divergences', `${doc('docs/puya-sol.md')}#divergences`]), ', ', a(['upstream: EVM divergences', upstream('evm/index.md')]), '.'),
  qa('How do I import a contract from DeltaVerse or my own folder?', 'Import, in the tools above the editor. A library is a folder the companion reads in place and never changes, named in libraries.json; or choose a folder from this computer so imports between its files resolve. ', a(['Importing', `${doc('docs/usage.md')}#7-import-a-contract`]), '.'),
  qa('What is a proof, and how do I check a live application?', 'A proof pins the sources, options, compiler and each program\'s SHA-256. Anyone with the same compiler can compile again and compare; Proofs or acb verify compares with an application on the chain. ', a(['Proofs', doc('docs/proofs.md')]), '.'),
  qa('Can I do this from a terminal?', 'Yes: npx acb compile, prove, verify, plan, simulate, deploy and lsig sign. ', a(['acb', doc('docs/acb.md')]), '.'),
  qa('The companion is not reachable.', 'Start it with npm start in the repository and open the address it prints (http://localhost:4041/). npx acb doctor says which compilers this machine has. ', a(['The companion', doc('docs/companion.md')]), '.'),
  qa('Where does puya-sol come from?', 'github.com/ailgo/puya-sol, the ailgo fork of algorandfoundation/puya-sol, pinned by commit as a submodule and built by npm run toolchain. ', a(['puya-sol', doc('docs/puya-sol.md')]), '.'),
];

export function faqPanel(): HTMLElement[] {
  return [h('div', { class: 'panel-body' },
    h('div', { class: 'group' }, h('h3', {}, 'Questions'), ...QUESTIONS),
    h('div', { class: 'group' }, h('h3', {}, 'Documents'),
      h('div', { class: 'list faq-docs' }, ...DOCS.map(([[label, href], about]) => h('a', { class: 'item', href, target: '_blank', rel: 'noopener noreferrer' },
        h('span', { class: 'name' }, label), h('span', { class: 'meta' }, about))))),
    h('div', { class: 'group' }, h('h3', {}, 'Repositories'),
      h('div', { class: 'list' }, ...REPOS.map(([label, href]) => h('a', { class: 'item', href, target: '_blank', rel: 'noopener noreferrer' }, h('span', { class: 'name mono' }, label))))),
    h('p', { class: 'help' }, 'Documents open on GitHub, at the latest commit of main.'))];
}
