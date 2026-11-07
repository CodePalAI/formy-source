<?php

namespace App\Service\Audit;

use App\Models\AdminAuditLog;
use App\Service\Revenue\RevenueMetricsReport;
use DateTimeImmutable;
use Illuminate\Support\Carbon;
use InvalidArgumentException;
use stdClass;

class BrowserJourneyReport
{
    public function __construct(
        private readonly BrowserObservationModel $model,
        private readonly RevenueMetricsReport $eligibility,
    ) {
    }

    public function report(
        string $from,
        string $to,
        ?string $historyFrom = null,
        int $idleMinutes = 30,
        int $maxSpanHours = 24,
        int $rowLimit = 50000,
        ?int $highWaterId = null,
    ): array {
        $observedAt = Carbon::now('UTC');
        $start = $this->timestamp($from);
        $end = $this->timestamp($to);
        $historyStart = $this->timestamp($historyFrom ?? $from);
        if ($end->greaterThan($observedAt)) {
            throw new InvalidArgumentException('The report end cannot be in the future.');
        }
        if ($idleMinutes < 1 || $idleMinutes > 1440 || $maxSpanHours < 1 || $maxSpanHours > 24) {
            throw new InvalidArgumentException('Idle minutes must be 1..1440 and maximum span hours 1..24.');
        }
        $options = [
            'from_ms' => $start->getTimestampMs(), 'to_ms' => $end->getTimestampMs(),
            'history_from_ms' => $historyStart->getTimestampMs(),
            'idle_seconds' => $idleMinutes * 60, 'max_span_seconds' => $maxSpanHours * 3600,
            'row_limit' => $rowLimit,
        ];
        BrowserObservationModel::validateOptions($options);
        if ($highWaterId !== null && $highWaterId < 0) {
            throw new InvalidArgumentException('The source high-water ID cannot be negative.');
        }
        $currentHighWater = (int) AdminAuditLog::query()->max('id');
        if ($highWaterId !== null && $highWaterId > $currentHighWater) {
            throw new InvalidArgumentException('The source high-water ID cannot exceed the current audit maximum.');
        }
        $highWaterId ??= $currentHighWater;
        $query = AdminAuditLog::query()
            ->leftJoin('users', 'users.id', '=', 'admin_audit_logs.actor_id')
            ->leftJoinSub($this->eligibility->eligibleUsers()->select('users.id'), 'eligible_actors', function ($join) {
                $join->on('eligible_actors.id', '=', 'admin_audit_logs.actor_id');
            })
            ->where('admin_audit_logs.id', '<=', $highWaterId)
            ->where('admin_audit_logs.created_at', '>=', $historyStart->format('Y-m-d H:i:s'))
            ->where('admin_audit_logs.created_at', '<', $end->format('Y-m-d H:i:s'))
            ->orderBy('admin_audit_logs.created_at')
            ->orderBy('admin_audit_logs.id')
            ->limit($rowLimit + 1)
            ->select([
                'admin_audit_logs.id', 'admin_audit_logs.created_at', 'admin_audit_logs.session_id',
                'admin_audit_logs.actor_id', 'admin_audit_logs.actor_type', 'admin_audit_logs.actor_role',
                'admin_audit_logs.impersonator_id', 'admin_audit_logs.action',
                'admin_audit_logs.device', 'admin_audit_logs.country',
                'admin_audit_logs.meta->path as observed_path',
                'admin_audit_logs.meta->properties->phase as observed_phase',
                'admin_audit_logs.meta->properties->route as observed_route',
                'admin_audit_logs.meta->properties->audit_contract as observed_contract',
                'admin_audit_logs.meta->reported_by as reported_by',
                'admin_audit_logs.meta->properties->checkout_contract as checkout_contract',
                'admin_audit_logs.meta->properties->attempt_id as attempt_id',
                'admin_audit_logs.meta->properties->source_surface as source_surface',
                'admin_audit_logs.meta->properties->gate as checkout_gate',
                'admin_audit_logs.meta->properties->return_status as return_status',
                'users.id as existing_actor_id', 'eligible_actors.id as eligible_actor_id',
            ]);
        $result = $this->model->summarize($query->toBase()->cursor()->map($this->project(...)), $options);
        $earliest = AdminAuditLog::query()->where('id', '<=', $highWaterId)
            ->where('created_at', '<', $end->format('Y-m-d H:i:s'))
            ->where('action', 'navigation.page_view')->min('created_at');

        return [
            ...$result,
            'observed_at' => $observedAt->toIso8601String(),
            'window' => [
                'from' => $start->toIso8601String(), 'to_exclusive' => $end->toIso8601String(),
                'history_from' => $historyStart->toIso8601String(),
            ],
            'source' => [
                ...$result['source'],
                'name' => 'local_audit_records',
                'high_water_id' => $highWaterId, 'row_limit' => $rowLimit,
                'earliest_retained_navigation_at' => $earliest === null ? null : Carbon::parse($earliest, 'UTC')->toIso8601String(),
                'consistency' => 'fixed_audit_high_water_best_effort_current_account_reads',
            ],
            'limitations' => [
                'Counts describe retained client-reported entries, not verified people, sessions, engagement or conversions.',
                'First observed entry is the first accepted entry in the extraction, not acquisition or browser lifetime.',
                'All extracted actors inform ambiguity before exclusion; anonymous entries are never assigned to an account.',
                'Unknown internal accounts, removed identities, anonymous staff, spoofed bots and collection gaps remain unknown.',
                'Audit retention, sampling, disabled tracking, transport loss and consented vendor coverage are not reconciled.',
                'A model boundary with sufficient lookback is not proof of uninterrupted historical collection.',
                'Device and country are recorded classifications; unknown geography is not Israel.',
                'No GSC denominator, account acquisition rewrite, provider session join or financial outcome is derived.',
                'Only exact checkout-v1 pricing and return pages count as new entries; legacy checkout views remain separate.',
            ],
        ];
    }

    private function project(stdClass $row): array
    {
        $path = is_string($row->observed_path) ? $row->observed_path : '';
        $route = is_string($row->observed_route) ? $row->observed_route : '';
        $contract = $row->observed_contract;
        $phase = $row->observed_phase;
        $formContext = AuthoringRoutePolicy::isFormUrl($path) || str_starts_with($route, 'forms-') || $contract !== null;
        if ($formContext) {
            $definition = AuthoringRoutePolicy::ROUTES[$route] ?? null;
            $entryContract = $row->action === 'navigation.page_view'
                && $contract === AuthoringRoutePolicy::CONTRACT
                && $row->checkout_contract === null
                && $definition !== null && $definition[0] === $path
                && ($route === 'forms-create-guest' || $row->actor_id !== null)
                && in_array($phase, ['enter', 'exit'], true)
                    ? AuthoringRoutePolicy::CONTRACT : null;
            $family = $entryContract === null ? 'other_or_unknown' : 'authoring';
        } elseif (in_array($row->action, BrowserObservationModel::CHECKOUT_PAGE_ACTIONS, true) || $row->checkout_contract !== null) {
            $entryContract = $this->isCheckoutPage($row, $path) ? CheckoutEvidencePolicy::CONTRACT : null;
            $family = $this->pathFamily($path);
        } else {
            $entryContract = $row->action === 'checkout.viewed' ? 'checkout_view' : 'legacy';
            $family = $this->pathFamily($path);
        }

        return [
            'id' => (int) $row->id,
            'at_ms' => Carbon::parse($row->created_at, 'UTC')->getTimestampMs(),
            'browser_id' => $row->session_id,
            'actor_id' => $row->actor_id === null ? null : (int) $row->actor_id,
            'actor_type' => $row->actor_type, 'actor_role' => $row->actor_role,
            'actor_eligibility' => $row->eligible_actor_id !== null ? 'eligible'
                : ($row->existing_actor_id !== null ? 'excluded' : 'unresolved'),
            'impersonated' => $row->impersonator_id !== null,
            'action' => $row->action, 'phase' => $phase, 'entry_contract' => $entryContract,
            'path_family' => $family, 'device' => $row->device, 'country' => $row->country,
        ];
    }

    private function isCheckoutPage(stdClass $row, string $path): bool
    {
        if ($row->checkout_contract !== CheckoutEvidencePolicy::CONTRACT
            || $row->reported_by !== 'client'
            || $row->observed_phase !== null
            || $row->checkout_gate !== null
            || !isset(CheckoutEvidencePolicy::properties(['attempt_id' => $row->attempt_id])['attempt_id'])) {
            return false;
        }

        return match ($row->action) {
            'pricing.viewed' => $path === '/pricing' && $row->return_status === null
                && in_array($row->source_surface, [null, 'pricing_page'], true),
            'checkout.return_viewed' => $row->source_surface === null
                && (($path === '/subscriptions/success' && $row->return_status === 'success')
                    || ($path === '/subscriptions/error' && $row->return_status === 'error')),
            default => false,
        };
    }

    private function pathFamily(string $raw): string
    {
        // Accept local paths only; never export arbitrary strings from metadata.
        if (!str_starts_with($raw, '/') || str_starts_with($raw, '//') || str_contains($raw, '\\')) {
            return 'other_or_unknown';
        }
        $path = parse_url($raw, PHP_URL_PATH);
        if (!is_string($path) || str_contains($path, '%') || preg_match('~(?:^|/)\.\.?(?:/|$)~', $path)) {
            return 'other_or_unknown';
        }
        foreach (['tools', 'blog', 'templates'] as $family) {
            if ($path === '/'.$family || str_starts_with($path, '/'.$family.'/')) {
                return $family;
            }
        }
        if (in_array($path, ['/register', '/login', '/welcome'], true)) {
            return 'auth';
        }
        if (in_array($path, ['/', '/pricing', '/about', '/contact'], true)
            || preg_match('~^/(features|solutions|compare|integrations)(/|$)~', $path)) {
            return 'marketing';
        }

        return 'other_or_unknown';
    }

    private function timestamp(string $raw): Carbon
    {
        if (!preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/D', $raw)) {
            throw new InvalidArgumentException('Bounds require RFC3339 timestamps with seconds and timezone.');
        }
        $date = DateTimeImmutable::createFromFormat('!Y-m-d\TH:i:sP', $raw);
        $errors = DateTimeImmutable::getLastErrors();
        if ($date === false || ($errors !== false && ($errors['warning_count'] > 0 || $errors['error_count'] > 0))) {
            throw new InvalidArgumentException('Bounds require valid calendar timestamps.');
        }

        return Carbon::instance($date)->utc();
    }
}
