// Import: a contract written elsewhere, brought into the editor with every file it imports. From a
// library the companion offers (folders on this machine named in libraries.json, such as DeltaVerse's
// contracts), or from files or a folder chosen here. The original is never changed: the editor holds
// a copy, and the files it imports are sent with it when it compiles.
import { contractsIn, gather, languageOf, type Gathered } from '../shared/imports.ts';
import { librarySource, listLibraries, type LibraryListing } from './companion.ts';
import { modeById } from './modes.ts';
import { pushHistory } from './store.ts';
import { S, closeDialog, h, keepImported, log, message, openDialog, persist, renderAll, title, work } from './ui.ts';

/** Puts a gathered contract in the editor, in the mode its language and form call for. */
function take(g: Gathered, from: string, library: string | null): void {
  const source = g.sources[g.entry];
  const mode = g.language === 'typescript' ? 'native-app' : /\bis\s+LogicSig\b/.test(source) ? 'logicsig-account' : 'application';
  if (S.advanced && S.advancedSource.trim()) pushHistory(work(), title());
  S.mode = modeById(mode);
  S.advanced = true;
  S.advancedSource = source;
  S.copyOf = null;
  keepImported({ library, from, entry: g.entry, sources: g.sources, language: g.language });
  S.viewing = null;
  S.compiled = null;
  S.panel = 'build';
  persist();
  closeDialog();
  renderAll();
  const others = Object.keys(g.sources).length - 1;
  log('info', `Imported ${from}${library ? ` from ${library}` : ''}${others ? `, with ${others} file${others === 1 ? '' : 's'} it imports` : ''}. Read it before you deploy it: it is code from elsewhere.`);
}

function libraryGroup(l: LibraryListing): HTMLElement {
  const filter = h('input', { type: 'search', placeholder: `Search ${l.files.length} contracts`, style: 'width:100%;margin-bottom:6px' }) as HTMLInputElement;
  const list = h('div', { class: 'list' });
  const show = (): void => {
    const q = filter.value.trim().toLowerCase();
    list.replaceChildren(...l.files.filter((f) => !q || f.path.toLowerCase().includes(q) || f.contracts.some((c) => c.toLowerCase().includes(q))).map((f) =>
      h('button', { class: 'item', type: 'button', onclick: () => void (async () => {
        try { const g = await librarySource(l.name, f.path); take(g, f.path, l.name); } catch (e) { log('error', `Import: ${message(e)}`); }
      })() }, h('span', { class: 'name' }, f.contracts.join(', ')), h('span', { class: 'meta mono' }, f.path), h('span', { class: 'meta' }, f.language === 'typescript' ? 'Algorand TypeScript' : 'Solidity'))));
  };
  filter.addEventListener('input', show);
  show();
  return h('div', { class: 'group' }, h('h3', {}, l.name), l.about ? h('p', { class: 'help', style: 'margin-bottom:8px' }, l.about) : null,
    l.files.length > 8 ? filter : null, list, l.truncated ? h('p', { class: 'help' }, 'Only the first 400 files are listed.') : null);
}

/** Files chosen here: a folder keeps its paths, so imports between its files resolve. */
function localGroup(): HTMLElement {
  const out = h('div', {});
  const pick = (input: HTMLInputElement): void => void (async () => {
    const files = [...(input.files ?? [])].filter((f) => languageOf(f.name) && f.size <= 1_000_000 && !/(^|\/)(node_modules|\.git)\//.test(f.webkitRelativePath));
    if (!files.length) { out.replaceChildren(h('p', { class: 'help' }, 'No .sol or .algo.ts files there.')); return; }
    if (files.length > 400) { out.replaceChildren(h('p', { class: 'err' }, 'More than 400 contract files: choose a smaller folder.')); return; }
    const texts = new Map<string, string>();
    for (const f of files) texts.set(f.webkitRelativePath || f.name, await f.text());
    const entries = [...texts].map(([path, text]) => ({ path, contracts: contractsIn(text, languageOf(path)!) })).filter((e) => e.contracts.length);
    if (!entries.length) { out.replaceChildren(h('p', { class: 'help' }, 'None of those files declares a contract.')); return; }
    out.replaceChildren(h('div', { class: 'list' }, ...entries.map((e) => h('button', { class: 'item', type: 'button', onclick: () => {
      try { take(gather(e.path, (p) => texts.get(p) ?? null), e.path.split('/').slice(1).join('/') || e.path, null); }
      catch (err) { log('error', `Import: ${message(err)}${input.webkitdirectory ? '' : '. A contract that imports other files needs its folder: choose the folder instead.'}`); }
    } }, h('span', { class: 'name' }, e.contracts.join(', ')), h('span', { class: 'meta mono' }, e.path)))));
  })();
  const folder = h('input', { type: 'file', webkitdirectory: true, multiple: true }) as HTMLInputElement;
  const some = h('input', { type: 'file', multiple: true, accept: '.sol,.ts' }) as HTMLInputElement;
  folder.addEventListener('change', () => pick(folder));
  some.addEventListener('change', () => pick(some));
  return h('div', { class: 'group' }, h('h3', {}, 'From this computer'),
    h('p', { class: 'help', style: 'margin-bottom:8px' }, 'Choose a folder to bring a contract with the files it imports, or single files. They are read in this page and go no further than the companion on this machine.'),
    h('div', { class: 'field' }, h('label', {}, 'A folder'), folder),
    h('div', { class: 'field' }, h('label', {}, 'Files'), some), out);
}

export function openImport(): void {
  const libs = h('div', {}, h('p', { class: 'help' }, 'Asking the companion for its libraries…'));
  openDialog('Import a contract', h('div', { class: 'dlg-body' },
    h('p', { class: 'note' }, 'A Solidity (.sol) or Algorand TypeScript (.algo.ts) contract, with every file it imports by a relative path. It opens in the editor as a copy, in the mode its language calls for.'),
    libs, localGroup()), true);
  void listLibraries().then((r) => {
    libs.replaceChildren(...(r.libraries.length ? r.libraries.map(libraryGroup)
      : [h('div', { class: 'group' }, h('h3', {}, 'Libraries'), h('p', { class: 'help' }, 'The companion offers none. Name folders of contracts in libraries.json, or start it with --library Name=folder.'))]));
  }, (e) => { libs.replaceChildren(h('div', { class: 'group' }, h('h3', {}, 'Libraries'), h('p', { class: 'help' }, message(e)))); });
}
