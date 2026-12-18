/**
 * The provisional league table (public/js/provisional-rankings.js) — a port of wiedisync's
 * applyProvisionalToRankings — and the rule that lists today's board-finished game as played
 * (public/js/pending-results.js listedAsPlayed). Both are ES5 IIFEs, loaded the way a browser would.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

type Row = Record<string, unknown>;

function load(file: string): Record<string, unknown> {
  const src = readFileSync(resolve(process.cwd(), 'public/js', file), 'utf8');
  const window: Record<string, unknown> = { location: { hostname: 'kscw.ch', pathname: '/' } };
  new Function('window', src)(window);
  return window;
}

const PR = load('provisional-rankings.js').KSCWProvisionalRankings as {
  apply: (rows: Row[], games: Row[]) => Row[];
  dedupe: (games: Row[]) => Row[];
};
const PENDING = load('pending-results.js').KSCWPendingResults as {
  listedAsPlayed: (date: string, scored: boolean, today: string) => boolean;
};

const LEAGUE = 'Volleyball 4. Liga';
function row(team: string, extra: Row = {}): Row {
  return {
    team_name: team, league: LEAGUE, rank: 0, points: 0, played: 0, won: 0, lost: 0,
    wins_clear: 0, wins_narrow: 0, defeats_clear: 0, defeats_narrow: 0,
    sets_won: 0, sets_lost: 0, points_won: 0, points_lost: 0, ...extra,
  };
}
function game(home: string, away: string, home_score: number, away_score: number, sets: [number, number][], extra: Row = {}): Row {
  return {
    id: 1, game_id: `vb_${home}_${away}`, status: 'scheduled', home_team: home, away_team: away, league: LEAGUE,
    provisional_home_score: home_score, provisional_away_score: away_score,
    provisional_sets_json: sets.map(([h, a]) => ({ home: h, away: a })), ...extra,
  };
}

describe('provisional ranking', () => {
  const table = () => [
    row('KSC Wiedikon H1', { rank: 1, points: 10, won: 3, lost: 1, sets_won: 9, sets_lost: 4 }),
    row('VBC Sursee', { rank: 2, points: 9, won: 3, lost: 1, sets_won: 8, sets_lost: 5 }),
    row('TV Rheinfelden', { rank: 3, points: 3, won: 1, lost: 3, sets_won: 4, sets_lost: 9 }),
  ];

  it('equal points: wins only count with as many games played, else the set ratio (Art. 32)', () => {
    // 18.12 Männer 2. Liga: Wetzikon 14 pts, 9 played, 4 won ranks above Spada 14 pts, 10 played, 5 won.
    const rows = [...table(),
      row('VBC Spada', { rank: 4, points: 14, played: 10, won: 5, sets_won: 18, sets_lost: 17 }),
      row('VBC Wetzikon', { rank: 5, points: 14, played: 9, won: 4, sets_won: 17, sets_lost: 14 })];
    const out = PR.apply(rows, [game('VBC Sursee', 'TV Rheinfelden', 3, 0, [[25, 10], [25, 12], [25, 14]])]);
    expect(out.find((r) => r.team_name === 'VBC Wetzikon')!.rank).toBe(1);
    expect(out.find((r) => r.team_name === 'VBC Spada')!.rank).toBe(2);
  });

  it('a clear 3:0 gives the winner 3 points and the loser none, and re-ranks', () => {
    const out = PR.apply(table(), [game('VBC Sursee', 'TV Rheinfelden', 3, 0, [[25, 10], [25, 12], [25, 14]])]);
    const sursee = out.find((r) => r.team_name === 'VBC Sursee')!;
    const ksc = out.find((r) => r.team_name === 'KSC Wiedikon H1')!;
    const rhein = out.find((r) => r.team_name === 'TV Rheinfelden')!;
    expect(sursee).toMatchObject({ points: 12, won: 4, played: 1, sets_won: 11, sets_lost: 5, wins_clear: 1, provisional: true });
    expect(rhein).toMatchObject({ points: 3, lost: 4, played: 1, sets_won: 4, sets_lost: 12, defeats_clear: 1, provisional: true });
    expect(sursee).toMatchObject({ points_won: 75, points_lost: 36 });
    expect(rhein).toMatchObject({ points_won: 36, points_lost: 75 });
    expect([sursee.rank, ksc.rank, rhein.rank]).toEqual([1, 2, 3]);
  });

  it('a narrow 3:2 gives 2 points to the winner and 1 to the loser', () => {
    const out = PR.apply(table(), [game('KSC Wiedikon H1', 'VBC Sursee', 3, 2, [[25, 20], [20, 25], [25, 22], [21, 25], [15, 12]])]);
    const ksc = out.find((r) => r.team_name === 'KSC Wiedikon H1')!;
    const sursee = out.find((r) => r.team_name === 'VBC Sursee')!;
    expect(ksc).toMatchObject({ points: 12, won: 4, wins_narrow: 1, wins_clear: 0, provisional: true });
    expect(sursee).toMatchObject({ points: 10, lost: 2, defeats_narrow: 1, provisional: true });
  });

  it('a completed or postponed game is never counted (it is already in the table or was not played)', () => {
    const rows = table();
    const done = game('VBC Sursee', 'TV Rheinfelden', 3, 0, [[25, 10], [25, 12], [25, 14]], { status: 'completed' });
    const off = game('VBC Sursee', 'TV Rheinfelden', 3, 0, [[25, 10], [25, 12], [25, 14]], { status: 'postponed' });
    expect(PR.apply(rows, [done, off])).toEqual(rows);
  });

  it('cup games and games of another league do not move the table', () => {
    const rows = table();
    const cup = game('VBC Sursee', 'TV Rheinfelden', 3, 0, [[25, 10], [25, 12], [25, 14]], { league: 'Cup 1/8-Final' });
    const cupRound = game('VBC Sursee', 'TV Rheinfelden', 3, 0, [[25, 10], [25, 12], [25, 14]], { round: 'Pokal Runde 2' });
    const other = game('VBC Sursee', 'TV Rheinfelden', 3, 0, [[25, 10], [25, 12], [25, 14]], { league: 'Volleyball 3. Liga' });
    expect(PR.apply(rows, [cup, cupRound, other])).toEqual(rows);
  });

  it('a game is applied only when both teams are in the table, and a tie is never applied', () => {
    const rows = table();
    const absent = game('VBC Sursee', 'Unknown Club', 3, 0, [[25, 10], [25, 12], [25, 14]]);
    const tie = game('VBC Sursee', 'TV Rheinfelden', 2, 2, [[25, 10], [25, 12], [20, 25], [20, 25]]);
    expect(PR.apply(rows, [absent, tie])).toEqual(rows);
  });

  it('a game with no provisional result is not counted', () => {
    const rows = table();
    const none = game('VBC Sursee', 'TV Rheinfelden', 0, 0, []);
    delete none.provisional_home_score;
    delete none.provisional_away_score;
    expect(PR.apply(rows, [none])).toEqual(rows);
  });

  it('a derby with two games rows sharing a game_id is counted once', () => {
    const g = game('VBC Sursee', 'TV Rheinfelden', 3, 0, [[25, 10], [25, 12], [25, 14]]);
    const twin = { ...g, id: 2 };
    expect(PR.dedupe([g, twin])).toHaveLength(1);
    const out = PR.apply(table(), PR.dedupe([g, twin]));
    expect(out.find((r) => r.team_name === 'VBC Sursee')).toMatchObject({ played: 1, points: 12 });
  });
});

describe('listedAsPlayed (today is listed once the board has its result)', () => {
  const today = '2026-12-18';
  it('a past game is listed as played, with or without a board result', () => {
    expect(PENDING.listedAsPlayed('2026-12-17', false, today)).toBe(true);
  });
  it('today\'s game is listed only with a board result', () => {
    expect(PENDING.listedAsPlayed('2026-12-18', false, today)).toBe(false);
    expect(PENDING.listedAsPlayed('2026-12-18', true, today)).toBe(true);
  });
  it('a future game is not listed without a result', () => {
    expect(PENDING.listedAsPlayed('2026-12-19', false, today)).toBe(false);
  });
});
