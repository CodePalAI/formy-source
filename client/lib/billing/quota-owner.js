/**
 * Who may buy a plan for a workspace.
 *
 * A workspace runs on the plan of its account owner: the admin with the
 * highest plan (`PlanPolicy::quotaOwner`), whose subscription also holds the
 * pooled signed-document allowance. The API says whether the signed-in user is
 * that account (`is_quota_owner`) on every metered workspace.
 *
 * Only the account owner is offered an upgrade or a trial for the workspace.
 * A member's purchase would not change the workspace at all, and a co-admin's
 * would start a second subscription beside the owner's and move the workspace,
 * and its signed-document pool, onto it. Both are asked to tell the account
 * owner instead, and can still compare plans.
 *
 * Without the flag (an unmetered workspace, where nothing is for sale) an
 * admin is treated as before.
 */
export function buysForWorkspace(workspace) {
  if (!workspace || typeof workspace !== 'object') return false
  if (workspace.is_admin === false) return false
  return workspace.is_quota_owner !== false
}

/**
 * Limits that belong to the signed-in account rather than to a workspace:
 * how many workspaces it may create and how much AI it may use. A plan bought
 * for these is the buyer's own, whoever owns the workspace on screen. Both the
 * plan dialog's scenarios and the server's raw limit codes are listed, since
 * a code the dialog has no copy for opens it as `generic`.
 */
export const ACCOUNT_LIMIT_SCENARIOS = Object.freeze([
  'workspaces',
  'ai_generation',
  'ai_generations',
  'ai_prompt_chars',
  'ai_attachments_per_request',
])

export function isAccountLimitScenario(scenario) {
  return ACCOUNT_LIMIT_SCENARIOS.includes(scenario)
}
