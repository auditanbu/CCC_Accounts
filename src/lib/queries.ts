import "server-only";

import type { MatchResult } from "@/components/MatchCard";
import { prisma } from "@/lib/prisma";
import { INCOME_CATEGORY, TOURNAMENT_FEE_CATEGORY } from "@/lib/constants";
import { istParts, round2 } from "@/lib/format";
import { isTournamentCompleted } from "@/lib/tournaments";

/* ------------------------------------------------------------------ */
/* Time helpers                                                        */
/* ------------------------------------------------------------------ */

/**
 * A match belongs to "played" or "upcoming" purely by its date, with the
 * boundary at midnight IST — a match earlier today still counts as played.
 */
export function startOfTodayIST(): Date {
  const p = istParts(new Date());
  const pad = (n: number) => String(n).padStart(2, "0");
  // IST is UTC+5:30, so midnight IST is 18:30 UTC the previous day.
  return new Date(`${p.year}-${pad(p.month)}-${pad(p.day)}T00:00:00+05:30`);
}

/* ------------------------------------------------------------------ */
/* Team-wide totals                                                    */
/* ------------------------------------------------------------------ */

export type TeamSummary = {
  totalPayable: number;
  totalCollected: number;
  totalExpenses: number;
  /** Other money in for matches — prize money, sponsorship and so on. */
  totalIncome: number;
  /** Collections plus income minus expenses — cash the team actually holds. */
  teamBalance: number;
  /** Everything still owed by players across every match. */
  totalPending: number;
  matchesPlayed: number;
  upcomingCount: number;
  activePlayers: number;
};

export async function getTeamSummary(): Promise<TeamSummary> {
  const today = startOfTodayIST();

  const [
    playerAgg,
    expenseAgg,
    incomeAgg,
    playedCount,
    upcomingCount,
    activePlayers,
    openingAgg,
  ] = await Promise.all([
      prisma.matchPlayer.aggregate({
        _sum: { payableAmount: true, collectedAmount: true },
      }),
      prisma.matchExpense.aggregate({ _sum: { amount: true } }),
      prisma.matchIncome.aggregate({ _sum: { amount: true } }),
      prisma.match.count({ where: { date: { lt: today } } }),
      prisma.match.count({ where: { date: { gte: today } } }),
      prisma.player.count({ where: { status: "ACTIVE" } }),
      prisma.player.aggregate({ _sum: { openingBalance: true } }),
    ]);

  const totalPayable = round2(playerAgg._sum.payableAmount ?? 0);
  const totalCollected = round2(playerAgg._sum.collectedAmount ?? 0);
  const totalExpenses = round2(expenseAgg._sum.amount ?? 0);
  const totalIncome = round2(incomeAgg._sum.amount ?? 0);
  const totalOpening = round2(openingAgg._sum.openingBalance ?? 0);

  return {
    totalPayable,
    totalCollected,
    totalExpenses,
    totalIncome,
    // Brought-forward balances are money owed, not money held, so they move
    // the pending figure but never the team's cash balance.
    teamBalance: round2(totalCollected + totalIncome - totalExpenses),
    totalPending: round2(totalOpening + totalPayable - totalCollected),
    matchesPlayed: playedCount,
    upcomingCount,
    activePlayers,
  };
}

/** Formula 2: total collected + other income across all matches − total expenses. */
export async function getTeamBalance(): Promise<number> {
  const [collected, income, expenses] = await Promise.all([
    prisma.matchPlayer.aggregate({ _sum: { collectedAmount: true } }),
    prisma.matchIncome.aggregate({ _sum: { amount: true } }),
    prisma.matchExpense.aggregate({ _sum: { amount: true } }),
  ]);
  return round2(
    (collected._sum.collectedAmount ?? 0) +
      (income._sum.amount ?? 0) -
      (expenses._sum.amount ?? 0),
  );
}

/* ------------------------------------------------------------------ */
/* Player pendings                                                     */
/* ------------------------------------------------------------------ */

export type PlayerPending = {
  id: number;
  name: string;
  jerseyNumber: number | null;
  mobileNumber: string | null;
  status: "ACTIVE" | "INACTIVE";
  defaultMatchFee: number;
  /** Balance carried in from the old ledger. Positive = owes. */
  openingBalance: number;
  matchesPlayed: number;
  totalPayable: number;
  totalCollected: number;
  /**
   * Formula 1, plus anything brought forward:
   * opening + payable − collected. Negative means the player is in credit.
   */
  pending: number;
};

/**
 * Formula 1, for everyone at once. One groupBy instead of N queries so the
 * dashboard stays fast as the season grows.
 */
export async function getPlayerPendings(): Promise<PlayerPending[]> {
  const [players, grouped] = await Promise.all([
    prisma.player.findMany({ orderBy: [{ status: "asc" }, { jerseyNumber: "asc" }] }),
    prisma.matchPlayer.groupBy({
      by: ["playerId"],
      _sum: { payableAmount: true, collectedAmount: true },
      _count: { _all: true },
      where: { isPresent: true },
    }),
  ]);

  // Absent rows carry payable 0 / collected 0, but a correction could still be
  // recorded against one, so total money separately from the appearance count.
  const money = await prisma.matchPlayer.groupBy({
    by: ["playerId"],
    _sum: { payableAmount: true, collectedAmount: true },
  });

  const appearances = new Map(grouped.map((g) => [g.playerId, g._count._all]));
  const sums = new Map(money.map((g) => [g.playerId, g._sum]));

  return players.map((p) => {
    const s = sums.get(p.id);
    const totalPayable = round2(s?.payableAmount ?? 0);
    const totalCollected = round2(s?.collectedAmount ?? 0);
    return {
      id: p.id,
      name: p.name,
      jerseyNumber: p.jerseyNumber,
      mobileNumber: p.mobileNumber,
      status: p.status,
      defaultMatchFee: p.defaultMatchFee,
      openingBalance: round2(p.openingBalance),
      matchesPlayed: appearances.get(p.id) ?? 0,
      totalPayable,
      totalCollected,
      pending: round2(p.openingBalance + totalPayable - totalCollected),
    };
  });
}

/** Only those who actually owe money, biggest debt first. */
export async function getOutstandingPlayers(): Promise<PlayerPending[]> {
  const all = await getPlayerPendings();
  return all.filter((p) => p.pending > 0).sort((a, b) => b.pending - a.pending);
}

export async function getPlayerLedger(playerId: number) {
  const player = await prisma.player.findUnique({
    where: { id: playerId },
    include: {
      matchPlayers: {
        include: { match: { include: { ground: true, tournament: true } } },
        orderBy: { match: { date: "desc" } },
      },
    },
  });
  if (!player) return null;

  const totalPayable = round2(
    player.matchPlayers.reduce((sum, mp) => sum + mp.payableAmount, 0),
  );
  const totalCollected = round2(
    player.matchPlayers.reduce((sum, mp) => sum + mp.collectedAmount, 0),
  );

  return {
    player,
    rows: player.matchPlayers,
    totalPayable,
    totalCollected,
    openingBalance: round2(player.openingBalance),
    pending: round2(player.openingBalance + totalPayable - totalCollected),
    matchesPlayed: player.matchPlayers.filter((mp) => mp.isPresent).length,
  };
}

/* ------------------------------------------------------------------ */
/* Matches                                                             */
/* ------------------------------------------------------------------ */

export type MatchTotals = {
  collection: number;
  payable: number;
  pending: number;
  /** Other money in for this fixture — prize money, sponsorship and so on. */
  income: number;
  expenses: number;
  /** Formula 3: collection + income − expenses for this fixture alone. */
  net: number;
  presentCount: number;
};

export function computeMatchTotals(match: {
  players: { payableAmount: number; collectedAmount: number; isPresent: boolean }[];
  expenses: { amount: number }[];
  incomes: { amount: number }[];
}): MatchTotals {
  const collection = round2(match.players.reduce((s, p) => s + p.collectedAmount, 0));
  const payable = round2(match.players.reduce((s, p) => s + p.payableAmount, 0));
  const expenses = round2(match.expenses.reduce((s, e) => s + e.amount, 0));
  const income = round2(match.incomes.reduce((s, e) => s + e.amount, 0));
  return {
    collection,
    payable,
    pending: round2(payable - collection),
    income,
    expenses,
    net: round2(collection + income - expenses),
    presentCount: match.players.filter((p) => p.isPresent).length,
  };
}

const matchListInclude = {
  ground: true,
  tournament: true,
  players: { select: { payableAmount: true, collectedAmount: true, isPresent: true } },
  expenses: { select: { amount: true } },
  incomes: { select: { amount: true } },
} as const;

export async function getMatchesSplit(tournamentId?: number) {
  const today = startOfTodayIST();
  const tournamentFilter = tournamentId ? { tournamentId } : {};
  const [played, upcoming] = await Promise.all([
    prisma.match.findMany({
      where: { date: { lt: today }, ...tournamentFilter },
      include: matchListInclude,
      orderBy: { date: "desc" },
    }),
    prisma.match.findMany({
      where: { date: { gte: today }, ...tournamentFilter },
      include: matchListInclude,
      orderBy: { date: "asc" },
    }),
  ]);
  return {
    played: played.map((m) => ({ ...m, totals: computeMatchTotals(m) })),
    upcoming: upcoming.map((m) => ({ ...m, totals: computeMatchTotals(m) })),
  };
}

export async function getRecentMatches(limit = 5) {
  const today = startOfTodayIST();
  const matches = await prisma.match.findMany({
    where: { date: { lt: today } },
    include: matchListInclude,
    orderBy: { date: "desc" },
    take: limit,
  });
  return matches.map((m) => ({ ...m, totals: computeMatchTotals(m) }));
}

export async function getUpcomingMatches(limit = 5) {
  const today = startOfTodayIST();
  const matches = await prisma.match.findMany({
    where: { date: { gte: today } },
    include: { ground: true, tournament: true },
    orderBy: { date: "asc" },
    take: limit,
  });
  return matches;
}

export type LastMatchSquad = { playerIds: number[]; opponentTeam: string; date: Date } | null;

/**
 * Playing XI of the most recent match before this one that actually has a
 * squad recorded — lets the roster editor put whoever turned out last time at
 * the top. Measured from this match's own date (not today), so it still works
 * when the previous game was played today, and it skips fixtures whose squad
 * was never filled in.
 */
export async function getLastPlayedRosterIds(
  excludeMatchId: number,
  before: Date,
): Promise<LastMatchSquad> {
  const last = await prisma.match.findFirst({
    where: {
      id: { not: excludeMatchId },
      date: { lt: before },
      players: { some: { isPresent: true } },
    },
    orderBy: { date: "desc" },
    include: { players: { where: { isPresent: true }, select: { playerId: true } } },
  });
  if (!last) return null;
  return {
    playerIds: last.players.map((p) => p.playerId),
    opponentTeam: last.opponentTeam,
    date: last.date,
  };
}

/**
 * What each expense category (and "Income") came to the last time it was
 * used, on any match before this one — the "Last time: ₹80" hint when
 * adding an expense. Several lines of one category on that match are summed.
 */
export async function getLastCategoryAmounts(
  excludeMatchId: number,
  before: Date,
): Promise<Record<string, number>> {
  const where = { matchId: { not: excludeMatchId }, match: { date: { lt: before } } };
  const select = { category: true, amount: true, matchId: true, match: { select: { date: true } } };
  const [expenses, incomes] = await Promise.all([
    prisma.matchExpense.findMany({ where, select, orderBy: { match: { date: "desc" } }, take: 300 }),
    prisma.matchIncome.findMany({ where, select, orderBy: { match: { date: "desc" } }, take: 50 }),
  ]);

  const out: Record<string, number> = {};
  const fromMatch: Record<string, number> = {};
  const take = (category: string, amount: number, matchId: number) => {
    if (!(category in fromMatch)) fromMatch[category] = matchId;
    if (fromMatch[category] === matchId) out[category] = (out[category] ?? 0) + amount;
  };
  for (const e of expenses) take(e.category, e.amount, e.matchId);
  // Every income line counts under the one "Income" tile.
  for (const e of incomes) take(INCOME_CATEGORY, e.amount, e.matchId);
  return out;
}

export async function getMatchDetail(matchId: number) {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: {
      ground: true,
      tournament: true,
      expenses: { orderBy: { id: "asc" } },
      incomes: { orderBy: { id: "asc" } },
      players: {
        include: { player: true },
        orderBy: [{ isPresent: "desc" }, { player: { jerseyNumber: "asc" } }],
      },
    },
  });
  if (!match) return null;
  return { match, totals: computeMatchTotals(match) };
}

/** Every opponent team name played before, most recent first — powers the
 * autocomplete on the match form so a repeat fixture doesn't need retyping. */
export async function getDistinctOpponentNames(): Promise<string[]> {
  const matches = await prisma.match.findMany({
    select: { opponentTeam: true },
    distinct: ["opponentTeam"],
    orderBy: { date: "desc" },
  });
  return matches.map((m) => m.opponentTeam);
}

/* ------------------------------------------------------------------ */
/* Tournaments                                                         */
/* ------------------------------------------------------------------ */

/** One fixture inside a tournament, for the card's unfoldable panels. */
export type TournamentMatchRow = {
  id: number;
  date: Date;
  matchNumber: number | null;
  opponentTeam: string;
  result: MatchResult | null;
  ourScore: string | null;
  opponentScore: string | null;
  /** Tournament-fee expenses booked against this match. */
  feePaid: number;
};

export type TournamentOutstanding = {
  id: number;
  name: string;
  overs: number;
  totalFee: number;
  /** Sum of "Tournament fee" expenses booked against this tournament's matches. */
  feePaid: number;
  /** Formula 4: totalFee − feePaid. */
  outstanding: number;
  matchCount: number;
  totalMatches: number | null;
  grounds: { id: number; name: string; location: string | null }[];
  collection: number;
  income: number;
  expenses: number;
  net: number;
  /** Fixture-by-fixture detail, in playing order. */
  matches: TournamentMatchRow[];
};

export async function getTournamentOutstandings(): Promise<TournamentOutstanding[]> {
  const tournaments = await prisma.tournament.findMany({
    include: {
      grounds: { select: { id: true, name: true, location: true } },
      matches: {
        include: {
          players: { select: { collectedAmount: true } },
          expenses: { select: { amount: true, category: true } },
          incomes: { select: { amount: true } },
        },
      },
    },
    orderBy: { name: "asc" },
  });

  return tournaments.map((t) => {
    let feePaid = 0;
    let collection = 0;
    let expenses = 0;
    let income = 0;
    const matchRows: TournamentMatchRow[] = [];

    for (const match of t.matches) {
      for (const p of match.players) collection += p.collectedAmount;
      for (const i of match.incomes) income += i.amount;
      let matchFee = 0;
      for (const e of match.expenses) {
        expenses += e.amount;
        if (e.category === TOURNAMENT_FEE_CATEGORY) matchFee += e.amount;
      }
      feePaid += matchFee;
      matchRows.push({
        id: match.id,
        date: match.date,
        matchNumber: match.matchNumber,
        opponentTeam: match.opponentTeam,
        result: match.result,
        ourScore: match.ourScore,
        opponentScore: match.opponentScore,
        feePaid: round2(matchFee),
      });
    }

    // Playing order: by fixture number where the tournament numbers its
    // matches, falling back to date for any fixture recorded without one.
    matchRows.sort((a, b) => {
      if (a.matchNumber != null && b.matchNumber != null) return a.matchNumber - b.matchNumber;
      if (a.matchNumber != null) return -1;
      if (b.matchNumber != null) return 1;
      return a.date.getTime() - b.date.getTime();
    });

    return {
      id: t.id,
      name: t.name,
      overs: t.overs,
      totalFee: round2(t.totalFee),
      feePaid: round2(feePaid),
      outstanding: round2(t.totalFee - feePaid),
      /** Fixtures actually recorded against this tournament. */
      matchCount: t.matches.length,
      /** Fixtures it is scheduled to have, when known. */
      totalMatches: t.totalMatches,
      grounds: t.grounds,
      collection: round2(collection),
      income: round2(income),
      expenses: round2(expenses),
      net: round2(collection + income - expenses),
      matches: matchRows,
    };
  });
}

export type TournamentOptionRow = {
  id: number;
  name: string;
  overs: number;
  groundIds: number[];
  /** The fixture number a new match against this tournament should take. */
  nextMatchNumber: number;
};

/**
 * Tournaments offered in the match form's picker. Completed ones are left
 * out — every fixture is already recorded, so no new match belongs to them.
 *
 * `keepId` forces one tournament back into the list regardless: a match
 * already attached to a since-completed tournament still has to show it
 * when edited, otherwise saving the form would silently move the match off
 * that tournament.
 */
export async function getTournamentOptions(
  keepId?: number | null,
): Promise<TournamentOptionRow[]> {
  const tournaments = await prisma.tournament.findMany({
    orderBy: { name: "asc" },
    include: {
      // The form narrows its ground list to the venues of the chosen tournament.
      grounds: { select: { id: true } },
      matches: { select: { matchNumber: true } },
    },
  });

  return tournaments
    .filter(
      (t) =>
        t.id === keepId ||
        !isTournamentCompleted({ totalMatches: t.totalMatches, matchCount: t.matches.length }),
    )
    .map((t) => {
      // Usually the two agree. They part company when a fixture was recorded
      // without a number (count runs ahead) or when fixtures were entered out
      // of order (the highest number runs ahead); the larger of the two is the
      // one that doesn't collide with a number already taken.
      const highest = t.matches.reduce((max, m) => Math.max(max, m.matchNumber ?? 0), 0);
      return {
        id: t.id,
        name: t.name,
        overs: t.overs,
        groundIds: t.grounds.map((g) => g.id),
        nextMatchNumber: Math.max(highest, t.matches.length) + 1,
      };
    });
}

/* ------------------------------------------------------------------ */
/* Grounds                                                             */
/* ------------------------------------------------------------------ */

export type GroundMatchRow = {
  id: number;
  date: Date;
  opponentTeam: string;
  result: MatchResult | null;
  ourScore: string | null;
  opponentScore: string | null;
  /** Null for a practice game, which belongs to no tournament. */
  tournamentName: string | null;
  /** Fixture still to be played — decided here so the server and the browser
      can't disagree about where "today" falls. */
  upcoming: boolean;
};

export type GroundWithMatches = {
  id: number;
  name: string;
  location: string | null;
  googleMapUrl: string | null;
  /** Every fixture at this venue, most recent first. */
  matches: GroundMatchRow[];
};

export async function getGroundsWithMatches(): Promise<GroundWithMatches[]> {
  const grounds = await prisma.ground.findMany({
    orderBy: { name: "asc" },
    include: {
      matches: {
        orderBy: { date: "desc" },
        select: {
          id: true,
          date: true,
          opponentTeam: true,
          result: true,
          ourScore: true,
          opponentScore: true,
          tournament: { select: { name: true } },
        },
      },
    },
  });

  const today = startOfTodayIST();

  return grounds.map((g) => ({
    id: g.id,
    name: g.name,
    location: g.location,
    googleMapUrl: g.googleMapUrl,
    matches: g.matches.map((m) => ({
      id: m.id,
      date: m.date,
      opponentTeam: m.opponentTeam,
      result: m.result,
      ourScore: m.ourScore,
      opponentScore: m.opponentScore,
      tournamentName: m.tournament?.name ?? null,
      upcoming: m.date >= today,
    })),
  }));
}

/* ------------------------------------------------------------------ */
/* Expense breakdown                                                   */
/* ------------------------------------------------------------------ */

export async function getExpenseBreakdown(): Promise<{ category: string; amount: number }[]> {
  const grouped = await prisma.matchExpense.groupBy({
    by: ["category"],
    _sum: { amount: true },
    orderBy: { _sum: { amount: "desc" } },
  });
  return grouped.map((g) => ({ category: g.category, amount: round2(g._sum.amount ?? 0) }));
}

export async function getIncomeBreakdown(): Promise<{ category: string; amount: number }[]> {
  const grouped = await prisma.matchIncome.groupBy({
    by: ["category"],
    _sum: { amount: true },
    orderBy: { _sum: { amount: "desc" } },
  });
  return grouped.map((g) => ({ category: g.category, amount: round2(g._sum.amount ?? 0) }));
}

export async function getCollectionByMode(): Promise<{ mode: string; amount: number }[]> {
  const grouped = await prisma.matchPlayer.groupBy({
    by: ["paymentMode"],
    _sum: { collectedAmount: true },
    where: { collectedAmount: { gt: 0 } },
  });
  return grouped.map((g) => ({
    mode: g.paymentMode ?? "Unrecorded",
    amount: round2(g._sum.collectedAmount ?? 0),
  }));
}
