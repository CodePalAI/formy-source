export const isTruthy = (value, defaultValue = false) => {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (normalized === 'true') return true
    if (normalized === 'false') return false
  }

  return defaultValue
}

export const isMvpModeEnabled = (value, defaultValue = false) => isTruthy(value, defaultValue)

/**
 * Phase 5 seam: the dashboard-scoped full-product flag is orthogonal to
 * `mvpMode`. Default remains `true` so that the new Hebrew dashboard ships
 * its full surface (workspace switcher, settings, trash, etc.) while
 * `mvpMode` continues to gate out-of-scope API/admin routes.
 */
export const isDashboardFullModeEnabled = (value, defaultValue = true) => isTruthy(value, defaultValue)

export const shouldShowAdminMenuItem = (user, isMvpMode) => {
  const mvpMode = Boolean(isMvpMode)
  return Boolean(user?.moderator) && !mvpMode
}

/**
 * The full Formy backoffice (overview, global lists, audit) is admin-only.
 * Moderators retain access to the per-user lookup tool via
 * {@link shouldShowAdminMenuItem}; this helper gates the broader nav
 * entry shown to admins.
 */
export const shouldShowBackofficeMenuItem = (user, isMvpMode) => {
  const mvpMode = Boolean(isMvpMode)
  return Boolean(user?.admin) && !mvpMode
}

export const resolveLocalizedErrorTitle = (t, statusCode) => {
  const code = String(statusCode || 404)
  const statusKey = `errors.status.${code}`
  const translated = t(statusKey)
  if (translated !== statusKey) {
    return translated
  }

  return t('errors.generic_title', { statusCode: code })
}
