"use client";

import { useState, useTransition } from "react";

import { closeMatchAction, reopenMatchAction } from "@/app/actions/matches";
import { Sheet } from "@/components/ui/Sheet";

/** "Close match" card for a settled match, or the closed notice with Reopen. */
export function CloseMatch({
  matchId,
  closedLabel,
}: {
  matchId: number;
  /** Set when the match is already closed, e.g. "Mon 14 Dec". */
  closedLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function run(fn: (id: number) => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    start(async () => {
      const res = await fn(matchId);
      if (res.ok) setOpen(false);
      else setError(res.error ?? "Something went wrong.");
    });
  }

  if (closedLabel) {
    return (
      <div className="card flex items-center justify-between gap-3 px-3.5 py-3">
        <span className="text-[13px] text-label-secondary">
          🔒 Closed on {closedLabel} · editing is locked
        </span>
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            if (window.confirm("Reopen this match for editing?")) run(reopenMatchAction);
          }}
          className="btn btn-sm px-3 text-[13px] text-ios-blue"
        >
          Reopen
        </button>
        {error ? <p role="alert" className="text-[12px] text-ios-red">{error}</p> : null}
      </div>
    );
  }

  return (
    <>
      <div className="card bg-ios-green/12 px-3.5 py-3.5">
        <p className="text-[15px] font-semibold text-[#248A3D]">✓ Everything is settled</p>
        <p className="mb-3 mt-0.5 text-[13px] text-label-secondary">
          Lock this match so nothing changes by mistake.
        </p>
        <button type="button" onClick={() => setOpen(true)} className="btn-success w-full">
          🔒 Close match
        </button>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title="Close this match?" closeLabel="Cancel">
        <div className="pb-16">
          <p className="mb-4 text-[14px] text-label-secondary">
            Squad, collection and expenses become read-only. You can reopen it any time.
          </p>
          {error ? <p role="alert" className="mb-3 text-[13px] font-medium text-ios-red">{error}</p> : null}
          <button
            type="button"
            disabled={pending}
            onClick={() => run(closeMatchAction)}
            className="btn-success w-full"
          >
            {pending ? "Closing…" : "🔒 Close match"}
          </button>
        </div>
      </Sheet>
    </>
  );
}
