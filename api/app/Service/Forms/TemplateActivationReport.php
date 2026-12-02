<?php

namespace App\Service\Forms;

use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\User;
use App\Service\Audit\PublicTemplateEventPolicy;
use App\Service\Revenue\RevenueMetricContract;
use App\Service\Revenue\RevenueMetricsReport;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

class TemplateActivationReport
{
    public function __construct(
        private RevenueMetricsReport $eligibility,
        private TemplateSourceAttribution $sources,
    ) {
    }

    public function report(CarbonInterface $from, CarbonInterface $to, CarbonInterface $asOf): array
    {
        if (!$from->lessThan($to) || $to->greaterThan($asOf) || $asOf->greaterThan(now())
            || $from->diffInDays($to) > 93 || $from->diffInDays($asOf) > 366) {
            throw new InvalidArgumentException('Require from < to <= as-of <= now, at most 93 signup days and 366 observation days.');
        }
        $cohort = $this->eligibility->eligibleUsers()
            ->where('users.created_at', '>=', $this->databaseTime($from))
            ->where('users.created_at', '<', $this->databaseTime($to));
        $forms = Form::withTrashed()->whereIn('creator_id', (clone $cohort)->select('users.id'))
            ->where('created_at', '<=', $this->databaseTime($asOf));
        if ((clone $forms)->count() > 50000 || (clone $cohort)->count() > 10000) {
            throw new InvalidArgumentException('Narrow the cohort: maximum 10000 accounts and 50000 forms per report.');
        }
        $rows = [];
        $publicSlugs = [];
        $publicAccounts = ['as_of' => [], 'd7' => [], 'd30' => []];
        $mature = [];
        foreach ([7, 30] as $days) {
            $mature['d'.$days] = (clone $cohort)
                ->where('users.created_at', '<=', $this->databaseTime(Carbon::instance($asOf)->subDays($days)))->count();
        }
        $forms->select(['id', 'creator_id', 'workspace_id', 'created_at', 'published_at'])
            ->with(['creator:id,created_at,email', 'workspace.users:id,email'])
            ->chunkById(100, function ($batch) use (&$rows, &$publicSlugs, &$publicAccounts, $asOf) {
                foreach ($batch as $form) {
                    $events = AdminAuditLog::forTarget($form->getMorphClass(), $form->id)
                        ->whereIn('action', ['form.created', 'form.visibility_changed'])
                        ->where('created_at', '<=', $this->databaseTime($asOf))
                        ->where('status', AdminAuditLog::STATUS_SUCCESS)
                        ->orderBy('id')->get(['action', 'meta', 'actor_id', 'actor_type', 'impersonator_id', 'created_at']);
                    $created = $events->firstWhere('action', 'form.created');
                    $source = $created?->meta['template_source'] ?? [];
                    $status = 'unknown';
                    $slug = null;
                    if (($source['contract'] ?? null) === TemplateSourceAttribution::CONTRACT
                        && $created->actor_id === $form->creator_id && $created->impersonator_id === null
                        && $created->actor_type === AdminAuditLog::ACTOR_USER) {
                        $status = in_array($source['status'] ?? null, ['public_template', 'not_selected', 'unavailable'], true)
                            ? $source['status'] : 'unknown';
                        if ($status === 'public_template') {
                            $candidate = $source['slug'] ?? null;
                            // A missing DB row may be a deleted formerly-public template.
                            // Never resurrect it from the static catalog during reporting.
                            $isPublic = is_string($candidate)
                                && ($publicSlugs[$candidate] ??= $this->sources->isPublic($candidate, allowCatalog: false));
                            if ($isPublic) {
                                $slug = $candidate;
                            } else {
                                $status = 'unavailable';
                            }
                        }
                    }
                    $key = $status . ':' . ($slug ?? '');
                    $rows[$key] ??= [
                        'status' => $status,
                        ...($slug !== null ? ['template_slug' => $slug] : []),
                        'as_of' => $this->emptyMetrics(), 'd7' => $this->emptyMetrics(), 'd30' => $this->emptyMetrics(),
                    ];
                    $publication = $form->published_at;
                    foreach ($events as $event) {
                        $public = $event->action === 'form.created'
                            ? ($event->meta['visibility'] ?? null) === 'public'
                            : ($event->meta['changes']['visibility']['to'] ?? null) === 'public';
                        if ($public && ($publication === null || $event->created_at->lessThan($publication))) {
                            $publication = $event->created_at;
                        }
                    }
                    $ownerEmails = $form->workspace === null ? null
                        : $form->workspace->users->pluck('email')->push($form->creator->email)
                            ->map(fn ($email) => strtolower(trim($email)))->unique()->values()->all();
                    foreach (['as_of' => null, 'd7' => 7, 'd30' => 30] as $horizon => $days) {
                        $cutoff = $days === null ? Carbon::instance($asOf) : $form->creator->created_at->copy()->addDays($days);
                        if ($cutoff->greaterThan($asOf)) {
                            continue;
                        }
                        $metrics = &$rows[$key][$horizon];
                        $metrics['mature_accounts_with_source_as_of'][$form->creator_id] = true;
                        if ($form->created_at->greaterThan($cutoff)) {
                            unset($metrics);
                            continue;
                        }
                        $metrics['created_forms']++;
                        $metrics['accounts_created'][$form->creator_id] = true;
                        if ($status === 'public_template') {
                            $publicAccounts[$horizon][$form->creator_id] = true;
                        }
                        if ($publication !== null && $publication->betweenIncluded($form->created_at, $cutoff)) {
                            $metrics['published_forms']++;
                            $metrics['accounts_published'][$form->creator_id] = true;
                        }
                        if ($ownerEmails === null) {
                            $metrics['recipient_completion_unavailable_forms']++;
                            $metrics['accounts_recipient_completion_unavailable'][$form->creator_id] = true;
                            unset($metrics);
                            continue;
                        }
                        $metrics['recipient_completion_observed_forms']++;
                        $documents = $this->recipientDocuments($form, $cutoff, $ownerEmails);
                        $metrics['recipient_completed_documents'] += $documents;
                        if ($documents > 0) {
                            $metrics['accounts_recipient_completed'][$form->creator_id] = true;
                        }
                        unset($metrics);
                    }
                }
            });

        foreach ($rows as &$row) {
            foreach (['as_of', 'd7', 'd30'] as $horizon) {
                foreach ($row[$horizon] as &$value) {
                    if (is_array($value)) {
                        $value = count($value);
                    }
                }
                unset($value);
                $observed = $row[$horizon]['recipient_completion_observed_forms'];
                $unavailable = $row[$horizon]['recipient_completion_unavailable_forms'];
                $row[$horizon]['recipient_completion_coverage'] = $unavailable > 0
                    ? ($observed > 0 ? 'partial' : 'unavailable') : ($observed > 0 ? 'observed' : 'no_forms');
                if ($unavailable > 0 && $observed === 0) {
                    $row[$horizon]['recipient_completed_documents'] = null;
                    $row[$horizon]['accounts_recipient_completed'] = null;
                }
            }
        }
        unset($row);
        ksort($rows);
        $unlinked = AdminAuditLog::where('action', 'form.created')->where('target_type', (new Form())->getMorphClass())
            ->whereIn('actor_id', (clone $cohort)->select('users.id'))
            ->where('actor_type', AdminAuditLog::ACTOR_USER)
            ->where('status', AdminAuditLog::STATUS_SUCCESS)
            ->whereNull('impersonator_id')
            ->whereBetween('created_at', [$this->databaseTime($from), $this->databaseTime($asOf)])
            // Audit targets are text, unlike form primary keys; keep exact matching on PostgreSQL and SQLite.
            ->whereNotExists(fn ($query) => $query->selectRaw('1')->from('forms')
                ->whereRaw('CAST(forms.id AS TEXT) = admin_audit_logs.target_id'))
            ->count();

        return [
            'contract' => TemplateSourceAttribution::CONTRACT,
            'signup_from' => Carbon::instance($from)->utc()->toIso8601String(),
            'signup_to_exclusive' => Carbon::instance($to)->utc()->toIso8601String(),
            'observed_at' => Carbon::instance($asOf)->utc()->toIso8601String(),
            'exclusion_policy' => RevenueMetricContract::EXCLUSION_POLICY,
            'cohort_accounts' => (clone $cohort)->count(),
            'excluded_accounts' => User::where('created_at', '>=', $this->databaseTime($from))
                ->where('created_at', '<', $this->databaseTime($to))->count() - (clone $cohort)->count(),
            'mature_accounts' => $mature,
            'public_template_accounts_created' => array_map('count', $publicAccounts),
            'unlinked_creation_events' => $unlinked,
            'stages' => $this->stageObservations($cohort, $from, $to, $asOf),
            'audit_enabled_now' => (bool) config('audit.enabled') && (bool) config('audit.categories.form'),
            'form_audit_retention_days' => config('audit.retention_days.form'),
            'sources' => array_values($rows),
            'limitations' => [
                'Client-declared source resolved against public templates is not proof of copied content or causality.',
                'Missing, legacy, pruned, disabled and excluded source evidence is unknown, never not_selected.',
                'Currently private, deleted and catalog-only source slugs are withheld in unavailable.',
                'Publication is dated local evidence, not current visibility; missing history is incomplete observation.',
                'Recipient completion is a current-revision, non-workspace-signer proxy; alternate-email owner tests remain possible.',
                'Recipients without an email address, including SMS-only recipients, are outside this conservative proxy.',
                'Missing workspaces make recipient membership evidence unavailable, not empty; partial completion counts are lower bounds.',
                'Current workspace membership and current revisions cannot reconstruct all historical membership or revisions.',
                'Per-source account counts overlap; do not sum them into distinct accounts or infer selection conversion.',
                'Selections and registration declarations are independent populations; browser identifiers never allocate anonymous history to accounts.',
                'Template detail source visibility is unknown; a public destination does not establish a public SEO entry.',
                'Hard-deleted forms without surviving events, deleted accounts and unknown internal users are unobservable.',
                'Reads are best-effort, not an atomic historical snapshot; no payment or SEO uplift is established.',
            ],
        ];
    }

    private function emptyMetrics(): array
    {
        return [
            'created_forms' => 0, 'published_forms' => 0, 'recipient_completed_documents' => 0,
            'accounts_created' => [], 'accounts_published' => [], 'accounts_recipient_completed' => [],
            'recipient_completion_observed_forms' => 0, 'recipient_completion_unavailable_forms' => 0,
            'accounts_recipient_completion_unavailable' => [],
            'mature_accounts_with_source_as_of' => [],
        ];
    }

    private function stageSource(array $source, array &$publicSlugs): array
    {
        $status = in_array($source['status'] ?? null, ['public_template', 'not_selected', 'unavailable'], true)
            ? $source['status'] : 'unknown';
        $slug = null;
        if ($status === 'public_template') {
            $candidate = $source['slug'] ?? null;
            if (TemplateSourceAttribution::validSlug($candidate)
                && ($publicSlugs[$candidate] ??= $this->sources->isPublic($candidate, allowCatalog: false))) {
                $slug = $candidate;
            } else {
                $status = 'unavailable';
            }
        }

        return ['status' => $status, ...($slug === null ? [] : ['template_slug' => $slug])];
    }

    private function stageObservations(Builder $cohort, CarbonInterface $from, CarbonInterface $to, CarbonInterface $asOf): array
    {
        $selected = [
            'contract' => PublicTemplateEventPolicy::CONTRACT,
            'from' => Carbon::instance($from)->utc()->toIso8601String(),
            'to_exclusive' => Carbon::instance($to)->utc()->toIso8601String(),
            'retained_events' => 0, 'observed_events' => 0, 'excluded_events' => 0, 'unusable_events' => 0,
            'guest_events' => 0, 'authenticated_events' => 0,
            'events_without_browser_identifier' => 0, 'distinct_browser_identifiers' => 0,
            'source_families' => [], 'sources' => [],
            'tracking_enabled_now' => (bool) config('audit.tracking.enabled', true),
            'logging_enabled_now' => (bool) config('audit.enabled') && (bool) config('audit.categories.form'),
            'sample_rate_now' => config('audit.sample_rates.form', 1),
            'retention_days' => config('audit.retention_days.form'),
        ];
        $publicSlugs = [];
        $visitors = [];
        $events = AdminAuditLog::query()
            ->leftJoinSub($this->eligibility->eligibleUsers()->select('users.id'), 'eligible_selectors', function ($join) {
                $join->on('eligible_selectors.id', '=', 'admin_audit_logs.actor_id');
            })
            ->where('admin_audit_logs.action', 'template.selected')
            ->where('admin_audit_logs.created_at', '>=', $this->databaseTime($from))
            ->where('admin_audit_logs.created_at', '<', $this->databaseTime($to))
            ->orderBy('admin_audit_logs.id')->limit(50001)
            ->select([
                'admin_audit_logs.id', 'admin_audit_logs.actor_id', 'admin_audit_logs.actor_type',
                'admin_audit_logs.actor_role', 'admin_audit_logs.impersonator_id', 'admin_audit_logs.status',
                'admin_audit_logs.meta', 'admin_audit_logs.session_id', 'eligible_selectors.id as eligible_selector_id',
            ]);
        foreach ($events->cursor() as $event) {
            if (++$selected['retained_events'] > 50000) {
                throw new InvalidArgumentException('Narrow the selection window: maximum 50000 retained events.');
            }
            $guest = $event->actor_type === AdminAuditLog::ACTOR_GUEST && $event->actor_id === null;
            $user = $event->actor_type === AdminAuditLog::ACTOR_USER && $event->eligible_selector_id !== null;
            if ((!$guest && !$user) || $event->actor_role !== null || $event->impersonator_id !== null
                || $event->status !== AdminAuditLog::STATUS_SUCCESS) {
                $selected['excluded_events']++;
                continue;
            }
            $meta = is_array($event->meta) ? $event->meta : [];
            $properties = is_array($meta['properties'] ?? null) ? $meta['properties'] : [];
            $path = $meta['path'] ?? null;
            if (($properties['template_contract'] ?? null) !== PublicTemplateEventPolicy::CONTRACT
                || !is_string($path) || !isset(PublicTemplateEventPolicy::SURFACES[$path])
                || ($properties['source_family'] ?? null) !== PublicTemplateEventPolicy::SURFACES[$path]
                || !TemplateSourceAttribution::validSlug($properties['template_slug'] ?? null)) {
                $selected['unusable_events']++;
                continue;
            }
            $selected['observed_events']++;
            $selected[$guest ? 'guest_events' : 'authenticated_events']++;
            $family = $properties['source_family'];
            $selected['source_families'][$family] = ($selected['source_families'][$family] ?? 0) + 1;
            if (is_string($event->session_id) && preg_match('/^[A-Za-z0-9_-]{8,64}$/D', $event->session_id)) {
                $visitors[$event->session_id] = true;
            } else {
                $selected['events_without_browser_identifier']++;
            }
            $source = $this->stageSource(['status' => 'public_template', 'slug' => $properties['template_slug']], $publicSlugs);
            $key = $source['status'].':'.($source['template_slug'] ?? '');
            $selected['sources'][$key] ??= $source + ['events' => 0];
            $selected['sources'][$key]['events']++;
        }
        $selected['distinct_browser_identifiers'] = count($visitors);
        ksort($selected['sources']);
        ksort($selected['source_families']);
        $selected['sources'] = array_values($selected['sources']);

        $cohortCount = (clone $cohort)->count();
        $registration = [
            'contract' => TemplateSourceAttribution::REGISTRATION_CONTRACT,
            'cohort_accounts' => $cohortCount, 'retained_events' => 0,
            'accounts_with_registration_event' => 0, 'accounts_with_contract' => 0,
            'accounts_without_contract' => $cohortCount,
            'logging_enabled_now' => (bool) config('audit.enabled') && (bool) config('audit.categories.auth'),
            'sample_rate_now' => config('audit.sample_rates.auth', 1),
            'retention_days' => config('audit.retention_days.auth'),
            'sources' => ['unknown:' => ['status' => 'unknown', 'accounts' => $cohortCount, 'destinations' => ['unknown' => $cohortCount]]],
        ];
        $seen = [];
        // Deliberately do not select session_id or join any browser history to registrations.
        $registrations = AdminAuditLog::query()->join('users', 'users.id', '=', 'admin_audit_logs.actor_id')
            ->whereIn('admin_audit_logs.actor_id', (clone $cohort)->select('users.id'))
            ->where('admin_audit_logs.action', 'auth.registered')->where('admin_audit_logs.actor_type', AdminAuditLog::ACTOR_USER)
            ->where('admin_audit_logs.status', AdminAuditLog::STATUS_SUCCESS)
            ->whereNull('admin_audit_logs.actor_role')->whereNull('admin_audit_logs.impersonator_id')
            ->whereBetween('admin_audit_logs.created_at', [$this->databaseTime($from), $this->databaseTime($asOf)])
            ->whereColumn('admin_audit_logs.created_at', '>=', 'users.created_at')
            ->orderBy('admin_audit_logs.id')->limit(50001)
            ->select(['admin_audit_logs.id', 'admin_audit_logs.actor_id', 'admin_audit_logs.meta']);
        foreach ($registrations->cursor() as $event) {
            if (++$registration['retained_events'] > 50000) {
                throw new InvalidArgumentException('Narrow the signup window: maximum 50000 retained registration events.');
            }
            if (isset($seen[$event->actor_id])) {
                continue;
            }
            $seen[$event->actor_id] = true;
            $meta = $event->meta['template_registration'] ?? null;
            if (!is_array($meta) || ($meta['contract'] ?? null) !== TemplateSourceAttribution::REGISTRATION_CONTRACT) {
                continue;
            }
            $registration['accounts_with_contract']++;
            $registration['sources']['unknown:']['accounts']--;
            $registration['sources']['unknown:']['destinations']['unknown']--;
            $source = $this->stageSource($meta, $publicSlugs);
            $key = $source['status'].':'.($source['template_slug'] ?? '');
            $destination = in_array($meta['destination'] ?? null, ['template', 'checkout', 'invited', 'embedded', 'welcome'], true)
                ? $meta['destination'] : 'unknown';
            $registration['sources'][$key] ??= $source + ['accounts' => 0, 'destinations' => []];
            $registration['sources'][$key]['accounts']++;
            $registration['sources'][$key]['destinations'][$destination] = ($registration['sources'][$key]['destinations'][$destination] ?? 0) + 1;
        }
        $registration['accounts_with_registration_event'] = count($seen);
        $registration['accounts_without_contract'] -= $registration['accounts_with_contract'];
        $registration['sources'] = array_filter($registration['sources'], fn ($source) => $source['accounts'] > 0);
        foreach ($registration['sources'] as &$source) {
            $source['destinations'] = array_filter($source['destinations'], fn ($count) => $count > 0);
            ksort($source['destinations']);
        }
        unset($source);
        ksort($registration['sources']);
        $registration['sources'] = array_values($registration['sources']);

        return [
            'selected' => $selected, 'signup_intent' => $registration,
            'signup_linkage' => 'unavailable_without_exact_flow',
            'linkage_reason' => 'A shared browser identifier or temporal proximity does not identify the anonymous selector as the registered account.',
        ];
    }

    private function recipientDocuments(Form $form, CarbonInterface $cutoff, array $ownerEmails): int
    {
        return FormSubmission::where('form_id', $form->id)
            ->where('status', FormSubmission::STATUS_COMPLETED)
            ->where('routing_status', FormSubmission::ROUTING_COMPLETED)
            ->whereBetween('created_at', [$this->databaseTime($form->created_at), $this->databaseTime($cutoff)])
            ->whereBetween('routing_completed_at', [$this->databaseTime($form->created_at), $this->databaseTime($cutoff)])
            ->whereHas('participants', function ($query) use ($ownerEmails, $form, $cutoff) {
                $query->whereColumn('form_submission_participants.revision', 'form_submissions.revision')
                    ->where('action', 'sign')->where('status', FormSubmissionParticipant::STATUS_COMPLETED)
                    ->whereBetween('completed_at', [$this->databaseTime($form->created_at), $this->databaseTime($cutoff)])
                    ->whereColumn('completed_at', '<=', 'form_submissions.routing_completed_at')
                    ->whereRaw("TRIM(signature) <> ''")->whereRaw("TRIM(email) <> ''")
                    ->whereNotIn(DB::raw('LOWER(TRIM(email))'), $ownerEmails);
            })->count();
    }

    private function databaseTime(CarbonInterface $time): Carbon
    {
        return Carbon::instance($time)->setTimezone(config('app.timezone', 'UTC'));
    }
}
