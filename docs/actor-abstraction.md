# Actor Abstraction (Phase 1)

This project runs dashboard/editor routes through a `CurrentActor` seam so local mode can behave as authenticated without login, and future Auth0 or WorkOS support can be introduced without using OpnForm Enterprise code.

## Backend Swap Points

Current local/auth provider wiring lives in:

- `api/app/Providers/AppServiceProvider.php`
- `api/app/Service/Auth/CurrentActorProvider.php`
- `api/app/Service/Auth/AuthActorProvider.php`
- `api/app/Service/Auth/LocalActorProvider.php`
- `api/app/Http/Middleware/ResolveActor.php`

Provider selection is config-driven:

- `api/config/formy.php`
- `FORMY_ACTOR_PROVIDER=auth|local`

To add Auth0 later as optional enterprise SSO:

1. Add `Auth0ActorProvider` implementing `CurrentActorProvider`.
2. Resolve Auth0 subject claim from incoming token/session.
3. Map subject to a user through Formy-owned identity tables, for example `external_identity_providers` and `external_user_identities`.
4. Return `CurrentActor(user, workspace)`.
5. Update provider selection in `AppServiceProvider` to include `auth0`.

Native email/password login and public signup can remain the default. Auth0 does not need to own every Formy login flow; it can be enabled only for selected workspaces, domains, or enterprise customers.

## Frontend Swap Points

Current provider seam lives in:

- `client/composables/useAuthProvider.js`
- `client/composables/auth-providers/LocalAuthProvider.js`
- `client/composables/useCurrentActor.js`

Auth-state consumers now read from `useCurrentActor()` in:

- `client/composables/useAuthFlow.js`
- `client/composables/useOpnApi.js`
- `client/middleware/01.check-auth.global.js`
- `client/middleware/auth.js`
- `client/middleware/guest.js`

To add Auth0 later:

1. Add `Auth0AuthProvider` with the same interface exposed by `LocalAuthProvider`.
2. Select it in `useAuthProvider()` from `NUXT_PUBLIC_AUTH_PROVIDER=auth0`.
3. Keep `useCurrentActor()` API unchanged so pages/middleware do not need refactors.
4. Keep the existing password/OAuth screens available unless a workspace explicitly opts into enterprise SSO.

## Runtime Flags

Backend:

- `FORMY_ACTOR_PROVIDER=local`
- `FORMY_LOCAL_ACTOR_EMAIL=local@formy.test`

Frontend:

- `NUXT_PUBLIC_AUTH_PROVIDER=local`
- `NUXT_PUBLIC_LOCAL_ACTOR_MODE=true`

These defaults are enabled in Formy dev compose.
