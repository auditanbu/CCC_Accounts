"use client";

import Link from "next/link";
import { useState } from "react";

import { Sheet } from "@/components/ui/Sheet";
import { formatMoney } from "@/lib/format";

export type RemindPlayer = {
  playerId: number;
  name: string;
  amount: number;
  mobile: string | null;
};

/** Digits only, with India's 91 added to a plain 10-digit number. */
function waNumber(raw: string): string | null {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = d.slice(1);
  if (d.length === 10) d = `91${d}`;
  return d.length >= 11 && d.length <= 15 ? d : null;
}

/**
 * "Remind pending (N)": one WhatsApp message per player, ready to send.
 * Tapping a name opens WhatsApp with the text filled in; players with no
 * usable number are listed so it can be added.
 */
export function RemindButton({
  players,
  matchLabel,
}: {
  players: RemindPlayer[];
  /** e.g. "Mon 14 Dec's match vs Adyar Aces" */
  matchLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState<Set<number>>(new Set());

  if (players.length === 0) return null;

  const withNumber = players.filter((p) => p.mobile && waNumber(p.mobile));
  const without = players.filter((p) => !(p.mobile && waNumber(p.mobile)));

  const messageFor = (p: RemindPlayer) =>
    `Hi ${p.name}, ${formatMoney(p.amount)} is pending for ${matchLabel}. Please pay by UPI/cash. Thanks! – ESK`;

  function send(p: RemindPlayer) {
    const to = waNumber(p.mobile!)!;
    setSent((s) => new Set(s).add(p.playerId));
    window.open(`https://wa.me/${to}?text=${encodeURIComponent(messageFor(p))}`, "_blank", "noopener");
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn btn-sm w-full bg-[#25D366] px-3 text-[13px] font-semibold text-[#05260F] active:opacity-70"
      >
        Remind pending ({players.length})
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Remind pending players">
        <div className="pb-16">
        <p className="mb-3 text-[13px] text-label-secondary">
          Tap a name — WhatsApp opens with the message ready.
        </p>
        <ul className="list-group">
          {withNumber.map((p) => (
            <li key={p.playerId} className="list-row">
              <span className="min-w-0 flex-1 truncate text-[15px] font-medium">
                {p.name} · {formatMoney(p.amount)}
              </span>
              <button
                type="button"
                onClick={() => send(p)}
                className={
                  sent.has(p.playerId)
                    ? "btn btn-sm px-3 text-[13px] text-[#248A3D]"
                    : "btn btn-sm bg-[#25D366] px-3 text-[13px] font-semibold text-[#05260F]"
                }
              >
                {sent.has(p.playerId) ? "Sent ✓" : "Send ›"}
              </button>
            </li>
          ))}
        </ul>
        {without.length > 0 ? (
          <>
            <p className="mb-1.5 mt-4 px-1 text-[12px] font-semibold uppercase tracking-wide text-label-secondary">
              No mobile number ({without.length})
            </p>
            <ul className="list-group">
              {without.map((p) => (
                <li key={p.playerId} className="list-row">
                  <span className="min-w-0 flex-1 truncate text-[15px]">
                    {p.name} · {formatMoney(p.amount)}
                  </span>
                  <Link href={`/players/${p.playerId}`} className="text-[13px] font-medium text-ios-blue">
                    Add number
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        </div>
      </Sheet>
    </>
  );
}
