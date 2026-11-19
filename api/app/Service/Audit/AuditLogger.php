<?php

namespace App\Service\Audit;

use App\Models\AdminAuditLog;
use App\Models\User;
use App\Service\Mcp\Http\McpLogEvent;
use App\Service\Mcp\Http\McpRequestScope;
use App\Service\Mcp\Observability\McpAuditActorScope;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpPrivateExecutionFailure;
use App\Service\Observability\FailOpenReporter;
use Closure;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use LengthException;
use LogicException;
use SensitiveParameter;
use Throwable;

/**
 * The one way anything is written to `admin_audit_logs`.
 *
 * Three rules hold for every caller, and they are the reason this is a service
 * rather than a handful of `Model::create` calls:
 *
 * 1. **Recording never throws.** An audit write failing must not fail the action it
 *    describes — a full disk should not stop a user logging in. Every error is
 *    swallowed and reported to the default log channel.
 * 2. **It never requires an actor.** Guests browse, webhooks fire, the
 *    scheduler runs. An event with no user attached is still an event; the old
 *    admin-only logger silently dropped those, which is why page views could
 *    not be recorded at all.
 * 3. **Identity is snapshotted.** `actor_name`/`actor_email` are copied onto
 *    the row so the trail stays readable after the account is deleted, which
 *    is exactly when someone is most likely to be reading it.
 */
class AuditLogger
{
    /** Caller has already revalidated native execution authority. This scope never changes a guard. */
    public static function withMcpActor(#[SensitiveParameter] User $actor, string $kind, Closure $work): mixed
    {
        return app(McpAuditActorScope::class)->run(self::actorAttributes($actor), $kind, $work);
    }

    /**
     * Record an event.
     *
     * @param  array{
     *     actor?: \App\Models\User|null,
     *     category?: string|null,
     *     target?: \Illuminate\Database\Eloquent\Model|string|null,
     *     target_id?: string|int|null,
     *     workspace_id?: int|null,
     *     status?: string,
     *     summary?: string|null,
     *     meta?: array<string, mixed>,
     *     url?: string|null,
     *     referrer?: string|null,
     *     search_query?: string|null,
     *     session_id?: string|null,
     *     duration_ms?: int|null,
     *     context?: \App\Service\Audit\RequestContext|null,
     *     without_respondent_identity?: bool,
     * }  $options
     */
    public static function record(string $action, array $options = []): ?AdminAuditLog
    {
        $attributes = self::snapshot($action, $options);
        if ($attributes === null) {
            return null;
        }
        try {
            return AdminAuditLog::create($attributes);
        } catch (Throwable $exception) {
            self::reportFailure($exception, $attributes['action'], $attributes['category']);

            return null;
        }
    }

    /** Best-effort model audit, not durable authorization evidence. Rollback discards the bounded snapshot. */
    public static function recordAfterCommit(string $action, #[SensitiveParameter] array $options = []): void
    {
        $request = app()->bound('request') ? app('request') : null;
        $private = McpPrivateExecution::currentEvent() !== null || McpAuditActorScope::current() !== null
            || ($request instanceof Request && McpRequestScope::endpoint($request) !== null);
        try {
            $attributes = self::snapshot($action, $options);
            if ($attributes === null) {
                return;
            }
            $attributes['created_at'] = now()->toDateTimeString();
            $attributes['updated_at'] = $attributes['created_at'];
            $encoded = json_encode($attributes, JSON_THROW_ON_ERROR);
            if (strlen($encoded) > 65536) {
                throw new LengthException('The model audit snapshot exceeds its bound.');
            }
            $attributes = json_decode($encoded, true, 32, JSON_THROW_ON_ERROR);
            $append = static function () use ($attributes, $private): void {
                $work = static fn () => self::persistSnapshot($attributes);
                if (!$private) {
                    $work();

                    return;
                }
                try {
                    app(McpPrivateExecution::class)->run($work);
                } catch (Throwable $exception) {
                    report(McpPrivateExecutionFailure::from($exception, McpLogEvent::executionDiagnostic()));
                }
            };
            if (DB::transactionLevel() > 0) {
                DB::afterCommit($append);
            } else {
                $append();
            }
        } catch (Throwable $exception) {
            self::reportFailure($exception, Str::limit($action, 96, ''), 'model');
        }
    }

    private static function persistSnapshot(#[SensitiveParameter] array $attributes): void
    {
        try {
            DB::transaction(function () use ($attributes): void {
                $ids = array_values(array_unique(array_filter([
                    $attributes['actor_id'], $attributes['impersonator_id'],
                ], static fn ($id) => $id !== null)));
                foreach ($ids as $id) {
                    if (!is_int($id) || $id < 1) {
                        throw new LogicException('Invalid optional audit identity.');
                    }
                }
                sort($ids, SORT_NUMERIC);
                $lock = match (DB::connection()->getDriverName()) {
                    'pgsql' => 'for key share',
                    'mysql', 'mariadb', 'sqlite' => false,
                    default => throw new LogicException('Unsupported audit reference lock driver.'),
                };
                $existing = User::whereIn('id', $ids)->orderBy('id')->lock($lock)->pluck('id')->all();
                foreach (['actor_id', 'impersonator_id'] as $key) {
                    if (!in_array($attributes[$key], $existing, true)) {
                        $attributes[$key] = null;
                    }
                }
                AdminAuditLog::create($attributes);
            });
        } catch (Throwable $exception) {
            self::reportFailure($exception, $attributes['action'], $attributes['category']);
        }
    }

    private static function reportFailure(Throwable $exception, string $action, string $category): void
    {
        $report = static fn () => FailOpenReporter::report(
            $exception,
            'audit.persistence',
            'An admin audit record could not be written; the audit trail is missing this action.',
            ['action' => $action, 'category' => $category],
        );
        if (McpAuditActorScope::current() === null || McpPrivateExecution::currentEvent() !== null) {
            $report();

            return;
        }
        try {
            app(McpPrivateExecution::class)->run($report);
        } catch (Throwable $failure) {
            report(McpPrivateExecutionFailure::from($failure, McpLogEvent::executionDiagnostic()));
        }
    }

    private static function snapshot(string $action, #[SensitiveParameter] array $options): ?array
    {
        $action = trim($action);
        if ($action === '') {
            return null;
        }

        $category = $options['category'] ?? AdminAuditLog::categoryFor($action);

        if (!self::shouldRecord($category)) {
            return null;
        }

        try {
            $context = $options['context'] ?? RequestContext::fromRequest();
            $scope = McpAuditActorScope::current();
            $actor = $scope !== null && ! array_key_exists('actor', $options)
                ? $scope['actor']
                : self::actorAttributes(self::resolveActor($options));
            $meta = $options['meta'] ?? [];
            if ($scope !== null) {
                $meta = self::boundMeta($meta);
                $meta['mcp_execution'] = ['kind' => $scope['kind'], 'actor_id' => $scope['actor']['actor_id']];
            }

            // A caller that passes an explicit URL (the client beacon reports
            // the *page* it is on, not the endpoint it called) always wins over
            // the request's own URL, which for a beacon is always the beacon.
            $url = array_key_exists('url', $options)
                ? RequestContext::redactUrl($options['url'])
                : $context->url;

            $attributes = [
                'category' => $category,
                'action' => Str::limit($action, 96, ''),
                /*
                 * `actor_id` is a real foreign key, and `nullOnDelete` only
                 * governs deletes — an INSERT referencing a row that is already
                 * gone still violates it. That is not hypothetical: the
                 * `deleted` observer fires *after* the DELETE, so a user
                 * deleting their own account is an actor whose id no longer
                 * exists. Without this the row is rejected by Postgres and
                 * swallowed by the catch below, and account deletion — the one
                 * event a compliance reviewer always asks for — silently never
                 * gets recorded.
                 *
                 * The identity is not lost: name and email are snapshotted onto
                 * the row regardless, which is what they are there for.
                 */
                ...$actor,
                'impersonator_id' => $scope === null ? self::impersonatorId() : null,
                'status' => $options['status'] ?? AdminAuditLog::STATUS_SUCCESS,
                'summary' => self::truncate($options['summary'] ?? null, (int) config('audit.limits.summary_chars', 255)),
                'workspace_id' => $options['workspace_id'] ?? null,
                'url' => $url,
                'route' => $context->route,
                'method' => $context->method,
                'referrer' => array_key_exists('referrer', $options)
                    ? RequestContext::redactUrl($options['referrer'])
                    : $context->referrer,
                'search_query' => self::truncate(
                    $options['search_query'] ?? RequestContext::searchQuery($url),
                    255,
                ),
                'session_id' => self::sessionId($options, $context),
                'meta' => self::boundMeta($meta),
                'ip' => $context->ip,
                'country' => $context->country,
                'device' => $context->device,
                'browser' => $context->browser,
                'platform' => $context->platform,
                'duration_ms' => self::duration($options['duration_ms'] ?? null),
                'user_agent' => $context->userAgent,
            ];

            /*
             * Events raised by a respondent's own request, on a form that is
             * not allowed to keep their IP.
             *
             * `RequestContext::fromRequest()` describes whoever made the
             * current request, and for `submission.created` that is the person
             * filling in the form — not the owner. Recording it here stored the
             * respondent's IP, device and session for every submission to every
             * form, bypassing both the owner's `enable_ip_tracking` choice and
             * the protected preset built to suppress it.
             *
             * All seven fields go, not just the IP. A user agent plus platform
             * plus device is a fingerprint, and `session_id` is worse than any
             * of them on an anonymous questionnaire: it links two responses to
             * one person, which is the specific thing such a form promises not
             * to do.
             *
             * The event itself is still recorded. That a submission arrived,
             * when, and to which form is the part an investigation needs, and
             * none of it identifies the respondent.
             */
            if (!empty($options['without_respondent_identity'])) {
                foreach (['ip', 'country', 'device', 'browser', 'platform', 'user_agent', 'session_id'] as $field) {
                    $attributes[$field] = null;
                }
            }

            return $attributes + self::target($options);
        } catch (Throwable $e) {
            // An audit trail with silent holes is worse than none, because it
            // gets trusted. The admin action itself still stands.
            self::reportFailure($e, $action, $category);

            return null;
        }
    }

    /**
     * Convenience wrapper for an action that was attempted and refused. The
     * rejection is the interesting half of an audit trail: "someone tried to
     * block an admin" is a fact worth keeping.
     *
     * @param  array<string, mixed>  $options
     */
    public static function failure(string $action, array $options = []): ?AdminAuditLog
    {
        return self::record($action, $options + ['status' => AdminAuditLog::STATUS_FAILURE]);
    }

    /**
     * Whether this category is switched on, and whether this particular event
     * survives its sample rate.
     *
     * Sampling is checked here rather than at the call sites so a writer can
     * never accidentally opt a category out of it — and `mt_rand` is fine
     * because nothing about which page view we keep needs to be unguessable.
     */
    public static function shouldRecord(string $category): bool
    {
        if (!config('audit.enabled', true)) {
            return false;
        }

        if (!(bool) (config('audit.categories.' . $category) ?? true)) {
            return false;
        }

        $rate = config('audit.sample_rates.' . $category);
        if ($rate === null) {
            return true;
        }

        $rate = (float) $rate;
        if ($rate >= 1.0) {
            return true;
        }
        if ($rate <= 0.0) {
            return false;
        }

        return (mt_rand() / mt_getrandmax()) < $rate;
    }

    /**
     * `null` is a real answer here — a guest — so the caller's explicit `null`
     * has to be distinguishable from "not supplied", which falls back to the
     * authenticated user.
     *
     * @param  array<string, mixed>  $options
     */
    private static function resolveActor(array $options): ?User
    {
        if (array_key_exists('actor', $options)) {
            $actor = $options['actor'];

            return $actor instanceof User ? $actor : null;
        }

        // A respondent is anonymous to the audit trail even when the browser
        // happens to carry a dashboard token. See RespondentRequest.
        if (RespondentRequest::active()) {
            return null;
        }

        $user = Auth::guard('api')->user() ?? auth()->user();

        return $user instanceof User ? $user : null;
    }

    private static function actorAttributes(?User $actor): array
    {
        return [
            'actor_id' => $actor?->exists ? $actor->id : null,
            'actor_type' => self::actorType($actor),
            'actor_role' => self::actorRole($actor),
            'actor_name' => $actor ? Str::limit((string) $actor->name, 120, '') : null,
            'actor_email' => $actor ? Str::limit((string) $actor->email, 191, '') : null,
        ];
    }

    private static function actorType(?User $actor): string
    {
        if (!$actor instanceof User) {
            return AdminAuditLog::ACTOR_GUEST;
        }

        if ($actor->admin) {
            return AdminAuditLog::ACTOR_ADMIN;
        }

        return $actor->moderator ? AdminAuditLog::ACTOR_MODERATOR : AdminAuditLog::ACTOR_USER;
    }

    /**
     * Privilege snapshot, and only that. A plain user has no elevated role, so
     * the column stays null rather than inventing a `user` role that the
     * existing admin filters would then have to exclude.
     */
    private static function actorRole(?User $actor): ?string
    {
        if (!$actor instanceof User) {
            return null;
        }

        if ($actor->admin) {
            return AdminAuditLog::ROLE_ADMIN;
        }

        return $actor->moderator ? AdminAuditLog::ROLE_MODERATOR : null;
    }

    /**
     * Who is really at the keyboard during an impersonated session.
     *
     * Everywhere else in the app an impersonated request *is* the impersonated
     * user, which is the point. In an audit trail that is precisely the wrong
     * answer, and the JWT claim is the only place the truth survives.
     */
    private static function impersonatorId(): ?int
    {
        try {
            $guard = Auth::guard('api');
            if (!method_exists($guard, 'payload') || !$guard->check()) {
                return null;
            }

            $payload = $guard->payload();
            if (!$payload->get('impersonating') && !$payload->get('admin_impersonating')) {
                return null;
            }

            $id = $payload->get('impersonator_id');

            return is_numeric($id) ? (int) $id : null;
        } catch (Throwable) {
            // No token, an expired one, or a guard that cannot answer: an
            // absent impersonator is the honest reading of all three.
            return null;
        }
    }

    /**
     * Normalise the polymorphic subject: callers pass either a model instance
     * or an explicit (type, id) pair, and Paddle ids mean `target_id` has to
     * stay a string.
     *
     * @param  array<string, mixed>  $options
     * @return array{target_type: string|null, target_id: string|null}
     */
    private static function target(array $options): array
    {
        $target = $options['target'] ?? null;

        if ($target instanceof Model) {
            return [
                'target_type' => $target::class,
                'target_id' => (string) $target->getKey(),
            ];
        }

        if (is_string($target) && trim($target) !== '') {
            $id = $options['target_id'] ?? null;

            return [
                'target_type' => Str::limit(trim($target), 64, ''),
                'target_id' => $id === null ? null : Str::limit((string) $id, 64, ''),
            ];
        }

        return ['target_type' => null, 'target_id' => null];
    }

    /**
     * @param  array<string, mixed>  $options
     */
    private static function sessionId(array $options, RequestContext $context): ?string
    {
        $explicit = $options['session_id'] ?? null;
        if (is_string($explicit) && preg_match('/^[A-Za-z0-9_-]{8,64}$/', trim($explicit)) === 1) {
            return trim($explicit);
        }

        return $context->sessionId;
    }

    /**
     * A page cannot be open for a negative length of time, and a tab left open
     * over a weekend is not a measurement — it is a laptop lid. Both are
     * dropped rather than stored as if they meant something.
     */
    private static function duration(mixed $value): ?int
    {
        if (!is_numeric($value)) {
            return null;
        }

        $ms = (int) $value;

        return $ms > 0 && $ms <= 86_400_000 ? $ms : null;
    }

    private static function truncate(mixed $value, int $length): ?string
    {
        if (!is_string($value)) {
            return null;
        }

        $trimmed = trim($value);

        return $trimmed === '' ? null : mb_substr($trimmed, 0, $length);
    }

    /**
     * `meta` is free-form and arrives from callers that have no idea how large
     * the thing they are handing over is — a form's whole field list, a
     * webhook body, a stack trace. This is the last line before one row costs
     * a megabyte, and it reports the truncation inside the payload so nobody
     * reads a clipped object as a complete one.
     *
     * @param  mixed  $meta
     * @return array<string, mixed>
     */
    private static function boundMeta(mixed $meta): array
    {
        if (!is_array($meta) || $meta === []) {
            return [];
        }

        $limit = (int) config('audit.limits.meta_bytes', 8192);
        $encoded = json_encode($meta);

        if ($encoded === false) {
            return ['_audit_error' => 'meta could not be encoded'];
        }

        if (strlen($encoded) <= $limit) {
            return $meta;
        }

        // Drop the largest keys until it fits, rather than truncating the JSON
        // into something unparseable.
        $sizes = [];
        foreach ($meta as $key => $value) {
            $sizes[$key] = strlen((string) json_encode($value));
        }
        arsort($sizes);

        $dropped = [];
        foreach (array_keys($sizes) as $key) {
            unset($meta[$key]);
            $dropped[] = (string) $key;

            if (strlen((string) json_encode($meta)) <= $limit) {
                break;
            }
        }

        $meta['_audit_truncated'] = $dropped;

        return $meta;
    }
}
