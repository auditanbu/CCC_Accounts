"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { avatarLabel, formatMoney, round2 } from "@/lib/format";

import { RemindButton } from "./RemindSheet";
import type { RosterRow } from "./RosterEditor";

export type CollectionDraft = {
  present: boolean;
  payable: string;
  collected: string;
  mode: "" | "UPI" | "CASH";
};

const num = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Width of the three swipe-to-reveal action buttons together. */
const ACTIONS_W = 216;

type Figures = {
  /** This match's fee for the player (falls back to their profile fee). */
  due: number;
  /** Everything the player owes right now, *before* anything collected at
   * this match — old balance plus today's fee. Negative = credit. */
  owedBefore: number;
  collected: number;
  /** Balance after what's been entered here. Negative = credit. */
  balance: number;
};

function figuresFor(row: RosterRow, d: CollectionDraft): Figures {
  const due = d.payable === "" ? row.defaultMatchFee : num(d.payable);
  // row.outstanding is the saved balance, which already includes this
  // match's saved fee and saved collection — swap those for the draft ones.
  const owedBefore = round2(
    row.outstanding + ((d.present ? due : 0) - (row.isPresent ? row.payableAmount : 0)) + row.collectedAmount,
  );
  const collected = num(d.collected);
  return { due, owedBefore, collected, balance: round2(owedBefore - collected) };
}

export type Filter = "all" | "pending" | "paid";

/**
 * The Collection tab while editing: one line per player and one tap to
 * record a payment.
 *
 * - Tap the chip: "Tap ₹200" → ₹200 UPI → ₹200 Cash → back to not paid.
 * - Swipe a row left (or tap the name) for the rarer things: a different
 *   amount, changing today's fee, or no fee for this match.
 *
 * It only ever calls update(); the hidden inputs in RosterEditor stay the
 * one thing that's submitted.
 */
export function CollectionEditor({
  rows,
  drafts,
  update,
  requestedFilter = null,
  matchLabel,
}: {
  rows: RosterRow[];
  drafts: Record<number, CollectionDraft>;
  update: (playerId: number, patch: Partial<CollectionDraft>) => void;
  /** Set from outside (the money strip's "still to collect" line) to open on a filter. */
  requestedFilter?: { value: Filter; n: number } | null;
  /** Used in reminder messages, e.g. "Mon 14 Dec's match vs Adyar Aces". */
  matchLabel: string;
}) {
  const [openId, setOpenId] = useState<number | null>(null);
  const [editing, setEditing] = useState<{ id: number; what: "amount" | "fee" } | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  // Which players a filter shows is fixed when it's picked, so a row doesn't
  // vanish from "Pending" the instant it's tapped — a mis-tap stays in view
  // and can be tapped back.
  const [filterIds, setFilterIds] = useState<Set<number> | null>(null);

  const figures = useMemo(
    () => Object.fromEntries(rows.map((r) => [r.playerId, figuresFor(r, drafts[r.playerId]!)])),
    [rows, drafts],
  ) as Record<number, Figures>;

  const isPending = (id: number) => figures[id]!.balance > 0;
  const pendingCount = rows.filter((r) => isPending(r.playerId)).length;
  const paidCount = rows.length - pendingCount;

  const collected = round2(rows.reduce((s, r) => s + figures[r.playerId]!.collected, 0));
  const pendingTotal = round2(
    rows.reduce((s, r) => s + Math.max(0, figures[r.playerId]!.balance), 0),
  );
  const progress = collected + pendingTotal > 0 ? collected / (collected + pendingTotal) : 1;

  // Players who owe something and have nothing entered yet — what "All paid" fills in.
  const unpaid = rows.filter((r) => {
    const f = figures[r.playerId]!;
    return f.collected <= 0 && f.owedBefore > 0;
  });

  function pickFilter(f: Filter) {
    setFilter(f);
    setFilterIds(
      f === "all"
        ? null
        : new Set(
            rows.filter((r) => (f === "pending") === isPending(r.playerId)).map((r) => r.playerId),
          ),
    );
  }

  // Opened from outside with a filter already chosen — also runs on mount, so
  // it works when this editor only appears because the tab was just switched.
  const requestedN = requestedFilter?.n;
  useEffect(() => {
    if (requestedFilter) pickFilter(requestedFilter.value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedN]);

  function markAllPaid() {
    if (unpaid.length === 0) return;
    const names = unpaid.map((r) => r.name).join(", ");
    if (!window.confirm(`Mark ${unpaid.length} player(s) as paid by UPI?\n\n${names}`)) return;
    for (const r of unpaid) {
      update(r.playerId, { collected: String(figures[r.playerId]!.owedBefore), mode: "UPI" });
    }
  }

  const visible = filterIds ? rows.filter((r) => filterIds.has(r.playerId)) : rows;

  return (
    <div className="space-y-3">
      <div className="card px-3 pb-3 pt-3">
        <div className="grid grid-cols-3 text-center">
          <div>
            <p className="text-[11px] font-semibold uppercase text-label-secondary">Playing</p>
            <p className="tnum mt-0.5 text-[17px] font-bold">{rows.length}</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase text-label-secondary">Collected</p>
            <p className="tnum mt-0.5 text-[17px] font-bold">{formatMoney(collected)}</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase text-label-secondary">Pending</p>
            <p
              className={`tnum mt-0.5 text-[17px] font-bold ${
                pendingTotal > 0 ? "text-ios-orange" : "text-ios-green"
              }`}
            >
              {formatMoney(pendingTotal)}
            </p>
          </div>
        </div>
        <div className="mx-1 mt-2.5 h-1.5 overflow-hidden rounded-full bg-black/[0.06]">
          <div
            className="h-full rounded-full bg-ios-green transition-all"
            style={{ width: `${Math.round(progress * 100)}%` }}
          />
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        {(
          [
            ["all", `All ${rows.length}`],
            ["pending", `Pending ${pendingCount}`],
            ["paid", `Paid ${paidCount}`],
          ] as const
        ).map(([f, label]) => (
          <button
            key={f}
            type="button"
            onClick={() => pickFilter(f)}
            className={`btn btn-sm px-3 text-[13px] ${
              filter === f ? "bg-ios-blue/12 text-ios-blue" : "bg-black/[0.05] text-label-secondary"
            }`}
          >
            {label}
          </button>
        ))}
        <span className="flex-1" />
        {unpaid.length > 0 ? (
          <button
            type="button"
            onClick={markAllPaid}
            className="btn btn-sm bg-ios-green/12 px-3 text-[13px] text-[#248A3D]"
          >
            ✓ All paid
          </button>
        ) : null}
      </div>

    <RemindButton
      matchLabel={matchLabel}
      players={rows
        .filter((r) => figures[r.playerId]!.balance > 0)
        .map((r) => ({
          playerId: r.playerId,
          name: r.name,
          amount: figures[r.playerId]!.balance,
          mobile: r.mobileNumber,
        }))}
    />

      <p className="px-1 text-[12px] text-label-tertiary">
        Tap the amount to mark paid (tap again for Cash). Swipe left or tap a name for more.
      </p>

      {visible.length === 0 ? (
        <p className="rounded-xl bg-black/[0.04] px-3.5 py-2.5 text-[13px] text-label-secondary">
          {filter === "pending" ? "Nobody left to collect from." : "No players here."}
        </p>
      ) : (
        <ul className="list-group">
          {visible.map((row) => (
            <PayRow
              key={row.playerId}
              row={row}
              d={drafts[row.playerId]!}
              f={figures[row.playerId]!}
              update={update}
              open={openId === row.playerId}
              setOpen={(o) => setOpenId(o ? row.playerId : null)}
              editing={editing?.id === row.playerId ? editing.what : null}
              setEditing={(what) => setEditing(what ? { id: row.playerId, what } : null)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function PayRow({
  row,
  d,
  f,
  update,
  open,
  setOpen,
  editing,
  setEditing,
}: {
  row: RosterRow;
  d: CollectionDraft;
  f: Figures;
  update: (playerId: number, patch: Partial<CollectionDraft>) => void;
  open: boolean;
  setOpen: (open: boolean) => void;
  editing: "amount" | "fee" | null;
  setEditing: (what: "amount" | "fee" | null) => void;
}) {
  const id = row.playerId;
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; y: number; start: number; moved: boolean; horizontal: boolean | null } | null>(null);
  // Set when a drag ends, so the click that follows it isn't taken as a tap.
  const justDragged = useRef(false);

  useEffect(() => {
    if (!dragging) setOffset(open ? -ACTIONS_W : 0);
  }, [open, dragging]);

  function onPointerDown(e: ReactPointerEvent) {
    drag.current = { x: e.clientX, y: e.clientY, start: offset, moved: false, horizontal: null };
  }
  function onPointerMove(e: ReactPointerEvent) {
    const g = drag.current;
    if (!g) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (g.horizontal === null && Math.abs(dx) + Math.abs(dy) > 8) {
      g.horizontal = Math.abs(dx) > Math.abs(dy);
      if (g.horizontal) {
        setDragging(true);
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      }
    }
    if (!g.horizontal) return;
    g.moved = true;
    setOffset(Math.max(-ACTIONS_W, Math.min(0, g.start + dx)));
  }
  function onPointerEnd() {
    const g = drag.current;
    drag.current = null;
    if (!g?.moved) return;
    justDragged.current = true;
    setTimeout(() => (justDragged.current = false), 50);
    setDragging(false);
    const shouldOpen = offset < -ACTIONS_W / 2;
    setOffset(shouldOpen ? -ACTIONS_W : 0);
    setOpen(shouldOpen);
  }

  /** Not paid → full amount by UPI → same amount by Cash → not paid. */
  function tapChip() {
    if (justDragged.current) return;
    if (open) return setOpen(false);
    if (f.collected > 0) {
      if (d.mode === "CASH") update(id, { collected: "", mode: "" });
      else update(id, { mode: "CASH" });
    } else if (f.owedBefore > 0) {
      update(id, { collected: String(f.owedBefore), mode: "UPI" });
    }
  }

  const feeChanged = f.due !== row.defaultMatchFee;
  const noFee = f.due === 0;

  let chipLabel: string;
  let chipClass: string;
  let chipTappable = true;
  if (f.collected > 0) {
    chipLabel = `${formatMoney(f.collected)} ${d.mode === "CASH" ? "Cash" : "UPI"}`;
    chipClass = d.mode === "CASH" ? "bg-ios-teal/12 text-ios-teal" : "bg-ios-blue/12 text-ios-blue";
  } else if (f.owedBefore > 0) {
    chipLabel = `Tap ${formatMoney(f.owedBefore)}`;
    chipClass = "border border-dashed border-black/20 bg-black/[0.04] text-label-secondary";
  } else if (noFee) {
    chipLabel = "No fee";
    chipClass = "bg-black/[0.05] text-label-secondary";
    chipTappable = false;
  } else {
    chipLabel = "From credit";
    chipClass = "bg-ios-green/12 text-[#248A3D]";
    chipTappable = false;
  }

  const action = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };

  return (
    <li className="relative">
      <div className="relative overflow-hidden">
        {/* Revealed by swiping the row left. */}
        <div className="absolute inset-y-0 right-0 flex" style={{ width: ACTIONS_W }} aria-hidden={!open}>
          <button
            type="button"
            tabIndex={open ? 0 : -1}
            onClick={action(() => setEditing("amount"))}
            className="flex-1 bg-ios-indigo text-[12px] font-semibold leading-tight text-white"
          >
            Other
            <br />
            amount
          </button>
          <button
            type="button"
            tabIndex={open ? 0 : -1}
            onClick={action(() => setEditing("fee"))}
            className="flex-1 bg-ios-gray text-[12px] font-semibold leading-tight text-white"
          >
            Change
            <br />
            fee
          </button>
          <button
            type="button"
            tabIndex={open ? 0 : -1}
            onClick={action(() =>
              update(id, { payable: noFee ? String(row.defaultMatchFee) : "0" }),
            )}
            className="flex-1 bg-ios-orange text-[12px] font-semibold leading-tight text-white"
          >
            {noFee ? (
              <>
                Charge
                <br />
                fee
              </>
            ) : (
              <>
                No
                <br />
                fee
              </>
            )}
          </button>
        </div>

        <div
          className={`relative flex touch-pan-y items-center gap-2.5 bg-surface px-4 py-2.5 ${
            dragging ? "" : "transition-transform duration-200"
          }`}
          style={{ transform: `translateX(${offset}px)` }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
        >
          <button
            type="button"
            onClick={() => !justDragged.current && setOpen(!open)}
            aria-expanded={open}
            aria-label={`More options for ${row.name}`}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <span
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ios-blue/12 text-[13px] font-semibold text-ios-blue"
              aria-hidden
            >
              {avatarLabel(row.name, row.jerseyNumber)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium">{row.name}</span>
              <span className="tnum block truncate text-[12px]">
                {f.balance > 0 ? (
                  <span className="text-ios-orange">{formatMoney(f.balance)} to pay</span>
                ) : f.balance < 0 ? (
                  <span className="text-[#248A3D]">
                    {formatMoney(-f.balance)} credit
                  </span>
                ) : (
                  <span className="text-[#248A3D]">Settled</span>
                )}
                {noFee ? (
                  <span className="text-label-secondary"> · no fee today</span>
                ) : feeChanged ? (
                  <span className="text-ios-indigo"> · fee {formatMoney(f.due)}</span>
                ) : null}
              </span>
            </span>
          </button>

          {chipTappable ? (
            <button
              type="button"
              onClick={tapChip}
              aria-label={`${row.name}: ${chipLabel}`}
              className={`btn btn-sm tnum w-[104px] shrink-0 whitespace-nowrap px-1 text-[13px] ${chipClass}`}
            >
              {chipLabel}
            </button>
          ) : (
            <span
              className={`btn btn-sm w-[104px] shrink-0 cursor-default whitespace-nowrap px-1 text-[13px] ${chipClass}`}
            >
              {chipLabel}
            </span>
          )}
        </div>
      </div>

      {editing === "amount" ? (
        <div className="flex items-center gap-2 bg-black/[0.03] py-2 pl-[62px] pr-2">
          <label htmlFor={`amt-${id}`} className="shrink-0 text-[12px] font-medium text-label-secondary">
            Received ₹
          </label>
          <input
            id={`amt-${id}`}
            type="number"
            inputMode="decimal"
            min={0}
            step="1"
            autoFocus
            placeholder="0"
            value={d.collected}
            onChange={(e) => {
              const collected = e.target.value;
              update(id, { collected, mode: d.mode === "" && num(collected) > 0 ? "UPI" : d.mode });
            }}
            className="input w-[5rem] shrink-0 px-2 py-1 text-right text-[16px] tnum"
          />
          <button
            type="button"
            onClick={() => update(id, { mode: d.mode === "CASH" ? "UPI" : "CASH" })}
            className={`btn btn-sm w-[58px] shrink-0 px-1 text-[12px] ${
              d.mode === "CASH" ? "bg-ios-teal/12 text-ios-teal" : "bg-ios-blue/12 text-ios-blue"
            }`}
          >
            {d.mode === "CASH" ? "Cash" : "UPI"}
          </button>
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => setEditing(null)}
            className="btn btn-sm shrink-0 px-2 text-[13px] text-ios-blue"
          >
            Done
          </button>
        </div>
      ) : editing === "fee" ? (
        <div className="flex items-center gap-2 bg-black/[0.03] py-2 pl-[62px] pr-2">
          <label htmlFor={`fee-${id}`} className="shrink-0 text-[12px] font-medium text-label-secondary">
            Fee ₹
          </label>
          <input
            id={`fee-${id}`}
            type="number"
            inputMode="decimal"
            min={0}
            step="1"
            autoFocus
            placeholder={String(row.defaultMatchFee)}
            value={d.payable}
            onChange={(e) => update(id, { payable: e.target.value })}
            className={`input w-[4.75rem] shrink-0 px-2 py-1 text-right text-[16px] tnum ${
              feeChanged ? "text-ios-indigo" : ""
            }`}
          />
          {feeChanged ? (
            <button
              type="button"
              onClick={() => update(id, { payable: String(row.defaultMatchFee) })}
              className="btn btn-sm shrink-0 px-1.5 text-[12px] text-ios-blue"
            >
              Reset
            </button>
          ) : null}
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => setEditing(null)}
            className="btn btn-sm shrink-0 px-2 text-[13px] text-ios-blue"
          >
            Done
          </button>
        </div>
      ) : null}
    </li>
  );
}
