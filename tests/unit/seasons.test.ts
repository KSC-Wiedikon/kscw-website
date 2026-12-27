import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import data from '../../src/data/seasons.json'
import { applyFilter, clubOf, renderGames, renderSummary, scoring, seasonSpans, tally, teamCount, toRow, withLive, type GameRow, type LiveGame } from '../../src/lib/seasons'

const fixed = data.volleyball
const games = (sport: string, season: string): GameRow[] =>
  JSON.parse(readFileSync(`public/data/seasons/${sport}/${season.slice(0, 4)}.json`, 'utf8'))
const game = (o: Partial<LiveGame>): LiveGame => ({
  game_id: 'vb_1', season: '2030/31', date: '2030-10-01', home_team: 'KSC Wiedikon H1', away_team: 'Volley S9 2',
  home_score: 3, away_score: 1, sets_json: [{ home: 25, away: 20 }], league: 'Männer 3. Liga Gruppe A', status: 'completed', ...o,
})

describe('seasons', () => {
  it.each(['volleyball', 'basketball'] as const)('the totals of every past %s season match its list of games', (sport) => {
    expect(readdirSync(`public/data/seasons/${sport}`)).toHaveLength(data[sport].seasons.length)
    for (const s of data[sport].seasons) expect({ season: s.season, teams: teamCount(games(sport, s.season)), ...tally(games(sport, s.season)) })
      .toEqual({ season: s.season, teams: s.teams, played: s.played, won: s.won, lost: s.lost })
  })

  it.each(['volleyball', 'basketball'] as const)('sets and points of every past %s season match its games', (sport) => {
    for (const s of data[sport].seasons) {
      const found = scoring(sport, games(sport, s.season).map((row) => ({ row })))
      // The files hold no set scores, so volleyball points can only be checked against the sets.
      if (sport === 'basketball') expect({ season: s.season, ...found }).toEqual({ season: s.season, sets: s.sets, points: s.points })
      else {
        expect([s.season, found.sets]).toEqual([s.season, s.sets])
        const perSet = (s.points[0] + s.points[1]) / (s.sets[0] + s.sets[1])
        expect(perSet).toBeGreaterThan(35)
        expect(perSet).toBeLessThan(50)
      }
    }
  })

  it('writes seasons as spans', () => {
    expect(seasonSpans(['2012/13', '2013/14', '2014/15', '2019/20', '2024/25'])).toBe('2012–15, 2019/20, 2024/25')
  })

  it('both sports start with the same season, and the summary compares them', () => {
    expect([data.volleyball, data.basketball].map((d) => d.seasons[0].season)).toEqual(['2010/11', '2010/11'])
    const text = JSON.stringify(renderSummary(withLive('volleyball', []), withLive('basketball', []), (k) => k))
    expect(text).toContain('"1. Liga"')
    expect(text).toContain('"NL1"')
    expect(text).toMatch(/seasonsOther.*?"td","attrs":\{\},"children":\["10"\].*?\["37"\]/) // 10 derbies; 34 draws + 3 derbies
  })

  it('averages per team leave out the running and the abandoned season', () => {
    const season = (name: string, teams: number, played: number, won: number) =>
      ({ season: name, women: [1], men: [], youth: [], teams, played, won, lost: played - won, sets: [3, 1], points: [90, 80] })
    const d = { sport: 'volleyball' as const, highest: { level: 1, group: 'w' as const, team: 'D1' }, opponents: {}, games: {}, seasons: [season('2019/20', 10, 150, 60), season('2020/21', 10, 2, 1), season('2030/31', 10, 50, 40)] }
    const cells = (now: string) => renderSummary(d, d, (k) => k, new Date(now)).map((r) => (r.children[1] as { children: string[] })?.children[0])
    expect(cells('2030-12-27').slice(-6)).toEqual([undefined, '50%', undefined, '15.0', '6.0', '9.0'])
    expect(cells('2031-07-02').slice(-3)).toEqual(['10.0', '5.0', '5.0']) // 2030/31 is over: (150 + 50) / 20
  })

  it('adds a newer season, counting only played games once', () => {
    const d = withLive('volleyball', [
      game({}), game({}),                                                                    // the same game twice
      game({ game_id: 'vb_2', home_score: 1, away_score: 3 }),                               // lost
      game({ game_id: 'vb_3', home_score: 3, away_score: 0, sets_json: [{ home: 25, away: 0 }] }), // forfeit
      game({ game_id: 'vb_4', status: 'scheduled', home_score: 0, away_score: 0 }),          // to come
      game({ game_id: 'vb_5', away_team: 'KSC Wiedikon H2' }),                               // derby
      game({ game_id: 'vb_6', season: '2020/21' }),                                          // already fixed
    ])
    expect(d.seasons).toHaveLength(fixed.seasons.length + 1)
    expect(d.seasons.at(-1)).toMatchObject({ season: '2030/31', played: 3, won: 1, lost: 1, men: [] })
    expect(d.seasons.at(-1)).toMatchObject({ sets: [4, 4], points: [50, 40] }) // 3:1 and 1:3, one stored set each
    expect(d.opponents['Volley S9']).toBe((fixed.opponents as Record<string, number>)['Volley S9'] + 2)
  })

  it.each([
    ['volleyball', 'Männer NLB Qualifikation', { level: -1, group: 'm', team: 'H1' }],
    ['volleyball', 'Männer 1. Liga Gruppe D', { level: 1, group: 'w', team: 'D1' }], // no higher than before
    ['basketball', 'NLB Men', { level: -1, group: 'm', team: 'H1' }],
    ['basketball', 'SB League Women', { level: -2, group: 'w', team: 'H1' }],
    ['basketball', 'NL1 Men', { level: 0, group: 'w', team: 'Lions' }],
  ] as const)('%s, %s: the highest league follows the games', (sport, league, highest) => {
    const six = Array.from({ length: 6 }, (_, i) => game({ game_id: `g_${i}`, league, home_score: 70, away_score: 60, ...(sport === 'volleyball' && { home_score: 3, away_score: 1 }) }))
    const d = withLive(sport, six)
    expect(d.highest).toEqual(highest)
    expect(d.seasons.at(-1)!.women.length + d.seasons.at(-1)!.men.length).toBe(1)
    // One game is a play-off, not a season in that league.
    expect(withLive(sport, six.slice(0, 1)).highest).toEqual(data[sport].highest)
  })

  it('finds the club behind a team name', () => {
    expect(['Volley S9 D2', 'Rüschlikon 4', 'VBC Volewa Wald H1', 'VBC Neu D1'].map((n) => clubOf('volleyball', n)))
      .toEqual(['Volley S9', 'Volley Rüschlikon', 'Volewa Wald', 'VBC Neu'])
  })

  it('reads basketball: league, group, draw and forfeit', () => {
    const bb = (o: Partial<LiveGame>) => game({ home_team: 'KSC Wiedikon Damen 1 D1', away_team: 'Opfikon Basket D1', sets_json: null, league: '1LRAF', ...o })
    const live = Array.from({ length: 6 }, (_, i) => bb({ game_id: `bb_${i}`, home_score: 60, away_score: 50 }))
    const d = withLive('basketball', [...live,
      bb({ game_id: 'bb_7', league: 'MixU12M', home_team: 'KSC Wiedikon HU12', home_score: 4, away_score: 4 }),
      bb({ game_id: 'bb_8', home_score: 0, away_score: 20 }),
    ])
    expect(d.seasons.at(-1)).toMatchObject({ women: [1], men: [], youth: [12], played: 7, won: 6, lost: 0 })
    expect(applyFilter(d.games['2030/31'], { group: 'y', outcome: '', query: '' })).toHaveLength(1)
  })

  it('filters by group, outcome and text', () => {
    const rows = games('volleyball', '2010/11')
    const found = applyFilter(rows, { group: 'w', outcome: '1', query: 'uster' })
    expect(found.length).toBeGreaterThan(0)
    expect(found.every((r) => r[1] === 'w' && /uster/i.test(r[3] + r[4]) && tally([r]).won === 1)).toBe(true)
  })

  it('keeps team names as text', () => {
    const list = renderGames([toRow('volleyball', game({ away_team: '<img src=x>' }))!], (k) => k)
    expect(JSON.stringify(list)).toContain('{"tag":"span","attrs":{},"children":["<img src=x>"]}')
  })
})
