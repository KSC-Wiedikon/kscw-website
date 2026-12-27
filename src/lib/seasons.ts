// The seasons page: one renderer for the build and for the live update in
// src/islands/seasons.ts. Past seasons are fixed: totals in src/data/seasons.json, the games
// in public/data/seasons/<sport>/<year>.json (volleyball from the Swiss Volley Game Center,
// basketball from Basketplan). Every later season is computed from the synced games in Directus.
import data from '../data/seasons.json'

export type Sport = 'volleyball' | 'basketball'

/** 'w' women, 'm' men, 'y' youth */
export type Group = 'w' | 'm' | 'y'
/** [date, group, league, home, away, score home, score away, ours: 1 home / 2 away / 3 both, 1 = forfeit] */
export type GameRow = [string, string, string, string, string, number, number, number, number?]

export interface Season {
  season: string
  women: number[]
  men: number[]
  youth: number[]
  teams: number
  played: number
  won: number
  lost: number
  /** Ours and theirs. No sets in basketball. */
  sets: number[]
  points: number[]
}

export interface LiveGame {
  game_id: string
  season: string
  date: string
  home_team: string
  away_team: string
  home_score: number | null
  away_score: number | null
  sets_json: { home: number; away: number }[] | null
  league: string | null
  status: string
}

export type Translate = (key: string) => string

/** Leagues, best first. The grid leaves out the national ones no team of ours has played in. */
const LEAGUES: Record<Sport, number[]> = { volleyball: [-2, -1, 1, 2, 3, 4, 5], basketball: [-2, -1, 0, 1, 2, 3, 4] }
const NATIONAL: Record<number, string> = { [-2]: 'NLA', [-1]: 'NLB', 0: 'NL1' }
const leagueName = (level: number) => NATIONAL[level] ?? `${level}. Liga`
/** A league counts from this many games on: one play-off does not make a member of it. */
const MIN_LEAGUE_GAMES = 6
const lastFixed = (sport: Sport) => data[sport].seasons.at(-1)!.season
const SOURCE: Record<Sport, string> = { volleyball: 'swiss_volley', basketball: 'basketplan' }

export const liveQuery = (sport: Sport) =>
  '/items/games?limit=-1&sort=date,time'
  + '&fields=game_id,season,date,home_team,away_team,home_score,away_score,sets_json,league,status'
  + `&filter=${encodeURIComponent(JSON.stringify({ source: { _eq: SOURCE[sport] }, season: { _neq: lastFixed(sport) } }))}`

const isOurs = (team: string) => /wiedikon/i.test(team)
/** What a team name carries behind its club: "D2", "HU23-1", "Herren 1 H1", "MU10 B" … */
const SUFFIX: Record<Sport, RegExp> = {
  volleyball: /\s+([DHM]?U?\d{1,2}([ -]+\d+)?|[DHM]|[A-D]|[IV]+|\*+)$/i,
  basketball: /\s+(\(.*\)|Herren|Damen|Classics|[HD]-Classics|Team|SBL|SBLW|NL[AB1]\w*|\d[A-Z]*L?R?\w?|[HDM]?U ?-?\d{1,2}\w*|[HD]\d?\w?|[A-D]|I{1,3})$/i,
}

/** "Volley S9 D2" → "Volley S9": the club behind a team name. A team the fixed seasons do
 *  not know counts under its own name. */
export function clubOf(sport: Sport, team: string): string {
  let base = team.trim().replace(/\s+/g, ' ')
  for (let next = base; (next = base.replace(SUFFIX[sport], '')) !== base && next;) base = next
  const { aliases, opponents } = data[sport]
  return (aliases as Record<string, string>)[base.toLowerCase()]
    ?? Object.keys(opponents).find((c) => c.toLowerCase() === base.toLowerCase()) ?? base
}

function groupOf(league: string, ourTeam: string): Group {
  const both = `${league} ${ourTeam}`
  if (/U ?-?\d\d/.test(both)) return 'y'
  if (/\bMen\b/.test(league)) return 'm'
  return /^Frauen|Women|\bD\d|Damen/.test(both) || /F$/.test(league) ? 'w' : 'm'
}

/** The league's level, or undefined for cups, youth and friendlies. */
function levelOf(league: string): number | undefined {
  const name = league.replace(/^(Frauen|Männer) /, '')
  if (/^(NLA|SB League)/.test(name)) return -2
  if (/^NLB/.test(name)) return -1
  if (/^NL1/.test(name)) return 0
  // "1. Liga" in volleyball (behind the gender), "1LRAF" in basketball.
  const m = name === league ? /^(\d)L/.exec(name) : /^(\d)\. Liga/.exec(name)
  return m ? Number(m[1]) : undefined
}

/** A finished game as a row, or null while it has no result. */
export function toRow(sport: Sport, g: LiveGame): GameRow | null {
  const { home_score: sh, away_score: sa } = g
  if (g.status !== 'completed' || sh == null || sa == null || (sh === 0 && sa === 0)) return null
  const league = g.league ?? ''
  const home = isOurs(g.home_team)
  const sets = g.sets_json ?? []
  const forfeit = sport === 'volleyball'
    ? sets.length > 0 && sets.every((x) => Math.min(x.home, x.away) === 0)
    : Math.min(sh, sa) === 0 && Math.max(sh, sa) === 20
  const row: GameRow = [
    g.date, groupOf(league, home ? g.home_team : g.away_team), league, g.home_team, g.away_team, sh, sa,
    home && isOurs(g.away_team) ? 3 : home ? 1 : 2,
  ]
  return forfeit ? [...row, 1] : row
}

/** The best league one of our teams played in, and which team that was. seasons.json holds it for
 *  the past seasons; withLive raises it when a team plays higher. */
export interface Highest { level: number; group: Group; team: string }

export interface SeasonsData {
  sport: Sport
  highest: Highest
  seasons: Season[]
  opponents: Record<string, number>
  games: Record<string, GameRow[]>
}

/** 1 our win, -1 our loss, 0 a draw (basketball minis) or a game between two of our teams. */
export const outcome = (r: GameRow) => (r[7] === 3 ? 0 : Math.sign(r[5] - r[6]) * (r[7] === 1 ? 1 : -1))

/** Played, won and lost; forfeits do not count. */
export function tally(rows: GameRow[]) {
  const played = rows.filter((r) => !r[8])
  return {
    played: played.length,
    won: played.filter((r) => outcome(r) === 1).length,
    lost: played.filter((r) => outcome(r) === -1).length,
  }
}

/** Up to this total a basketball result is a mini game, scored in periods won, not in points. */
const MAX_PERIODS = 24

/** Sets and points, ours and theirs. Forfeits and games between our own teams do not count. */
export function scoring(sport: Sport, games: { row: GameRow; sets?: LiveGame['sets_json'] }[]) {
  const sets = [0, 0]
  const points = [0, 0]
  for (const { row, sets: played } of games) {
    if (row[8] || row[7] === 3) continue
    const add = (to: number[], home: number, away: number) => {
      to[0] += row[7] === 1 ? home : away
      to[1] += row[7] === 1 ? away : home
    }
    if (sport === 'basketball') {
      if (row[5] + row[6] > MAX_PERIODS) add(points, row[5], row[6])
    } else {
      add(sets, row[5], row[6])
      for (const x of played ?? []) add(points, x.home, x.away)
    }
  }
  return { sets, points }
}

/** Our teams of a season: a name in an age class, with at least 4 games (a cup entry is no team). */
export function teamCount(rows: GameRow[]): number {
  const games = new Map<string, number>()
  for (const [, , league, home, away, , , ours] of rows) {
    for (const team of [ours !== 2 && home, ours !== 1 && away]) {
      if (!team) continue
      const age = (/U ?-?(\d\d)/.exec(league) ?? /U ?-?(\d\d)/.exec(team))?.[1] ?? ''
      games.set(`${age} ${team}`, (games.get(`${age} ${team}`) ?? 0) + 1)
    }
  }
  return [...games.values()].filter((n) => n >= 4).length
}

export function withLive(sport: Sport, live: LiveGame[]): SeasonsData {
  const fixed = data[sport]
  const unique = [...new Map(live.filter((g) => g.season > lastFixed(sport)).map((g) => [g.game_id, g])).values()]
  const opponents: Record<string, number> = { ...fixed.opponents }
  const games: Record<string, GameRow[]> = {}
  const seasons: Season[] = [...fixed.seasons]
  let highest = fixed.highest as Highest
  for (const season of [...new Set(unique.map((g) => g.season))].sort()) {
    const all = unique.filter((g) => g.season === season).map((g) => {
      const league = g.league ?? ''
      return { g, league, group: groupOf(league, isOurs(g.home_team) ? g.home_team : g.away_team) }
    })
    const leagues = (group: Group) => LEAGUES[sport].filter((l) =>
      all.filter((x) => x.group === group && levelOf(x.league) === l).length >= MIN_LEAGUE_GAMES)
    const finished = all.flatMap((x) => {
      const row = toRow(sport, x.g)
      return row ? [{ row, sets: x.g.sets_json }] : []
    })
    const rows = finished.map((x) => x.row)
    for (const group of ['w', 'm'] as const) {
      const level = leagues(group)[0]
      if (level === undefined || level >= highest.level) continue
      const { g } = all.find((x) => x.group === group && levelOf(x.league) === level)!
      highest = { level, group, team: (isOurs(g.home_team) ? g.home_team : g.away_team).replace(/^KSC Wiedikon\s*/, '') }
    }
    for (const r of rows) {
      if (r[8] || r[7] === 3) continue
      const club = clubOf(sport, r[7] === 1 ? r[4] : r[3])
      opponents[club] = (opponents[club] ?? 0) + 1
    }
    games[season] = rows
    seasons.push({
      season,
      women: leagues('w'),
      men: leagues('m'),
      youth: [...new Set(all.map((x) => /U ?-?(\d\d)/.exec(x.league)?.[1]).filter(Boolean).map(Number))].sort((a, b) => a - b),
      teams: teamCount(rows),
      ...tally(rows),
      ...scoring(sport, finished),
    })
  }
  return { sport, highest, seasons, opponents, games }
}

export interface Filter { group: string; outcome: string; query: string }
export const isActive = (f: Filter) => Boolean(f.group || f.outcome || f.query.trim())

/** Rows matching the filter. The text is looked for in the team names and the league. */
export function applyFilter(rows: GameRow[], f: Filter): GameRow[] {
  const q = f.query.trim().toLowerCase()
  return rows.filter((r) =>
    (!f.group || r[1] === f.group)
    && (!f.outcome || (!r[8] && outcome(r) === Number(f.outcome)))
    && (!q || `${r[3]} ${r[4]} ${r[2]}`.toLowerCase().includes(q)))
}

/** An element as plain data: SeasonNodes.astro renders it at build time, the island in the
 *  browser. Texts are always text nodes, so no translated or synced value can become HTML. */
export type El = { tag: string; attrs: Record<string, string | boolean>; children: (El | string)[] }
type Child = El | string | false
const h = (tag: string, attrs: El['attrs'] = {}, ...children: Child[]): El =>
  ({ tag, attrs, children: children.filter((c) => c !== false) })

const num = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, '’')
const label = (tr: Translate, key: string, tag = 'span', attrs: El['attrs'] = {}) => h(tag, { ...attrs, 'data-i18n': key }, tr(key))
const ordinals = (l: number[]) => l.map((x) => NATIONAL[x] ?? `${x}.`).join(' ') || '–'

/** Abandoned because of the pandemic: it would pull every average per team down. */
const ABANDONED = '2020/21'
/** A season counts for the averages once it is over: it runs from July to June. */
const isWhole = (s: Season, now: Date) =>
  s.season !== ABANDONED && now >= new Date(Number(s.season.slice(0, 4)) + 1, 6, 1)

/** ['2012/13', '2013/14', '2019/20'] → '2012–14, 2019/20' */
export function seasonSpans(seasons: string[]): string {
  const spans: number[][] = []
  for (const y of seasons.map((s) => Number(s.slice(0, 4)))) {
    if (spans.at(-1)?.[1] === y - 1) spans.at(-1)![1] = y
    else spans.push([y, y])
  }
  const end = (y: number) => String(y + 1).slice(2)
  return spans.map(([a, b]) => `${a}${a === b ? '/' : '–'}${end(b)}`).join(', ')
}

/** Both sports side by side: the body of the table in ClubSummary.astro. */
export function renderSummary(volleyball: SeasonsData, basketball: SeasonsData, tr: Translate, now = new Date()): El[] {
  const both = [volleyball, basketball]
  type Key = 'played' | 'won' | 'lost' | 'teams'
  const sum = (seasons: Season[], k: Key) => seasons.reduce((n, s) => n + s[k], 0)
  const total = (k: Key) => (d: SeasonsData) => num(sum(d.seasons, k))
  const perTeam = (k: Key) => (d: SeasonsData) => {
    const whole = d.seasons.filter((s) => isWhole(s, now))
    return (sum(whole, k) / sum(whole, 'teams')).toFixed(1)
  }
  type Row = [string, (d: SeasonsData) => string]
  const ours = (k: 'sets' | 'points', i: number) => (d: SeasonsData) => num(d.seasons.reduce((n, s) => n + s[k][i], 0)).replace(/^0$/, '–')
  const bestSeasons = ({ seasons, highest }: SeasonsData) =>
    seasonSpans(seasons.filter((s) => s[highest.group === 'w' ? 'women' : 'men'].includes(highest.level)).map((s) => s.season))
  const row = ([key, value]: Row) => h('tr', {}, label(tr, key, 'th', { scope: 'row' }), ...both.map((d) => h('td', {}, value(d))))
  return [
    ...([
      ['seasonsStatSeasons', (d) => String(d.seasons.length)],
      ['seasonsStatGames', total('played')],
      ['seasonsStatWins', total('won')],
      ['seasonsLosses', total('lost')],
      // Derbies of our own teams and draws: with this row the games add up.
      ['seasonsOther', (d) => num(sum(d.seasons, 'played') - sum(d.seasons, 'won') - sum(d.seasons, 'lost'))],
      ['seasonsStatOpponents', (d) => String(Object.keys(d.opponents).length)],
    ] as Row[]).map(row),
    h('tr', {}, label(tr, 'seasonsStatBest', 'th', { scope: 'row' }), ...both.map((d) =>
      h('td', {}, leagueName(d.highest.level),
        h('span', { class: 'who' }, label(tr, d.highest.group === 'w' ? 'seasonsWomen' : 'seasonsMen'), ` ${d.highest.team}`),
        h('span', { class: 'who' }, bestSeasons(d))))),
    h('tr', { class: 'part' }, label(tr, 'seasonsScoring', 'th', { scope: 'colgroup', colspan: '3' })),
    ...([
      ['seasonsSetsWon', ours('sets', 0)],
      ['seasonsSetsLost', ours('sets', 1)],
      ['seasonsPointsWon', ours('points', 0)],
      ['seasonsPointsLost', ours('points', 1)],
    ] as Row[]).map(row),
    h('tr', { class: 'part' }, label(tr, 'seasonsPerGame', 'th', { scope: 'colgroup', colspan: '3' })),
    row(['seasonsWinRate', (d) => `${Math.round((sum(d.seasons, 'won') / (sum(d.seasons, 'won') + sum(d.seasons, 'lost'))) * 100)}%`]),
    h('tr', { class: 'part' }, label(tr, 'seasonsPerTeam', 'th', { scope: 'colgroup', colspan: '3' })),
    row(['seasonsStatGames', perTeam('played')]),
    row(['seasonsStatWins', perTeam('won')]),
    row(['seasonsLosses', perTeam('lost')]),
  ]
}

export function renderGrids({ sport, seasons }: SeasonsData, tr: Translate): El[] {
  const played = (l: number) => seasons.some((s) => s.women.includes(l) || s.men.includes(l))
  return (['women', 'men'] as const).map((k) =>
    h('div', { class: 'card card-body' },
      label(tr, k === 'women' ? 'seasonsWomen' : 'seasonsMen', 'h3', { class: 'grid-title', id: `grid-${k}` }),
      h('table', { class: 'league-grid', 'aria-labelledby': `grid-${k}` },
        h('thead', {}, h('tr', {}, h('td'), ...seasons.map((s, i) =>
          h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, s.season),
            i % 5 === 0 && h('span', { class: 'year', 'aria-hidden': 'true' }, s.season.slice(0, 4)))))),
        h('tbody', {}, ...LEAGUES[sport].filter((l) => l > 0 || played(l)).map((l) =>
          h('tr', {}, l > 0 ? h('th', { scope: 'row' }, `${l}. `, label(tr, 'seasonsLeague')) : h('th', { scope: 'row' }, NATIONAL[l]), ...seasons.map((s) =>
            s[k].includes(l)
              ? h('td', { title: `${s.season}: ${ordinals([l])}` }, h('span', { class: 'cell on', 'aria-hidden': 'true' }), h('span', { class: 'sr-only' }, '✓'))
              : h('td', {}, h('span', { class: 'cell', 'aria-hidden': 'true' })))))))))
}

export function renderOpponents({ opponents }: SeasonsData): El[] {
  const top = Object.entries(opponents).sort((a, b) => b[1] - a[1]).slice(0, 10)
  return top.map(([name, n]) =>
    h('li', {}, h('span', { class: 'opp-name' }, name), h('span', { class: 'opp-games' }, String(n)),
      h('span', { class: 'opp-track', 'aria-hidden': 'true' },
        h('span', { class: 'opp-bar', style: `width: ${Math.round((n / top[0][1]) * 100)}%` }))))
}

export function renderRows(seasons: Season[]): El[] {
  return [...seasons].reverse().flatMap((s) => {
    const id = `games-${s.season.slice(0, 4)}`
    const toggle = { type: 'button', class: 'season-toggle', 'data-season': s.season, 'aria-expanded': 'false', 'aria-controls': id }
    return [
      h('tr', {}, h('th', { scope: 'row' }, h('button', toggle, s.season)),
        h('td', {}, ordinals(s.women)), h('td', {}, ordinals(s.men)), h('td', { class: 'youth' }, s.youth.map((u) => `U${u}`).join(' ')),
        ...[s.played, s.won, s.lost].map((n) => h('td', { class: 'num' }, String(n)))),
      h('tr', { class: 'games-row', id, hidden: true }, h('td', { colspan: '7' })),
    ]
  })
}

/** The games of one season, newest first. Our team is bold; the result says who won. */
export function renderGames(rows: GameRow[], tr: Translate): El {
  if (!rows.length) return label(tr, 'seasonsNoGames', 'p')
  const team = (name: string, ours: boolean) => h(ours ? 'strong' : 'span', {}, name)
  return h('ul', { class: 'games' }, ...[...rows].reverse().map((r) => {
    const [d, , league, home, away, sh, sa, ours, forfeit] = r
    const o = outcome(r)
    const key = forfeit ? 'seasonsForfeit' : ours === 3 ? 'seasonsDerby' : o > 0 ? 'seasonsWin' : o < 0 ? 'seasonsLoss' : 'seasonsDraw'
    return h('li', {},
      h('span', { class: 'g-date' }, d.split('-').reverse().join('.')),
      h('span', { class: 'g-teams' }, team(home, ours !== 2), ' – ', team(away, ours !== 1), h('span', { class: 'g-league' }, league)),
      h('span', { class: 'g-score' }, `${sh}:${sa}`, label(tr, key, 'span', { class: 'g-outcome' })))
  }))
}
