<?php

namespace App\Service\AI;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use OpenAI\Exceptions\ErrorException;
use OpenAI\Exceptions\RateLimitException;
use OpenAI\Exceptions\ServerException;
use OpenAI\Exceptions\TransporterException;
use Throwable;

/**
 * Why an AI request failed, in the three ways an author can act on.
 *
 * "Something went wrong, try again" is the wrong answer to all three. When
 * the provider is unavailable (the account is out of credit, the key was
 * revoked) nothing the author tries will work, and saying so lets them move
 * on to a blank form or a template. When it is busy, waiting a minute will.
 * Only the rest is about this request, and even then the files stay attached.
 */
final class AiFailure
{
    public const UNAVAILABLE = 'ai_unavailable';
    public const BUSY = 'ai_busy';
    public const FAILED = 'generation_failed';

    private const UNAVAILABLE_FLAG = 'ai:provider-unavailable';
    private const ALERTED_FLAG = 'ai:provider-unavailable-alerted';
    private const UNAVAILABLE_SINCE = 'ai:provider-unavailable-since';
    private const PROBE_RESULT = 'ai:provider-probe';

    /**
     * How long a refusal on the account keeps new requests answered at once.
     *
     * Longer than the provider probe's five-minute cadence, so that while the
     * outage lasts the probe keeps it raised without a gap a request could
     * fall into. Recovery does not wait for it: the first request or probe
     * that succeeds clears it.
     */
    private const UNAVAILABLE_MINUTES = 10;

    /**
     * Error codes OpenAI uses for an account that cannot make requests at all.
     * The billing ones share the type `insufficient_quota`, and only the code
     * says which limit it was; see
     * https://developers.openai.com/api/docs/guides/error-codes.
     */
    private const ACCOUNT_CODES = [
        'insufficient_quota', 'credit_balance_exhausted', 'billing_hard_limit_reached',
        'organization_spend_limit_exceeded', 'project_spend_limit_exceeded',
        'organization_usage_limit_exceeded',
        'invalid_api_key', 'account_deactivated', 'invalid_organization',
        'unsupported_country_region_territory',
    ];

    public static function code(Throwable $exception): string
    {
        for ($cause = $exception; $cause !== null; $cause = $cause->getPrevious()) {
            if ($cause instanceof RateLimitException) {
                return self::mentionsAccountProblem((string) $cause->response->getBody()) ? self::UNAVAILABLE : self::BUSY;
            }
            if ($cause instanceof ErrorException) {
                $code = strtolower((string) ($cause->getErrorCode() ?? ''));
                $type = strtolower((string) ($cause->getErrorType() ?? ''));
                if (in_array($code, self::ACCOUNT_CODES, true) || in_array($type, self::ACCOUNT_CODES, true)) {
                    return self::UNAVAILABLE;
                }
                // A key, organisation or region the provider will not serve.
                // Nothing in the request causes these, and none of them clears
                // by itself, whatever code the body happens to carry.
                if (in_array($cause->getStatusCode(), [401, 403], true)) {
                    return self::UNAVAILABLE;
                }
                // A service tier the project does not allow: a setting on the
                // provider's side that refuses every request the same way. The
                // SDK drops the error's `param`, so the message is what names it.
                if ($cause->getStatusCode() === 400 && str_contains($cause->getMessage(), 'service_tier')) {
                    return self::UNAVAILABLE;
                }
                if ($type === 'server_error' || $code === 'server_error') {
                    return self::BUSY;
                }

                return self::FAILED;
            }
            if ($cause instanceof ServerException || $cause instanceof TransporterException) {
                return self::BUSY;
            }
        }

        return self::FAILED;
    }

    /**
     * The provider does not know the model a request named, or the project
     * lost access to it.
     *
     * Not an account problem by itself: only the requests naming that model
     * fail, and the document reader can be pointed at a different model from
     * everything else. The provider probe, which asks the model every
     * author-facing feature uses, treats it as one.
     */
    public static function modelMissing(Throwable $exception): bool
    {
        for ($cause = $exception; $cause !== null; $cause = $cause->getPrevious()) {
            if ($cause instanceof ErrorException) {
                return strtolower((string) ($cause->getErrorCode() ?? '')) === 'model_not_found';
            }
        }

        return false;
    }

    /** The sentence the author is shown for a code. */
    /**
     * The organisation's AI pool refusing the extra pages of a document read,
     * once the job has started: said as the pool's own refusal, not as a
     * failed generation.
     */
    public static function enterpriseQuotaRefusal(Throwable $exception): ?\App\Exceptions\PlanLimitException
    {
        for ($cause = $exception; $cause !== null; $cause = $cause->getPrevious()) {
            if ($cause instanceof \App\Exceptions\PlanLimitException && $cause->limitCode === 'enterprise_ai_quota') {
                return $cause;
            }
        }

        return null;
    }

    public static function message(string $code): string
    {
        return trans('messages.ai_form.' . (in_array($code, [self::UNAVAILABLE, self::BUSY], true) ? $code : 'failed'));
    }

    /**
     * Record what a failure says about the provider. An unavailable provider
     * fails every request the same way, so while it lasts new requests are
     * answered at once instead of after an upload and a wait, and the team is
     * told once an hour.
     */
    public static function note(Throwable $exception, string $code): void
    {
        if ($code !== self::UNAVAILABLE) {
            return;
        }

        Cache::put(self::UNAVAILABLE_FLAG, true, now()->addMinutes(self::UNAVAILABLE_MINUTES));
        Cache::add(self::UNAVAILABLE_SINCE, now()->toIso8601String(), now()->addDays(7));

        if (Cache::add(self::ALERTED_FLAG, true, now()->addHour())) {
            // The marker is what the CloudWatch alarm in infra/terraform/alarms.tf
            // counts; keep the two in step. Critical, so it reaches Sentry too.
            Log::critical('AiProviderUnavailable: every AI feature is failing until the OpenAI account is fixed (credit balance, spend limit, API key).', [
                'exception_class' => $exception::class,
                'detail' => mb_substr(self::detail($exception), 0, 300),
            ]);
        }
    }

    /** A request just succeeded, so whatever was wrong is not any more. */
    public static function recovered(): void
    {
        Cache::forget(self::UNAVAILABLE_FLAG);
        Cache::forget(self::ALERTED_FLAG);
        Cache::forget(self::UNAVAILABLE_SINCE);
    }

    public static function providerUnavailable(): bool
    {
        return (bool) Cache::get(self::UNAVAILABLE_FLAG, false);
    }

    /**
     * Keep the outcome of the latest provider probe for the admin console.
     * `$code` is null for a probe the provider answered.
     */
    public static function recordProbe(?string $code): void
    {
        Cache::put(self::PROBE_RESULT, [
            'checked_at' => now()->toIso8601String(),
            'outcome' => $code ?? 'ok',
        ], now()->addDay());
    }

    /**
     * What is known about the provider right now, for the admin console.
     *
     * @return array{unavailable: bool, unavailable_since: ?string, probe: ?array{checked_at: string, outcome: string}}
     */
    public static function status(): array
    {
        $unavailable = self::providerUnavailable();
        $probe = Cache::get(self::PROBE_RESULT);

        return [
            'unavailable' => $unavailable,
            'unavailable_since' => $unavailable ? Cache::get(self::UNAVAILABLE_SINCE) : null,
            'probe' => is_array($probe) ? $probe : null,
        ];
    }

    private static function mentionsAccountProblem(string $body): bool
    {
        foreach (self::ACCOUNT_CODES as $code) {
            if (str_contains($body, $code)) {
                return true;
            }
        }

        return false;
    }

    private static function detail(Throwable $exception): string
    {
        $detail = $exception->getMessage();

        for ($cause = $exception; $cause !== null; $cause = $cause->getPrevious()) {
            if ($cause instanceof RateLimitException || $cause instanceof ServerException) {
                $detail = (string) $cause->response->getBody();
                break;
            }
            if ($cause instanceof ErrorException) {
                $detail = $cause->getMessage();
                break;
            }
        }

        // A refused key is quoted back in the provider's message, partly masked.
        return (string) preg_replace('/\bsk-[A-Za-z0-9_*\-]+/', 'sk-[redacted]', $detail);
    }
}
