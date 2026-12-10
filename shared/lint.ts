// Warnings about a logic signature's source that a compiler will not give: it compiles, and it
// hands over more than its author meant. Text checks only; they miss what is written unusually.

export type Lint = { message: string };

/** What a logic signature source fails to check. */
export function lintLsig(source: string, revertStrings: 'default' | 'strip' = 'default'): Lint[] {
  const code = source.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  if (!/\bis\s+LogicSig\b/.test(code)) return [];
  const out: Lint[] = [];
  const pays = /typeEnum\(\)\s*==\s*1\b/.test(code);
  const moves = /typeEnum\(\)\s*==\s*4\b/.test(code);
  const typed = /typeEnum\(\)/.test(code);
  const rekey = /\brekeyTo\(\)|txnRekeyTo\(/.test(code);
  const close = /\bcloseRemainderTo\(\)|txnCloseRemainderTo\(/.test(code);
  const assetClose = /\bassetCloseTo\(\)|txnAssetCloseTo\(/.test(code);
  if (!typed) out.push({ message: 'It does not check the transaction type, so it approves every type: payments, asset transfers, key registrations and application calls alike.' });
  if (!rekey) out.push({ message: 'It does not check rekeyTo. Any transaction it approves can rekey the account, which hands it to another key for good.' });
  if ((pays || !typed) && !close) out.push({ message: 'It approves payments and does not check closeRemainderTo. A payment can close the account and send its whole balance anywhere.' });
  if ((moves || !typed) && !assetClose) out.push({ message: 'It approves asset transfers and does not check assetCloseTo. A transfer can send the whole holding anywhere.' });
  if (!/\bfee\(\)|txnFee\(/.test(code)) out.push({ message: 'It does not cap the fee. The account pays the fee, so a transaction it approves can spend the balance on fees.' });
  if (revertStrings !== 'strip' && /\brequire\s*\([^;]*,\s*"/.test(code)) out.push({ message: 'require(condition, "message") does not compile in a logic signature: a program that only approves cannot log. Drop the message, or set revert strings to strip.' });
  if (/\bassert\s*\(/.test(code)) out.push({ message: 'assert does not compile in a logic signature. Write it as require(condition).' });
  return out;
}
