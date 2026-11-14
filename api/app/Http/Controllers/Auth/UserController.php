<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Http\Resources\UserResource;
use App\Models\Messaging\AccountMessagingConsent;
use App\Models\User;
use App\Rules\AccountMobilePhone;
use App\Service\Auth\AccountPhone;
use App\Service\Auth\CurrentActor;
use App\Service\Auth\RegistrationPolicy;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Rule;

class UserController extends Controller
{
    /**
     * Get authenticated user.
     */
    public function current(Request $request)
    {
        $currentUser = app(CurrentActor::class)->user();
        if (!$currentUser instanceof User) {
            $requestUser = $request->user();
            $currentUser = $requestUser instanceof User ? $requestUser : null;
        }

        if (!$currentUser instanceof User) {
            if (config('formy.actor_provider') === 'local') {
                return response()->json([
                    'message' => trans('messages.workspace.local_actor_unresolved'),
                    'hint' => trans('messages.workspace.local_actor_hint'),
                ], 503);
            }

            return response()->json([
                'message' => trans('messages.auth.unauthenticated'),
            ], 401);
        }

        return $this->currentUserResource($currentUser);
    }

    /**
     * The `GET /user` payload for this account.
     *
     * IMPORTANT: fetch a separate hydrated snapshot for the response.
     * Loading `workspaces` on the resolved actor can leak into policy checks
     * that short-circuit on relationLoaded('workspaces').
     */
    private function currentUserResource(User $currentUser): UserResource
    {
        $user = User::query()
            ->whereKey($currentUser->getKey())
            ->with([
                'licenses' => function ($query) {
                    $query->active();
                },
                'workspaces' => function ($query) {
                    $query->withPivot('role');
                },
            ])
            ->first();

        return new UserResource($user ?? $currentUser);
    }

    /**
     * Save, change or remove the account's mobile number.
     *
     * Serves the phone step an OAuth sign-up is held at and the account
     * settings alike, and answers with the same body as `GET /user`, so the
     * client can drop the gate the moment `needs_phone` turns false. The
     * number cannot be removed while the deployment requires one. Refused for
     * an impersonated session: the notice under the field is consent, and
     * only the account holder can give it.
     */
    public function updatePhone(Request $request)
    {
        $user = $this->resolveCurrentUser($request);

        if (!$user instanceof User) {
            return response()->json(['message' => trans('messages.auth.unauthenticated')], 401);
        }

        if ($this->impersonating()) {
            return response()->json(['message' => trans('messages.auth.forbidden')], 403);
        }

        $required = app(RegistrationPolicy::class)->phoneMode() === RegistrationPolicy::PHONE_REQUIRED;
        $request->validate([
            'phone' => [$required ? 'required' : 'nullable', new AccountMobilePhone($request->input('whatsapp_notice'))],
        ], [
            'phone.required' => trans('messages.auth.phone.required'),
        ]);

        $phones = app(AccountPhone::class);
        $phone = AccountPhone::parse($request->input('phone'));

        if ($phone === null) {
            $phones->clear($user);
        } else {
            $phones->save(
                $user,
                $phone,
                $request->input('whatsapp_notice'),
                // The phone step is exactly the screen an account sees while
                // it is held for a number; anything later is the settings page.
                $user->needsPhone() ? AccountMessagingConsent::SOURCE_PHONE_STEP : AccountMessagingConsent::SOURCE_SETTINGS,
                $request,
            );
        }

        return $this->currentUserResource($user);
    }

    /**
     * Guided tours a user can complete, mapped to the column that records it.
     *
     * Discrete columns rather than a JSON blob so completion stays queryable
     * ("how many users finished the builder tour?") and castable. Adding a tour
     * means adding a migration and one line here — no new route or controller.
     *
     * Keep in sync with `User::$hidden`, `User::casts()` and `UserResource`.
     */
    private const TOUR_COLUMNS = [
        'dashboard' => 'dashboard_tour_completed_at',
        'form-builder' => 'form_builder_tour_completed_at',
        'submissions' => 'submissions_tour_completed_at',
        'bulk-send' => 'bulk_send_tour_completed_at',
        'contacts' => 'contacts_tour_completed_at',
    ];

    /**
     * Mark a guided tour as seen for the current user.
     *
     * Idempotent: re-running keeps the original completion timestamp so a
     * replayed tour never looks like a fresh first visit in analytics.
     */
    public function completeTour(Request $request, string $tour)
    {
        // The route already constrains `{tour}` to the known keys; this is the
        // defence-in-depth half of that contract, so a future route edit cannot
        // turn an unknown key into an update against a null column name.
        $column = self::TOUR_COLUMNS[$tour] ?? null;

        abort_if($column === null, 404);

        $user = $this->resolveCurrentUser($request);

        if (!$user instanceof User) {
            return response()->json(['message' => trans('messages.auth.unauthenticated')], 401);
        }

        // Staff reading an account through impersonation must not use up the
        // person's own first-visit tour.
        if ($this->impersonating()) {
            return new UserResource($user);
        }

        // Conditional UPDATE rather than a read-modify-write: the actor instance
        // resolved above can be a cached/stale snapshot, and concurrent tabs can
        // both post here. `whereNull` makes the first write win either way.
        User::query()
            ->whereKey($user->getKey())
            ->whereNull($column)
            ->update([$column => now()]);

        return new UserResource($user->refresh());
    }

    /**
     * Record that this account has now been greeted in the create-form wizard.
     *
     * The response says whether *this* request was the one that claimed the
     * greeting (`welcomed`), which is the whole point of routing it through the
     * server. Two tabs open on the wizard, or a phone and a laptop signed in at
     * once, both ask; exactly one is told yes, and only that one celebrates.
     * A conditional UPDATE decides it, for the same reasons `completeTour` uses
     * one: the resolved actor can be a stale snapshot, and the first write wins.
     */
    public function acknowledgeCreationWelcome(Request $request)
    {
        $user = $this->resolveCurrentUser($request);

        if (!$user instanceof User) {
            return response()->json(['message' => trans('messages.auth.unauthenticated')], 401);
        }

        // An impersonated session never claims the greeting: it stays the
        // account holder's own first moment.
        $claimed = !$this->impersonating() && User::query()
            ->whereKey($user->getKey())
            ->whereNull('creation_welcome_seen_at')
            ->update(['creation_welcome_seen_at' => now()]) > 0;

        // Deliberately not `->additional()`: resources are unwrapped app-wide,
        // and additional data re-wraps them under `data`, which would give this
        // one endpoint a different user shape from every other.
        return response()->json([
            'welcomed' => $claimed,
            'user' => new UserResource($user->refresh()),
        ]);
    }

    /**
     * The owner answered "הכול מוכר לי" on the notice an OAuth account claim
     * leaves when other people's access stayed in place: stop asking.
     *
     * An impersonated session never clears it. The answer is the account
     * holder's to give, about access only they can recognise.
     */
    public function acknowledgeClaimReview(Request $request)
    {
        $user = $this->resolveCurrentUser($request);

        if (!$user instanceof User) {
            return response()->json(['message' => trans('messages.auth.unauthenticated')], 401);
        }

        if (!$this->impersonating()) {
            User::query()->whereKey($user->getKey())->update(['claim_review_pending_at' => null]);
        }

        return response()->json(new UserResource($user->refresh()));
    }

    /**
     * The answers the post-signup "how did you hear about us" card offers.
     *
     * An allowlist rather than free text so the backoffice `signup_source`
     * column stays groupable — the whole point of the question is counting
     * cohorts, which one-off spellings destroy. `other` is the escape hatch and
     * carries an optional short note appended as `other: <note>`.
     */
    private const SIGNUP_SOURCES = [
        'google_search',
        'facebook',
        'instagram',
        'linkedin',
        'tiktok',
        'youtube',
        'friend',
        'colleague',
        'blog_article',
        'ai_assistant',
        'other',
    ];

    /**
     * Record how the user heard about Formy.
     *
     * Asked once on /welcome instead of during sign-up: the register form is a
     * conversion surface and every extra field costs completions, while this
     * answer is only ever read by the backoffice. Write-once — a user can
     * answer it, but re-posting cannot overwrite an existing answer, so a
     * replayed request or a second tab never rewrites attribution history.
     */
    public function recordSignupSource(Request $request)
    {
        $data = $request->validate([
            'source' => ['required', 'string', Rule::in(self::SIGNUP_SOURCES)],
            'note' => ['nullable', 'string', 'max:120'],
        ]);

        $user = $this->resolveCurrentUser($request);

        if (!$user instanceof User) {
            return response()->json(['message' => trans('messages.auth.unauthenticated')], 401);
        }

        // Only the account holder can say how they heard about us.
        if ($this->impersonating()) {
            return new UserResource($user);
        }

        $value = $data['source'];

        if ($value === 'other' && filled($data['note'] ?? null)) {
            // Column is a plain string(255); keep the composite well under it.
            $value = 'other: ' . mb_substr(trim($data['note']), 0, 120);
        }

        // Conditional UPDATE for the same reason completeTour uses one: the
        // resolved actor can be a stale snapshot and concurrent tabs can both
        // post here. `whereNull` makes the first answer win.
        User::query()
            ->whereKey($user->getKey())
            ->whereNull('hear_about_us')
            ->update(['hear_about_us' => $value]);

        return new UserResource($user->refresh());
    }

    public function deleteAccount(Request $request)
    {
        $this->middleware('auth');

        $user = $this->resolveCurrentUser($request);

        if (!$user instanceof User) {
            return response()->json(['message' => trans('messages.auth.unauthenticated')], 401);
        }

        if ($user->admin) {
            return $this->error([
                'message' => trans('messages.auth.cannot_delete_admin'),
            ]);
        }
        // Evidence is revoked inside the deletion itself (the User and
        // Workspace model hooks), under the entitlement locks, so a cancelled
        // deletion rolls the revocations back with it.
        if ($user->delete() !== true) {
            abort(409, trans('messages.auth.account_delete_cancelled'));
        }

        return $this->success([
            'message' => trans('messages.auth.goodbye'),
        ]);
    }

    /**
     * Resolve via CurrentActor (with a session-user fallback) so the local-actor seam
     * never falls back to Auth::user(), which can be null in local mode.
     */
    private function resolveCurrentUser(Request $request): ?User
    {
        $user = app(CurrentActor::class)->user();
        if ($user instanceof User) {
            return $user;
        }

        $requestUser = $request->user();

        return $requestUser instanceof User ? $requestUser : null;
    }

    /**
     * Whether this request is staff acting as the account through an
     * impersonation token. A token whose claims cannot be read is treated as
     * one, so a malformed session can never give consent on someone's behalf.
     */
    private function impersonating(): bool
    {
        $guard = Auth::guard('api');

        if (! $guard->check() || $guard->getToken() === null) {
            return false;
        }

        try {
            $payload = $guard->payload();

            return (bool) $payload->get('impersonating')
                || (bool) $payload->get('admin_impersonating')
                || $payload->get('impersonator_id') !== null;
        } catch (\Throwable) {
            return true;
        }
    }
}
