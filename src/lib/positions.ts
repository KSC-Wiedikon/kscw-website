import type { TeamDetail } from './fetch/teamDetail'

// Same keys and women's rule as getPosLabel() / IS_WOMEN in public/js/team-page.js.
const POS: Record<string, string> = {
  setter: 'posSetter', opposite: 'posOpposite',
  outside_hitter: 'posOutsideHitter', outside: 'posOutsideHitter',
  middle_blocker: 'posMiddleBlocker', middle: 'posMiddleBlocker', libero: 'posLibero',
  point_guard: 'posPointGuard', shooting_guard: 'posShootingGuard',
  small_forward: 'posSmallForward', power_forward: 'posPowerForward', center: 'posCenter',
}

/** Dictionary keys of the positions an open team is looking for; [] when it names none. */
export function recruitingKeys(team: Pick<TeamDetail, 'name' | 'league' | 'recruiting'>): string[] {
  const women = /^d\d|^du\d|damen|frauen/i.test(team.name) || /damen|frauen/i.test(team.league)
  return team.recruiting.map((p) => (women && p === 'setter' ? 'posSetterF' : POS[p] ?? 'posPlayer'))
}
