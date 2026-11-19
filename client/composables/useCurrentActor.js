export const useCurrentActor = () => {
  const provider = useAuthProvider()

  return {
    providerName: provider.name,
    isLocalActorMode: provider.isLocalActorMode,
    isAuthenticated: provider.isAuthenticated,
    token: provider.token,
    user: provider.user,
    initStoreFromCookies: provider.initStoreFromCookies,
    // Phase 5a: optional provider-level logout. LocalActor implements it;
    // real-auth providers may continue to rely on `useAuth().logout()`.
    logout: provider.logout,
  }
}
