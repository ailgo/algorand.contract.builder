// The code pane: CodeMirror 6, with Solidity on the C-like stream parser and TypeScript for the native mode.
import { EditorView, basicSetup } from 'codemirror';
import { Compartment, EditorState } from '@codemirror/state';
import { StreamLanguage, HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { undo as cmUndo, undoDepth } from '@codemirror/commands';
import { clike } from '@codemirror/legacy-modes/mode/clike';
import { typescript as tsMode } from '@codemirror/legacy-modes/mode/javascript';
import { tags as t } from '@lezer/highlight';

const words = (s: string): Record<string, true> => Object.fromEntries(s.split(' ').map((w) => [w, true]));
const solidity = StreamLanguage.define(clike({
  name: 'solidity',
  keywords: words('pragma solidity import from as is contract interface library abstract function modifier event error struct enum constructor fallback receive using for if else while do break continue return returns try catch revert require assert emit new delete public private internal external pure view payable virtual override immutable constant indexed anonymous memory storage calldata transient unchecked assembly mapping type this super'),
  types: words('address bool string bytes byte uint int uint8 uint16 uint24 uint32 uint40 uint48 uint56 uint64 uint72 uint80 uint88 uint96 uint104 uint112 uint120 uint128 uint136 uint144 uint152 uint160 uint168 uint176 uint184 uint192 uint200 uint208 uint216 uint224 uint232 uint240 uint248 uint256 int8 int16 int32 int64 int128 int256 bytes1 bytes2 bytes4 bytes8 bytes16 bytes20 bytes32'),
  blockKeywords: words('contract interface library function modifier constructor if else while do for try catch unchecked assembly struct enum'),
  atoms: words('true false wei gwei ether seconds minutes hours days weeks'),
  builtin: words('msg block tx abi keccak256 sha256 ecrecover addmod mulmod selfdestruct gasleft blockhash LogicSig logicsig Asset Txn Group Global Account Crypto Bits Scratch ARC4'),
}));
const typescript = StreamLanguage.define(tsMode);
export type Language = 'solidity' | 'typescript' | 'none';
const languages = { solidity: [solidity], typescript: [typescript], none: [] };

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', backgroundColor: 'transparent', color: '#e6edf3' },
  '.cm-scroller': { fontFamily: "'Fira Code', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", lineHeight: '1.55' },
  '.cm-content': { caretColor: '#56CCF2' },
  '.cm-gutters': { backgroundColor: 'transparent', color: 'rgba(255,255,255,.32)', border: 'none' },
  '.cm-activeLine': { backgroundColor: 'rgba(47,128,237,.08)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: '#56CCF2' },
  '&.cm-focused': { outline: 'none' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'rgba(47,128,237,.35)' },
  '.cm-cursor': { borderLeftColor: '#56CCF2' },
}, { dark: true });

const colors = HighlightStyle.define([
  { tag: t.keyword, color: '#56CCF2' },
  { tag: [t.typeName, t.standard(t.variableName)], color: '#7ee0c0' },
  { tag: [t.string, t.special(t.string)], color: '#f2c97d' },
  { tag: [t.number, t.atom, t.bool], color: '#c9a0ff' },
  { tag: [t.comment, t.meta], color: 'rgba(255,255,255,.42)', fontStyle: 'italic' },
  { tag: [t.definition(t.variableName), t.function(t.variableName)], color: '#9ecbff' },
  { tag: t.operator, color: 'rgba(255,255,255,.72)' },
]);

export type Editor = {
  get: () => string;
  set: (text: string) => void;
  setEditable: (on: boolean) => void;
  setLanguage: (l: Language) => void;
  /** Selects a line, counted from 1, and brings it into view. */
  goto: (line: number) => void;
  undo: () => boolean;
  canUndo: () => boolean;
};

export function createEditor(parent: HTMLElement, onEdit: (text: string) => void): Editor {
  const editable = new Compartment();
  const language = new Compartment();
  let lang: Language = 'solidity';
  let silent = false;
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: '',
      extensions: [
        basicSetup, language.of(languages.solidity), theme, syntaxHighlighting(colors),
        editable.of([EditorState.readOnly.of(true), EditorView.editable.of(false)]),
        EditorView.updateListener.of((u) => { if (u.docChanged && !silent) onEdit(u.state.doc.toString()); }),
      ],
    }),
  });
  return {
    get: () => view.state.doc.toString(),
    set(text) {
      if (text === view.state.doc.toString()) return;
      silent = true;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
      silent = false;
    },
    setEditable(on) {
      view.dispatch({ effects: editable.reconfigure([EditorState.readOnly.of(!on), EditorView.editable.of(on)]) });
    },
    setLanguage(l) { if (l !== lang) { lang = l; view.dispatch({ effects: language.reconfigure(languages[l]) }); } },
    goto(line) {
      const n = Math.min(Math.max(1, line), view.state.doc.lines);
      const at = view.state.doc.line(n);
      view.dispatch({ selection: { anchor: at.from, head: at.to }, scrollIntoView: true });
      view.focus();
    },
    undo: () => cmUndo(view),
    canUndo: () => undoDepth(view.state) > 0,
  };
}
