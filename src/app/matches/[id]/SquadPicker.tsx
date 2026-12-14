"use client";

import { NewPlayerButton } from "@/components/PlayerForm";
import { avatarLabel } from "@/lib/format";

import type { RosterRow } from "./RosterEditor";

type NewPlayer = { id: number; name: string; jerseyNumber: number | null; defaultMatchFee: number };

/**
 * Squad selection while editing: every player as a jersey tile, four to a
 * row, tap to pick. Last match's players come first, everyone else after.
 * Deliberately shows no money — this step is only about who's playing.
 */
export function SquadPicker({
  last,
  rest,
  isPresent,
  onToggle,
  lastMatchLabel,
  onNewPlayer,
  suggestedJersey,
}: {
  last: RosterRow[];
  rest: RosterRow[];
  isPresent: (playerId: number) => boolean;
  onToggle: (row: RosterRow, present: boolean) => void;
  lastMatchLabel?: string;
  onNewPlayer: (p: NewPlayer) => void;
  suggestedJersey: number;
}) {
  const all = [...last, ...rest];
  const selected = all.filter((r) => isPresent(r.playerId));

  function clearAll() {
    if (selected.length === 0) return;
    if (!window.confirm(`Unselect all ${selected.length} players?`)) return;
    for (const r of selected) onToggle(r, false);
  }

  const grid = (rows: RosterRow[], withAdd: boolean) => (
    <div className="grid grid-cols-4 gap-2">
      {rows.map((row) => {
        const on = isPresent(row.playerId);
        return (
          <button
            key={row.playerId}
            type="button"
            role="checkbox"
            aria-checked={on}
            onClick={() => onToggle(row, !on)}
            className={`relative flex min-w-0 flex-col items-center rounded-2xl border-2 px-1 pb-2 pt-2.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--color-label-tertiary)] active:scale-[0.97] ${
              on ? "border-ios-blue bg-ios-blue/12" : "border-transparent bg-surface shadow-card"
            }`}
          >
            {on ? (
              <span
                className="absolute right-1.5 top-1.5 grid h-[18px] w-[18px] place-items-center rounded-full bg-ios-blue text-[10px] font-black text-white"
                aria-hidden
              >
                ✓
              </span>
            ) : null}
            <span
              className={`mb-1.5 grid h-11 w-11 place-items-center rounded-full text-[17px] font-extrabold tnum ${
                on ? "bg-ios-blue text-white" : "bg-black/[0.06] text-label-secondary"
              }`}
              aria-hidden
            >
              {avatarLabel(row.name, row.jerseyNumber)}
            </span>
            <span
              className={`block w-full truncate text-center text-[12px] font-semibold tracking-tight ${
                on ? "text-label" : "text-label-secondary"
              }`}
            >
              {row.name}
            </span>
          </button>
        );
      })}
      {withAdd ? (
        <NewPlayerButton onCreated={onNewPlayer} suggestedJersey={suggestedJersey} variant="tile" />
      ) : null}
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 px-1">
        <p className="flex-1">
          <span className="tnum text-[24px] font-bold">{selected.length}</span>
          <span className="text-[15px] text-label-secondary"> selected</span>
        </p>
        {selected.length > 0 ? (
          <button
            type="button"
            onClick={clearAll}
            className="btn btn-sm bg-black/[0.05] px-3 text-[13px] text-label-secondary"
          >
            Clear
          </button>
        ) : null}
      </div>

      {last.length > 0 ? (
        <>
          <p className="px-1 text-[11px] font-semibold uppercase tracking-wide text-label-secondary">
            Played last match{lastMatchLabel ? ` · ${lastMatchLabel}` : ""}
          </p>
          {grid(last, false)}
          <p className="px-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-label-secondary">
            Other players
          </p>
        </>
      ) : null}
      {grid(rest, true)}
    </div>
  );
}
