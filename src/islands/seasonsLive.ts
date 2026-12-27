// What the seasons page and the club summary share in the browser: the seasons with the
// current one from Directus (one request per sport), and elements from src/lib/seasons.ts.
import { getDirectusUrl } from '../lib/directus'
import { liveQuery, withLive, type El, type SeasonsData, type Sport } from '../lib/seasons'

export const tr = (key: string) => (window as any).i18n?.t?.(key) ?? key

export const toDom = (n: El | string): Node => {
  if (typeof n === 'string') return document.createTextNode(n)
  const el = document.createElement(n.tag)
  for (const [k, v] of Object.entries(n.attrs)) if (v !== false) el.setAttribute(k, v === true ? '' : v)
  el.append(...n.children.map(toDom))
  return el
}
export const put = (id: string, nodes: El[]) => document.getElementById(id)!.replaceChildren(...nodes.map(toDom))

/** One request per key; a failed one may be tried again. */
export const once = <T>(load: (key: string) => Promise<T>) => {
  const cache = new Map<string, Promise<T>>()
  return (key: string) => {
    if (!cache.has(key)) cache.set(key, load(key).catch((err) => { cache.delete(key); throw err }))
    return cache.get(key)!
  }
}

/** Never fails: without Directus it is the past seasons, and `live` says so. */
export const liveData = once(async (sport): Promise<SeasonsData & { live: boolean }> => {
  try {
    const res = await fetch(getDirectusUrl() + liveQuery(sport as Sport))
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return { ...withLive(sport as Sport, (await res.json()).data), live: true }
  } catch (err) {
    console.warn('Live seasons unavailable, showing the past ones:', err)
    return { ...withLive(sport as Sport, []), live: false }
  }
})
