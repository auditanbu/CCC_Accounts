"use client";

import { Fragment, useActionState, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { saveCollectionEntryAction, saveRosterAction } from "@/app/actions/matches";
import { idleState } from "@/app/actions/types";
import { CollectionEditor } from "./CollectionEditor";
import { SquadPicker } from "./SquadPicker";
import { FormMessage, SubmitButton } from "@/components/ui/Form";
import { PencilIcon } from "@/components/ui/Icons";
import { avatarLabel, formatMoney, round2 } from "@/lib/format";

export type RosterRow = {
  playerId: number;
  name: string;
  jerseyNumber: number | null;
  defaultMatchFee: number;
  mobileNumber: string | null;
  isPresent: boolean;
  payableAmount: number;
  collectedAmount: number;
  paymentMode: "UPI" | "CASH" | null;
  /** When this collection entry was last saved — the closest thing on file
   * to a "paid on" date. */
  collectedAt: string | null;
  /** The player's overall balance across every match (plus any opening
   * balance). Negative means the player is in credit. */
  outstanding: number;
};

type Draft = {
  present: boolean;
  payable: string;
  collected: string;
  mode: "" | "UPI" | "CASH";
};

function toDraft(row: RosterRow): Draft {
  return {
    present: row.isPresent,
    payable: row.isPresent ? String(row.payableAmount) : "",
    collected: row.collectedAmount ? String(row.collectedAmount) : "",
    mode: row.paymentMode ?? "",
  };
}

const num = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const byName = (a: RosterRow, b: RosterRow) => a.name.localeCompare(b.name);

/** Present-or-settled status for a player, spelled out with the actual
 * amount rather than a bare "Paid" — and an explicit "₹0 due" for anyone
 * who owes nothing and has paid nothing (a zero-fee entry), instead of
 * showing no status at all. */
function StatusBadge({ payable, collected }: { payable: number; collected: number }) {
  const due = round2(payable - collected);
  if (due > 0) {
    return (
      <span className="badge shrink-0 bg-ios-orange/12 text-ios-orange">{formatMoney(due)} due</span>
    );
  }
  if (collected > 0) {
    return (
      <span className="badge shrink-0 bg-ios-green/12 text-[#248A3D]">{formatMoney(collected)} paid</span>
    );
  }
  return <span className="badge shrink-0 bg-ios-green/12 text-[#248A3D]">₹0 due</span>;
}

function Avatar({
  name,
  jerseyNumber,
  active,
}: {
  name: string;
  jerseyNumber: number | null;
  active: boolean;
}) {
  return (
    <span
      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-[13px] font-semibold transition-colors ${
        active ? "bg-ios-blue/12 text-ios-blue" : "bg-black/[0.05] text-label-tertiary"
      }`}
      aria-hidden
    >
      {avatarLabel(name, jerseyNumber)}
    </span>
  );
}

type Tab = "squad" | "collection";
type SaveStatus = "idle" | "saving" | "error";

/** Sent by the steps bar and the money strip to jump to a tab (and, in
 * Collection, to a filter) without the page knowing how the editor works. */
export const GOTO_EVENT = "match:goto";
export type GotoDetail = { tab: Tab; filter?: "all" | "pending" | "paid" };

export function RosterEditor({
  matchId,
  rows,
  lastMatchPlayerIds = [],
  lastMatchLabel,
  forceEdit = false,
  matchLabel,
}: {
  matchId: number;
  rows: RosterRow[];
  /** Players who turned out in the previous match — pinned to the top when selecting. */
  lastMatchPlayerIds?: number[];
  /** Which match those players are from, e.g. "vs Adyar Aces · Sun, 2 Nov". */
  lastMatchLabel?: string;
  /** Opens straight into squad edit mode — used right after creating a new match. */
  forceEdit?: boolean;
  matchLabel: string;
}) {
  const [state, action] = useActionState(saveRosterAction, idleState);
  const [activeTab, setActiveTab] = useState<Tab>("squad");
  const [squadEditing, setSquadEditing] = useState(forceEdit);
  // Local copy so a player added inline (without leaving the page) shows up
  // as a candidate immediately.
  const [allRows, setAllRows] = useState<RosterRow[]>(rows);
  const [drafts, setDrafts] = useState<Record<number, Draft>>(() =>
    Object.fromEntries(rows.map((r) => [r.playerId, toDraft(r)])),
  );

  // Saving the squad drops back to view mode and moves on to collecting
  // the money — the next thing to do on match day.
  useEffect(() => {
    if (state.ok) {
      setSquadEditing(false);
      setActiveTab("collection");
    }
  }, [state]);

  function update(playerId: number, patch: Partial<Draft>) {
    setDrafts((prev) => ({ ...prev, [playerId]: { ...prev[playerId]!, ...patch } }));
  }

  /* ---- Collection auto-save ------------------------------------------ */
  // Every change on the Collection tab is saved on its own a moment later,
  // one player at a time and strictly in order (so a slow save can never land
  // after a newer one). Failures stay queued and can be retried.
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [toast, setToast] = useState<string | null>(null);
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const dirty = useRef<Set<number>>(new Set());
  const inFlight = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const rowsRef = useRef(allRows);
  rowsRef.current = allRows;

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const ids = [...dirty.current];
    if (ids.length === 0) return;
    dirty.current = new Set();
    inFlight.current += 1;
    setSaveStatus("saving");

    chain.current = chain.current.then(async () => {
      const saved: number[] = [];
      let failed = false;
      for (const id of ids) {
        const d = draftsRef.current[id];
        if (!d) continue;
        try {
          const res = await saveCollectionEntryAction({
            matchId,
            playerId: id,
            payable: d.payable,
            collected: d.collected,
            mode: d.mode,
          });
          if (res.ok) saved.push(id);
          else {
            failed = true;
            dirty.current.add(id);
          }
        } catch {
          failed = true;
          dirty.current.add(id);
        }
      }
      inFlight.current -= 1;
      if (failed) {
        setSaveStatus("error");
        return;
      }
      if (inFlight.current === 0 && dirty.current.size === 0 && !timer.current) {
        setSaveStatus("idle");
      }
      if (saved.length > 0) {
        const one = saved.length === 1 ? rowsRef.current.find((r) => r.playerId === saved[0]) : null;
        const d = one ? draftsRef.current[one.playerId] : null;
        setToast(
          one && d
            ? num(d.collected) > 0
              ? `${one.name} · ${formatMoney(num(d.collected))} ${d.mode === "CASH" ? "Cash" : "UPI"} saved`
              : `${one.name} · payment cleared`
            : `${saved.length} payments saved`,
        );
        if (toastTimer.current) clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast(null), 2200);
      }
    });
  }, [matchId]);

  /** Same as update(), for the Collection tab: also queues the save. */
  function updateCollection(playerId: number, patch: Partial<Draft>) {
    update(playerId, patch);
    dirty.current.add(playerId);
    setSaveStatus("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 500);
  }

  // Phone locked or tab switched: send what's waiting right now. And warn
  // before leaving the page while anything is still unsaved.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (dirty.current.size > 0 || inFlight.current > 0 || timer.current) {
        flush();
        e.preventDefault();
        e.returnValue = "";
      }
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("beforeunload", onLeave);
    };
  }, [flush]);

  // Jump requests from the steps bar and the money strip.
  const [requestedFilter, setRequestedFilter] = useState<{
    value: "all" | "pending" | "paid";
    n: number;
  } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const onGoto = (e: Event) => {
      const { tab, filter } = (e as CustomEvent<GotoDetail>).detail;
      setActiveTab(tab);
      if (filter) setRequestedFilter((prev) => ({ value: filter, n: (prev?.n ?? 0) + 1 }));
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    window.addEventListener(GOTO_EVENT, onGoto);
    return () => window.removeEventListener(GOTO_EVENT, onGoto);
  }, []);

  /**
   * Ticking a player in pulls their profile fee across automatically; ticking
   * out clears the money so an absentee never carries a balance. Ticking back
   * in restores whatever was already on file for this match — an accidental
   * uncheck-then-recheck shouldn't discard a real payment.
   */
  function togglePresent(row: RosterRow, present: boolean) {
    update(
      row.playerId,
      present
        ? {
            present: true,
            payable: String(row.defaultMatchFee),
            collected: row.collectedAmount ? String(row.collectedAmount) : "",
            mode: row.paymentMode ?? "",
          }
        : { present: false, payable: "", collected: "", mode: "" },
    );
  }

  function handleNewPlayer(p: {
    id: number;
    name: string;
    jerseyNumber: number | null;
    defaultMatchFee: number;
  }) {
    setAllRows((prev) => [
      ...prev,
      {
        playerId: p.id,
        name: p.name,
        jerseyNumber: p.jerseyNumber,
        defaultMatchFee: p.defaultMatchFee,
        mobileNumber: null,
        isPresent: false,
        payableAmount: p.defaultMatchFee,
        collectedAmount: 0,
        paymentMode: null,
        collectedAt: null,
        outstanding: 0,
      },
    ]);
    // Adding them here means putting them on this match sheet — check them
    // in straight away instead of making that a second step.
    setDrafts((prev) => ({
      ...prev,
      [p.id]: { present: true, payable: String(p.defaultMatchFee), collected: "", mode: "" },
    }));
  }

  // Squad step: whoever played last time surfaces first, so re-picking the
  // same XI is fast; everyone else follows, alphabetically.
  const attendanceOrder = useMemo(() => {
    const lastSet = new Set(lastMatchPlayerIds);
    const last = allRows.filter((r) => lastSet.has(r.playerId)).sort(byName);
    const rest = allRows.filter((r) => !lastSet.has(r.playerId)).sort(byName);
    return { last, rest };
  }, [allRows, lastMatchPlayerIds]);

  // Collection step: plain alphabetical, present players only — the "who
  // played last" grouping only helps while picking the XI.
  const collectionOrder = useMemo(
    () => [...allRows].filter((r) => drafts[r.playerId]!.present).sort(byName),
    [allRows, drafts],
  );

  // What's actually saved right now — the two view-mode tabs read from this
  // (not from unsaved drafts), same as before.
  const present = useMemo(() => [...rows].filter((r) => r.isPresent).sort(byName), [rows]);

  const takenJerseys = allRows
    .map((r) => r.jerseyNumber)
    .filter((n): n is number => n !== null);
  const nextJersey = takenJerseys.length > 0 ? Math.max(...takenJerseys) + 1 : 1;


  return (
    <form ref={formRef} id="roster" action={action} className="scroll-mt-32 space-y-3">
      <input type="hidden" name="matchId" value={matchId} />

      {/*
        The complete, authoritative submission for every candidate — always
        rendered, regardless of which tab or step is currently on screen.
        Interactive controls below only ever call update() to change this
        state; they don't carry their own name attributes. That split is
        deliberate: it's what makes switching tabs (or saving from one
        without ever visiting the other) safe. Losing that guarantee once
        already silently zeroed out real collections — see git history.
      */}
      {allRows.map((row) => {
        const d = drafts[row.playerId]!;
        return (
          <Fragment key={row.playerId}>
            <input type="hidden" name="player" value={row.playerId} />
            <input type="hidden" name={`present-${row.playerId}`} value={d.present ? "on" : ""} />
            <input type="hidden" name={`payable-${row.playerId}`} value={d.payable} />
            <input type="hidden" name={`collected-${row.playerId}`} value={d.collected} />
            <input type="hidden" name={`mode-${row.playerId}`} value={d.mode || "UPI"} />
          </Fragment>
        );
      })}

      <div className="flex items-center gap-2">
        <div
          role="tablist"
          aria-label="Squad or collection"
          className="flex flex-1 gap-1 rounded-xl bg-black/[0.05] p-1"
        >
          {(["squad", "collection"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={activeTab === tab}
              onClick={() => setActiveTab(tab)}
              className={`flex-1 rounded-[9px] py-2 text-[14px] font-semibold transition-all ${
                activeTab === tab
                  ? "bg-surface text-label shadow-sm"
                  : "text-label-secondary active:opacity-60"
              }`}
            >
              {tab === "squad" ? "Squad" : "Collection"}
            </button>
          ))}
        </div>

        {activeTab === "squad" ? (
          squadEditing ? (
            <SubmitButton className="btn-secondary btn-sm shrink-0" pendingLabel="Saving…">
              Done
            </SubmitButton>
          ) : (
            <button
              type="button"
              onClick={() => setSquadEditing(true)}
              className="btn-secondary btn-sm shrink-0"
            >
              <PencilIcon width={15} height={15} />
              Edit
            </button>
          )
        ) : (
          <SaveIndicator status={saveStatus} onRetry={flush} />
        )}
      </div>

      {activeTab === "squad" ? (
        !squadEditing ? (
          <div className="space-y-3">
            {present.length === 0 ? (
              <p className="rounded-xl bg-black/[0.04] px-3.5 py-2.5 text-[13px] text-label-secondary">
                No players marked yet — tap Edit to select the XI.
              </p>
            ) : (
              <ul className="list-group">
                {present.map((row) => (
                  <li key={row.playerId} className="list-row">
                    <Avatar name={row.name} jerseyNumber={row.jerseyNumber} active />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium">{row.name}</span>
                      {row.jerseyNumber !== null ? (
                        <span className="block text-[12px] text-label-secondary">
                          #{row.jerseyNumber}
                        </span>
                      ) : null}
                    </span>
                    <StatusBadge payable={row.payableAmount} collected={row.collectedAmount} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <SquadPicker
            last={attendanceOrder.last}
            rest={attendanceOrder.rest}
            isPresent={(id) => drafts[id]!.present}
            onToggle={togglePresent}
            lastMatchLabel={lastMatchLabel}
            onNewPlayer={handleNewPlayer}
            suggestedJersey={nextJersey}
          />
        )
      ) : collectionOrder.length === 0 ? (
        <p className="rounded-xl bg-black/[0.04] px-3.5 py-2.5 text-[13px] text-label-secondary">
          No players marked present yet — switch to Squad and select the XI first.
        </p>
      ) : (
        <CollectionEditor
          rows={collectionOrder}
          drafts={drafts}
          update={updateCollection}
          requestedFilter={requestedFilter}
          matchLabel={matchLabel}
        />
      )}

      {/* A failed save must not be missable, however far down the list you are. */}
      {activeTab === "collection" && saveStatus === "error" ? (
        <div
          role="alert"
          className="fixed inset-x-0 bottom-[calc(5rem+var(--safe-bottom))] z-40 flex justify-center px-4 sm:bottom-6"
        >
          <span className="flex items-center gap-3 rounded-full bg-ios-red py-2 pl-4 pr-2 text-[13px] font-semibold text-white shadow-float">
            Couldn&apos;t save — check your connection
            <button
              type="button"
              onClick={flush}
              className="rounded-full bg-white/25 px-3 py-1 active:opacity-60"
            >
              Retry
            </button>
          </span>
        </div>
      ) : toast ? (
        <div
          role="status"
          className="pointer-events-none fixed inset-x-0 bottom-[calc(5rem+var(--safe-bottom))] z-40 flex justify-center px-4 sm:bottom-6"
        >
          <span className="glass whitespace-nowrap rounded-full px-4 py-2 text-[13px] font-semibold shadow-float">
            ✓ {toast}
          </span>
        </div>
      ) : null}

      {squadEditing ? (
        <>
          <FormMessage state={state} />

          {/* Kept in view above the tab bar, so saving never needs a scroll
              past the whole grid. */}
          <div className="sticky bottom-[calc(4rem+var(--safe-bottom))] z-30 sm:bottom-4">
            <SubmitButton className="btn-primary w-full shadow-float">Save squad</SubmitButton>
          </div>
        </>
      ) : null}
    </form>
  );
}

/** Collection has no Save button — this says where things stand instead. */
function SaveIndicator({ status, onRetry }: { status: SaveStatus; onRetry: () => void }) {
  if (status === "error") {
    return (
      <button
        type="button"
        onClick={onRetry}
        className="btn btn-sm shrink-0 bg-ios-red/10 px-3 text-[13px] text-ios-red"
      >
        Not saved · Retry
      </button>
    );
  }
  return (
    <span
      className={`shrink-0 px-2 text-[13px] font-semibold ${
        status === "saving" ? "text-label-secondary" : "text-[#248A3D]"
      }`}
      aria-live="polite"
    >
      {status === "saving" ? "Saving…" : "✓ Saved"}
    </span>
  );
}
