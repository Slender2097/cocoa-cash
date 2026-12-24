// src/lib/cashu/journal.ts
// Write-ahead journal for every wallet operation that talks to a mint.
//
//   mint    NUT-04 bolt11: quote -> (paid) -> outputs persisted -> mint -> proofs
//   melt    NUT-05 bolt11 (+ NUT-08 change): inputs + change outputs persisted -> melt
//   send    NUT-03 swap: inputs + outputs persisted -> swap -> token kept in history
//   receive NUT-03 swap: token inputs + outputs persisted -> swap -> proofs
//
// Rules (Hold BTC Cashu custody/recovery discipline):
//   * A record (with its blinding data) is written BEFORE the request that
//     makes the mint sign anything.
//   * Inputs being spent are moved out of the spendable balance into the
//     record first, and only returned if the mint confirms (NUT-07) they are
//     still UNSPENT. A swap or melt spends all of its inputs or none, so when
//     some inputs are SPENT and the rest UNSPENT, this op never ran: the
//     UNSPENT ones go back and the SPENT ones (spent elsewhere) are dropped.
//   * A lost reply is resolved with NUT-09 restore of the persisted outputs.
//     NUT-07 is only used to decide what to do next. It never counts as
//     a payment.
//   * A mint op counts NUT-09 as its issuance only when the quote is ISSUED.
//     NUT error 10002 (outputs already signed) means another browser with the
//     same phrase used these counters: the counter is synced and the outputs
//     are never restored (see "Counter collisions" below).
//   * Every advance* function is idempotent: safe to call again after a crash,
//     reload or network error.
//   * Every exported operation runs under the cross-tab wallet lock
//     (./lock.ts), so two tabs never interleave their read-modify-writes.
//     Inside the lock, operations call the *Unlocked bodies directly.
// MIT License

import { Amount, MintQuoteState, MeltQuoteState, CheckStateEnum, getEncodedToken, getTokenMetadata, isMintOperationError } from "@cashu/cashu-ts";
import type { MintPreview, MeltPreview, SwapPreview, Proof, Wallet, P2PKOptions, ProofLike, MeltQuoteBolt11Response, MintQuoteBolt11Response, SerializedBlindedSignature } from "@cashu/cashu-ts";
import { addProofs, removeProofs, normalizeMint, readJSON, writeJSON, sumProofs, toStoredProof, readProofs, walletMintKey } from "./storage";
import type { StoredProof } from "./storage";
import { getWallet, serializeOutputs, deserializeOutputs, restoreOutputs, errText, patchedMintRequest } from "./outputs";
import type { SerializedOutput } from "./outputs";
import { withWalletLock, ifWalletLockFree } from "./lock";
import { counterSource, currentSeed, rememberUsedMint } from "./seed";

// ---------------------------------------------------------------------------
// Record store
// ---------------------------------------------------------------------------

type Base = { id: string; mint: string; createdAt: number; updatedAt?: number; error?: string | null };

export type MintOp = Base & {
  kind: "mint";
  amount: number;
  invoice: string;
  expiry: number | null;
  state: "UNPAID" | "ISSUING" | "DONE" | "EXPIRED" | "FAILED";
  outputs?: SerializedOutput[];
  keysetId?: string;
};
export type MeltOp = Base & {
  kind: "melt";
  amount: number;
  feeReserve: number;
  invoice: string;
  inputs: StoredProof[];
  outputs: SerializedOutput[];
  keysetId: string;
  state: "PREPARED" | "PENDING" | "DONE" | "FAILED";
  change?: number;
  preimage?: string | null;
  spentSat?: number; // FAILED because this many sat of the inputs were already spent elsewhere
  changeTries?: number; // paid, but the change could not be fetched yet (see finishPaid)
  changeLost?: boolean; // paid; the mint cannot return the change, so it was given up (change 0)
};
export type SendOp = Base & {
  kind: "send";
  amount: number;
  inputs: StoredProof[];
  keepOutputs: SerializedOutput[];
  sendOutputs: SerializedOutput[];
  keysetId: string;
  fees: number;
  state: "PREPARED" | "DONE" | "FAILED";
  token?: string;
  claimed?: boolean; // NUT-07 said every proof of the token is SPENT: hidden from History
  spentSat?: number; // FAILED because this many sat of the inputs were already spent elsewhere
  collided?: boolean; // the mint said 10002: its outputs are another browser's, never restore them
};
export type ReceiveOp = Base & {
  kind: "receive";
  inputs: StoredProof[];
  outputs: SerializedOutput[];
  keysetId: string;
  amount: number; // after fees
  fees: number;
  needsKey?: boolean; // P2PK inputs: only the tip board (which holds the key) can advance it
  state: "PREPARED" | "DONE" | "FAILED";
  spentSat?: number; // FAILED because this many sat of the token were already spent
  collided?: boolean; // the mint said 10002: its outputs are another browser's, never restore them
};
export type Op = MintOp | MeltOp | SendOp | ReceiveOp;
/** What startSend / startMelt return: the record, plus (not stored) the sat the pre-send check dropped as SPENT. */
export type Started<T extends Op> = T & { prunedSat: number };

const JOURNAL = "cocoa.journal";
// Fields that may be set once and never replaced (blinding data, inputs...).
const ONCE = ["inputs", "outputs", "keepOutputs", "sendOutputs", "invoice", "createdAt", "token", "kind", "mint"];
export const JOURNAL_EVENT = "cocoa:journal";

export function listOps(): Op[] {
  return Object.values(readJSON<Record<string, Op>>(JOURNAL, {})).sort((a, b) => b.createdAt - a.createdAt);
}
export const getOp = (id: string): Op | null => readJSON<Record<string, Op>>(JOURNAL, {})[id] || null;

/**
 * Write-once-aware upsert. Re-reads storage first so tabs don't clobber each other.
 * `opts.replace` lifts ONCE for the named fields. Its only caller is the
 * counter-collision rebuild of a mint quote's outputs, after the mint said
 * the quote is still PAID (advanceMintUnlocked).
 */
export function putOp<T extends Op>(id: string, patch: Partial<T>, opts: { replace?: Array<"outputs"> } = {}): T {
  const all = readJSON<Record<string, Op>>(JOURNAL, {});
  const prev = (all[id] || {}) as Record<string, unknown>;
  const next: Record<string, unknown> = { ...prev, ...patch, id, updatedAt: Date.now() };
  for (const f of ONCE) {
    if ((opts.replace as string[] | undefined)?.includes(f)) continue;
    if (prev[f] !== undefined && prev[f] !== null) next[f] = prev[f];
  }
  all[id] = next as Op;
  writeJSON(JOURNAL, all);
  if (typeof window !== "undefined") window.dispatchEvent(new Event(JOURNAL_EVENT));
  return next as T;
}

const isOpen = (op: Op) => !["DONE", "FAILED", "EXPIRED"].includes(op.state);
export const openOps = (mint?: string) =>
  listOps().filter((o) => isOpen(o) && (!mint || normalizeMint(o.mint) === normalizeMint(mint)));

// ---------------------------------------------------------------------------
// Pruning (M5). The journal is one localStorage key that every putOp rewrites,
// so finished operations are dropped after a while. Runs under the lock.
// ---------------------------------------------------------------------------

const PRUNE_AFTER_MS = 30 * 24 * 60 * 60_000;

/**
 * Delete DONE, FAILED and EXPIRED operations older than 30 days. Two kinds are
 * kept, with their blinding data and inputs dropped:
 *   * a send whose token was not seen claimed: the token is the user's money,
 *     and journalSecrets (restore.ts) reads its secrets from the token;
 *   * a receive the user stopped: its inputs are the token handed back.
 * Open operations are never touched. Returns how many records changed.
 */
function pruneJournalUnlocked(now = Date.now()): number {
  const all = readJSON<Record<string, Op>>(JOURNAL, {});
  let changed = 0;
  for (const [id, op] of Object.entries(all)) {
    if (isOpen(op) || now - (op.updatedAt ?? op.createdAt) < PRUNE_AFTER_MS) continue;
    if (op.kind === "send" && op.token && !op.claimed) {
      if (!op.inputs.length && !op.keepOutputs.length && !op.sendOutputs.length) continue; // already slim
      all[id] = { ...op, inputs: [], keepOutputs: [], sendOutputs: [] };
    } else if (op.kind === "receive" && op.error === STOPPED) {
      if (!op.outputs.length) continue;
      all[id] = { ...op, outputs: [] };
    } else {
      delete all[id];
    }
    changed++;
  }
  if (changed) writeJSON(JOURNAL, all);
  return changed;
}

// cashu-ts wants Amount objects; we store numbers.
export const toProofLike = (p: StoredProof): ProofLike => ({ ...p, amount: p.amount });
const toProof = (p: StoredProof): Proof => ({ ...p, amount: Amount.from(p.amount) }) as Proof;
const stored = (ps: Array<Proof | ProofLike>) => ps.map(toStoredProof).filter((p): p is StoredProof => !!p);
const newId = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

type InputStates = { unspent: StoredProof[]; spent: StoredProof[]; pending: StoredProof[] };

/**
 * NUT-07 state of each input, as a filter only. Returns null when the mint
 * cannot answer or the reply does not cover every input: decide later.
 */
async function classifyInputs(wallet: Wallet, inputs: StoredProof[]): Promise<InputStates | null> {
  let states;
  try {
    states = await wallet.checkProofsStates(inputs); // cashu-ts returns them in input order (matched by Y)
  } catch {
    return null; // mint unreachable: decide later
  }
  if (states.length !== inputs.length) return null;
  const pick = (s: CheckStateEnum) => inputs.filter((_, i) => states[i]?.state === s);
  const c = { unspent: pick(CheckStateEnum.UNSPENT), spent: pick(CheckStateEnum.SPENT), pending: pick(CheckStateEnum.PENDING) };
  if (c.unspent.length + c.spent.length + c.pending.length !== inputs.length) return null; // unknown state
  return c;
}

/** Some inputs SPENT, the rest UNSPENT, none PENDING: this swap or melt never ran at the mint. */
const isMixed = (c: InputStates | null): c is InputStates => !!c && !c.pending.length && c.spent.length > 0 && c.unspent.length > 0;

const partlySpentText = (c: InputStates) =>
  c.unspent.length
    ? `${sumProofs(c.spent).toLocaleString("en-US")} sat were already spent elsewhere. ${sumProofs(c.unspent).toLocaleString("en-US")} sat are back in your balance.`
    : `${sumProofs(c.spent).toLocaleString("en-US")} sat were already spent elsewhere, so there is nothing to return.`;

// ---------------------------------------------------------------------------
// Pre-send NUT-07 check
//
// A send or melt first checks the proofs it is about to use. SPENT ones
// (spent elsewhere, for example from a balance backup opened in another
// wallet) are dropped from the balance at once, and the selection is made
// again from what is left. PENDING ones are left in the balance but skipped
// for this operation. Without this, the mint rejects the whole swap and the
// recovery above returns the rest, one failed try per stale selection.
// NUT-07 is still only a filter: the swap or melt decides, and the recovery
// above stays the safety net if a proof changes state after this check.
// ---------------------------------------------------------------------------

/** A send or melt that cannot go ahead with the proofs the mint says are still spendable. */
export class NotEnoughUnspentError extends Error {
  constructor(message: string, readonly spentSat: number, readonly pendingSat: number) {
    super(message);
    this.name = "NotEnoughUnspentError";
  }
}

// Each round re-selects after dropping what the mint reported. Past this many
// rounds the last selection goes ahead unchecked (the recovery handles it).
const PRESEND_ROUNDS = 5;

/**
 * Select proofs worth `target` (fees included) at `mint`, check them with
 * NUT-07 and drop the SPENT ones from the balance before anything is built.
 * Call under the wallet lock. If the mint cannot answer, the selection goes
 * ahead unchecked, as before. Throws NotEnoughUnspentError when the spendable
 * proofs left are not enough, or the plain `short` message when nothing was
 * dropped or skipped.
 */
async function selectUnspent(
  wallet: Wallet,
  mint: string,
  target: number,
  short: (have: number) => string
): Promise<{ send: ProofLike[]; spentSat: number }> {
  const skip = new Set<string>(); // PENDING at the mint: not usable for this op
  let spentSat = 0;
  let pendingSat = 0;
  for (let round = 0; ; round++) {
    const spendable = (readProofs()[walletMintKey(mint)] || []).filter((p) => !skip.has(p.secret));
    const { send } = wallet.selectProofsToSend(spendable.map(toProofLike), target, true);
    if (sumProofs(send) < target) {
      if (!spentSat && !pendingSat) throw new Error(short(sumProofs(spendable)));
      const parts = [
        spentSat ? `${spentSat.toLocaleString("en-US")} sat were already spent elsewhere and are now removed from your balance` : "",
        pendingSat ? `${pendingSat.toLocaleString("en-US")} sat are still pending at the mint` : "",
      ].filter(Boolean);
      throw new NotEnoughUnspentError(
        `Not enough unspent sats: ${parts.join(", and ")}. You can spend ${sumProofs(spendable).toLocaleString("en-US")} sat right now.`,
        spentSat,
        pendingSat
      );
    }
    if (round >= PRESEND_ROUNDS) return { send, spentSat };
    const c = await classifyInputs(wallet, stored(send));
    if (!c) return { send, spentSat }; // mint did not answer: go ahead, the recovery is the safety net
    if (!c.spent.length && !c.pending.length) return { send, spentSat };
    if (c.spent.length) {
      removeProofs(mint, c.spent); // the mint will never accept these again
      spentSat += sumProofs(c.spent);
    }
    for (const p of c.pending) skip.add(p.secret);
    pendingSat += sumProofs(c.pending);
  }
}

// ---------------------------------------------------------------------------
// Counter collisions (NUT-13)
//
// Counters live in this browser. The same phrase in a second browser, or a
// mint left off the restore list, starts a keyset at counter 0 again, so its
// outputs are byte-identical to outputs the mint already signed for the other
// browser. The mint refuses them with NUT error 10002. Restoring those outputs
// (NUT-09) would return the other browser's proofs, so they are never
// restored. Instead the counter is synced: NUT-09 from the stored counter
// only to find the last signed counter, then the counter is raised past it.
// The proofs that probe returns are discarded, never added to the balance.
// ---------------------------------------------------------------------------

const OUTPUTS_ALREADY_SIGNED = 10002;
const isCounterCollision = (e: unknown) => isMintOperationError(e) && e.code === OUTPUTS_ALREADY_SIGNED;
const SYNC_GAP_LIMIT = 300; // same gap limit as restore.ts
// New outputs start this far past the last signature: counters the other
// browser reserved after it (unused change blanks) are invisible to NUT-09.
const SYNC_MARGIN = 100;

/**
 * Raise this phrase's counter for `keysetId` at `mint` past every counter the
 * mint has signed. Adds no proofs. `collided`: the mint already refused our
 * outputs, so move up by at least the margin even if NUT-09 finds nothing.
 */
async function syncCounter(wallet: Wallet, mint: string, keysetId: string, collided: boolean): Promise<void> {
  const counters = counterSource(mint, currentSeed().fp);
  const { start } = await counters.reserve(keysetId, 0); // a peek, changes nothing
  let last: number | undefined;
  try {
    last = (await wallet.batchRestore(SYNC_GAP_LIMIT, undefined, start, keysetId)).lastCounterWithSignature; // NUT-09, proofs discarded
  } catch (e) {
    if (!collided) throw e;
    last = undefined; // no NUT-09 answer: still move past the refused counters, so a retry can get further
  }
  if (last === undefined && !collided) return;
  await counters.advanceToAtLeast(keysetId, (last === undefined ? start : last + 1) + SYNC_MARGIN);
  rememberUsedMint(mint);
}

/**
 * Before the first outputs this phrase builds for the wallet's keyset at a
 * mint (no stored counter yet), probe for counters another browser already
 * used. Best effort: a mint without NUT-09, or one that does not answer, is
 * left to the 10002 handling.
 */
async function syncCounterOnFirstUse(wallet: Wallet, mint: string): Promise<void> {
  try {
    const keysetId = wallet.keysetId;
    const known = await counterSource(mint, currentSeed().fp).snapshot?.();
    if (!known || known[keysetId] !== undefined) return;
    await syncCounter(wallet, mint, keysetId, false);
  } catch {
    // carry on as before
  }
}

// ---------------------------------------------------------------------------
// Shared building blocks (also used by the tip embed)
// ---------------------------------------------------------------------------

/**
 * NUT-04 quote state. The reply is read leniently: cashu-ts 4 throws on a
 * reply without `amount` (older mints leave it out of GET /v1/mint/quote), and
 * very old mints send `paid` instead of `state`. Such a throw used to be
 * swallowed by the recovery loop, so a paid invoice stayed UNPAID forever.
 * `amount` is the amount this wallet asked the quote for.
 */
export async function checkMintQuoteState(wallet: Wallet, mintUrl: string, quoteId: string, amount: number): Promise<MintQuoteState> {
  const lenient = patchedMintRequest(mintUrl, (res) => ({
    ...res,
    amount: res.amount ?? amount,
    unit: res.unit ?? "sat",
    state: typeof res.state === "string" ? res.state : res.issued ? MintQuoteState.ISSUED : res.paid ? MintQuoteState.PAID : MintQuoteState.UNPAID,
  }));
  const q = await wallet.mint.checkMintQuoteBolt11(quoteId, lenient);
  return q.state;
}

/** Build outputs for a paid NUT-04 quote. Optional NUT-11 P2PK lock. */
export async function prepareMintOutputs(wallet: Wallet, amount: number, quoteId: string, p2pk?: P2PKOptions) {
  // Only the quote id is needed. A bare string would make cashu-ts fetch and
  // strictly re-validate the quote, which fails on the same older mints.
  let builder = wallet.ops.mintBolt11(amount, { quote: quoteId } as MintQuoteBolt11Response);
  if (p2pk) builder = builder.asP2PK(p2pk);
  const preview = await builder.prepare();
  return { outputs: serializeOutputs(preview.outputData), keysetId: preview.keysetId };
}

/**
 * NUT-04 mint with the persisted outputs. A lost reply is recovered by the
 * caller, with NUT-09, only once the quote is ISSUED (advanceMintUnlocked).
 */
export async function issueMint(wallet: Wallet, quoteId: string, outputs: SerializedOutput[], keysetId: string): Promise<Proof[]> {
  const outputData = deserializeOutputs(outputs);
  const preview = {
    method: "bolt11",
    payload: { quote: quoteId, outputs: outputData.map((o) => o.blindedMessage) },
    outputData,
    keysetId,
    quote: { quote: quoteId },
  } as unknown as MintPreview; // rebuilt from the persisted record; completeMint only reads these fields
  return wallet.completeMint(preview);
}

/**
 * NUT-03 swap of `inputs` into the persisted outputs. On failure, NUT-07
 * decides: all inputs SPENT -> NUT-09 restore (our swap went through, or
 * someone else spent them first if restore finds nothing). Some SPENT and the
 * rest UNSPENT (none PENDING) -> this swap never ran: `partlySpent` carries
 * the split, and the caller decides what to do with the UNSPENT ones.
 * Otherwise retry later.
 * Returns { keep, send } proofs, or { spentElsewhere: true, partlySpent? }.
 */
export async function swapWithRecovery(
  wallet: Wallet,
  args: { inputs: StoredProof[]; keepOutputs: SerializedOutput[]; sendOutputs?: SerializedOutput[]; keysetId: string; amount: number; fees: number; privkey?: string }
): Promise<{ keep: Proof[]; send: Proof[] } | { spentElsewhere: true; partlySpent?: InputStates }> {
  const keepData = deserializeOutputs(args.keepOutputs);
  const sendData = deserializeOutputs(args.sendOutputs || []);
  const preview: SwapPreview = {
    amount: Amount.from(args.amount),
    fees: Amount.from(args.fees),
    keysetId: args.keysetId,
    inputs: args.inputs.map(toProof),
    keepOutputs: keepData,
    sendOutputs: sendData,
  };
  try {
    const res = await wallet.completeSwap(preview, args.privkey);
    return { keep: res.keep || [], send: res.send || [] };
  } catch (e) {
    if (isCounterCollision(e)) throw e; // another browser's outputs: never restore them
    const c = await classifyInputs(wallet, args.inputs);
    if (!c || c.pending.length || !c.spent.length) throw e; // all unspent, pending or unknown: retry later
    if (c.unspent.length) return { spentElsewhere: true, partlySpent: c }; // a swap is atomic: ours never ran
    const keep = await restoreOutputs(wallet, keepData);
    const send = await restoreOutputs(wallet, sendData);
    if (!keep.length && !send.length) return { spentElsewhere: true };
    return { keep, send };
  }
}

// ---------------------------------------------------------------------------
// Mint (NUT-04)
// ---------------------------------------------------------------------------

async function startMintUnlocked(mint: string, amount: number): Promise<MintOp> {
  const wallet = await getWallet(mint);
  const q = await wallet.createMintQuoteBolt11(amount);
  return putOp<MintOp>(q.quote, {
    kind: "mint",
    mint: normalizeMint(mint),
    amount,
    invoice: q.request,
    expiry: q.expiry ? q.expiry * 1000 : null,
    state: "UNPAID",
    createdAt: Date.now(),
  });
}

// An unpaid quote is given up only this long after its expiry (the phone's
// clock may run ahead of the mint's), or a day after creation if the mint set
// no expiry (and for quotes imported from the old pendingMints list).
const EXPIRY_GRACE_MS = 10 * 60_000;
const NO_EXPIRY_MS = 24 * 60 * 60_000;

async function advanceMintUnlocked(id: string): Promise<MintOp> {
  let op = getOp(id) as MintOp;
  const wallet = await getWallet(op.mint);
  if (op.state === "UNPAID") {
    const state = await checkMintQuoteState(wallet, op.mint, op.id, op.amount);
    if (state === MintQuoteState.UNPAID) {
      const giveUpAt = op.expiry ? op.expiry + EXPIRY_GRACE_MS : op.createdAt + NO_EXPIRY_MS;
      if (Date.now() > giveUpAt) op = putOp<MintOp>(id, { state: "EXPIRED" });
      return op;
    }
    if (!op.outputs && state === MintQuoteState.ISSUED) {
      // Issued to outputs we never recorded (e.g. another device): nothing to recover here.
      return putOp<MintOp>(id, { state: "FAILED", error: "Quote was already issued" });
    }
    if (!op.outputs) {
      await syncCounterOnFirstUse(wallet, op.mint);
      const { outputs, keysetId } = await prepareMintOutputs(wallet, op.amount, op.id);
      op = putOp<MintOp>(id, { outputs, keysetId, state: "ISSUING" });
    } else {
      op = putOp<MintOp>(id, { state: "ISSUING" });
    }
  }
  if (op.state === "ISSUING" && op.outputs && op.keysetId) {
    const keysetId = op.keysetId;
    try {
      const proofs = await issueMint(wallet, op.id, op.outputs, op.keysetId);
      addProofs(op.mint, proofs);
      op = putOp<MintOp>(id, { state: "DONE", error: null });
    } catch (e) {
      op = putOp<MintOp>(id, { error: errText(e) }); // stays ISSUING; retried later
      try {
        const state = await checkMintQuoteState(wallet, op.mint, op.id, op.amount);
        if (state === MintQuoteState.PAID && isCounterCollision(e)) {
          // Not issued, and the mint already signed these outputs for someone
          // else (same phrase in another browser). Sync the counter, then, only
          // if a fresh check still says PAID, replace the outputs with fresh ones.
          await syncCounter(wallet, op.mint, keysetId, true);
          if ((await checkMintQuoteState(wallet, op.mint, op.id, op.amount)) === MintQuoteState.PAID) {
            const fresh = await prepareMintOutputs(wallet, op.amount, op.id);
            op = putOp<MintOp>(id, { ...fresh }, { replace: ["outputs"] }); // persisted before the request
            const proofs = await issueMint(wallet, op.id, fresh.outputs, fresh.keysetId);
            addProofs(op.mint, proofs);
            op = putOp<MintOp>(id, { state: "DONE", error: null });
          }
        } else if (state === MintQuoteState.ISSUED) {
          // Issued: NUT-09 is authoritative. Only an empty (not failed) restore is final.
          const restored = await restoreOutputs(wallet, deserializeOutputs(op.outputs));
          if (restored.length) {
            addProofs(op.mint, restored);
            op = putOp<MintOp>(id, { state: "DONE", error: null });
          } else {
            op = putOp<MintOp>(id, { state: "FAILED", error: "Quote was issued to outputs this wallet does not have" });
          }
        }
      } catch {
        // mint unreachable: retry later
      }
    }
  }
  return op;
}

// ---------------------------------------------------------------------------
// Melt (NUT-05, change via NUT-08)
// ---------------------------------------------------------------------------

/**
 * NUT-05 step 1: ask the mint for a bolt11 melt quote, so the user can see the
 * amount and fee reserve before anything happens. Nothing is reserved,
 * journaled or paid here.
 */
export async function quoteMelt(mint: string, invoice: string): Promise<MeltQuoteBolt11Response> {
  const wallet = await getWallet(mint);
  return wallet.createMeltQuoteBolt11(invoice.trim());
}

/** NUT-05 step 2: pay a quote from quoteMelt() that the user confirmed. */
async function startMeltUnlocked(mint: string, invoice: string, quote: MeltQuoteBolt11Response): Promise<Started<MeltOp>> {
  // A quote is paid at most once from this wallet: resume an existing record instead of reserving again.
  const existing = getOp(quote.quote);
  if (existing?.kind === "melt") return { ...(await advanceMeltUnlocked(quote.quote)), prunedSat: 0 };
  if (existing) throw new Error("This quote id is already used by another operation in this wallet.");
  if (quote.expiry && Date.now() > quote.expiry * 1000) {
    throw new Error("This quote expired. Paste the invoice again to get a fresh one.");
  }
  const wallet = await getWallet(mint);
  const amount = Amount.from(quote.amount).toNumber();
  const feeReserve = Amount.from(quote.fee_reserve).toNumber();
  // Read under the lock, after any wait. Proofs the mint reports SPENT are dropped first (NUT-07).
  const { send, spentSat } = await selectUnspent(
    wallet,
    mint,
    amount + feeReserve,
    (have) => `Insufficient balance: need ${amount + feeReserve} sat (incl. fee reserve), have ${have}`
  );
  await syncCounterOnFirstUse(wallet, mint);
  const preview = await wallet.prepareMelt("bolt11", quote, send);
  const op = putOp<MeltOp>(quote.quote, {
    kind: "melt",
    mint: normalizeMint(mint),
    amount,
    feeReserve,
    invoice: invoice.trim(),
    inputs: stored(preview.inputs),
    outputs: serializeOutputs(preview.outputData),
    keysetId: preview.keysetId,
    state: "PREPARED",
    createdAt: Date.now(),
  });
  removeProofs(op.mint, op.inputs); // reserved inside the record until resolved
  return { ...(await advanceMeltUnlocked(op.id)), prunedSat: spentSat };
}

// A paid melt whose change could not be fetched this many rounds (about a
// minute of background checks, or "Check again" presses), from a mint that
// does not list NUT-09, is closed as DONE with no change.
const CHANGE_GIVE_UP_TRIES = 20;
export const CHANGE_LOST = "The mint paid the invoice but did not return the change, and it cannot restore it.";
const mintCanRestore = (wallet: Wallet): boolean => {
  try {
    return wallet.getMintInfo().isSupported(9).supported;
  } catch {
    return true; // unknown: keep trying
  }
};

async function advanceMeltUnlocked(id: string): Promise<MeltOp> {
  let op = getOp(id) as MeltOp;
  const wallet = await getWallet(op.mint);
  const outputData = deserializeOutputs(op.outputs);

  const finishPaid = async (change: Proof[], preimage?: string | null, changeSigs?: SerializedBlindedSignature[] | null) => {
    if (!change.length && changeSigs?.length && outputData.length) {
      // NUT-08: a paid quote carries the change signatures. Unblind them with
      // the persisted blanks; no NUT-09 restore needed (some mints lack it).
      try {
        change = wallet.createMeltChangeProofs(outputData, changeSigs);
      } catch {
        change = []; // fall back to NUT-09 below
      }
    }
    if (!change.length && outputData.length) {
      try {
        change = await restoreOutputs(wallet, outputData); // NUT-09 for NUT-08 change
      } catch (e) {
        const tries = ((getOp(id) as MeltOp).changeTries || 0) + 1;
        if (tries >= CHANGE_GIVE_UP_TRIES && !mintCanRestore(wallet)) {
          // Paid, and a mint without NUT-09 will never hand the change out: stop asking.
          return putOp<MeltOp>(id, { state: "DONE", change: 0, changeLost: true, changeTries: tries, preimage: preimage ?? null, error: CHANGE_LOST });
        }
        return putOp<MeltOp>(id, { state: "PENDING", changeTries: tries, error: errText(e) }); // paid; fetch change later
      }
    }
    addProofs(op.mint, change);
    return putOp<MeltOp>(id, { state: "DONE", change: sumProofs(change), preimage: preimage ?? null, error: null });
  };

  // False right after a melt request that failed without an answer from the mint itself (network
  // error, timeout, gateway 5xx): the mint may not have started on it yet.
  let mintAnswered = true;
  if (op.state === "PREPARED") {
    try {
      const preview = {
        method: "bolt11",
        inputs: op.inputs.map(toProof),
        outputData,
        keysetId: op.keysetId,
        quote: { quote: op.id, amount: Amount.from(op.amount) },
      } as unknown as MeltPreview; // rebuilt from the persisted record; completeMelt only reads these fields
      const res = await wallet.completeMelt(preview);
      const state = (res.quote as { state?: string }).state;
      if (state === MeltQuoteState.PAID) {
        return finishPaid(res.change || [], (res.quote as { payment_preimage?: string | null }).payment_preimage);
      }
      op = putOp<MeltOp>(id, { state: "PENDING", error: null });
      return op;
    } catch (e) {
      op = putOp<MeltOp>(id, { state: "PENDING", error: errText(e) }); // resolve via quote state below
      mintAnswered = isMintOperationError(e);
      // Change blanks the mint already signed for another browser: nothing was paid, the quote
      // stays UNPAID and the inputs come back below. Sync so the next melt uses fresh counters.
      if (isCounterCollision(e)) await syncCounter(wallet, op.mint, op.keysetId, true).catch(() => {});
    }
  }

  if (op.state === "PENDING") {
    let q;
    try {
      q = await wallet.checkMeltQuoteBolt11(op.id);
    } catch (e) {
      return putOp<MeltOp>(id, { error: errText(e) });
    }
    if (q.state === MeltQuoteState.PAID) return finishPaid([], q.payment_preimage, q.change);
    if (q.state === MeltQuoteState.UNPAID && mintAnswered) {
      // Without an answer, a refund now could race a request still on its way: decide on a later round.
      const c = await classifyInputs(wallet, op.inputs);
      if (c && c.unspent.length === op.inputs.length) {
        addProofs(op.mint, op.inputs); // payment failed: inputs back to balance
        return putOp<MeltOp>(id, { state: "FAILED", error: op.error || "Payment failed" });
      }
      if (c && !c.pending.length && c.spent.length) {
        // A melt spends all of its inputs or none, and this quote is UNPAID, so the SPENT ones were spent
        // elsewhere and this melt never ran: return the UNSPENT part (if any), drop the rest.
        addProofs(op.mint, c.unspent);
        return putOp<MeltOp>(id, { state: "FAILED", spentSat: sumProofs(c.spent), error: `Payment failed. ${partlySpentText(c)}` });
      }
    }
    // PENDING at the mint (or inconclusive): keep inputs reserved, check again later.
  }
  return getOp(id) as MeltOp;
}

// ---------------------------------------------------------------------------
// Send = create a token (NUT-03 swap), token persisted in the journal
// ---------------------------------------------------------------------------

async function startSendUnlocked(mint: string, amount: number): Promise<Started<SendOp>> {
  const wallet = await getWallet(mint);
  // Read under the lock, after any wait. Proofs the mint reports SPENT are dropped first (NUT-07).
  const { send, spentSat } = await selectUnspent(wallet, mint, amount, () => "Insufficient balance");
  await syncCounterOnFirstUse(wallet, mint);
  const preview = await wallet.prepareSwapToSend(amount, send);
  const op = putOp<SendOp>(newId("send"), {
    kind: "send",
    mint: normalizeMint(mint),
    amount,
    inputs: stored(preview.inputs),
    keepOutputs: serializeOutputs(preview.keepOutputs || []),
    sendOutputs: serializeOutputs(preview.sendOutputs || []),
    keysetId: preview.keysetId,
    fees: Amount.from(preview.fees).toNumber(),
    state: "PREPARED",
    createdAt: Date.now(),
  });
  removeProofs(op.mint, op.inputs);
  return { ...(await advanceSendUnlocked(op.id)), prunedSat: spentSat };
}

async function advanceSendUnlocked(id: string): Promise<SendOp> {
  const op = getOp(id) as SendOp;
  if (op.state !== "PREPARED") return op;
  const wallet = await getWallet(op.mint);
  if (op.collided) return settleCollidedSend(wallet, op);
  try {
    const res = await swapWithRecovery(wallet, {
      inputs: op.inputs,
      keepOutputs: op.keepOutputs,
      sendOutputs: op.sendOutputs,
      keysetId: op.keysetId,
      amount: op.amount,
      fees: op.fees,
    });
    if ("spentElsewhere" in res) {
      if (res.partlySpent) {
        addProofs(op.mint, res.partlySpent.unspent); // this swap never ran: the UNSPENT inputs are still ours
        return putOp<SendOp>(id, { state: "FAILED", spentSat: sumProofs(res.partlySpent.spent), error: partlySpentText(res.partlySpent) });
      }
      return putOp<SendOp>(id, { state: "FAILED", error: "Inputs were spent elsewhere" });
    }
    const token = getEncodedToken({ mint: op.mint, proofs: res.send, unit: "sat" });
    // Token first (so it is never lost), then the change back into the balance.
    putOp<SendOp>(id, { token });
    addProofs(op.mint, res.keep);
    return putOp<SendOp>(id, { state: "DONE", error: null });
  } catch (e) {
    if (isCounterCollision(e)) {
      const flagged = putOp<SendOp>(id, { collided: true, error: errText(e) });
      await syncCounter(wallet, op.mint, op.keysetId, true).catch(() => {}); // next send uses fresh counters
      return settleCollidedSend(wallet, flagged);
    }
    return putOp<SendOp>(id, { error: errText(e) }); // stays PREPARED; retried or cancelled later
  }
}

/**
 * A send the mint refused with 10002 never ran, so NUT-07 decides what comes
 * back: inputs all UNSPENT -> returned. Some SPENT and the rest UNSPENT -> the
 * UNSPENT ones are returned and the SPENT ones (spent elsewhere) dropped. All
 * SPENT -> nothing to return. PENDING or no answer -> stays PREPARED.
 */
async function settleCollidedSend(wallet: Wallet, op: SendOp): Promise<SendOp> {
  const c = await classifyInputs(wallet, op.inputs);
  if (!c || c.pending.length) return op; // pending or no answer: stays PREPARED, checked again later
  if (!c.spent.length) {
    addProofs(op.mint, op.inputs);
    return putOp<SendOp>(op.id, {
      state: "FAILED",
      error: "The mint had already seen this wallet's next outputs (are these 12 words open in another browser?). Nothing was sent, and the sats are back in your balance.",
    });
  }
  if (c.unspent.length) {
    addProofs(op.mint, c.unspent);
    return putOp<SendOp>(op.id, { state: "FAILED", spentSat: sumProofs(c.spent), error: partlySpentText(c) });
  }
  return putOp<SendOp>(op.id, { state: "FAILED", error: "Inputs were spent elsewhere" }); // all SPENT
}

/**
 * Give up on a send that never reached the mint. NUT-07 decides: inputs all
 * UNSPENT -> returned. Some SPENT and the rest UNSPENT -> the swap never ran,
 * so the UNSPENT ones are returned and the SPENT ones dropped. Anything else
 * (all SPENT, PENDING, no answer) goes through the normal recovery.
 */
async function cancelSendUnlocked(id: string): Promise<SendOp> {
  const op = getOp(id) as SendOp;
  if (op.state !== "PREPARED") return op;
  const wallet = await getWallet(op.mint);
  const c = await classifyInputs(wallet, op.inputs);
  if (c && c.unspent.length === op.inputs.length) {
    addProofs(op.mint, op.inputs);
    return putOp<SendOp>(id, { state: "FAILED", error: "Cancelled" });
  }
  if (isMixed(c)) {
    addProofs(op.mint, c.unspent);
    return putOp<SendOp>(id, { state: "FAILED", spentSat: sumProofs(c.spent), error: partlySpentText(c) });
  }
  return advanceSendUnlocked(id);
}

// ---------------------------------------------------------------------------
// Receive = claim a token (NUT-03 swap). Final only when the swap succeeds.
// ---------------------------------------------------------------------------

/**
 * Before a claim: drop the proofs the mint already reports SPENT (NUT-07), so
 * a token that is only partly spent (for example a balance backup made before
 * later spends) can still be claimed for the rest. NUT-07 is only a filter
 * here: the claim is final only when the NUT-03 swap succeeds. If the mint
 * cannot answer, the token is returned unchanged.
 */
export async function dropSpentProofs(token: string): Promise<{ token: string; spent: number }> {
  const trimmed = token.trim();
  const wallet = await getWallet(getTokenMetadata(trimmed).mint);
  const decoded = wallet.decodeToken(trimmed);
  let states;
  try {
    states = await wallet.checkProofsStates(decoded.proofs);
  } catch {
    return { token: trimmed, spent: 0 };
  }
  const live = decoded.proofs.filter((_, i) => states[i]?.state !== CheckStateEnum.SPENT);
  const spent = sumProofs(decoded.proofs) - sumProofs(live);
  if (!spent) return { token: trimmed, spent: 0 };
  if (!live.length) throw new Error("This token was already spent.");
  return { token: getEncodedToken({ ...decoded, proofs: live }), spent };
}

/**
 * For History: mark a sent token as claimed only when the mint reports every
 * one of its proofs SPENT (NUT-07). A token with any unspent proof is kept.
 * If the mint cannot answer this throws and nothing is marked.
 */
export async function markSentTokenIfClaimed(id: string): Promise<boolean> {
  const op = getOp(id);
  if (!op || op.kind !== "send" || !op.token) return false;
  if (op.claimed) return true;
  const wallet = await getWallet(op.mint);
  const { proofs } = wallet.decodeToken(op.token);
  const states = await wallet.checkProofsStates(proofs);
  const allSpent = proofs.length > 0 && states.length === proofs.length && states.every((s) => s?.state === CheckStateEnum.SPENT);
  if (!allSpent) return false;
  putOp<SendOp>(id, { claimed: true });
  return true;
}

/** Unlocked body of startReceive, for code that already holds the wallet lock (the tip board's claimAll). */
export async function startReceiveUnlocked(token: string, opts: { privkey?: string; id?: string } = {}): Promise<ReceiveOp> {
  const meta = getTokenMetadata(token.trim());
  const wallet = await getWallet(meta.mint);
  await syncCounterOnFirstUse(wallet, meta.mint);
  const preview = await wallet.prepareSwapToReceive(token.trim(), opts.privkey ? { privkey: opts.privkey } : undefined);
  const op = putOp<ReceiveOp>(opts.id || newId("recv"), {
    kind: "receive",
    mint: normalizeMint(meta.mint),
    inputs: stored(preview.inputs),
    outputs: serializeOutputs([...(preview.keepOutputs || []), ...(preview.sendOutputs || [])]),
    keysetId: preview.keysetId,
    amount: Amount.from(preview.amount).toNumber(),
    fees: Amount.from(preview.fees).toNumber(),
    needsKey: !!opts.privkey,
    state: "PREPARED",
    createdAt: Date.now(),
  });
  return advanceReceiveUnlocked(op.id, opts.privkey);
}

/** Unlocked body of advanceReceive, for code that already holds the wallet lock. */
export async function advanceReceiveUnlocked(id: string, privkey?: string): Promise<ReceiveOp> {
  const op = getOp(id) as ReceiveOp;
  if (op.state !== "PREPARED") return op;
  const wallet = await getWallet(op.mint);
  try {
    const res = await swapWithRecovery(wallet, {
      inputs: op.inputs,
      keepOutputs: op.outputs,
      keysetId: op.keysetId,
      amount: op.amount,
      fees: op.fees,
      privkey,
    });
    if ("spentElsewhere" in res) {
      if (res.partlySpent) {
        // The token's proofs are not ours: nothing is added. Claiming again drops the spent ones (dropSpentProofs).
        return putOp<ReceiveOp>(id, {
          state: "FAILED",
          spentSat: sumProofs(res.partlySpent.spent),
          error: `Part of this token (${sumProofs(res.partlySpent.spent).toLocaleString("en-US")} sat) was already spent. Claim the token again to receive the rest.`,
        });
      }
      return putOp<ReceiveOp>(id, { state: "FAILED", error: "Token was already spent" });
    }
    const proofs = [...res.keep, ...res.send];
    addProofs(op.mint, proofs);
    return putOp<ReceiveOp>(id, { state: "DONE", amount: sumProofs(proofs), error: null });
  } catch (e) {
    if (isCounterCollision(e)) {
      // Nothing was claimed and the token is untouched. Claiming it again builds fresh outputs.
      await syncCounter(wallet, op.mint, op.keysetId, true).catch(() => {});
      return putOp<ReceiveOp>(id, {
        state: "FAILED",
        collided: true,
        error: "The mint had already seen this wallet's next outputs (are these 12 words open in another browser?). Nothing was claimed. Claim the token again.",
      });
    }
    return putOp<ReceiveOp>(id, { error: errText(e) }); // retried later
  }
}

export const STOPPED = "Stopped";

/** The token a receive was claiming, rebuilt from its inputs (for "Stop" in History). */
export const receiveToken = (op: ReceiveOp): string =>
  getEncodedToken({ mint: op.mint, proofs: op.inputs.map(toProof), unit: "sat" });

/**
 * Stop retrying a claim and hand the token back. Only when NUT-07 says every
 * input is still UNSPENT. If any input is SPENT (the swap went through and its
 * reply was lost, or part of the token was spent elsewhere), the op is
 * advanced instead, so the normal recovery runs (NUT-09 restore, or the
 * partly-spent result). Mint unreachable or PENDING: nothing changes.
 */
async function stopReceiveUnlocked(id: string): Promise<ReceiveOp> {
  const op = getOp(id) as ReceiveOp;
  if (op.state !== "PREPARED") return op;
  const wallet = await getWallet(op.mint);
  const c = await classifyInputs(wallet, op.inputs);
  if (!c) return op; // no answer, or an incomplete one: decide later
  if (c.spent.length) return advanceReceiveUnlocked(id);
  if (c.unspent.length !== op.inputs.length) return op; // PENDING: decide later
  return putOp<ReceiveOp>(id, { state: "FAILED", error: STOPPED });
}

// ---------------------------------------------------------------------------

/**
 * One-time import of the old `pendingMints` list (before the journal). Old
 * records stored the mint preview with a lossy serializer; the blinding data
 * is rebuilt here so a paid-but-unissued quote can still be recovered with
 * NUT-09 instead of being lost.
 */
export function importLegacyPendingMints(): void {
  const legacy = readJSON<Array<Record<string, unknown>>>("pendingMints", []);
  if (!Array.isArray(legacy) || !legacy.length) return;
  for (const p of legacy) {
    const id = String(p.id || "");
    if (!id || getOp(id)) continue;
    const preview = p.preview as { outputData?: Array<Record<string, unknown>>; keysetId?: string } | undefined;
    let outputs: SerializedOutput[] | undefined;
    try {
      outputs = preview?.outputData?.map((o) => {
        const bm = o.blindedMessage as { amount: unknown; B_: string; id: string };
        const secretObj = o.secret as Record<string, number>;
        const bytes = Uint8Array.from(Object.keys(secretObj).sort((a, b) => +a - +b).map((k) => secretObj[k]));
        return {
          B: { amount: Number(bm.amount), B_: bm.B_, id: bm.id },
          r: BigInt(o.blindingFactor as bigint | string).toString(16),
          s: Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(""),
        };
      });
    } catch {
      outputs = undefined;
    }
    putOp<MintOp>(id, {
      kind: "mint",
      mint: normalizeMint(String(p.mintUrl || "")),
      amount: Number(p.amount) || 0,
      invoice: String(p.invoice || ""),
      expiry: null,
      state: outputs?.length && preview?.keysetId ? "ISSUING" : "UNPAID",
      outputs: outputs?.length ? outputs : undefined,
      keysetId: preview?.keysetId,
      createdAt: Number(p.timestamp) || Date.now(),
    });
  }
  localStorage.setItem("pendingMints.imported", localStorage.getItem("pendingMints") || "[]");
  localStorage.removeItem("pendingMints");
}

async function recoverOpenUnlocked(mint: string, privkey?: string): Promise<void> {
  // Mint quotes first: that is what someone is watching a QR code for.
  const ops = openOps(mint).sort((a, b) => Number(b.kind === "mint") - Number(a.kind === "mint"));
  for (const op of ops) {
    try {
      if (op.kind === "mint") await advanceMintUnlocked(op.id);
      else if (op.kind === "melt") await advanceMeltUnlocked(op.id);
      else if (op.kind === "send") await advanceSendUnlocked(op.id);
      else if (op.kind === "receive" && (!op.needsKey || privkey)) await advanceReceiveUnlocked(op.id, privkey);
    } catch (e) {
      // network trouble or an odd reply: keep the reason on the record, try again next round
      if (getOp(op.id)) putOp(op.id, { error: errText(e) });
    }
  }
}

/** Mints that have unfinished operations in this browser. */
export const mintsWithOpenOps = (): string[] => [...new Set(openOps().map((o) => normalizeMint(o.mint)).filter(Boolean))];

// ---------------------------------------------------------------------------
// Entry points. Each one holds the cross-tab wallet lock (./lock.ts) for the
// whole operation, so tabs take turns on proofs and the journal.
// ---------------------------------------------------------------------------

export const startMint = (mint: string, amount: number) => withWalletLock(() => startMintUnlocked(mint, amount));
export const advanceMint = (id: string) => withWalletLock(() => advanceMintUnlocked(id));

/** Pay a confirmed NUT-05 quote. Spendable proofs are read inside the lock. */
export const startMelt = (mint: string, invoice: string, quote: MeltQuoteBolt11Response) =>
  withWalletLock(() => startMeltUnlocked(mint, invoice, quote));
export const advanceMelt = (id: string) => withWalletLock(() => advanceMeltUnlocked(id));

/** Create a token (NUT-03). Spendable proofs are read inside the lock. */
export const startSend = (mint: string, amount: number) => withWalletLock(() => startSendUnlocked(mint, amount));
export const advanceSend = (id: string) => withWalletLock(() => advanceSendUnlocked(id));
/** Give up on a send that never reached the mint: returns whatever NUT-07 says is still UNSPENT. */
export const cancelSend = (id: string) => withWalletLock(() => cancelSendUnlocked(id));

export const startReceive = (token: string, opts: { privkey?: string; id?: string } = {}) =>
  withWalletLock(() => startReceiveUnlocked(token, opts));
export const advanceReceive = (id: string, privkey?: string) => withWalletLock(() => advanceReceiveUnlocked(id, privkey));
/** Stop a claim that keeps failing and return its token (History "Stop"). */
export const stopReceive = (id: string) => withWalletLock(() => stopReceiveUnlocked(id));

/** Prune finished operations older than 30 days (once per page load). */
export const pruneJournal = () => withWalletLock(async () => pruneJournalUnlocked());

/**
 * Resume every open operation for a mint. On connect it waits for the lock.
 * The periodic ticker passes { background: true }: it runs only when it can
 * take the lock right away, and skips the round while any tab is busy.
 */
export function recoverOpen(mint: string, privkey?: string, opts: { background?: boolean } = {}): Promise<void> {
  const run = () => recoverOpenUnlocked(mint, privkey);
  return opts.background ? ifWalletLockFree(run).then(() => undefined) : withWalletLock(run);
}
