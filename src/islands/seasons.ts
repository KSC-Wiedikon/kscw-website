// Seasons page: sport switch, newer seasons from Directus, the games of a season on demand and
// the filter. Without it the page still shows the volleyball seasons the build put there.
import { getDirectusUrl } from '../lib/directus'
import {
  applyFilter, isActive, liveQuery, renderGames, renderGrids, renderOpponents, renderRows, renderStats, tally, withLive,
  type El, type Filter, type GameRow, type SeasonsData, type Sport,
} from '../lib/seasons'

const tr = (key: string) => (window as any).i18n?.t?.(key) ?? key
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const toDom = (n: El | string): Node => {
  if (typeof n === 'string') return document.createTextNode(n)
  const el = document.createElement(n.tag)
  for (const [k, v] of Object.entries(n.attrs)) if (v !== false) el.setAttribute(k, v === true ? '' : v)
  el.append(...n.children.map(toDom))
  return el
}
const put = (id: string, nodes: El[]) => byId(id).replaceChildren(...nodes.map(toDom))
const once = <T>(load: (key: string) => Promise<T>) => {
  const cache = new Map<string, Promise<T>>()
  return (key: string) => {
    if (!cache.has(key)) cache.set(key, load(key).catch((err) => { cache.delete(key); throw err }))
    return cache.get(key)!
  }
}

const liveData = once(async (sport): Promise<SeasonsData> => {
  try {
    const res = await fetch(getDirectusUrl() + liveQuery(sport as Sport))
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return withLive(sport as Sport, (await res.json()).data)
  } catch (err) {
    console.warn('Live seasons unavailable, showing the past ones:', err)
    return withLive(sport as Sport, [])
  }
})
const file = once(async (path): Promise<GameRow[]> => {
  const res = await fetch(`/data/seasons/${path}.json`)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
})

let sport: Sport = location.hash === '#basketball' ? 'basketball' : 'volleyball'
const filter = (): Filter => ({
  group: byId<HTMLSelectElement>('f-group').value,
  outcome: byId<HTMLSelectElement>('f-outcome').value,
  query: byId<HTMLInputElement>('f-query').value,
})
const gamesOf = (d: SeasonsData, season: string) =>
  d.games[season] ? Promise.resolve(d.games[season]) : file(`${d.sport}/${season.slice(0, 4)}`)

const message = (key: string): El => ({ tag: 'p', attrs: { 'data-i18n': key }, children: [tr(key)] })

/** The table, narrowed to the filter. A later call wins over a slower earlier one. */
let latest = 0
async function showTable() {
  const run = ++latest
  const d = await liveData(sport)
  const f = filter()
  const summary = byId('season-summary')
  try {
    let { seasons } = d
    if (isActive(f)) {
      const all = await Promise.all(seasons.map(async (s) => applyFilter(await gamesOf(d, s.season), f)))
      seasons = seasons.map((s, i) => ({ ...s, ...tally(all[i]) })).filter((_, i) => all[i].length)
      if (run !== latest) return
      const t = tally(all.flat())
      summary.textContent = `${tr('seasonsColGames')}: ${t.played} · ${tr('seasonsColWon')}: ${t.won} · ${tr('seasonsLosses')}: ${t.lost}`
    }
    if (run !== latest) return
    summary.hidden = !isActive(f)
    put('season-rows', renderRows(seasons))
  } catch (err) {
    console.warn('Season games unavailable:', err)
    summary.hidden = false
    summary.textContent = tr('seasonsError')
  }
}

async function showSport() {
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-sport]')) b.setAttribute('aria-pressed', String(b.dataset.sport === sport))
  const wanted = sport
  const d = await liveData(sport)
  if (wanted !== sport) return
  put('season-stats', renderStats(d, tr))
  put('season-grids', renderGrids(d, tr))
  put('season-opponents', renderOpponents(d))
  await showTable()
}

byId('season-sports').addEventListener('click', (e) => {
  const next = (e.target as Element).closest<HTMLButtonElement>('[data-sport]')?.dataset.sport as Sport | undefined
  if (!next || next === sport) return
  sport = next
  history.replaceState(null, '', sport === 'basketball' ? '#basketball' : location.pathname)
  void showSport()
})
let typing: ReturnType<typeof setTimeout>
byId('season-filter').addEventListener('input', () => {
  clearTimeout(typing)
  typing = setTimeout(showTable, 200)
})
byId('season-filter').addEventListener('submit', (e) => e.preventDefault())

byId('season-rows').addEventListener('click', async (e) => {
  const button = (e.target as Element).closest<HTMLButtonElement>('.season-toggle')
  if (!button) return
  const row = byId(button.getAttribute('aria-controls')!)
  const open = button.getAttribute('aria-expanded') !== 'true'
  button.setAttribute('aria-expanded', String(open))
  row.hidden = !open
  const cell = row.firstElementChild!
  if (!open || cell.childElementCount) return
  try {
    const d = await liveData(sport)
    cell.replaceChildren(toDom(renderGames(applyFilter(await gamesOf(d, button.dataset.season!), filter()), tr)))
  } catch (err) {
    console.warn('Season games unavailable:', err)
    cell.replaceChildren(toDom(message('seasonsError')))
  }
})

void (async () => {
  await (window as any).i18nReady
  // The summary is written in the page's language, so write it again when that changes.
  document.addEventListener('langChanged', () => { if (isActive(filter())) void showTable() })
  // A season the reader already opened would close under them: keep the built page then.
  await liveData(sport)
  if (!document.querySelector('.season-toggle[aria-expanded="true"]')) await showSport()
})()
