"use client";

import { useActionState, useEffect, useState } from "react";

import { addExpenseAction, deleteExpenseAction, deleteIncomeAction } from "@/app/actions/matches";
import { idleState } from "@/app/actions/types";
import { EmptyState } from "@/components/ui/Card";
import { ConfirmSubmit, FormMessage, SubmitButton } from "@/components/ui/Form";
import { PencilIcon, TrashIcon } from "@/components/ui/Icons";
import { Sheet } from "@/components/ui/Sheet";
import { CATEGORY_COLORS, EXPENSE_CATEGORIES, INCOME_CATEGORY } from "@/lib/constants";
import { formatMoney, round2 } from "@/lib/format";

export type ExpenseRow = { id: number; category: string; note: string | null; amount: number };

/** Expense buckets, then "Income" last — money in rides along with the
 * expenses rather than getting a section of its own. */
const CATEGORIES = [...EXPENSE_CATEGORIES, INCOME_CATEGORY] as const;

const TILES: Record<string, { icon: string; label: string; border: string }> = {
  "Ball fee": { icon: "🏏", label: "Ball", border: "border-ios-red" },
  "Ground fee": { icon: "🏟️", label: "Ground", border: "border-ios-green" },
  "Tournament fee": { icon: "🏆", label: "Tournament", border: "border-ios-indigo" },
  Water: { icon: "💧", label: "Water", border: "border-ios-teal" },
  Bakery: { icon: "🥐", label: "Bakery", border: "border-ios-orange" },
  Food: { icon: "🍱", label: "Food", border: "border-ios-pink" },
  "Fuel/Car": { icon: "⛽", label: "Fuel/Car", border: "border-ios-purple" },
  "Umpire Fee": { icon: "🧑‍⚖️", label: "Umpire", border: "border-ios-blue" },
  MoM: { icon: "🥇", label: "MoM", border: "border-ios-yellow" },
  Others: { icon: "➕", label: "Others", border: "border-ios-gray" },
  [INCOME_CATEGORY]: { icon: "💰", label: "Income", border: "border-ios-green" },
};

export function ExpenseSection({
  matchId,
  expenses,
  incomes = [],
  admin,
  lastAmounts = {},
}: {
  matchId: number;
  expenses: ExpenseRow[];
  /** Money received for the match — listed with the expenses, shown in green. */
  incomes?: ExpenseRow[];
  admin: boolean;
  /** What each category came to the last time it was used, for the "Last time" hint. */
  lastAmounts?: Record<string, number>;
}) {
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  // Bumped per opening, so each sheet starts from a clean form state.
  const [opened, setOpened] = useState(0);
  const canDelete = admin && editing;

  const rows = [
    ...expenses.map((e) => ({ ...e, income: false })),
    ...incomes.map((e) => ({ ...e, income: true })),
  ];

  // What's already entered for this match, per tile. Custom "Others" entries
  // are saved under their own name, so anything unknown counts as Others.
  const known = new Set<string>(EXPENSE_CATEGORIES);
  const usedByTile: Record<string, number> = {};
  for (const e of expenses) {
    const tile = known.has(e.category) ? e.category : "Others";
    usedByTile[tile] = round2((usedByTile[tile] ?? 0) + e.amount);
  }
  for (const e of incomes) {
    usedByTile[INCOME_CATEGORY] = round2((usedByTile[INCOME_CATEGORY] ?? 0) + e.amount);
  }

  function open(category: string) {
    setOpened((n) => n + 1);
    setAdding(category);
  }

  return (
    <div className="space-y-3">
      {admin ? (
        <>
          <p className="px-1 text-[11px] font-semibold uppercase tracking-wide text-label-secondary">
            Tap a category to add
          </p>
          <div className="grid grid-cols-4 gap-2">
            {CATEGORIES.map((c) => {
              const t = TILES[c]!;
              const used = usedByTile[c];
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => open(c)}
                  className={`flex min-w-0 flex-col items-center rounded-2xl border-[1.5px] bg-surface px-1 pb-2 pt-2.5 shadow-card outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-label-tertiary)] active:scale-[0.97] ${
                    used ? t.border : "border-transparent"
                  }`}
                >
                  <span className="text-[22px] leading-7" aria-hidden>
                    {t.icon}
                  </span>
                  <span className="mt-0.5 block w-full truncate text-center text-[11.5px] font-semibold tracking-tight">
                    {t.label}
                  </span>
                  <span
                    className={`tnum block text-[11px] ${
                      c === INCOME_CATEGORY ? "text-[#248A3D]" : "text-label-secondary"
                    }`}
                  >
                    {used ? `${c === INCOME_CATEGORY ? "+" : ""}${formatMoney(used)}` : " "}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      ) : null}

      {rows.length === 0 ? (
        admin ? null : (
          <EmptyState
            icon="🧾"
            title="No expenses recorded"
            description="Nothing has been spent on this match yet."
          />
        )
      ) : (
        <>
          {admin ? (
            <div className="flex items-center justify-between px-1 pt-1">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-label-secondary">
                Added · {rows.length}
              </p>
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="btn-secondary btn-sm"
              >
                {editing ? (
                  "Done"
                ) : (
                  <>
                    <PencilIcon width={15} height={15} />
                    Edit
                  </>
                )}
              </button>
            </div>
          ) : null}
          <ul className="list-group">
            {rows.map((e) => (
              <li key={`${e.income ? "i" : "e"}${e.id}`} className="list-row">
                <span
                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                    e.income ? "bg-ios-green" : (CATEGORY_COLORS[e.category] ?? "bg-ios-gray")
                  }`}
                  aria-hidden
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium">{e.category}</span>
                  {e.note ? (
                    <span className="block truncate text-[12px] text-label-secondary">{e.note}</span>
                  ) : null}
                </span>
                <span
                  className={`tnum shrink-0 text-[15px] font-semibold ${
                    e.income ? "text-[#248A3D]" : ""
                  }`}
                >
                  {e.income ? "+ " : ""}
                  {formatMoney(e.amount)}
                </span>
                {canDelete ? (
                  <form
                    action={e.income ? deleteIncomeAction : deleteExpenseAction}
                    className="shrink-0"
                  >
                    <input type="hidden" name="id" value={e.id} />
                    <ConfirmSubmit
                      message={`Delete the ${e.category} ${e.income ? "entry" : "expense"} of ${formatMoney(e.amount)}?`}
                      className="btn btn-sm -mr-1.5 px-1.5 text-label-tertiary hover:text-ios-red"
                    >
                      <TrashIcon width={17} height={17} />
                      <span className="sr-only">Delete {e.income ? "income" : "expense"}</span>
                    </ConfirmSubmit>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}

      {admin && adding ? (
        <AddSheet
          key={opened}
          matchId={matchId}
          category={adding}
          lastAmount={lastAmounts[adding]}
          onClose={() => setAdding(null)}
        />
      ) : null}
    </div>
  );
}

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "⌫"] as const;

function AddSheet({
  matchId,
  category,
  lastAmount,
  onClose,
}: {
  matchId: number;
  category: string;
  lastAmount?: number;
  onClose: () => void;
}) {
  const [state, action] = useActionState(addExpenseAction, idleState);
  const [amount, setAmount] = useState("");
  const t = TILES[category]!;
  const isIncome = category === INCOME_CATEGORY;
  const isOthers = category === "Others";
  const err = state.fieldErrors ?? {};

  useEffect(() => {
    if (state.ok) onClose();
  }, [state, onClose]);

  function press(k: (typeof KEYS)[number]) {
    setAmount((a) => {
      if (k === "⌫") return a.slice(0, -1);
      const next = (a + k).replace(/^0+(?=\d)/, "");
      return next.length > 7 ? a : next === "00" ? "0" : next;
    });
  }

  // A physical keyboard works too, on a laptop — unless a text field is
  // being typed in.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (/^\d$/.test(e.key)) press(e.key as (typeof KEYS)[number]);
      else if (e.key === "Backspace") press("⌫");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const value = Number(amount || "0");
  const name = isOthers ? "other expense" : category;

  return (
    <Sheet open onClose={onClose} title={`Add ${name}`} closeLabel="Cancel">
      <form action={action} className="space-y-3">
        <input type="hidden" name="matchId" value={matchId} />
        <input type="hidden" name="category" value={category} />
        <input type="hidden" name="amount" value={amount} />

        <div className="flex items-center gap-3">
          <span className="text-[28px]" aria-hidden>
            {t.icon}
          </span>
          <div className="min-w-0 flex-1">
            {lastAmount ? (
              <p className="text-[13px] text-label-secondary">
                Last time: {formatMoney(lastAmount)} ·{" "}
                <button
                  type="button"
                  onClick={() => setAmount(String(lastAmount))}
                  className="font-medium text-ios-blue"
                >
                  use {formatMoney(lastAmount)}
                </button>
              </p>
            ) : isIncome ? (
              <p className="text-[13px] text-label-secondary">Money received — adds to the balance.</p>
            ) : (
              <p className="text-[13px] text-label-secondary">Type the amount below.</p>
            )}
          </div>
        </div>

        <p
          className={`tnum text-center text-[42px] font-bold leading-tight ${
            value > 0 ? "" : "text-label-tertiary"
          } ${isIncome && value > 0 ? "text-[#248A3D]" : ""}`}
          aria-live="polite"
        >
          {formatMoney(value)}
        </p>
        {err.amount ? <p className="text-center text-[13px] text-ios-red">{err.amount}</p> : null}

        {isOthers ? (
          <div>
            <input
              name="customCategory"
              type="text"
              maxLength={60}
              required
              placeholder="What was it? e.g. Kit repair"
              aria-label="Describe it"
              className="input"
            />
            {err.customCategory ? (
              <p className="mt-1 text-[13px] text-ios-red">{err.customCategory}</p>
            ) : null}
          </div>
        ) : (
          <input type="hidden" name="customCategory" value="" />
        )}

        <input
          name="note"
          type="text"
          maxLength={200}
          placeholder={isIncome ? "Note — e.g. prize money, from whom" : "Note (optional) — who paid, receipt no."}
          aria-label="Note"
          className="input"
        />

        <div className="grid grid-cols-3 gap-2">
          {KEYS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => press(k)}
              aria-label={k === "⌫" ? "Delete digit" : k}
              className="rounded-xl bg-black/[0.06] py-3 text-[22px] font-medium active:bg-black/[0.12]"
            >
              {k}
            </button>
          ))}
        </div>

        <FormMessage state={state} />

        <SubmitButton
          className="btn-primary w-full"
          disabled={value <= 0}
          pendingLabel="Adding…"
        >
          Add {name} {value > 0 ? formatMoney(value) : ""}
        </SubmitButton>
      </form>
    </Sheet>
  );
}
