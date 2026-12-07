<?php

namespace App\Service\Forms;

use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Revenue\RevenueMetricsReport;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use InvalidArgumentException;

class CreatorActivityEvidence
{
    public const MAX_ACCOUNTS = 10000;
    public const MAX_FORMS = 50000;
    public const MAX_SUBMISSIONS = 100000;
    public const MAX_AUDIT_ROWS = 50000;

    private const COMPLETION_ACTIONS = ['submission.created', 'submission.completed'];

    public function __construct(private RevenueMetricsReport $eligibility)
    {
    }

    public function eligibleCreators(Builder $base, CarbonInterface $asOf): Builder
    {
        return (clone $base)->whereNotExists(function ($query) use ($asOf) {
            $query->selectRaw('1')->from('admin_audit_logs')
                ->whereColumn('admin_audit_logs.actor_id', 'users.id')
                ->whereColumn('admin_audit_logs.created_at', '>=', 'users.created_at')
                ->where('admin_audit_logs.created_at', '<=', ActivationReportWindow::databaseTime($asOf))
                ->where('status', AdminAuditLog::STATUS_SUCCESS)->whereNull('impersonator_id')
                ->where(fn ($roles) => $roles->whereIn('actor_type', ['admin', 'moderator', 'template_editor'])
                    ->orWhereIn('actor_role', ['admin', 'moderator', 'template_editor']));
        });
    }

    public function users(Builder $query): Collection
    {
        return $this->bounded((clone $query)->select([
            'users.id', 'users.created_at', 'acquisition_channel', 'first_utm_source', 'first_utm_medium',
            'first_referrer_domain', 'first_landing_page', 'acquisition_data', 'users.signup_ref',
        ]), self::MAX_ACCOUNTS, 'accounts')->keyBy('id');
    }

    /**
     * A dated-evidence superset, not an activation decision. Do not filter
     * signup or form/submission creation by the lower bound: old drafts and
     * accounts can complete for the first time inside this window.
     */
    public function candidates(CarbonInterface $historyFrom, CarbonInterface $to): Builder
    {
        $start = ActivationReportWindow::databaseTime($historyFrom);
        $end = ActivationReportWindow::databaseTime($to);

        return User::where('users.created_at', '<', $end)
            ->whereHas('forms', fn ($forms) => $forms->withTrashed()
                ->whereHas('submissions', fn ($responses) => $responses
                    ->where('status', FormSubmission::STATUS_COMPLETED)
                    ->where(fn ($dates) => $dates
                        ->where(fn ($durable) => $durable->where('completed_at', '>=', $start)->where('completed_at', '<', $end))
                        ->orWhereExists(fn ($audits) => $audits->selectRaw('1')->from('admin_audit_logs')
                            ->where('target_type', (new FormSubmission())->getMorphClass())
                            ->whereRaw('admin_audit_logs.target_id = CAST(form_submissions.id AS TEXT)')
                            ->whereIn('action', self::COMPLETION_ACTIONS)->where('status', AdminAuditLog::STATUS_SUCCESS)
                            ->where('meta->status', FormSubmission::STATUS_COMPLETED)
                            ->where('created_at', '>=', $start)->where('created_at', '<', $end)))));
    }

    /**
     * These are internal evidence records, not serializable report output.
     * Capped older supporting rows are intentionally retained: a date filter
     * here could conceal an earlier activation or a contradictory actor.
     */
    public function load(Collection $users, CarbonInterface $asOf, CarbonInterface $unlinkedFrom): array
    {
        $forms = $this->bounded(
            Form::withTrashed()->whereIntegerInRaw('creator_id', $users->keys())
                ->where(fn ($query) => $query->where('created_at', '<=', ActivationReportWindow::databaseTime($asOf))->orWhereNull('created_at'))
                ->select(['id', 'creator_id', 'created_at', 'published_at', 'publication_observed_at', 'deleted_at']),
            self::MAX_FORMS,
            'forms'
        );
        $submissions = $this->bounded(
            FormSubmission::whereIntegerInRaw('form_id', $forms->pluck('id'))
                ->where(fn ($query) => $query->where('created_at', '<=', ActivationReportWindow::databaseTime($asOf))->orWhereNull('created_at'))
                ->select(['id', 'form_id', 'status', 'created_at', 'completed_at']),
            self::MAX_SUBMISSIONS,
            'submissions'
        );
        $formEvents = $this->events((new Form())->getMorphClass(), $forms->pluck('id'), $asOf, [
            'form.created', 'form.visibility_changed',
        ], ['meta->visibility as visibility', 'meta->changes->visibility->to as visibility_to']);
        $submissionEvents = $this->events(
            (new FormSubmission())->getMorphClass(),
            $submissions->pluck('id'),
            $asOf,
            self::COMPLETION_ACTIONS,
            ['meta->status as submission_status', 'meta->form_id as submission_form_id']
        );
        $actorIds = $formEvents->concat($submissionEvents)->pluck('actor_id')->filter()->unique();
        $eligibleActors = $this->eligibility->eligibleUsers()->whereIntegerInRaw('users.id', $actorIds)->pluck('users.id')->flip()->all();
        $unlinked = $this->unlinkedCreations($users, $unlinkedFrom, $asOf);
        $counts = [
            'forms' => $forms->count(), 'submissions' => $submissions->count(),
            'form_audits' => $formEvents->count(), 'submission_audits' => $submissionEvents->count(),
            'unlinked_creation_audits' => $unlinked->count(),
        ];
        $formEvents = $formEvents->groupBy('target_id');
        $submissionEvents = $submissionEvents->groupBy('target_id');
        $submissions = $submissions->groupBy('form_id');
        $byCreator = [];
        foreach ($forms as $form) {
            $byCreator[$form->creator_id][] = $this->formEvidence(
                $users->get($form->creator_id),
                $form,
                $formEvents->get($form->id, collect()),
                $submissions->get($form->id, collect()),
                $submissionEvents,
                $eligibleActors,
                $asOf,
            );
        }

        return ['by_creator' => $byCreator, 'unlinked_creations' => $unlinked->groupBy('actor_id'), 'row_counts' => $counts];
    }

    private function bounded(Builder $query, int $limit, string $source): Collection
    {
        $rows = $query->limit($limit + 1)->get();
        if ($rows->count() > $limit) {
            throw new InvalidArgumentException("Narrow the cohort: maximum {$limit} {$source} per report.");
        }

        return $rows;
    }

    private function events(string $type, Collection $ids, CarbonInterface $asOf, array $actions, array $metadata): Collection
    {
        $targets = $type === (new Form())->getMorphClass() ? Form::withTrashed() : FormSubmission::query();

        return $this->bounded(
            AdminAuditLog::where('target_type', $type)
                // Exact text equality without exceeding database parameter limits.
                ->whereIn('target_id', $targets->whereIntegerInRaw('id', $ids)->selectRaw('CAST(id AS TEXT)'))
                ->whereIn('action', $actions)->where('status', AdminAuditLog::STATUS_SUCCESS)
                ->where('created_at', '<=', ActivationReportWindow::databaseTime($asOf))
                ->orderBy('created_at')->orderBy('id')
                ->select(['id', 'target_id', 'action', 'actor_id', 'actor_type', 'actor_role', 'impersonator_id', 'created_at', ...$metadata]),
            self::MAX_AUDIT_ROWS,
            'retained audit rows per evidence source'
        );
    }

    private function unlinkedCreations(Collection $users, CarbonInterface $from, CarbonInterface $asOf): Collection
    {
        return $this->bounded(
            AdminAuditLog::where('target_type', (new Form())->getMorphClass())
                ->where('action', 'form.created')->whereIn('actor_id', $users->keys())
                ->where('actor_type', AdminAuditLog::ACTOR_USER)->whereNull('actor_role')->whereNull('impersonator_id')
                ->where('status', AdminAuditLog::STATUS_SUCCESS)
                ->whereBetween('created_at', [ActivationReportWindow::databaseTime($from), ActivationReportWindow::databaseTime($asOf)])
                ->whereNotExists(fn ($query) => $query->selectRaw('1')->from('forms')
                    ->whereRaw('CAST(forms.id AS TEXT) = admin_audit_logs.target_id'))
                ->select(['actor_id', 'created_at']),
            self::MAX_AUDIT_ROWS,
            'unlinked creation audit rows'
        );
    }

    private function allowedActor(AdminAuditLog $event, array $eligibleActors, ?int $creatorId = null): bool
    {
        if ($event->actor_role !== null || $event->impersonator_id !== null) {
            return false;
        }
        if ($creatorId === null && $event->actor_type === AdminAuditLog::ACTOR_GUEST && $event->actor_id === null) {
            return true;
        }

        return $event->actor_type === AdminAuditLog::ACTOR_USER && isset($eligibleActors[$event->actor_id])
            && ($creatorId === null || $event->actor_id === $creatorId);
    }

    private function formEvidence(User $user, Form $form, Collection $events, Collection $submissions, Collection $submissionEvents, array $eligibleActors, CarbonInterface $asOf): array
    {
        $created = $events->firstWhere('action', 'form.created');
        $excluded = $created !== null && !$this->allowedActor($created, $eligibleActors, $user->id);
        $publication = null;
        $publicEvents = $events->filter(fn ($event) => $event->action === 'form.created'
            ? $event->visibility === 'public' : $event->visibility_to === 'public');
        $excludedPublication = $publicEvents->contains(fn ($event) => !$this->allowedActor($event, $eligibleActors, $user->id));
        if ($form->created_at !== null) {
            $candidates = $publicEvents->filter(fn ($event) => $this->allowedActor($event, $eligibleActors, $user->id))
                ->pluck('created_at');
            // The timestamp has no actor. Never match it to a privileged audit
            // by clock proximity; a write and its audit can straddle a second.
            if ($form->publication_observed_at !== null && !$excludedPublication) {
                $candidates->push($form->publication_observed_at);
            }
            $publication = $candidates->filter(fn ($date) => $date->betweenIncluded($form->created_at, $asOf))
                ->sort()->first();
        }
        $responses = [];
        foreach ($submissions as $submission) {
            if ($submission->status !== FormSubmission::STATUS_COMPLETED) {
                continue;
            }
            $matching = $submissionEvents->get($submission->id, collect())->filter(fn ($event) =>
                $event->submission_status === FormSubmission::STATUS_COMPLETED
                && (string) $event->submission_form_id === (string) $form->id);
            $allowed = $matching->filter(fn ($event) => $this->allowedActor($event, $eligibleActors));
            $rejected = $matching->reject(fn ($event) => $this->allowedActor($event, $eligibleActors));
            $dates = $rejected->isEmpty() ? $allowed->pluck('created_at') : collect();
            if ($submission->completed_at !== null && $rejected->isEmpty()) {
                $dates->push($submission->completed_at);
            }
            $completed = $dates->filter(fn ($date) => $form->created_at !== null && $submission->created_at !== null
                && $submission->created_at->greaterThanOrEqualTo($form->created_at)
                && $date->greaterThanOrEqualTo($submission->created_at))
                ->sort()->first();
            $responses[] = [
                'submission_id' => $submission->id,
                'created_at' => $submission->created_at,
                'completed_at' => $completed,
                'excluded' => $completed === null && $rejected->isNotEmpty(),
            ];
        }

        return [
            'created_at' => $form->created_at,
            'excluded' => $excluded || ($form->created_at !== null && $form->created_at->lessThan($user->created_at)),
            'creation_actor_unknown' => $created === null,
            'publication' => $publication,
            'excluded_publication_audit' => $excludedPublication,
            'unverified_legacy_publication' => $publication === null && $form->published_at !== null,
            'soft_deleted' => $form->deleted_at !== null,
            'responses' => $responses,
        ];
    }

    private function qualifies(array $form, array $response, CarbonInterface $cutoff): bool
    {
        return $form['created_at'] !== null && $form['created_at']->lessThanOrEqualTo($cutoff) && !$form['excluded']
            && $form['publication'] !== null && $form['publication']->lessThanOrEqualTo($cutoff)
            && !$response['excluded'] && $response['completed_at'] !== null
            && $response['created_at'] !== null && $response['created_at']->lessThanOrEqualTo($cutoff)
            && $response['completed_at']->betweenIncluded($form['publication'], $cutoff);
    }

    public function qualifyingResponses(array $forms, CarbonInterface $cutoff): array
    {
        $responses = [];
        foreach ($forms as $form) {
            foreach ($form['responses'] as $response) {
                if ($this->qualifies($form, $response, $cutoff)) {
                    $responses[$response['submission_id']] = $response;
                }
            }
        }
        uasort($responses, fn ($a, $b) => $a['completed_at']->getTimestamp() <=> $b['completed_at']->getTimestamp()
            ?: $a['submission_id'] <=> $b['submission_id']);

        return array_values($responses);
    }

    public function accountMetrics(array $forms, CarbonImmutable $cutoff): array
    {
        $metrics = $this->emptyMetrics();
        $metrics['eligible_accounts'] = 1;
        foreach ($forms as $form) {
            if ($form['created_at'] === null) {
                $metrics['forms_without_creation_time']++;
                continue;
            }
            if ($form['created_at']->greaterThan($cutoff)) {
                continue;
            }
            if ($form['excluded']) {
                $metrics['excluded_or_unordered_forms']++;
                continue;
            }
            $metrics['created_forms']++;
            $metrics['forms_without_creation_actor_audit'] += (int) $form['creation_actor_unknown'];
            $metrics['currently_soft_deleted_forms'] += (int) $form['soft_deleted'];
            $published = $form['publication'] !== null && $form['publication']->lessThanOrEqualTo($cutoff);
            $metrics['published_forms'] += (int) $published;
            $metrics['forms_with_excluded_publication_audit'] += (int) $form['excluded_publication_audit'];
            $metrics['forms_without_publication_evidence'] += (int) ($form['publication'] === null);
            $metrics['unverified_legacy_publication_forms'] += (int) $form['unverified_legacy_publication'];
            $activated = false;
            foreach ($form['responses'] as $response) {
                if ($response['created_at'] !== null && $response['created_at']->greaterThan($cutoff)) {
                    continue;
                }
                if ($response['excluded']) {
                    $metrics['excluded_completed_responses']++;
                } elseif ($response['completed_at'] === null) {
                    $metrics['undated_completed_responses']++;
                } elseif ($this->qualifies($form, $response, $cutoff)) {
                    $activated = true;
                }
            }
            $metrics['completed_response_forms'] += (int) $activated;
        }
        $metrics['accounts_created'] = (int) ($metrics['created_forms'] > 0);
        $metrics['accounts_published'] = (int) ($metrics['published_forms'] > 0);
        $metrics['accounts_completed_response'] = (int) ($metrics['completed_response_forms'] > 0);
        $metrics['accounts_with_undated_completed_responses'] = (int) ($metrics['undated_completed_responses'] > 0);
        $metrics['accounts_with_missing_publication_evidence'] = (int) ($metrics['forms_without_publication_evidence'] > 0);

        return $metrics;
    }

    public function emptyMetrics(): array
    {
        return array_fill_keys([
            'eligible_accounts', 'accounts_created', 'accounts_published', 'accounts_completed_response',
            'created_forms', 'published_forms', 'completed_response_forms', 'currently_soft_deleted_forms',
            'forms_without_creation_time', 'forms_without_creation_actor_audit', 'excluded_or_unordered_forms',
            'forms_without_publication_evidence', 'forms_with_excluded_publication_audit', 'unverified_legacy_publication_forms',
            'undated_completed_responses', 'excluded_completed_responses',
            'accounts_with_undated_completed_responses', 'accounts_with_missing_publication_evidence',
            'unlinked_creation_events',
        ], 0);
    }
}
