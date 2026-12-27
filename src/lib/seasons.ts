// The volleyball seasons page: one renderer for the build and for the live update in
// src/islands/seasons.ts. Past seasons are fixed (src/data/seasons.json, one file of games
// per season in public/data/volleyball-seasons/, from the Swiss Volley Game Center); every
// season after the last fixed one is computed from the synced games in Directus.
import fixed from '../data/seasons.json'

/** [date, 'w' | 'm' | '', league, home, away, sets home, sets away, ours: 1 home / 2 away / 3 both, 1 = forfeit] */
export type GameRow = [string, string, string, string, string, number, number, number, number?]

export interface Season {
  season: string
  women: number[]
  men: number[]
  youth: number[]
  played: number
  won: number
  lost: number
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

const LEAGUES = [1, 2, 3, 4, 5]
/** A league counts from this many games on: one play-off does not make a member of it. */
const MIN_LEAGUE_GAMES = 6
const LAST_FIXED = fixed.seasons[fixed.seasons.length - 1].season

export const LIVE_QUERY =
  '/items/games?limit=-1&sort=date,time'
  + '&fields=game_id,season,date,home_team,away_team,home_score,away_score,sets_json,league,status'
  + `&filter=${encodeURIComponent(JSON.stringify({ source: { _eq: 'swiss_volley' }, season: { _neq: LAST_FIXED } }))}`

const isOurs = (team: string) => /wiedikon/i.test(team)
const SUFFIX = /\s+([DHM]?U?\d{1,2}([ -]+\d+)?|[DHM]|[A-D]|[IV]+|\*+)$/i

/** "Volley S9 D2" → "Volley S9": the club behind a team name. */
export function clubOf(team: string): string {
  const base = team.trim().replace(/\s+/g, ' ').replace(SUFFIX, '').replace(SUFFIX, '')
  const aliases = fixed.aliases as Record<string, string>
  const known = Object.keys(fixed.opponents).find((c) => c.toLowerCase() === base.toLowerCase())
  return aliases[base.toLowerCase()] ?? known ?? base
}

/** A finished game as a row, or null while it has no result. */
export function toRow(g: LiveGame): GameRow | null {
  if (g.status !== 'completed' || g.home_score == null || g.away_score == null || g.home_score === g.away_score) return null
  const league = g.league ?? ''
  const home = isOurs(g.home_team)
  const sets = g.sets_json ?? []
  const forfeit = sets.length > 0 && sets.every((s) => Math.min(s.home, s.away) === 0)
  const row: GameRow = [
    g.date, /^Frauen/.test(league) ? 'w' : /^Männer/.test(league) ? 'm' : '', league,
    g.home_team, g.away_team, g.home_score, g.away_score, home && isOurs(g.away_team) ? 3 : home ? 1 : 2,
  ]
  return forfeit ? [...row, 1] : row
}

export interface SeasonsData {
  seasons: Season[]
  opponents: Record<string, number>
  games: Record<string, GameRow[]>
}

export const won = (r: GameRow) => (r[5] > r[6]) === (r[7] === 1)

export function withLive(live: LiveGame[]): SeasonsData {
  const unique = [...new Map(live.filter((g) => g.season > LAST_FIXED).map((g) => [g.game_id, g])).values()]
  const opponents: Record<string, number> = { ...fixed.opponents }
  const games: Record<string, GameRow[]> = {}
  const seasons: Season[] = [...fixed.seasons]
  for (const season of [...new Set(unique.map((g) => g.season))].sort()) {
    const all = unique.filter((g) => g.season === season)
    const leagues = (who: string) => {
      const n = all.map((g) => new RegExp(`^${who} (\\d)\\. Liga`).exec(g.league ?? '')?.[1]).filter(Boolean).map(Number)
      return LEAGUES.filter((l) => n.filter((x) => x === l).length >= MIN_LEAGUE_GAMES)
    }
    const rows = all.map(toRow).filter((r) => r !== null)
    const played = rows.filter((r) => !r[8])
    const versus = played.filter((r) => r[7] !== 3)
    for (const r of versus) {
      const club = clubOf(r[7] === 1 ? r[4] : r[3])
      opponents[club] = (opponents[club] ?? 0) + 1
    }
    const wins = versus.filter(won).length
    games[season] = rows
    seasons.push({
      season,
      women: leagues('Frauen'),
      men: leagues('Männer'),
      youth: [...new Set(all.map((g) => /U(\d\d)/.exec(g.league ?? '')?.[1]).filter(Boolean).map(Number))].sort((a, b) => a - b),
      played: played.length,
      won: wins,
      lost: versus.length - wins,
    })
  }
  return { seasons, opponents, games }
}

/** An element as plain data: SeasonNodes.astro renders it at build time, the island in the
 *  browser. Texts are always text nodes, so no translated or synced value can become HTML. */
export type El = { tag: string; attrs: Record<string, string | boolean>; children: (El | string)[] }
type Child = El | string | false
const h = (tag: string, attrs: El['attrs'] = {}, ...children: Child[]): El =>
  ({ tag, attrs, children: children.filter((c) => c !== false) })

const num = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, '’')
const label = (tr: Translate, key: string, tag = 'span', attrs: El['attrs'] = {}) => h(tag, { ...attrs, 'data-i18n': key }, tr(key))
const ordinals = (l: number[]) => l.map((x) => `${x}.`).join(' ') || '–'

export function renderStats({ seasons, opponents }: SeasonsData, tr: Translate): El[] {
  const sum = (k: 'played' | 'won') => seasons.reduce((a, s) => a + s[k], 0)
  const items: [number, string][] = [
    [seasons.length, 'seasonsStatSeasons'],
    [sum('played'), 'seasonsStatGames'],
    [sum('won'), 'seasonsStatWins'],
    [Object.keys(opponents).length, 'seasonsStatOpponents'],
  ]
  return items.map(([n, key]) =>
    h('div', { class: 'stat-item' }, h('span', { class: 'stat-number' }, num(n)), label(tr, key, 'span', { class: 'stat-label' })))
}

export function renderGrids({ seasons }: SeasonsData, tr: Translate): El[] {
  return (['women', 'men'] as const).map((k) =>
    h('div', { class: 'card card-body' },
      label(tr, k === 'women' ? 'seasonsWomen' : 'seasonsMen', 'h3', { class: 'grid-title', id: `grid-${k}` }),
      h('table', { class: 'league-grid', 'aria-labelledby': `grid-${k}` },
        h('thead', {}, h('tr', {}, h('td'), ...seasons.map((s, i) =>
          h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, s.season),
            i % 5 === 0 && h('span', { class: 'year', 'aria-hidden': 'true' }, s.season.slice(0, 4)))))),
        h('tbody', {}, ...LEAGUES.map((l) =>
          h('tr', {}, h('th', { scope: 'row' }, `${l}. `, label(tr, 'seasonsLeague')), ...seasons.map((s) =>
            s[k].includes(l)
              ? h('td', { title: `${s.season}: ${l}.` }, h('span', { class: 'cell on', 'aria-hidden': 'true' }), h('span', { class: 'sr-only' }, '✓'))
              : h('td', {}, h('span', { class: 'cell', 'aria-hidden': 'true' })))))))))
}

export function renderOpponents({ opponents }: SeasonsData): El[] {
  const top = Object.entries(opponents).sort((a, b) => b[1] - a[1]).slice(0, 10)
  return top.map(([name, n]) =>
    h('li', {}, h('span', { class: 'opp-name' }, name), h('span', { class: 'opp-games' }, String(n)),
      h('span', { class: 'opp-track', 'aria-hidden': 'true' },
        h('span', { class: 'opp-bar', style: `width: ${Math.round((n / top[0][1]) * 100)}%` }))))
}

export function renderRows({ seasons }: SeasonsData): El[] {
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
    const outcome = forfeit ? 'seasonsForfeit' : ours === 3 ? 'seasonsDerby' : won(r) ? 'seasonsWin' : 'seasonsLoss'
    return h('li', {},
      h('span', { class: 'g-date' }, d.split('-').reverse().join('.')),
      h('span', { class: 'g-teams' }, team(home, ours !== 2), ' – ', team(away, ours !== 1), h('span', { class: 'g-league' }, league)),
      h('span', { class: 'g-score' }, `${sh}:${sa}`, label(tr, outcome, 'span', { class: 'g-outcome' })))
  }))
}
