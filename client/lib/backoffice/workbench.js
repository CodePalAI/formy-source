export function isEmailWorkbench(route) {
  return route.path === '/admin/emails' || route.path?.startsWith('/admin/emails/') === true
}

export function usesWorkbenchTools(route) {
  return route.meta?.adminUsersWorkbench === true || isEmailWorkbench(route)
}
