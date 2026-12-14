import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ExpenseSection } from "@/app/matches/[id]/ExpenseSection";
import { CloseMatch } from "@/app/matches/[id]/CloseMatch";
import { MatchSteps, PendingLine } from "@/app/matches/[id]/MatchNav";
import { RosterEditor, type RosterRow } from "@/app/matches/[id]/RosterEditor";
import { MatchTypeBadge, ResultBadge } from "@/components/MatchCard";
import { ShareButton } from "@/components/ShareButton";
import { EmptyState, Section } from "@/components/ui/Card";
import { ChevronLeftIcon, PencilIcon } from "@/components/ui/Icons";
import { Money } from "@/components/ui/Money";
import { TEAM_NAME } from "@/lib/constants";
import { avatarLabel, formatDate, formatDateLong, formatMoney, formatTime, round2 } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import {
  getLastCategoryAmounts,
  getLastPlayedRosterIds,
  getMatchDetail,
  getPlayerPendings,
  getTeamBalance,
} from "@/lib/queries";
import { isAdmin } from "@/lib/session";
import { buildWhatsAppSummary } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const match = await prisma.match.findUnique({
    where: { id: Number(id) },
    select: { opponentTeam: true },
  });
  return { title: match ? `vs ${match.opponentTeam}` : "Match" };
}

export default async function MatchDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ edit?: string }>;
}) {
  const { id } = await params;
  const matchId = Number(id);
  if (!Number.isInteger(matchId)) notFound();
  const { edit } = await searchParams;

  const detail = await getMatchDetail(matchId);
  if (!detail) notFound();

  const { match, totals } = detail;

  const [admin, teamBalance, playerPendings, activePlayers, lastSquad, lastAmounts] =
    await Promise.all([
      isAdmin(),
      getTeamBalance(),
      getPlayerPendings(),
      prisma.player.findMany({
        where: { status: "ACTIVE" },
        orderBy: { jerseyNumber: "asc" },
      }),
      getLastPlayedRosterIds(matchId, match.date),
      getLastCategoryAmounts(matchId, match.date),
    ]);

  // Roster candidates: everyone currently active, plus anyone already on this
  // match sheet (so a since-retired player's record stays editable).
  const existingById = new Map(match.players.map((mp) => [mp.playerId, mp]));
  const candidates = [
    ...activePlayers,
    ...match.players.filter((mp) => mp.player.status !== "ACTIVE").map((mp) => mp.player),
  ];
  const pendingById = new Map(playerPendings.map((pp) => [pp.id, pp.pending]));
  const seen = new Set<number>();
  const rosterRows: RosterRow[] = candidates
    .filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)))
    .sort((a, b) => (a.jerseyNumber ?? Infinity) - (b.jerseyNumber ?? Infinity))
    .map((p) => {
      const mp = existingById.get(p.id);
      return {
        playerId: p.id,
        name: p.name,
        jerseyNumber: p.jerseyNumber,
        defaultMatchFee: p.defaultMatchFee,
        mobileNumber: p.mobileNumber,
        isPresent: mp?.isPresent ?? false,
        payableAmount: mp?.payableAmount ?? p.defaultMatchFee,
        collectedAmount: mp?.collectedAmount ?? 0,
        paymentMode: mp?.paymentMode ?? null,
        // Best available proxy for "when this collection entry was made" —
        // there's no dedicated paidAt field, so this is when the row was
        // last saved.
        collectedAt: mp?.updatedAt ? mp.updatedAt.toISOString() : null,
        outstanding: pendingById.get(p.id) ?? 0,
      };
    });

  const closed = match.closedAt !== null;
  // A closed match is read-only for everyone, admins included.
  const canEdit = admin && !closed;
  const present = match.players.filter((mp) => mp.isPresent);

  // Still to collect: every playing player's running balance, the same basis
  // the Collection tab's Pending filter uses — so this line and that list agree.
  const owing = rosterRows.filter((r) => r.isPresent && r.outstanding > 0);
  const pendingAmount = round2(owing.reduce((sum, r) => sum + r.outstanding, 0));

  const whatsappText = buildWhatsAppSummary({
    opponentTeam: match.opponentTeam,
    date: match.date,
    groundName: match.ground.name,
    cricheroesUrl: match.cricheroesUrl,
    matchCollection: totals.collection,
    matchIncome: totals.income,
    incomeItems: match.incomes.map((e) => ({
      category: e.category,
      note: e.note,
      amount: e.amount,
    })),
    matchExpenses: totals.expenses,
    expenseItems: match.expenses.map((e) => ({
      category: e.category,
      note: e.note,
      amount: e.amount,
    })),
    netAmount: totals.net,
    teamBalance,
    pendings: playerPendings.map((p) => ({ name: p.name, pending: p.pending })),
  });

  return (
    <div className="space-y-7">
      {canEdit ? (
        <MatchSteps
          squadCount={present.length}
          pendingAmount={pendingAmount}
          expenseCount={match.expenses.length + match.incomes.length}
          expenseTotal={totals.expenses}
          showShare
        />
      ) : null}

      {/* Header */}
      <div>
        <Link
          href="/matches"
          className="mb-2 inline-flex items-center gap-1 text-[14px] font-medium text-ios-blue"
        >
          <ChevronLeftIcon width={16} height={16} />
          Matches
        </Link>

        <div>
          <div className="min-w-0">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <MatchTypeBadge type={match.matchType} />
              {match.matchNumber ? (
                <span className="badge bg-black/[0.05] text-label-secondary">
                  Match {match.matchNumber}
                </span>
              ) : null}
              <span className="badge bg-black/[0.05] text-label-secondary">
                {match.overs} overs
              </span>
              {closed ? <span className="badge bg-ios-orange/12 text-ios-orange">🔒 Closed</span> : null}
              </div>
              {admin ? (
            <div className="flex shrink-0 items-center gap-2">
              <ShareButton text={whatsappText} compact />
              {canEdit ? (
                <Link href={`/matches/${match.id}/edit`} className="btn-secondary btn-sm">
                  <PencilIcon width={15} height={15} />
                  Edit
                </Link>
              ) : null}
            </div>
              ) : null}
            </div>
            <h1 className="page-title">
              {TEAM_NAME} <span className="text-label-tertiary">vs</span> {match.opponentTeam}
            </h1>
            <p className="mt-1.5 text-[14px] text-label-secondary">
              {formatDateLong(match.date)} · {formatTime(match.date)}
            </p>
            <p className="text-[14px] text-label-secondary">
              🏟 {match.ground.name}
              {match.ground.location ? `, ${match.ground.location}` : ""}
              {match.ground.googleMapUrl ? (
                <>
                  {" · "}
                  <a
                    href={match.ground.googleMapUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-ios-blue"
                  >
                    Directions
                  </a>
                </>
              ) : null}
            </p>
            {match.tournament ? (
              <p className="mt-0.5 text-[14px] text-ios-indigo">🏆 {match.tournament.name}</p>
            ) : null}
            {match.result ? (
              <p className="mt-2 flex flex-wrap items-center gap-2 text-[14px]">
                <ResultBadge result={match.result} />
                {match.ourScore || match.opponentScore ? (
                  <span className="text-label-secondary">
                    {TEAM_NAME} {match.ourScore ?? "—"} · {match.opponentTeam}{" "}
                    {match.opponentScore ?? "—"}
                  </span>
                ) : null}
              </p>
            ) : null}
          </div>

        </div>

        {match.tossWonBy || match.cricheroesUrl || match.notes ? (
          <details className="group card mt-3.5">
            <summary className="flex cursor-pointer list-none items-center justify-between px-3.5 py-3 text-[15px] font-semibold">
              Match info
              <span className="text-[13px] font-normal text-label-secondary group-open:hidden">
                {[match.tossWonBy && "Toss", match.cricheroesUrl && "Cricheroes", match.notes && "Notes"]
                  .filter(Boolean)
                  .join(" · ")}{" "}
                ▾
              </span>
              <span className="hidden text-[13px] font-normal text-label-secondary group-open:inline">▴</span>
            </summary>
            <div className="space-y-2 border-t border-separator/70 px-3.5 py-3 text-[14px]">
              {match.tossWonBy ? (
                <p className="text-label-secondary">
                  🪙 {match.tossWonBy === "US" ? TEAM_NAME : match.opponentTeam} won the toss
                  {match.tossDecision
                    ? `, chose to ${match.tossDecision === "BAT" ? "bat" : "bowl"}`
                    : ""}
                </p>
              ) : null}
              {match.cricheroesUrl ? (
                <a
                  href={match.cricheroesUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block font-medium text-ios-blue"
                >
                  View full scorecard on Cricheroes ↗
                </a>
              ) : null}
              {match.notes ? (
                <p className="leading-relaxed text-label-secondary">{match.notes}</p>
              ) : null}
            </div>
          </details>
        ) : null}
      </div>

      {/* Match money: in, out, net — and what's still to come in */}
      <div className="card overflow-hidden">
        <div
          className={`grid divide-x divide-separator/70 ${totals.income > 0 ? "grid-cols-4" : "grid-cols-3"}`}
        >
          <div className="px-2 py-3 text-center">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-label-secondary">
              Collected
            </p>
            <p className="mt-1 text-[16px] font-bold">
              <Money value={totals.collection} />
            </p>
          </div>
          <div className="px-2 py-3 text-center">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-label-secondary">
              Spent
            </p>
            <p className="mt-1 text-[16px] font-bold">
              <Money value={totals.expenses} />
            </p>
          </div>
          {totals.income > 0 ? (
            <div className="px-2 py-3 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-label-secondary">
                Income
              </p>
              <p className="mt-1 text-[16px] font-bold">
                <Money value={totals.income} tone="positive" />
              </p>
            </div>
          ) : null}
          <div className="px-2 py-3 text-center">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-label-secondary">
              Net
            </p>
            <p className="mt-1 text-[16px] font-bold">
              <Money value={totals.net} tone="ledger" />
            </p>
          </div>
        </div>
        {pendingAmount > 0 ? (
          <PendingLine amount={pendingAmount} players={owing.length} interactive={canEdit} />
        ) : null}
      </div>

      {admin && closed ? (
        <CloseMatch matchId={match.id} closedLabel={formatDateLong(match.closedAt!).split(" ").slice(0, 3).join(" ")} />
      ) : canEdit && present.length > 0 && owing.length === 0 ? (
        <CloseMatch matchId={match.id} />
      ) : null}

      {/* Squad */}
      <Section title={canEdit ? "Squad" : `Playing XI · ${present.length}`}>
        {canEdit ? (
          rosterRows.length === 0 ? (
            <EmptyState
              icon="👥"
              title="No active players"
              description="Add players to the squad first."
              action={
                <Link href="/players" className="btn-tinted btn-sm">
                  Manage squad
                </Link>
              }
            />
          ) : (
            <RosterEditor
              matchId={match.id}
              rows={rosterRows}
              lastMatchPlayerIds={lastSquad?.playerIds ?? []}
              lastMatchLabel={
                lastSquad
                  ? `vs ${lastSquad.opponentTeam} · ${formatDate(lastSquad.date)}`
                  : undefined
              }
              forceEdit={edit === "1"}
              matchLabel={`${formatDateLong(match.date).split(" ").slice(0, 3).join(" ")}'s match vs ${match.opponentTeam}`}
            />
          )
        ) : present.length === 0 ? (
          <EmptyState
            icon="👥"
            title="Squad not published"
            description="The playing XI hasn't been recorded for this match yet."
          />
        ) : (
          <ul className="list-group">
            {[...present]
              .sort((a, b) => a.player.name.localeCompare(b.player.name))
              .map((mp) => {
              const due = mp.payableAmount - mp.collectedAmount;
              return (
                <li key={mp.id} className="list-row">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ios-blue/12 text-[13px] font-semibold text-ios-blue">
                    {avatarLabel(mp.player.name, mp.player.jerseyNumber)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium">
                      {mp.player.name}
                    </span>
                    <span className="block text-[12px] text-label-secondary">
                      {mp.player.jerseyNumber !== null ? `#${mp.player.jerseyNumber}` : ""}
                      {mp.paymentMode
                        ? `${mp.player.jerseyNumber !== null ? " · " : ""}paid by ${mp.paymentMode === "UPI" ? "UPI" : "cash"}`
                        : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="tnum block text-[14px] font-semibold">
                      {formatMoney(mp.collectedAmount)}
                      <span className="font-normal text-label-tertiary">
                        {" "}
                        / {formatMoney(mp.payableAmount)}
                      </span>
                    </span>
                    {due > 0 ? (
                      <span className="text-[12px] font-medium text-ios-orange">
                        {formatMoney(due)} due
                      </span>
                    ) : (
                      <span className="text-[12px] font-medium text-ios-green">
                        {mp.collectedAmount > 0 ? "Settled" : "₹0 due"}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      {/* Expenses */}
      <div id="expenses" className="scroll-mt-32">
      <Section title={`Expenses · ${formatMoney(totals.expenses)}`}>
        <ExpenseSection
          matchId={match.id}
          expenses={match.expenses}
          incomes={match.incomes}
          admin={canEdit}
          lastAmounts={lastAmounts}
        />
      </Section>
      </div>

      {/* WhatsApp export */}
      {admin ? (
        <div id="share" className="scroll-mt-32">
          <Section title="Share">
            <div className="card-pad">
              <ShareButton text={whatsappText} />
            </div>
          </Section>
        </div>
      ) : null}
    </div>
  );
}
