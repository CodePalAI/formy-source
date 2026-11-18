<?php

namespace App\Service\Journey;

use App\Models\Journey\JourneyClick;
use App\Models\Journey\JourneyContext;
use App\Models\Journey\JourneyVisit;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;

class JourneyCollector
{
    public function policy(): array
    {
        return [
            'enabled' => (bool) config('journey.enabled'),
            'replay_enabled' => (bool) config('journey.enabled') && (bool) config('journey.replay_enabled'),
            'public_enabled' => (bool) config('journey.enabled') && (bool) config('journey.public_enabled'),
        ];
    }

    public function create(Request $request): array
    {
        $policy = $this->policy();
        if (!$policy['enabled']) {
            return ['token' => null, 'expires_at' => null, 'policy' => $policy];
        }
        $user = app(JourneyActor::class)->resolve($request);
        $token = bin2hex(random_bytes(32));
        $ua = substr((string) $request->userAgent(), 0, 512);
        $context = app(JourneyParentLease::class)->forActor($user, fn (?User $current) => JourneyContext::create([
            'id' => (string) Str::uuid(), 'token_hash' => hash('sha256', $token),
            'user_id' => $current?->id, 'associated_at' => $current ? now() : null,
            'issued_authenticated' => $current !== null,
            'referrer_host' => $request->input('referrer_host') !== null
                ? strtolower(rtrim($request->input('referrer_host'), '.')) : null,
            'expires_at' => now()->addHours(168),
            'device' => preg_match('/iPad|Tablet/i', $ua) ? 'tablet' : (preg_match('/Mobile|Android/i', $ua) ? 'mobile' : 'desktop'),
            'browser' => match (true) {
                str_contains($ua, 'Edg/') => 'Edge',
                str_contains($ua, 'Firefox/') => 'Firefox',
                str_contains($ua, 'Chrome/') => 'Chrome',
                str_contains($ua, 'Safari/') => 'Safari',
                default => 'Other',
            },
        ]));

        return ['token' => $token, 'expires_at' => $context->expires_at->toIso8601String(), 'policy' => $policy];
    }

    public function withContext(
        string $token,
        ?User $user,
        callable $callback,
        array $formProofs = [],
        array $visitIds = [],
    ): mixed {
        abort_unless(config('journey.enabled'), 403);
        $result = app(JourneyParentLease::class)->withContext($token, $user, $formProofs, $visitIds, function (JourneyContext $context, ?User $user) use ($callback) {
            if ($context->user_id && $user && (int) $context->user_id !== $user->id) {
                $context->update(['closed_at' => now()]);

                return ['conflict' => true];
            }

            return ['value' => $callback($context, $user)];
        });
        // Commit revocation even though the response is a conflict.
        abort_if($result['conflict'] ?? false, 409);

        return $result['value'];
    }

    public function events(array $data, ?User $user): void
    {
        $formProofs = [];
        $visitIds = [];
        foreach ($data['events'] as $event) {
            $visitIds[] = $event['type'] === 'visit' ? $event['id'] : $event['visit_id'];
            if ($event['type'] === 'visit' && ($event['form_context'] ?? null) !== null) {
                $formProofs[] = $event['form_context'];
            }
        }
        $this->withContext($data['context_token'], $user, function (JourneyContext $context, ?User $user) use ($data) {
            if ($data['associate'] ?? false) {
                abort_unless($user, 403);
                if (!$context->user_id) {
                    $context->update(['user_id' => $user->id, 'associated_at' => now()]);
                }
            }
            // An authenticated actor cannot silently label an unclaimed guest context.
            abort_if($user && !$context->user_id, 409);
            foreach ($data['events'] as $event) {
                if ($event['type'] === 'visit') {
                    $this->visit($context, $event, $user);
                } else {
                    $this->click($context, $event, $user);
                }
            }
            if ($data['close'] ?? false) {
                $context->update(['closed_at' => now()]);
            }
        }, $formProofs, $visitIds);
    }

    private function visit(JourneyContext $context, array $event, ?User $user): void
    {
        $visit = JourneyVisit::find($event['id']);
        abort_if($visit && $visit->context_id !== $context->id, 409);
        $identity = app(JourneyRoutePolicy::class)->resolve($event, $user, $visit?->form_id ?? $this->admittedInTab($context, $event));
        $started = CarbonImmutable::parse($event['started_at']);
        $observed = CarbonImmutable::parse($event['observed_at']);
        abort_if(!$user && $context->associated_at && $observed->gt($context->associated_at), 409);
        abort_unless($started->gte(now()->subDays(90)) && $started->gte($context->created_at->copy()->subMinute())
            && $observed->gte($started) && $observed->lte(now()->addMinute())
            && $event['active_ms'] <= max(0, $started->diffInMilliseconds($observed)), 422);
        if ($visit) {
            abort_unless($visit->context_id === $context->id && $visit->session_id === $event['session_id']
                && $visit->tab_id === $event['tab_id'] && $visit->path === $identity['path']
                && $visit->form_id === $identity['form_id'] && $visit->form_version === $identity['form_version']
                && $visit->started_at->equalTo($started), 409);
            abort_if(!$user && $visit->actor_id, 409);
            $newer = $observed->gte($visit->observed_at);
            $visit->update([
                'active_ms' => max($visit->active_ms, $event['active_ms']),
                'observed_at' => $newer ? $observed : $visit->observed_at,
                'ended' => $visit->ended || $event['ended'],
                'replay_status' => $newer ? $this->replayStatus($identity, $event['replay_status'], $visit) : $visit->replay_status,
            ]);

            return;
        }
        abort_if($context->user_id && !$user, 409);
        abort_if($context->visits()->count() >= 2000, 429);
        DB::table('journey_sessions')->insertOrIgnore(['id' => $event['session_id'], 'context_id' => $context->id]);
        abort_unless(DB::table('journey_sessions')->where('id', $event['session_id'])->where('context_id', $context->id)->exists(), 409);
        JourneyVisit::create($identity + [
            'id' => $event['id'], 'context_id' => $context->id,
            'actor_id' => $user && ($context->issued_authenticated || $started->gte($context->associated_at)) ? $user->id : null,
            'session_id' => $event['session_id'], 'tab_id' => $event['tab_id'],
            'started_at' => $started, 'observed_at' => $observed, 'active_ms' => $event['active_ms'],
            'ended' => $event['ended'], 'replay_status' => $this->replayStatus($identity, $event['replay_status']),
        ]);
    }

    /**
     * The proof's form, when this page already visited it on the same surface
     * and form version.
     *
     * A page's proof expires 30 minutes after it loaded, which is also when the
     * browser's journey idle timeout starts a new visit, so a page coming back
     * from idle always starts that visit with an expired proof. The tab id
     * lives as long as the page, so a new page, tab or context still needs a
     * live proof, and verify() still applies every current access, privacy
     * and version check.
     */
    private function admittedInTab(JourneyContext $context, array $event): ?int
    {
        $proof = $event['form_context'] ?? null;
        if (!is_string($proof)) {
            return null;
        }
        $claims = app(JourneyFormProof::class)->signedClaims($proof);

        return $context->visits()->where('tab_id', $event['tab_id'])->where('form_id', $claims['form_id'])
            ->where('surface', $claims['surface'])->where('form_version', $claims['form_version'])->exists()
            ? $claims['form_id'] : null;
    }

    private function click(JourneyContext $context, array $event, ?User $user): void
    {
        $visit = $context->visits()->find($event['visit_id']);
        abort_unless($visit && ($user || !$visit->actor_id), 409);
        abort_if($visit->form_id && (!JourneyFormProof::permitted($visit->form)
            || $visit->form_version !== $visit->form->journey_context_version), 422);
        if ($visit->surface === 'authoring' && $visit->form_id) {
            $ability = \App\Service\Audit\AuthoringRoutePolicy::ROUTES[$visit->route][1] ?? 'view';
            abort_unless($user && $user->ownsForm($visit->form) && Gate::forUser($user)->allows($ability, $visit->form), 422);
        }
        abort_if(in_array($visit->surface, ['public', 'signing'], true) && !config('journey.public_enabled'), 422);
        $at = CarbonImmutable::parse($event['at']);
        abort_if(!$user && $context->associated_at && $at->gt($context->associated_at), 409);
        abort_unless($at->gte($visit->started_at) && $at->lte(now()->addMinute())
            && $at->lte($visit->observed_at->copy()->addMinute()), 422);
        $existing = JourneyClick::find($event['id']);
        if ($existing) {
            abort_unless($existing->visit_id === $visit->id && $existing->action === $event['action'] && $existing->at->equalTo($at), 409);

            return;
        }
        abort_if($visit->clicks()->count() >= 500, 429);
        JourneyClick::create(['id' => $event['id'], 'visit_id' => $visit->id, 'at' => $at, 'action' => $event['action']]);
    }

    private function replayStatus(array $identity, string $status, ?JourneyVisit $visit = null): string
    {
        if (in_array($status, JourneyVisit::REPLAY_GAPS, true)) {
            return $status;
        }
        if ($visit && in_array($visit->replay_status, JourneyVisit::REPLAY_GAPS, true)) {
            return $visit->replay_status;
        }
        // Accepted private blobs, not an in-flight heartbeat, establish readiness.
        if ($visit && $visit->segments()->exists()) {
            return 'ready';
        }
        if ($identity['surface'] !== 'site' || !app(JourneyRoutePolicy::class)->replayAllowed($identity['path'], 'site')) {
            return config('journey.replay_enabled') ? 'privacy' : 'disabled';
        }

        return $status === 'ready' ? 'recording' : $status;
    }
}
