"use client";

import { GOTO_EVENT, type GotoDetail } from "@/app/matches/[id]/RosterEditor";
import { formatMoney } from "@/lib/format";

function goto(detail: GotoDetail) {
  window.dispatchEvent(new CustomEvent<GotoDetail>(GOTO_EVENT, { detail }));
}

function scrollTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

type Step = {
  key: string;
  label: string;
  value: string;
  done: boolean;
  onClick: () => void;
};

/**
 * Match day happens in a fixed order — squad, money in, money out, share —
 * so this bar shows where each stands and jumps straight to it. It sticks
 * under the app header, and the first step still open is outlined.
 */
export function MatchSteps({
  squadCount,
  pendingAmount,
  expenseCount,
  expenseTotal,
  showShare,
}: {
  squadCount: number;
  pendingAmount: number;
  expenseCount: number;
  expenseTotal: number;
  showShare: boolean;
}) {
  const steps: Step[] = [
    {
      key: "squad",
      label: "Squad",
      value: squadCount > 0 ? `✓ ${squadCount}` : "Pick XI",
      done: squadCount > 0,
      onClick: () => goto({ tab: "squad" }),
    },
    {
      key: "collection",
      label: "Collection",
      value: squadCount === 0 ? "—" : pendingAmount > 0 ? `${formatMoney(pendingAmount)} left` : "✓ Settled",
      done: squadCount > 0 && pendingAmount <= 0,
      onClick: () => goto({ tab: "collection" }),
    },
    {
      key: "expenses",
      label: "Expenses",
      value: expenseCount > 0 ? `✓ ${formatMoney(expenseTotal)}` : "Add",
      done: expenseCount > 0,
      onClick: () => scrollTo("expenses"),
    },
  ];
  if (showShare) {
    steps.push({ key: "share", label: "Share", value: "↗", done: false, onClick: () => scrollTo("share") });
  }
  // Share is an action, not a step to finish, so it never takes the outline.
  const current = steps.find((s) => s.key !== "share" && !s.done)?.key;

  return (
    <nav
      aria-label="Match steps"
      className="glass sticky top-14 z-20 -mx-4 -mt-5 flex gap-1.5 border-b border-black/[0.06] px-3 py-2"
    >
      {steps.map((s) => (
        <button
          key={s.key}
          type="button"
          onClick={s.onClick}
          aria-current={s.key === current ? "step" : undefined}
          className={`min-w-0 flex-1 rounded-xl px-1 py-1.5 text-center leading-tight active:opacity-60 ${
            s.key === current
              ? "bg-ios-orange/[0.14] ring-[1.5px] ring-inset ring-ios-orange"
              : "bg-black/[0.04]"
          }`}
        >
          <span className="block text-[11px] font-semibold text-label-secondary">{s.label}</span>
          <span
            className={`tnum block truncate text-[13px] font-bold ${
              s.key === current ? "text-ios-orange" : s.done ? "text-[#248A3D]" : "text-label"
            }`}
          >
            {s.value}
          </span>
        </button>
      ))}
    </nav>
  );
}

/** The orange "still to collect" line — opens Collection on the Pending filter. */
export function PendingLine({
  amount,
  players,
  interactive,
}: {
  amount: number;
  players: number;
  interactive: boolean;
}) {
  const text = (
    <>
      <span className="text-[14px] font-semibold text-ios-orange">
        {formatMoney(amount)} still to collect · {players} player{players === 1 ? "" : "s"}
      </span>
      {interactive ? <span className="font-bold text-ios-orange">›</span> : null}
    </>
  );
  const cls = "flex w-full items-center justify-between gap-3 bg-ios-orange/[0.08] px-4 py-3 text-left";
  return interactive ? (
    <button type="button" onClick={() => goto({ tab: "collection", filter: "pending" })} className={`${cls} active:opacity-60`}>
      {text}
    </button>
  ) : (
    <div className={cls}>{text}</div>
  );
}
