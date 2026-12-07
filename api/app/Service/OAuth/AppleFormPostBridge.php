<?php

namespace App\Service\OAuth;

use App\Integrations\OAuth\Drivers\OAuthAppleDriver;
use App\Integrations\OAuth\OAuthProviderService;
use Illuminate\Support\Facades\Log;
use JsonException;

/**
 * The first stop of Apple's callback.
 *
 * Asking Apple for the name and email scopes obliges `response_mode=form_post`:
 * Apple's page submits a cross-site POST carrying `code`, `state`, an
 * `id_token` and, on the first authorization only, a `user` JSON object with
 * the person's name, to the Services ID's Return URL. That URL is the API
 * route in front of this class, not the page that finishes signing in.
 *
 * This turns the POST back into the redirect every other provider makes. It
 * keeps the one thing only this request carries, the name, in the OAuth
 * context of the state, then sends the browser to the front-end callback page
 * with the code and the state. That page completes the sign-in through
 * `oauth.callback` exactly as it does for Google and Facebook, so the popup
 * flow, the native provenance writer and the registration hooks keyed to that
 * route (TemplateSourceAttribution among them) see nothing new.
 *
 * It therefore never signs anyone in and never creates an account. The
 * front-channel `id_token` is ignored: the token exchange returns its own,
 * verified one. Codes and tokens are forwarded, never logged.
 */
final class AppleFormPostBridge
{
    /**
     * Apple's `user` object is a few hundred bytes; anything far larger is not
     * a name worth parsing.
     */
    private const MAX_USER_PAYLOAD = 4096;

    private const MAX_CODE_LENGTH = 1024;

    /**
     * The width of `users.name`.
     */
    private const MAX_NAME_LENGTH = 255;

    public function __construct(private OAuthContextService $contexts)
    {
    }

    /**
     * Where to send the browser next: always Formy's own callback page, with
     * the code and the state only for a flow this server started for Apple.
     *
     * @param  array<string, mixed>  $input  The fields Apple posted.
     */
    public function destination(array $input): string
    {
        $state = $input['state'] ?? null;
        $context = is_string($state) && $state !== '' ? $this->contexts->getContext($state) : null;

        if (!is_array($context) || ($context['provider'] ?? null) !== OAuthProviderService::Apple->value) {
            // Expired (the context lives five minutes, and Apple's own two-step
            // verification can take longer), or never issued at all. Nothing
            // is stored and the code goes no further.
            Log::warning('Apple sign-in callback arrived for an unknown or expired state', [
                'state_present' => is_string($state) && $state !== '',
            ]);

            return $this->callbackPage(['error' => 'invalid_state']);
        }

        $code = $input['code'] ?? null;
        if (!is_string($code) || $code === '' || strlen($code) > self::MAX_CODE_LENGTH) {
            // Typically `user_cancelled_authorize`: the person closed Apple's
            // dialog. The callback page reports it like any failed sign-in.
            return $this->callbackPage(['error' => $this->errorCode($input['error'] ?? null)]);
        }

        $name = $this->firstAuthorizationName($input['user'] ?? null);
        if ($name !== null) {
            $this->contexts->mergeContext($state, [OAuthAppleDriver::CONTEXT_NAME_KEY => $name]);
        }

        return $this->callbackPage(['code' => $code, 'state' => $state]);
    }

    private function callbackPage(array $query): string
    {
        return front_url('/oauth/apple/callback?' . http_build_query($query));
    }

    private function errorCode(mixed $error): string
    {
        return is_string($error) && preg_match('/^[a-z0-9_]{1,64}$/D', $error) === 1
            ? $error
            : 'authorization_failed';
    }

    /**
     * The name from Apple's `user` object, as a display name and nothing more:
     * Apple does not sign it, and anyone can post this route, so it is treated
     * as the user input it is. The address in the same object is ignored; the
     * one in the verified identity token is the one that counts.
     */
    private function firstAuthorizationName(mixed $payload): ?string
    {
        if (!is_string($payload) || $payload === '' || strlen($payload) > self::MAX_USER_PAYLOAD) {
            return null;
        }

        try {
            $user = json_decode($payload, true, 8, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            return null;
        }

        $parts = [];
        foreach (['firstName', 'lastName'] as $field) {
            $part = data_get($user, "name.{$field}");
            if (!is_string($part) || !mb_check_encoding($part, 'UTF-8')) {
                continue;
            }
            // Control characters and bidirectional overrides have no place in
            // a name that is shown back to people.
            $part = (string) preg_replace('/[\p{Cc}\x{202A}-\x{202E}\x{2066}-\x{2069}]+/u', '', $part);
            $part = trim((string) preg_replace('/\s+/u', ' ', $part));
            if ($part !== '') {
                $parts[] = $part;
            }
        }

        $name = trim(mb_substr(implode(' ', $parts), 0, self::MAX_NAME_LENGTH));

        return $name === '' ? null : $name;
    }
}
