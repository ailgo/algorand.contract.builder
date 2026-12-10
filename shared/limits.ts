// The numbers the AVM holds a program to, and the minimum balances an account must keep for what it owns.

export const PAGE = 2048;
/** Approval and clear program together: the first page plus seven extra. */
export const APP_LIMIT = 16384;
export const MAX_EXTRA_PAGES = 7;
export const LSIG_LIMIT = 16000;
/** A group carries this many bytes of logic signature per transaction before the fee rises. */
export const LSIG_FREE_BYTES = 1000;
export const MIN_FEE = 1000;
export const MAX_LOG_BYTES = 1024;
export const APP_CALL_BUDGET = 700;

/** Extra pages a create must ask for so both programs fit. */
export const extraPagesFor = (approvalSize: number, clearSize: number): number =>
  Math.max(0, Math.ceil((approvalSize + clearSize) / PAGE) - 1);

// microAlgos
export const MBR_ACCOUNT = 100_000;
export const MBR_APP_PAGE = 100_000;
export const MBR_STATE_UINT = 28_500;
export const MBR_STATE_BYTES = 50_000;
export const MBR_ASSET = 100_000;
export const MBR_BOX_FLAT = 2_500;
export const MBR_BOX_BYTE = 400;

/** What creating the application adds to the creator's minimum balance. */
export function creatorMbr(extraPages: number, globalInts: number, globalBytes: number): number {
  return MBR_APP_PAGE * (1 + extraPages) + MBR_STATE_UINT * globalInts + MBR_STATE_BYTES * globalBytes;
}
/** What an account that opts in adds to its own minimum balance. */
export function optInMbr(localInts: number, localBytes: number): number {
  return MBR_ACCOUNT + MBR_STATE_UINT * localInts + MBR_STATE_BYTES * localBytes;
}
/** One box: its name and its contents are both charged. */
export const boxMbr = (nameBytes: number, valueBytes: number): number => MBR_BOX_FLAT + MBR_BOX_BYTE * (nameBytes + valueBytes);

/** puya-sol keeps storage in boxes named by 32 bytes, each a page of up to 64 words. */
export const SOL_BOX_NAME = 32;
export const SOL_BOX_PAGE_WORDS = 64;
/** A first guess at what a puya-sol application's account needs: its own minimum plus `pages` full storage pages. */
export function solAppFunding(pages: number): number {
  return MBR_ACCOUNT + pages * boxMbr(SOL_BOX_NAME, SOL_BOX_PAGE_WORDS * 32);
}

export const algos = (micro: number | bigint): string => {
  const n = BigInt(micro);
  const frac = (n % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return `${n / 1_000_000n}${frac ? '.' + frac : ''}`;
};
/** "1.5" → 1500000n. Throws on anything that is not a non-negative amount with at most six decimals. */
export function microAlgos(text: string): bigint {
  const m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(text.trim());
  if (!m) throw new Error('an amount in Algos, with at most six decimals');
  return BigInt(m[1]) * 1_000_000n + BigInt((m[2] ?? '').padEnd(6, '0'));
}
