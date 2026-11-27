<?php

namespace App\Service\AI\Guest;

use App\Rules\ValidReCaptcha;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * The CAPTCHA every guest conversion is behind.
 *
 * The sign-up rule only asks Google whether the token was solved. A token is
 * also valid when it was solved on somebody else's page with our site key, so
 * this also requires the hostname it was solved on to be ours. The guest's IP
 * is not sent: Google sees it from the browser already, and the check does
 * not need it.
 */
final class GuestCaptcha
{
    public function verify(mixed $token): bool
    {
        if (! is_string($token) || $token === '' || strlen($token) > 4096) {
            return false;
        }

        $secret = config('services.re_captcha.secret_key');

        if (! filled($secret)) {
            return false;
        }

        try {
            $response = Http::asForm()->timeout(5)->post(ValidReCaptcha::RECAPTCHA_VERIFY_URL, [
                'secret' => $secret,
                'response' => $token,
            ]);
        } catch (Throwable) {
            return false;
        }

        $hostname = $response->json('hostname');

        return $response->json('success') === true
            && is_string($hostname)
            && in_array(strtolower($hostname), $this->allowedHostnames(), true);
    }

    /**
     * @return list<string>
     */
    public function allowedHostnames(): array
    {
        $configured = array_values(array_filter((array) config('formy.guest_ai.captcha_hostnames', []), 'is_string'));

        if ($configured !== []) {
            return array_map('strtolower', $configured);
        }

        $host = parse_url((string) config('app.front_url'), PHP_URL_HOST);

        return is_string($host) && $host !== '' ? [strtolower($host)] : [];
    }
}
