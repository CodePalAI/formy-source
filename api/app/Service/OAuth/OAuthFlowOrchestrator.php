<?php

namespace App\Service\OAuth;

use App\Http\Controllers\Auth\Traits\ManagesJWT;
use App\Http\Resources\OAuthProviderResource;
use App\Integrations\OAuth\OAuthProviderService;
use App\Service\Acquisition\SignupRefAttribution;
use App\Service\Auth\NativeOAuthNamespace;
use App\Service\Auth\NativeOAuthNamespaceSnapshot;
use App\Service\Auth\OAuthAuthenticationProvenance;
use App\Service\OAuth\OAuthProviderService as OAuthProviderServiceClass;
use GuzzleHttp\Exception\TransferException;
use Illuminate\Auth\Events\Registered;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Log;
use Laravel\Socialite\Two\InvalidStateException;

/**
 * OAuthFlowOrchestrator
 *
 * Orchestrates the OAuth authentication and integration flows.
 * Handles:
 * - OAuth redirect initiation with state token generation
 * - OAuth callback processing (authorization code exchange)
 * - Widget-based OAuth flows (Google One Tap)
 * - Intent routing (auth vs integration)
 * - Error handling and validation
 *
 * Delegates specific responsibilities to specialized services:
 * - OAuthContextService: Context/metadata storage
 * - OAuthUserDataService: User data extraction
 * - OAuthUserService: User creation/lookup
 * - OAuthInviteService: Invite validation
 */
class OAuthFlowOrchestrator
{
    use ManagesJWT;

    public const INTENT_AUTH = 'auth';
    public const INTENT_INTEGRATION = 'integration';
    public const INTENT_FORMS_IMPORT = 'forms_import';
    public const INTENTS = [self::INTENT_AUTH, self::INTENT_INTEGRATION, self::INTENT_FORMS_IMPORT];
    public const CONTEXT_INITIATOR_KEY = 'initiator_id';

    public function __construct(
        private OAuthContextService $contextService,
        private OAuthInviteService $inviteService,
        private OAuthUserDataService $userDataService,
        private OAuthUserService $oauthUserService,
        private OAuthProviderServiceClass $oauthProviderService,
        private NativeOAuthNamespace $nativeNamespace,
        private OAuthAuthenticationProvenance $provenance,
        private OAuthBrowserBinding $browserBinding,
    ) {
    }

    /**
     * Process OAuth redirect request
     * Stores context with UTM data and generates state token for security.
     * The response carries the cookie that binds the state to this browser
     * (see OAuthBrowserBinding).
     */
    public function processRedirect(string $provider, array $params): JsonResponse
    {
        try {
            $providerService = OAuthProviderService::from($provider);
        } catch (\ValueError $e) {
            abort(400, __('messages.oauth.invalid_provider', ['provider' => $provider]));
        }
        // A widget provider has no authorization URL. Refuse it here, before a
        // context or browser-binding cookie is issued, instead of letting its
        // driver throw a 500 from getRedirectUrl() (FORMY-PHP-5R).
        if (!$providerService->usesRedirectFlow()) {
            abort(400, __('messages.oauth.no_redirect_auth'));
        }
        $intent = $params['intent'];
        $inviteToken = $params['invite_token'] ?? null;

        // Validate intent requirements
        $this->validateIntentRequirements($intent, $providerService);

        // Handle invite validation for auth flows
        $invitedEmail = null;
        if ($inviteToken && $intent === self::INTENT_AUTH) {
            $invitedEmail = $this->inviteService->getInvitedEmail($inviteToken);
        }

        $namespace = $intent === self::INTENT_AUTH ? $this->nativeNamespace->capture($providerService) : null;
        $browserNonce = $this->browserBinding->newNonce();

        // Store context and get state token
        $stateToken = $this->contextService->storeContext([
            OAuthBrowserBinding::CONTEXT_KEY => $this->browserBinding->contextValue($browserNonce),
            // A connection lands on whoever is signed in at the callback, so
            // it has to be the account that started it.
            self::CONTEXT_INITIATOR_KEY => $this->requiresInitiator($intent) ? Auth::id() : null,
            // Which provider this state was issued for. Apple's form_post bridge
            // forwards only states issued for Apple.
            'provider' => $providerService->value,
            'intent' => $intent,
            'utm_data' => $params['utm_data'] ?? null,
            'acquisition' => $params['acquisition'] ?? null,
            'signup_ref' => $intent === self::INTENT_AUTH ? SignupRefAttribution::capture(
                array_key_exists('signup_ref', $params),
                $params['signup_ref'] ?? null,
                $params['intention'] ?? null,
            ) : null,
            'invited_email' => $invitedEmail,
            'invite_token' => $inviteToken,
            'intention' => $intent === self::INTENT_AUTH
                ? AuthIntention::normalize($params['intention'] ?? null)
                : ($params['intention'] ?? null),
            'autoClose' => $params['autoClose'] ?? false,
            ...($namespace === null ? [] : [NativeOAuthNamespace::CONTEXT_KEY => $namespace->context()]),
        ]);

        // Configure OAuth driver
        $driver = $providerService->getDriver();
        $scopes = $driver->getScopesForIntent($intent);

        // Generic approach: Set email restrictions if supported
        $this->inviteService->configureDriverEmailRestrictions($driver, $invitedEmail);

        // Set scopes
        if (!empty($scopes)) {
            $driver->setScopes($scopes);
        }

        // Set state parameter for OAuth flow
        $driver->setState($stateToken);

        return response()->json([
            'url' => $driver->getRedirectUrl(),
            'state' => $stateToken
        ])->withCookie($this->browserBinding->cookie($stateToken, $browserNonce, request()));
    }

    /**
     * Process OAuth callback
     * Retrieves context from state token and creates/authenticates user
     */
    public function processCallback(string $provider, array $params): JsonResponse
    {
        try {
            $providerService = OAuthProviderService::from($provider);
        } catch (\ValueError $e) {
            return response()->json(['error' => __('messages.oauth.invalid_provider', ['provider' => $provider])], 400);
        }

        // A widget provider never issues an authorization code, and its driver
        // cannot exchange one. Refuse it before the context is read.
        if (!$providerService->usesRedirectFlow()) {
            return response()->json(['error' => __('messages.oauth.no_redirect_auth')], 400);
        }

        // Abandoned, replayed and bot-triggered callbacks arrive without a usable
        // authorization code. Fail fast so we never spend an outbound token-exchange
        // request on them, and never surface the provider's error as a 500.
        if (empty($params['code'])) {
            return response()->json(['error' => __('messages.oauth.authorization_failed')], 400);
        }

        $stateToken = $params['state'] ?? null;
        $context = $this->contextService->getContext($stateToken);
        if (!$context) {
            return response()->json(['error' => __('messages.oauth.context_expired')], 419);
        }

        // Both checks come before the token exchange: a callback from another
        // browser or another account spends nothing and creates nothing.
        if (!$this->browserBinding->matches((string) $stateToken, $context, request())) {
            Log::warning('OAuth callback from a browser that did not start the flow', [
                'provider' => $providerService->value,
                'intent' => $context['intent'] ?? null,
            ]);

            return response()->json([
                'message' => __('messages.oauth.browser_mismatch'),
                'error' => 'oauth_browser_mismatch',
            ], 403);
        }
        if ($this->requiresInitiator($context['intent'] ?? null)) {
            if (!Auth::check()) {
                return response()->json(['error' => __('messages.oauth.integration_requires_auth')], 401);
            }
            $initiator = $context[self::CONTEXT_INITIATOR_KEY] ?? null;
            if ($initiator === null || (string) Auth::id() !== (string) $initiator) {
                Log::warning('OAuth connection callback for a different account than the one that started it', [
                    'provider' => $providerService->value,
                    'intent' => $context['intent'],
                ]);

                return response()->json([
                    'message' => __('messages.oauth.initiator_mismatch'),
                    'error' => 'oauth_initiator_mismatch',
                ], 403);
            }
        }

        $namespace = $context['intent'] === self::INTENT_AUTH
            ? $this->nativeNamespace->fromContext($context, $providerService) : null;

        // Get user data from OAuth provider. For Apple this includes verifying
        // the identity token in the response: signature, audience, expiry and
        // the nonce bound to this state. A token that fails is the same dead
        // end as a refused code, not a server error.
        try {
            $userData = $this->userDataService->extractFromRedirect($providerService);
        } catch (TransferException|InvalidStateException $e) {
            Log::warning('OAuth authorization code exchange failed', [
                'provider' => $providerService->value,
                'reason' => $e->getMessage(),
            ]);

            return response()->json(['error' => __('messages.oauth.authorization_failed')], 400);
        }

        $intent = $context['intent'];
        $invitedEmail = $context['invited_email'] ?? null;
        $inviteToken = $params['invite_token'] ?? $context['invite_token'] ?? null;

        $result = $this->handleIntent($intent, $providerService, $userData, $inviteToken, $invitedEmail, $namespace);
        $this->contextService->clearContext($stateToken);

        return $result->withCookie($this->browserBinding->forget((string) $stateToken, request()));
    }

    /**
     * Process widget-based OAuth callback
     * Handles widget flows (Google One Tap) that don't use state tokens
     * Extracts and stores context for user creation
     */
    public function processWidgetCallback(string $service, Request $request): JsonResponse
    {
        try {
            $providerService = OAuthProviderService::from($service);
        } catch (\ValueError $e) {
            return response()->json(['error' => __('messages.oauth.invalid_provider', ['provider' => $service])], 400);
        }
        $intent = $request->input('intent');
        $inviteToken = $request->input('invite_token');

        // Validate intent requirements
        try {
            $this->validateIntentRequirements($intent, $providerService);
        } catch (\Symfony\Component\HttpKernel\Exception\HttpException $e) {
            return response()->json(['error' => $e->getMessage()], $e->getStatusCode());
        }

        // Handle invite validation for auth flows
        $invitedEmail = null;
        if ($inviteToken && $intent === self::INTENT_AUTH) {
            $invitedEmail = $this->inviteService->getInvitedEmail($inviteToken);
        }

        // Get user data from widget
        $namespace = $intent === self::INTENT_AUTH ? $this->nativeNamespace->capture($providerService) : null;
        $userData = $this->userDataService->extractFromWidget($providerService, $request);

        // Store widget context for later retrieval during user creation
        $context = [
            'intent' => $intent,
            'intention' => $intent === self::INTENT_AUTH ? AuthIntention::normalize($request->input('intention')) : null,
            'utm_data' => $request->input('utm_data'),
            'acquisition' => $request->input('acquisition'),
            'signup_ref' => $intent === self::INTENT_AUTH ? SignupRefAttribution::capture(
                $request->has('signup_ref'),
                $request->input('signup_ref'),
                $request->input('intention'),
            ) : null,
            'invite_token' => $inviteToken,
            'invited_email' => $invitedEmail,
        ];
        $this->contextService->storeWidgetContext($context);

        $result = $this->handleIntent($intent, $providerService, $userData, $inviteToken, $invitedEmail, $namespace);
        $this->contextService->clearWidgetContext();

        return $result;
    }

    /**
     * Handle intent-based flow
     */
    private function handleIntent(
        string $intent,
        OAuthProviderService $providerService,
        array $userData,
        ?string $inviteToken = null,
        ?string $invitedEmail = null,
        ?NativeOAuthNamespaceSnapshot $namespace = null,
    ): JsonResponse {
        return match ($intent) {
            self::INTENT_AUTH => $this->handleAuthenticationFlow(
                $providerService,
                $userData,
                $inviteToken,
                $invitedEmail,
                $namespace,
            ),
            self::INTENT_INTEGRATION, self::INTENT_FORMS_IMPORT => $this->handleIntegrationFlow(
                $providerService,
                $userData
            ),
            default => response()->json(['error' => __('messages.oauth.invalid_intent')], 400)
        };
    }

    /**
     * Handle authentication flow (create user + authenticate)
     * OAuthUserService will retrieve UTM data directly from context service
     */
    private function handleAuthenticationFlow(
        OAuthProviderService $providerService,
        array $userData,
        ?string $inviteToken = null,
        ?string $invitedEmail = null,
        ?NativeOAuthNamespaceSnapshot $namespace = null,
    ): JsonResponse {
        // An address is the whole basis of a Formy account: it is the identity,
        // the login, and the notification channel. Providers can legitimately
        // return none — Facebook's consent dialog lets people untick email and
        // still complete the flow, and a phone-only Meta account has nothing to
        // give. normalizeUserData() allows that (Telegram integrations have no
        // email either), so the auth path has to refuse it here.
        //
        // Without this the flow ran on to `strtolower(null)` and then inserted
        // an account with an empty address: unusable, un-loggable-into,
        // impossible to register over, and a unique-constraint 500 for the next
        // person it happened to.
        if (empty($userData['email'])) {
            Log::warning('OAuth provider returned no email address', [
                'provider' => $providerService->value,
            ]);

            return response()->json([
                'message' => __('messages.oauth.email_required', [
                    'provider' => $providerService->displayName(),
                ]),
                'error' => 'oauth_email_missing',
            ], 422);
        }

        // Generic email validation (no provider-specific logic)
        try {
            $this->inviteService->validateEmailRestrictions($userData['email'], $invitedEmail);
        } catch (\Symfony\Component\HttpKernel\Exception\HttpException $e) {
            return response()->json(['error' => $e->getMessage()], $e->getStatusCode());
        }

        // Find or create user
        $user = $this->oauthUserService->findOrCreateUser($userData, $providerService, $inviteToken);

        // Create/update OAuth provider record
        $attempt = $this->provenance->beginNativeLogin($user, $providerService, $userData, $namespace);

        if ($user->new_user === true) {
            event(new Registered($user));
        }

        $context = request()->routeIs('oauth.widget.callback')
            ? $this->contextService->getWidgetContext() : $this->contextService->getContext();

        // sendLoginResponse() automatically handles 2FA check and blocked user check
        return $this->sendLoginResponse($user, [
            'method' => 'oauth',
            'provider' => $providerService->value,
        ], [
            'is_invited' => $inviteToken !== null,
            'auth_intention' => AuthIntention::normalize($context['intention'] ?? null),
        ], $attempt);
    }

    /**
     * Handle integration flow (connect OAuth provider to existing user)
     */
    private function handleIntegrationFlow(OAuthProviderService $providerService, array $userData): JsonResponse
    {
        if (!Auth::check()) {
            return response()->json(['error' => __('messages.oauth.integration_requires_auth')], 401);
        }

        /** @var \App\Models\User $user */
        $user = Auth::user();

        // Create/update OAuth provider record
        $oauthProvider = $this->oauthProviderService->createOrUpdateProvider(
            $user,
            $providerService,
            $userData
        );

        // Retrieve context data (autoClose and intention from stored context)
        $context = $this->contextService->getContext() ?? [];

        return response()->json([
            'provider' => OAuthProviderResource::make($oauthProvider),
            'autoClose' => $context['autoClose'] ?? false,
            'intention' => $context['intention'] ?? null,
        ]);
    }

    private function requiresInitiator(?string $intent): bool
    {
        return in_array($intent, [self::INTENT_INTEGRATION, self::INTENT_FORMS_IMPORT], true);
    }

    /**
     * Validate intent requirements
     */
    private function validateIntentRequirements(string $intent, OAuthProviderService $providerService): void
    {
        if (in_array($intent, [self::INTENT_INTEGRATION, self::INTENT_FORMS_IMPORT], true) && !Auth::check()) {
            abort(401, __('messages.oauth.integration_requires_auth'));
        }

        if (!$providerService->supportsIntent($intent)) {
            abort(400, __('messages.oauth.unsupported_intent'));
        }
    }
}
