import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import fixed from '../../src/data/seasons.json'
import { clubOf, renderGames, toRow, withLive, won, type GameRow, type LiveGame } from '../../src/lib/seasons'

const dir = 'public/data/volleyball-seasons'
const game = (o: Partial<LiveGame>): LiveGame => ({
  game_id: 'vb_1', season: '2030/31', date: '2030-10-01', home_team: 'KSC Wiedikon H1', away_team: 'Volley S9 2',
  home_score: 3, away_score: 1, sets_json: [{ home: 25, away: 20 }], league: 'Männer 3. Liga Gruppe A', status: 'completed', ...o,
})

describe('volleyball seasons', () => {
  it('the totals of every past season match its list of games', () => {
    expect(readdirSync(dir)).toHaveLength(fixed.seasons.length)
    for (const s of fixed.seasons) {
      const rows = (JSON.parse(readFileSync(`${dir}/${s.season.slice(0, 4)}.json`, 'utf8')) as GameRow[]).filter((r) => !r[8])
      const versus = rows.filter((r) => r[7] !== 3)
      expect([s.season, rows.length, versus.filter(won).length, versus.filter((r) => !won(r)).length]).toEqual([s.season, s.played, s.won, s.lost])
    }
  })

  it('adds a newer season, counting only played games once', () => {
    const d = withLive([
      game({}), game({}),                                                                    // the same game twice
      game({ game_id: 'vb_2', home_score: 1, away_score: 3 }),                               // lost
      game({ game_id: 'vb_3', home_score: 3, away_score: 0, sets_json: [{ home: 25, away: 0 }] }), // forfeit
      game({ game_id: 'vb_4', status: 'scheduled', home_score: 0, away_score: 0 }),          // to come
      game({ game_id: 'vb_5', away_team: 'KSC Wiedikon H2' }),                               // derby
      game({ game_id: 'vb_6', season: '2020/21' }),                                          // already fixed
    ])
    expect(d.seasons).toHaveLength(fixed.seasons.length + 1)
    expect(d.seasons.at(-1)).toMatchObject({ season: '2030/31', played: 3, won: 1, lost: 1, men: [] })
    expect(d.opponents['Volley S9']).toBe((fixed.opponents as Record<string, number>)['Volley S9'] + 2)
  })

  it('finds the club behind a team name', () => {
    expect(['Volley S9 D2', 'Rüschlikon 4', 'VBC Volewa Wald H1', 'VBC Neu D1'].map(clubOf))
      .toEqual(['Volley S9', 'Volley Rüschlikon', 'Volewa Wald', 'VBC Neu'])
  })

  it('keeps team names as text', () => {
    const list = renderGames([toRow(game({ away_team: '<img src=x>' }))!], (k) => k)
    expect(JSON.stringify(list)).toContain('{"tag":"span","attrs":{},"children":["<img src=x>"]}')
  })
})
