/**
 * Where the studio lands after a switch of workspace: the same section, at
 * its start, since a document, a run or a template belongs to the workspace
 * left behind. The organisation profile and the audit log stay only where the
 * person is an admin (the profile, also only while a contract covers the
 * workspace); anywhere else the library opens.
 */

const CONTRACT_PHASES = ['active', 'grace']

/**
 * @param {string} routeName the current studio route's name
 * @param {{ is_admin?: boolean, enterprise?: { phase?: string } | null }} target the workspace switched to
 * @returns {{ name: string }}
 */
export function studioSectionFor(routeName, target) {
  const name = String(routeName ?? '')
  if (name.startsWith('studio-runs')) return { name: 'studio-runs' }
  if (name === 'studio-new' || name.startsWith('studio-templates')) return { name: 'studio-new' }
  if (name === 'studio-profile' && target?.is_admin && CONTRACT_PHASES.includes(target?.enterprise?.phase)) {
    return { name: 'studio-profile' }
  }
  if (name === 'studio-audit' && target?.is_admin) return { name: 'studio-audit' }
  return { name: 'studio' }
}
