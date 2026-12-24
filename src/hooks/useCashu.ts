// src/hooks/useCashu.ts
// MIT License
// Copyright (c) 2026 Jose2097
//
// Full-wallet actions (Mint, Melt, Send, Claim) for the cocoa.cash home page.
// Every action goes through the write-ahead journal in src/lib/cashu/journal.ts:
// blinding data and spent inputs are persisted before each mint call, and lost
// replies are recovered with NUT-09. This replaces the old in-memory flows,
// which could lose funds on a dropped reply or a closed tab.

import { useCallback, useEffect, useRef, useState } from "react";
import { Amount, MintQuoteState, getTokenMetadata } from "@cashu/cashu-ts";
import type { MeltQuoteBolt11Response } from "@cashu/cashu-ts";
import useProofStorage from "./useProofStorage";
import type { ProofStorage } from "./useProofStorage";
import { getWallet, walletLoaded, errText } from "@/lib/cashu/outputs";
import { normalizeMint, isSavedMint, rememberMint, amountToNumber, StorageFullError } from "@/lib/cashu/storage";
import {
  startMint,
  advanceMint,
  checkMintQuoteState,
  quoteMelt,
  startMelt,
  startSend,
  startReceive,
  dropSpentProofs,
  recoverOpen,
  openOps,
  mintsWithOpenOps,
  getOp,
  importLegacyPendingMints,
  pruneJournal,
  CHANGE_LOST,
  NotEnoughUnspentError,
} from "@/lib/cashu/journal";
import type { MintOp, MeltOp } from "@/lib/cashu/journal";

export type DataOutput = {
  status?: string;
  error?: string;
  details?: string;
  message?: string;
  success?: string;
  type?: "mint" | "melt-quote" | "melt" | "melt-pending" | "swap-send" | "swap-send-pending" | "claim-check" | "swap-claim" | "claim-pending";
  /** claim-check: the token's mint, which is not in the user's mints list. */
  mint?: string;
  amount?: number;
  invoice?: string;
  quoteId?: string;
  token?: string;
  keysId?: string;
  receivedProofs?: number;
  receivedCount?: number;
  /** Claim: sats in the token the mint already reported spent (skipped). Send/melt: sats the
   *  pre-send check found already spent elsewhere and removed from the balance. */
  spent?: number;
  preimage?: string;
  feeReserve?: number;
  changeReceived?: number;
  estimatedNewBalance?: number;
} | null;

export type UseCashu = {
  walletReady: boolean;
  isProcessing: boolean;
  dataOutput: DataOutput;
  balance: number;
  activeMint: string;
  hydrated: boolean;
  handleSetMint: (url: string, opts?: { silent?: boolean }) => Promise<void>;
  handleMint: (amount: string | number) => Promise<void>;
  /** NUT-05 step 1: quote only. The result (type "melt-quote") carries amount and fee reserve to confirm. */
  handleMeltQuote: (invoice: string) => Promise<void>;
  /** NUT-05 step 2: pay a quote the user confirmed. */
  handleMelt: (quoteId: string) => Promise<void>;
  handleSwapSend: (amount: string | number) => Promise<void>;
  /** Claim a token. A mint not in savedMints first returns a "claim-check" result to confirm with { trustMint: true }. */
  handleSwapClaim: (token: string, opts?: { trustMint?: boolean }) => Promise<void>;
  setDataOutput: (d: DataOutput) => void;
  /** How many receives (a Lightning mint reaching DONE, or a claim that added proofs) this tab has seen. */
  receivedCount: number;
  /** The single proof-storage instance. Pages must use this one. */
  storage: ProofStorage;
};

/** The result shown for a melt the mint has paid. */
const meltPaid = (op: MeltOp): NonNullable<DataOutput> => ({
  status: "Success ✓",
  type: "melt",
  success: `Paid ${op.amount} sats successfully!`,
  preimage: op.preimage || "N/A",
  amount: op.amount,
  feeReserve: op.feeReserve,
  changeReceived: op.change || 0,
  ...(op.changeLost ? { details: CHANGE_LOST } : {}),
});

/** The result shown for a melt the mint has not settled yet. Its inputs stay held in the journal. */
const meltPending = (op: MeltOp): NonNullable<DataOutput> => ({
  status: "Payment pending",
  type: "melt-pending",
  amount: op.amount,
  details: "The mint is still paying. The sats stay reserved until the mint says whether it paid. You can see them under History.",
});

// A melt that failed with some inputs already spent elsewhere returns only the rest: its error says how much.
const meltFailedText = (op: MeltOp) =>
  op.spentSat && op.error ? op.error : "The mint could not pay the invoice. Your sats are back.";

// While the invoice this tab just made is unpaid, its quote state is asked for
// this often (one GET, for that quote only), for at most FAST_POLL_FOR_MS.
const FAST_POLL_MS = 1_000;
const FAST_POLL_FOR_MS = 10 * 60_000;

/** Start loading a mint's Wallet without waiting for it (getWallet keeps the one load in flight). */
const loadInBackground = (mint: string) => {
  try {
    getWallet(mint).catch(() => {});
  } catch {
    // not a usable mint URL: nothing to load
  }
};

export default function useCashu(): UseCashu {
  const storage = useProofStorage();
  const { balance, activeMint, switchMint, hydrated } = storage;
  const [walletReady, setWalletReady] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [dataOutput, setDataOutput] = useState<DataOutput>(null);
  const [receivedCount, setReceivedCount] = useState(0);
  const busy = useRef(false);
  useEffect(() => {
    busy.current = isProcessing;
  }, [isProcessing]);
  // Melts this tab stopped waiting for ("Payment pending"). The ticker below
  // says how each one ended once the journal has settled it.
  const pendingMelts = useRef(new Set<string>());
  // The invoice this tab created last (on screen as a QR code until it is paid).
  const shownQuote = useRef<string | null>(null);

  const handleSetMint = useCallback(
    async (input: string, opts: { silent?: boolean } = {}) => {
      const url = normalizeMint(input || "");
      if (!url) return setDataOutput({ error: "Enter a mint URL" });
      try {
        const wallet = await getWallet(url);
        switchMint(url);
        setWalletReady(true);
        importLegacyPendingMints();
        recoverOpen(url).catch(() => {});
        if (!opts.silent) {
          setDataOutput({ status: "Mint connected ", keysId: wallet.keysetId });
        }
      } catch (error) {
        setWalletReady(false);
        if (!opts.silent) {
          setDataOutput({ error: "Could not reach the mint", details: "Try again, or switch mint." });
        }
      }
    },
    [switchMint]
  );

  // Once per page load: drop finished journal records older than 30 days (under the wallet lock).
  useEffect(() => {
    if (hydrated) pruneJournal().catch(() => {});
  }, [hydrated]);

  // Reconnect the last mint on load, so unfinished operations get recovered.
  // The last mint shows as active at once: loading its info and keys takes a
  // few serialized GETs (seconds on a phone), and the balance is already known
  // from the proofs on disk. Every action awaits that same load (getWallet
  // caches the promise), so nothing reaches the mint before it is ready. If
  // the load fails, the mint shows as not connected and is retried below.
  const autoConnected = useRef(false);
  useEffect(() => {
    if (!hydrated || autoConnected.current || !activeMint) return;
    autoConnected.current = true;
    setWalletReady(true); // optimistic until the load settles
    handleSetMint(activeMint, { silent: true });
  }, [hydrated, activeMint, handleSetMint]);

  // Drive open operations (unpaid invoices, pending melts...) while the page is
  // open: poll each unpaid NUT-04 quote until the mint says PAID, then mint the
  // proofs into this browser at once. Runs for every mint with open operations,
  // even while the active mint is not connected (getWallet retries the
  // connection), and right away when the page comes back into view, since
  // browsers slow timers down in background tabs.
  const walletReadyRef = useRef(walletReady);
  useEffect(() => {
    walletReadyRef.current = walletReady;
  }, [walletReady]);
  const kick = useRef<() => void>(() => {});
  useEffect(() => {
    if (!hydrated) return;
    let stopped = false;
    let running = false;
    let lastConnect = Date.now(); // the connect on load (above) counts as the first try
    const announced = new Set<string>(); // paid invoices already reported (both loops below report)
    const announce = (op: MintOp) => {
      if (announced.has(op.id)) return;
      announced.add(op.id);
      setReceivedCount((n) => n + 1);
      if (!busy.current) setDataOutput({ status: "Mint successful ✓", type: "mint", amount: op.amount, receivedProofs: 1 });
    };
    const reportMelts = () => {
      if (busy.current) return; // after the action that is running now
      for (const id of pendingMelts.current) {
        const op = getOp(id);
        if (op?.kind !== "melt") {
          pendingMelts.current.delete(id);
          continue;
        }
        if (op.state !== "DONE" && op.state !== "FAILED") continue;
        pendingMelts.current.delete(id);
        setDataOutput(
          op.state === "DONE" ? meltPaid(op) : { error: "Could not pay", details: meltFailedText(op) }
        );
      }
    };
    const tick = async () => {
      if (stopped || running) return;
      // The last mint did not connect on load: try again now and then, so its operations can resume.
      if (activeMint && !walletReadyRef.current && Date.now() - lastConnect > 15_000) {
        lastConnect = Date.now();
        handleSetMint(activeMint, { silent: true });
      }
      const mints = mintsWithOpenOps();
      if (mints.length) {
        running = true;
        try {
          const watching = openOps().filter((o) => o.kind === "mint").map((o) => o.id);
          for (const mint of mints) {
            if (stopped) return;
            if (!walletLoaded(mint)) {
              // Load the mint first, without the wallet lock. A mint that does not
              // answer takes the full 20 s GET timeout per try, and holding the
              // lock that long made Pay, Send and Claim wait behind it. Its
              // operations run on the first round after it has loaded.
              loadInBackground(mint);
              continue;
            }
            // Only runs while this tab can take the wallet lock; otherwise wait for the next tick.
            await recoverOpen(mint, undefined, { background: true }).catch(() => {});
          }
          if (stopped) return;
          for (const id of watching) {
            const op = getOp(id) as MintOp | null;
            if (op?.state === "DONE") announce(op);
          }
        } finally {
          running = false;
        }
      }
      reportMelts();
    };
    // The invoice on screen: while the mint says UNPAID, ask for its state
    // every second and claim it as soon as the mint says PAID, without waiting
    // for the round above. Stops once the quote is ISSUING, DONE or old.
    let checking = false;
    const watchQuote = async () => {
      const op = shownQuote.current ? (getOp(shownQuote.current) as MintOp | null) : null;
      if (!op || op.kind !== "mint" || op.state !== "UNPAID" || Date.now() > Math.min(op.expiry ?? Infinity, op.createdAt + FAST_POLL_FOR_MS)) {
        shownQuote.current = null;
        return;
      }
      if (stopped || checking || !walletLoaded(op.mint)) return;
      checking = true;
      try {
        const state = await checkMintQuoteState(await getWallet(op.mint), op.mint, op.id, op.amount);
        if (stopped || state === MintQuoteState.UNPAID) return;
        const done = await advanceMint(op.id); // the journal's own claim; waits for the wallet lock
        if (done.state === "DONE") announce(done);
      } catch {
        // no answer this time: try again in a second (the round above keeps going too)
      } finally {
        checking = false;
      }
    };
    kick.current = () => void tick();
    const t = setInterval(tick, 3000);
    const fast = setInterval(watchQuote, FAST_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      // Back in view: a mint that did not connect (often a request cut off
      // while the tab was in the background) is tried again now, not in 15 s.
      lastConnect = 0;
      void tick();
      void watchQuote();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("online", onVisible);
    void tick();
    return () => {
      stopped = true;
      kick.current = () => {};
      clearInterval(t);
      clearInterval(fast);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", onVisible);
    };
  }, [hydrated, activeMint, handleSetMint]);

  const guard = (): boolean => {
    if (!walletReady || !activeMint) {
      setDataOutput({ error: "Wallet or mint not ready" });
      return false;
    }
    return true;
  };

  const handleMint = async (amountInput: string | number) => {
    const amount = parseInt(String(amountInput), 10);
    if (isNaN(amount) || amount <= 0) return setDataOutput({ error: "Enter amount > 0" });
    if (!guard()) return;
    setIsProcessing(true);
    try {
      const op = await startMint(activeMint, amount); // NUT-04 quote, journaled first
      shownQuote.current = op.id; // polled every second until paid (see watchQuote)
      setDataOutput({ status: "Invoice created", invoice: op.invoice, quoteId: op.id });
      setTimeout(() => kick.current(), 1500); // start polling the new quote without waiting for the next tick
    } catch (err) {
      setDataOutput({ error: "Could not create the invoice", details: err instanceof StorageFullError ? err.message : "Try again." });
    } finally {
      setIsProcessing(false);
    }
  };

  // Quotes the user has seen but not yet confirmed (in memory only: nothing is reserved yet).
  const meltQuotes = useRef(new Map<string, { mint: string; invoice: string; quote: MeltQuoteBolt11Response }>());

  const handleMeltQuote = async (invoiceInput: string) => {
    const invoice = invoiceInput?.trim();
    if (!invoice) return setDataOutput({ error: "Please enter a Bolt11 invoice" });
    if (!guard()) return;
    setIsProcessing(true);
    try {
      const quote = await quoteMelt(activeMint, invoice); // NUT-05 quote: nothing is reserved or paid yet
      meltQuotes.current.set(quote.quote, { mint: activeMint, invoice, quote });
      setDataOutput({
        status: "Quote ready",
        type: "melt-quote",
        quoteId: quote.quote,
        amount: Amount.from(quote.amount).toNumber(),
        feeReserve: Amount.from(quote.fee_reserve).toNumber(),
      });
    } catch (err) {
      setDataOutput({ error: "Could not get a quote", details: errText(err) });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleMelt = async (quoteId: string) => {
    const confirmed = meltQuotes.current.get(quoteId);
    if (!confirmed) return setDataOutput({ error: "Could not pay", details: "Paste the invoice again to get a fresh quote." });
    if (!guard()) return;
    setIsProcessing(true);
    try {
      const { mint, invoice, quote } = confirmed;
      const op = await startMelt(mint, invoice, quote); // NUT-05 + NUT-08 change, under the wallet lock
      meltQuotes.current.delete(quoteId);
      if (op.state === "DONE") {
        setDataOutput({
          ...meltPaid(op),
          spent: op.prunedSat || undefined,
          estimatedNewBalance: balance - op.prunedSat - op.amount - op.feeReserve + (op.change || 0),
        });
      } else if (op.state === "FAILED") {
        setDataOutput({ error: "Could not pay", details: meltFailedText(op) });
      } else {
        pendingMelts.current.add(op.id); // the ticker reports how it ends
        // Not an error: the journal holds the inputs and settles the melt.
        setDataOutput(meltPending(op));
      }
    } catch (err) {
      const op = getOp(quoteId);
      if (op?.kind === "melt" && (op.state === "PREPARED" || op.state === "PENDING")) {
        pendingMelts.current.add(op.id); // journaled before the throw: its sats are held, not lost
        setDataOutput(meltPending(op));
      } else if (err instanceof NotEnoughUnspentError) {
        // The pre-send check removed proofs the mint reported spent elsewhere, and the rest is not enough.
        setDataOutput({ error: "Not enough sats", details: err.message });
      } else {
        // Before the journal (insufficient balance, expired quote, mint unreachable): say why.
        setDataOutput({ error: "Could not pay", details: errText(err) });
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSwapSend = async (amountInput: string | number) => {
    const amount = parseInt(String(amountInput), 10);
    if (isNaN(amount) || amount <= 0) return setDataOutput({ error: "Enter a valid amount > 0" });
    if (!guard()) return;
    setIsProcessing(true);
    try {
      const op = await startSend(activeMint, amount); // NUT-03, token persisted, under the wallet lock
      if (op.state === "PREPARED") {
        // Not a failure: the inputs are held in the journal and the send can still finish. Sending again would reserve a second set.
        return setDataOutput({
          status: "The mint did not answer",
          type: "swap-send-pending",
          amount,
          details: "These sats are held under History, Unfinished sends, until the mint answers or you cancel.",
        });
      }
      if (op.state === "FAILED" && op.spentSat && op.error) {
        return setDataOutput({ error: "Could not create the token", details: op.error }); // part returned, part spent elsewhere
      }
      if (op.state !== "DONE" || !op.token) {
        return setDataOutput({ error: "Could not create the token", details: op.error || "The mint did not make the token." });
      }
      setDataOutput({
        status: "Token created successfully",
        type: "swap-send",
        amount,
        token: op.token,
        spent: op.prunedSat || undefined,
        message: "Copy this token and send it to the receiver. It is also saved in History.",
      });
    } catch (err) {
      if (err instanceof NotEnoughUnspentError) setDataOutput({ error: "Not enough sats", details: err.message });
      else setDataOutput({ error: "Could not create the token", details: errText(err) }); // before the journal: nothing is held
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSwapClaim = async (tokenInput: string, opts: { trustMint?: boolean } = {}) => {
    const token = tokenInput.trim();
    if (!token) return setDataOutput({ error: "Enter a token string" });
    if (!opts.trustMint) {
      // A mint the user never added: show it and ask first, before talking to it.
      let meta;
      try {
        meta = getTokenMetadata(token);
      } catch (error) {
        return setDataOutput({ error: "Could not receive", details: "This is not a Cashu token. Paste the whole token." });
      }
      if (!isSavedMint(meta.mint)) {
        return setDataOutput({
          status: "Check the mint",
          type: "claim-check",
          mint: normalizeMint(meta.mint),
          amount: amountToNumber(meta.amount),
          token,
        });
      }
    }
    setIsProcessing(true);
    try {
      const { token: claimable, spent } = await dropSpentProofs(token); // NUT-07 filter only
      const op = await startReceive(claimable); // NUT-03 swap; final only on success
      if (op.state === "FAILED") {
        const spentText = !op.error || op.error === "Token was already spent";
        return setDataOutput({ error: "Could not receive", details: spentText ? "This token was already spent." : (op.error ?? undefined) });
      }
      if (op.state !== "DONE") {
        return setDataOutput({
          status: "Claim not finished",
          type: "claim-pending",
          details:
            "The mint did not answer. This wallet will try again; keep the token until the claim finishes. You can stop it under History, Unfinished claims.",
        });
      }
      if (op.amount > 0) setReceivedCount((n) => n + 1);
      rememberMint(op.mint); // the user claimed from it: list it under Mints from now on
      if (normalizeMint(op.mint) !== normalizeMint(activeMint)) switchMint(op.mint);
      setDataOutput({
        status: " Claim successful",
        type: "swap-claim",
        amount: op.amount,
        receivedCount: 1,
        spent,
        message: `Added ${op.amount} sat to your balance`,
      });
    } catch (error) {
      setDataOutput({ error: "Could not receive", details: errText(error) }); // before the journal, e.g. "This token was already spent."
    } finally {
      setIsProcessing(false);
    }
  };

  return {
    walletReady,
    isProcessing,
    dataOutput,
    balance,
    activeMint,
    hydrated,
    handleSetMint,
    handleMint,
    handleMeltQuote,
    handleMelt,
    handleSwapSend,
    handleSwapClaim,
    setDataOutput,
    receivedCount,
    storage,
  };
}
