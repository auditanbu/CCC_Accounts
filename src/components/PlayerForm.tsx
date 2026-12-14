"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import { createPlayerAction, updatePlayerAction } from "@/app/actions/players";
import { idleState } from "@/app/actions/types";
import { Field, FormMessage, SubmitButton } from "@/components/ui/Form";
import { PlusIcon } from "@/components/ui/Icons";
import { Sheet } from "@/components/ui/Sheet";
import { MATCH_FEE_OPTIONS } from "@/lib/constants";
import { formatMoney } from "@/lib/format";

export type PlayerValues = {
  id: number;
  name: string;
  jerseyNumber: number | null;
  mobileNumber: string | null;
  status: "ACTIVE" | "INACTIVE";
  defaultMatchFee: number;
  openingBalance: number;
};

function Fields({
  initial,
  fieldErrors,
  suggestedJersey,
}: {
  initial?: PlayerValues;
  fieldErrors: Record<string, string>;
  suggestedJersey?: number;
}) {
  // A string, not a number — so the amount field can be typed into freely
  // (cleared, mid-edit, etc.) without fighting a numeric state value.
  const [fee, setFee] = useState<string>(String(initial?.defaultMatchFee ?? MATCH_FEE_OPTIONS[0]));

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor="name" error={fieldErrors.name}>
          <input
            id="name"
            name="name"
            type="text"
            required
            maxLength={60}
            placeholder="Player name"
            defaultValue={initial?.name ?? ""}
            className="input"
          />
        </Field>

        <Field
          label="Jersey number"
          htmlFor="jerseyNumber"
          error={fieldErrors.jerseyNumber}
          hint="Optional — doesn't need to be unique."
        >
          <input
            id="jerseyNumber"
            name="jerseyNumber"
            type="number"
            inputMode="numeric"
            min={0}
            max={999}
            placeholder="7"
            defaultValue={initial?.jerseyNumber ?? suggestedJersey ?? ""}
            className="input"
          />
        </Field>

        <Field label="Mobile number" htmlFor="mobileNumber" error={fieldErrors.mobileNumber}>
          <input
            id="mobileNumber"
            name="mobileNumber"
            type="tel"
            inputMode="tel"
            maxLength={20}
            placeholder="98765 43210"
            defaultValue={initial?.mobileNumber ?? ""}
            className="input"
          />
        </Field>

        <Field label="Status" htmlFor="status" error={fieldErrors.status}>
          <select
            id="status"
            name="status"
            defaultValue={initial?.status ?? "ACTIVE"}
            className="select"
          >
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </Field>
      </div>

      <div>
        <span className="label">Default match fee ₹</span>
        <div className="flex gap-1 rounded-xl bg-black/[0.05] p-1">
          {MATCH_FEE_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setFee(String(option))}
              aria-pressed={Number(fee) === option}
              className={`flex-1 rounded-[9px] py-2 text-[14px] font-semibold transition-all ${
                Number(fee) === option
                  ? "bg-surface text-label shadow-sm"
                  : "text-label-secondary active:opacity-60"
              }`}
            >
              {formatMoney(option)}
            </button>
          ))}
        </div>
        <input
          type="number"
          inputMode="decimal"
          min={0}
          step="1"
          placeholder="Or enter a custom amount"
          value={fee}
          onChange={(e) => setFee(e.target.value)}
          name="defaultMatchFee"
          className="input mt-2"
        />
        <p className="mt-1.5 text-[12px] text-label-secondary">
          Filled in automatically when this player is picked for a match.
        </p>
      </div>

      <Field
        label="Opening balance ₹"
        htmlFor={`opening-${initial?.id ?? "new"}`}
        error={fieldErrors.openingBalance}
        hint="Carried over from the old ledger. Positive if they owe, negative if they've paid excess. Counts towards their pending total."
      >
        <input
          id={`opening-${initial?.id ?? "new"}`}
          name="openingBalance"
          type="number"
          inputMode="decimal"
          step="1"
          placeholder="0"
          defaultValue={initial?.openingBalance ?? ""}
          className="input"
        />
      </Field>
    </>
  );
}

/** Collapsible "add player" card shown at the top of the squad list. */
export function AddPlayerForm({ suggestedJersey }: { suggestedJersey?: number }) {
  const [state, action] = useActionState(createPlayerAction, idleState);
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn-primary w-full sm:w-auto">
        <PlusIcon width={18} height={18} strokeWidth={2.2} />
        Add player
      </button>
    );
  }

  return (
    <form ref={formRef} action={action} className="card-pad animate-fade-in-up space-y-4">
      <p className="section-title">New player</p>
      <Fields fieldErrors={state.fieldErrors ?? {}} suggestedJersey={suggestedJersey} />
      <FormMessage state={state} />
      <div className="flex gap-2">
        <SubmitButton className="btn-primary flex-1">Add to squad</SubmitButton>
        <button type="button" onClick={() => setOpen(false)} className="btn-secondary">
          Close
        </button>
      </div>
    </form>
  );
}

/**
 * Creates a player from inside another form — the roster editor, where
 * needing one is discovered mid-flow. Reports the new record back so the
 * caller can drop them straight onto the match sheet.
 */
export function NewPlayerButton({
  onCreated,
  suggestedJersey,
  variant = "button",
}: {
  onCreated: (player: {
    id: number;
    name: string;
    jerseyNumber: number | null;
    defaultMatchFee: number;
  }) => void;
  suggestedJersey?: number;
  /** "row" renders as a list row (e.g. appended after the last player), "tile"
   * as a square in the squad picker's grid, instead of a pill button. */
  variant?: "button" | "row" | "tile";
}) {
  const [state, action] = useActionState(createPlayerAction, idleState);
  const [open, setOpen] = useState(false);
  const handled = useRef<number | null>(null);

  useEffect(() => {
    if (state.ok && state.created && handled.current !== state.created.id) {
      handled.current = state.created.id;
      onCreated({
        id: state.created.id,
        name: state.created.name,
        jerseyNumber: state.created.jerseyNumber ?? null,
        defaultMatchFee: state.created.defaultMatchFee ?? 0,
      });
      setOpen(false);
    }
  }, [state, onCreated]);

  return (
    <>
      {variant === "tile" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex min-w-0 flex-col items-center rounded-2xl border-2 border-dashed border-ios-blue/40 px-1 pb-2 pt-2.5 text-ios-blue active:scale-[0.97]"
        >
          <span className="mb-1.5 grid h-11 w-11 place-items-center rounded-full bg-ios-blue/10">
            <PlusIcon width={20} height={20} strokeWidth={2.2} />
          </span>
          <span className="block w-full truncate text-center text-[12.5px] font-semibold">Add player</span>
        </button>
      ) : variant === "row" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex w-full items-center gap-3 text-left"
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ios-blue/10 text-ios-blue">
            <PlusIcon width={18} height={18} strokeWidth={2.2} />
          </span>
          <span className="text-[15px] font-medium text-ios-blue">Add player</span>
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="btn-tinted btn-sm">
          <PlusIcon width={15} height={15} strokeWidth={2.2} />
          Add player
        </button>
      )}

      {/*
        A nested <form> is invalid HTML, so this sheet is rendered by the
        caller outside its own form element — see RosterEditor.
      */}
      <Sheet open={open} onClose={() => setOpen(false)} title="New player">
        <form action={action} className="card-pad space-y-4">
          <Fields fieldErrors={state.fieldErrors ?? {}} suggestedJersey={suggestedJersey} />
          <FormMessage state={state} />
          <SubmitButton className="btn-primary w-full">Add to squad</SubmitButton>
        </form>
      </Sheet>
    </>
  );
}

export function EditPlayerForm({ player }: { player: PlayerValues }) {
  const [state, action] = useActionState(updatePlayerAction, idleState);

  return (
    <form action={action} className="card-pad space-y-4">
      <input type="hidden" name="id" value={player.id} />
      <p className="section-title">Player details</p>
      <Fields initial={player} fieldErrors={state.fieldErrors ?? {}} />
      <FormMessage state={state} />
      <SubmitButton className="btn-primary w-full sm:w-auto">Save changes</SubmitButton>
    </form>
  );
}
