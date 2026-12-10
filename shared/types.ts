// The types the page, the companion and the command line all speak. No DOM and no node:* here.

export type ModeId = 'application' | 'logicsig-account' | 'logicsig-delegated' | 'asa' | 'native-app';
export type Compiler = 'puya-sol' | 'puya-ts';

/** One compiled program: its bytes, their length, and the SHA-256 that identifies them. */
export type Program = { b64: string; size: number; sha256: string };

export type Schema = { globalInts: number; globalBytes: number; localInts: number; localBytes: number };

export type Arc56Method = {
  name: string; desc?: string; readonly?: boolean;
  args: { name?: string; type: string; struct?: string; desc?: string }[];
  returns: { type: string; struct?: string; desc?: string };
  actions?: { create: string[]; call: string[] };
  events?: { name: string; args: { name?: string; type: string }[] }[];
};
export type Arc56 = {
  name: string; desc?: string;
  methods: Arc56Method[];
  structs?: Record<string, { name: string; type: unknown }[]>;
  state?: { schema?: { global?: { ints: number; bytes: number }; local?: { ints: number; bytes: number } } };
  bareActions?: { create: string[]; call: string[] };
  events?: { name: string; args: { name?: string; type: string }[] }[];
  sourceInfo?: { approval?: { sourceInfo?: { pc: number[]; errorMessage?: string }[] } };
  [k: string]: unknown;
};

export type AppArtifact = {
  kind: 'app'; name: string; compiler: Compiler;
  approval: Program; clear: Program; arc56: Arc56 | null;
  schema: Schema;
  /** Extra 2 KiB program pages the create transaction must ask for. */
  extraPages: number;
  totalSize: number;
  /** Over 16 KiB: it compiled, and no network will accept it. */
  overLimit: boolean;
  teal: { approval: string; clear: string };
  /** Present when the contract was built as two programs (--creation-runtime-separation). */
  runtime?: { approval: Program; clear: Program };
};
export type LsigArtifact = {
  kind: 'lsig'; name: string; compiler: Compiler;
  program: Program; teal: string;
  overLimit: boolean;
  /** The entry function's parameters: the transaction's arguments, in order, as ARC-4 types. */
  entryArgs: { name: string; type: string }[];
};
export type Artifact = AppArtifact | LsigArtifact;

export type Diagnostic = { severity: 'error' | 'warning' | 'info'; message: string };

/** What compiled it. Two compiles are comparable only when this is the same. */
export type ToolchainId = {
  compiler: Compiler;
  /** puya-sol: the commit of the puya-sol checkout. puya-ts: its npm version. */
  version: string;
  solc?: string;
  puya?: string;
  binarySha256?: string;
};

export type CompileResult = {
  ok: boolean; exit: number; ms: number;
  diagnostics: Diagnostic[]; artifacts: Artifact[];
  toolchain: ToolchainId | null;
  /** The compiler options as sent, without paths. */
  argv: string[];
};

export type CompileRequest = { sources: Record<string, string>; entry: string; flags: Record<string, unknown> };

export type Health = {
  ok: boolean;
  puyaSol: (ToolchainId & { pinned: boolean }) | null;
  puyaTs: { version: string } | null;
  problems: string[];
};
