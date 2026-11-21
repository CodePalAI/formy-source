<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Http\Resources\UserResource;
use App\Models\Messaging\AccountMessagingConsent;
use App\Models\User;
use App\Service\WorkspaceInviteService;
use App\Service\Auth\AccountPhone;
use App\Service\Auth\EmailVerificationSender;
use App\Service\Auth\RegistrationPolicy;
use App\Service\Forms\CaptchaConfig;
use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Foundation\Auth\RegistersUsers;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use App\Rules\AccountMobilePhone;
use App\Rules\PasswordRules;
use App\Rules\ValidReCaptcha;

class RegisterController extends Controller
{
    use RegistersUsers;

    private ?bool $appsumoLicense = null;

    /**
     * Create a new controller instance.
     *
     * @return void
     */
    public function __construct()
    {
        $this->middleware('guest');

        $appEnv = (string) config('app.env', 'production');

        if (!in_array($appEnv, ['testing', 'e2e'], true)) {
            $this->middleware('throttle:5,1,registration-minute:')->only('register'); // 5 attempts per minute
            $this->middleware('throttle:30,60,registration-hour:')->only('register'); // 30 attempts per hour
        }
    }

    /**
     * The user has been registered.
     *
     * @param  \App\User  $user
     * @return \Illuminate\Http\JsonResponse
     */
    protected function registered(Request $request, User $user)
    {
        if ($user instanceof MustVerifyEmail) {
            return response()->json(['status' => trans('verification.sent')]);
        }

        // Formy: the User model deliberately does NOT implement the
        // MustVerifyEmail *contract* (only the trait), so Laravel's
        // SendEmailVerificationNotification listener is a no-op and sign-in is
        // never blocked. Verification is a soft gate instead — users can sign
        // in and build forms immediately, but cannot publish until they verify
        // (see App\Service\Auth\EmailVerificationGate). We therefore dispatch
        // the verification email explicitly on first registration. Invited
        // users are pre-verified in create() (the invite proves inbox control),
        // so this only sends for standalone sign-ups.
        //
        // The send is deliberately non-fatal. The user row is committed by
        // create() *before* we get here and the JWT is minted *after*, so
        // letting a transport error propagate would 500 the request and leave
        // an orphan: the account exists, so retrying hits `unique:users`
        // ("email already taken"), but the client never received a token and
        // the address was never verified. That account is unreachable without
        // an operator. A failed email is recoverable — the user lands on
        // /welcome with a resend button — so we log and carry on.
        if (! $user->hasVerifiedEmail()) {
            try {
                $user->sendEmailVerificationNotification(EmailVerificationSender::SOURCE_REGISTRATION);
            } catch (\Throwable $exception) {
                Log::error('Verification email failed to send on registration', [
                    'user_id' => $user->id,
                    'exception' => $exception::class,
                    'message' => $exception->getMessage(),
                ]);
            }
        }

        /** @var \Tymon\JWTAuth\JWTGuard $guard */
        $guard = Auth::guard('api');
        $user->jwtRemember = false;
        $token = $guard->fromUser($user);

        // The 'new_user' field is used by the front-end to ensure that we can track this event as a registration.
        return response()->json([
            'token' => $token,
            'token_type' => 'bearer',
            'expires_in' => $guard->factory()->getTTL() * 60,
            'appsumo_license' => $this->appsumoLicense,
            'new_user' => true,
            'user' => new UserResource($user),
            'marketing_event' => [
                'name' => \App\Service\Marketing\MetaConversions::COMPLETE_REGISTRATION,
                'id' => \App\Service\Marketing\MetaConversions::registrationEventId($user->id),
                'data' => [
                    'content_name' => 'Formy account',
                    'status' => 'registered',
                    'registration_method' => 'credentials',
                ],
            ],
        ]);
    }

    /**
     * Get a validator for an incoming registration request.
     *
     * @return \Illuminate\Contracts\Validation\Validator
     */
    protected function validator(array $data)
    {
        // Normalize the email to lowercase BEFORE validating so the
        // `unique:users` check runs on the same value create() persists
        // (create() lowercases the email). Postgres unique constraints are
        // case-sensitive, so without this a sign-up that differs only in
        // capitalization from an existing address slips past validation and
        // hits the DB constraint (UniqueConstraintViolationException) instead of
        // returning a clean "email already taken" validation error.
        if (isset($data['email']) && is_string($data['email'])) {
            $data['email'] = strtolower($data['email']);
        }

        $rules = [
            'name' => 'required|max:255',
            'email' => 'required|email:filter|max:255|unique:users|indisposable',
            'password' => PasswordRules::rules(),
            'appsumo_license' => ['nullable'],
            'invite_token' => ['nullable', 'string'],
            'utm_data' => ['nullable', 'array'],
            'acquisition' => ['nullable', 'array'],
            // Sanitised, never rejected: a malformed CTA ref must not block a
            // signup. SignupRefAttribution records it as `other_recorded`.
            'signup_ref' => ['nullable'],
        ];

        // Terms consent is required wherever the deployment is signing up
        // members of the public. Keyed off `app.self_hosted` alone, the hosted
        // deployment (which runs self-hosted=true by design) never enforced the
        // very checkbox its own register page renders.
        if (app(RegistrationPolicy::class)->requiresTermsConsent()) {
            $rules['agree_terms'] = ['required', Rule::in([true])];
        }

        // Formy: the account mobile. Ignored entirely while the mode is `off`,
        // so a client that sends it anyway changes nothing. `whatsapp_notice`
        // is deliberately not validated: an unknown notice keeps the number
        // and simply grants no WhatsApp message (see AccountConsent).
        $phoneMode = app(RegistrationPolicy::class)->phoneMode();
        if ($phoneMode !== RegistrationPolicy::PHONE_OFF) {
            $rules['phone'] = [
                $phoneMode === RegistrationPolicy::PHONE_REQUIRED ? 'required' : 'nullable',
                new AccountMobilePhone($data['whatsapp_notice'] ?? null),
            ];
        }

        // Enforce only a provider the API can actually verify, matching
        // AnswerFormRequest. `warnIfUnrenderable` makes the one dead end code
        // cannot repair — enforcing with no site key to serve, which blocks
        // every sign-up — loud instead of silent. The register page reads the
        // site key from /content/feature-flags, so the widget and this rule
        // resolve from the same config.
        if (CaptchaConfig::isVerifiable('recaptcha')) {
            CaptchaConfig::warnIfUnrenderable('recaptcha');

            $rules['g-recaptcha-response'] = [new ValidReCaptcha()];
        }

        return Validator::make($data, $rules, [
            'agree_terms' => trans('messages.auth.agree_terms_required'),
            'phone.required' => trans('messages.auth.phone.required'),
        ]);
    }

    /**
     * Create a new user instance after a valid registration.
     */
    protected function create(array $data)
    {
        // validator() lowercases its own copy of $data, but Laravel calls
        // validator($request->all()) and create($request->all()) with two
        // separate arrays, so that normalization never reaches here. Redo it
        // before the invite lookup runs: getWorkspaceAndRole() matches the
        // UserInvite row on this exact string, and Postgres compares
        // case-sensitively, so a user who retypes the pre-filled address with
        // different capitalization would be told their invite token is invalid.
        if (isset($data['email']) && is_string($data['email'])) {
            $data['email'] = strtolower($data['email']);
        }

        $this->checkRegistrationAllowed($data);

        // Flatten the first-touch acquisition payload into indexable columns
        // (falling back to the legacy utm_data blob) so the backoffice can
        // report which channel / landing page brought each sign-up in.
        //
        // Computed before the transaction opens: it is pure normalization of
        // request data with no writes of its own, and there is no reason to
        // hold row locks while it runs.
        $acquisition = \App\Service\Acquisition\SignupRefAttribution::apply(
            app(\App\Service\Acquisition\AcquisitionAttributionService::class)
                ->normalize($data['acquisition'] ?? null, $data['utm_data'] ?? null),
            // The marketing CTA that sent this signup (`/register?ref=...`).
            // Invite and AppSumo signups arrive through this same endpoint.
            \App\Service\Acquisition\SignupRefAttribution::capture(
                array_key_exists('signup_ref', $data),
                $data['signup_ref'] ?? null,
                $data['template_intention'] ?? null,
            ),
        );

        // A sign-up is three writes that only make sense together: resolve or
        // create the workspace, create the user, then join the two. Performed
        // unguarded, a failure in the middle leaves debris that nothing later
        // cleans up — an ownerless workspace, or (worse) a user with no
        // workspace membership at all, which every authenticated screen assumes
        // exists. The second case is not self-healing: the address is now taken,
        // so the person cannot re-register, and they cannot use the account
        // either.
        //
        // WorkspaceInviteService already opens its own transaction on the invite
        // branch; Laravel nests that as a savepoint, so wrapping here is safe.
        // The branch that leaks is the *other* one, where a standalone sign-up
        // creates a fresh workspace with no transaction of its own.
        $user = app(WorkspaceInviteService::class)->registration($data, function () use ($data, $acquisition) {
            $user = User::create([
                'name' => $data['name'],
                'email' => strtolower($data['email']),
                'password' => bcrypt($data['password']),
                // `hear_about_us` is deliberately NOT accepted here. It is asked
                // after sign-up (`/user/signup-source`) against a validated
                // allowlist, and that write is `whereNull` so the first value wins.
                // Seeding anything at registration — even a well-meant 'invite' —
                // permanently wins that race, so the user is never asked and the
                // column holds a value no breakdown or filter knows about.
                'utm_data' => array_key_exists('utm_data', $data) ? $data['utm_data'] : null,
                'meta' => [
                    'registration_ip' => request()->ip(),
                    'registration_user_agent' => mb_substr((string) request()->userAgent(), 0, 500),
                    'marketing_consent' => request()->headers->get(\App\Service\Marketing\MetaConversions::MARKETING_CONSENT_HEADER) === 'granted',
                ],
                ...$acquisition,
            ]);

            [$workspace, $role] = app(WorkspaceInviteService::class)->getWorkspaceAndRole($data);

            // Add relation with user
            $user->workspaces()->sync([
                $workspace->id => [
                    'role' => $role,
                ],
            ], false);

            // Formy: a user who registered through a workspace invite has already
            // proven control of their inbox — the invite token was emailed to this
            // exact address and matched at WorkspaceInviteService. Treat them as
            // verified so they can publish immediately and skip a redundant
            // verification email. Standalone sign-ups stay unverified until they
            // confirm via the email link (see registered() + EmailVerificationGate).
            if (! empty($data['invite_token']) && $user->email_verified_at === null) {
                $user->markEmailAsVerified();
            }

            // The AppSumo registration path only decrypts and updates a local
            // License row; it makes no network request. Keep that final write in
            // the same transaction as the account and membership so a database
            // failure cannot commit an account whose caller never receives a
            // token. Malformed/stale license links are handled as a non-fatal
            // "not attached" result inside registerWithLicense().
            $this->appsumoLicense = AppSumoAuthController::registerWithLicense(
                $user,
                $data['appsumo_license'] ?? null
            );

            // Formy: the account mobile, in the same transaction as the
            // account, so a failed sign-up leaves no number (and no consent)
            // behind. UserPhoneAdded waits for the commit.
            $phone = app(RegistrationPolicy::class)->phoneMode() === RegistrationPolicy::PHONE_OFF
                ? null
                : AccountPhone::parse($data['phone'] ?? null);
            if ($phone !== null) {
                app(AccountPhone::class)->save(
                    $user,
                    $phone,
                    $data['whatsapp_notice'] ?? null,
                    AccountMessagingConsent::SOURCE_REGISTER,
                );
            }

            return $user;
        });

        // Formy: the FeatureFlagsController cache key now bakes the
        // "first user exists?" signal into its suffix (`:setup_done` vs
        // `:setup_pending`), so the next request after the admin is created
        // automatically reads from a fresh slot — no manual invalidation
        // required for correctness. We still proactively forget the known
        // legacy suffix variants so the stale `setup_pending` blobs don't sit
        // in cache until their 1h TTL expires.
        if (config('app.self_hosted') && $user->id === 1) {
            foreach (['', ':dfm_off', ':apr_on', ':dfm_off:apr_on'] as $suffix) {
                \Illuminate\Support\Facades\Cache::forget('feature_flags' . $suffix);
            }
        }

        return $user;
    }

    private function checkRegistrationAllowed(array $data)
    {
        // Formy: the rules themselves live in RegistrationPolicy so that this
        // path and the OAuth sign-up path cannot answer the same question
        // differently — which is exactly what happened before, silently
        // disabling every social sign-up on the hosted deployment.
        if (app(RegistrationPolicy::class)->allowsFromRegistrationPayload($data)) {
            return;
        }

        return response()->json(['message' => trans('messages.auth.registration_disabled')], 400)->throwResponse();
    }
}
