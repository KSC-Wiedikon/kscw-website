// Seasons page: newer seasons from Directus, and the games of a season on demand.
// Without it the page still shows everything the build put there.
import { getDirectusUrl } from '../lib/directus'
import {
  LIVE_QUERY, renderGames, renderGrids, renderOpponents, renderRows, renderStats, withLive,
  type El, type GameRow, type SeasonsData,
} from '../lib/seasons'

const i18n = () => (window as any).i18n
const tr = (key: string) => i18n()?.t?.(key) ?? key
const toDom = (n: El | string): Node => {
  if (typeof n === 'string') return document.createTextNode(n)
  const el = document.createElement(n.tag)
  for (const [k, v] of Object.entries(n.attrs)) if (v !== false) el.setAttribute(k, v === true ? '' : v)
  el.append(...n.children.map(toDom))
  return el
}
const put = (id: string, nodes: El[]) => document.getElementById(id)?.replaceChildren(...nodes.map(toDom))

const live: Promise<SeasonsData | null> = (async () => {
  try {
    await (window as any).i18nReady
    const res = await fetch(getDirectusUrl() + LIVE_QUERY)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = withLive((await res.json()).data)
    // An open season would close under the reader: leave the built page as it is then.
    if (!document.querySelector('.season-toggle[aria-expanded="true"]')) {
      put('season-stats', renderStats(data, tr))
      put('season-grids', renderGrids(data, tr))
      put('season-opponents', renderOpponents(data))
      put('season-rows', renderRows(data))
    }
    return data
  } catch (err) {
    console.warn('Live seasons unavailable, showing the built page:', err)
    return null
  }
})()

async function gamesOf(season: string): Promise<GameRow[]> {
  const res = await fetch(`/data/volleyball-seasons/${season.slice(0, 4)}.json`)
  if (res.ok && res.headers.get('content-type')?.includes('json')) return res.json()
  const rows = (await live)?.games[season]
  if (!rows) throw new Error(`no games for ${season}`)
  return rows
}

document.getElementById('season-rows')?.addEventListener('click', async (e) => {
  const button = (e.target as Element).closest<HTMLButtonElement>('.season-toggle')
  if (!button) return
  const row = document.getElementById(button.getAttribute('aria-controls')!)!
  const open = button.getAttribute('aria-expanded') !== 'true'
  button.setAttribute('aria-expanded', String(open))
  row.hidden = !open
  const cell = row.firstElementChild!
  if (!open || cell.childElementCount) return
  try {
    cell.replaceChildren(toDom(renderGames(await gamesOf(button.dataset.season!), tr)))
  } catch (err) {
    console.warn('Season games unavailable:', err)
    cell.replaceChildren(toDom({ tag: 'p', attrs: { 'data-i18n': 'seasonsError' }, children: [tr('seasonsError')] }))
  }
})
