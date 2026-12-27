// Brings the club summary table up to date; without Directus the built figures stay.
import { renderSummary } from '../lib/seasons'
import { liveData, put, tr } from './seasonsLive'

void (async () => {
  await (window as any).i18nReady
  const [vb, bb] = await Promise.all([liveData('volleyball'), liveData('basketball')])
  if (vb.live && bb.live) put('club-summary', renderSummary(vb, bb, tr))
})()
