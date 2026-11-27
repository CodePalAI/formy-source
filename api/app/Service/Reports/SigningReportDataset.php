<?php

namespace App\Service\Reports;

use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\Template;
use App\Service\Forms\Analytics\BrowserDetection;
use App\Service\Forms\TemplateSourceAttribution;
use App\Service\Privacy\FormPrivacyPolicy;
use App\Service\Revenue\RevenueMetricsReport;
use App\Service\Templates\TemplateContentFiles;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * The aggregate dataset behind the signing data report (SEO + GEO plan item
 * #39): how signatures on Formy split by device, day and hour, how long a
 * signer takes, and which Formy templates businesses build their forms from.
 *
 * Reads, in one read-only snapshot, only the columns each figure needs:
 * timestamps, the device class derived in memory from the signer's recorded
 * user agent, the signature kind of a signing-round step, and the template a
 * form was started from. It never reads or emits answers, signatures, form
 * titles, names, emails, phone numbers or IP addresses, and every published
 * cell clears the cohort rules (CohortRules); everything else is suppressed.
 *
 * Definitions, exclusions and limits: docs/reports/signing-report-methodology.md.
 * How to run it against production: docs/reports/README.md.
 */
final class SigningReportDataset
{
    public const SCHEMA = 'formy.signing-report/1';

    public const COMMAND = 'formy:signing-report-dataset';

    public const TIMEZONE = 'Asia/Jerusalem';

    public const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

    public const DEVICES = ['mobile', 'desktop', 'other', 'unknown'];

    public const DURATION_BUCKETS = ['under_1h', '1h_to_24h', '1d_to_7d', 'over_7d'];

    // Signing-round tables cover every signing-round signature; a row missing
    // the field a table needs is counted as unknown rather than dropped, so
    // the table's total never differs from the published signing-round count.
    public const SIGNATURE_INPUTS = ['drawn', 'typed', 'unknown'];

    /** @var array<string, string> */
    private array $deviceCache = [];

    /** @var array<string, bool> */
    private array $publicTemplates = [];

    /** @var array<string, list<string>> */
    private array $templateTypes = [];

    public function __construct(
        private readonly RevenueMetricsReport $eligibility,
        private readonly TemplateSourceAttribution $sources,
        private readonly TemplateContentFiles $templateFiles,
    ) {
    }

    /**
     * @param string $from first day, YYYY-MM-DD in Israel time
     * @param string $to the day after the last, YYYY-MM-DD in Israel time
     */
    public function build(string $slug, string $from, string $to, ?CohortRules $rules = null): array
    {
        if (!preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $slug) || strlen($slug) < 3 || strlen($slug) > 60) {
            throw new InvalidArgumentException('The slug is 3-60 lowercase letters, digits and single hyphens, e.g. signing-2026.');
        }
        $start = $this->day($from, 'from');
        $end = $this->day($to, 'to');
        $today = CarbonImmutable::now(self::TIMEZONE)->startOfDay();
        if (!$start->lessThan($end) || $end->greaterThan($today)) {
            throw new InvalidArgumentException('The period needs from < to <= today (Israel time): only complete days are reported.');
        }
        $earliest = $this->day((string) config('reports.signing.earliest_activity', '2026-12-01'), 'earliest_activity');
        if ($start->lessThan($earliest)) {
            throw new InvalidArgumentException('The privacy policy (section 15) allows statistics only from activity on or after '.$earliest->toDateString().'.');
        }
        $maxDays = (int) config('reports.signing.max_period_days', 366);
        if ($start->diffInDays($end) > $maxDays) {
            throw new InvalidArgumentException("A report covers at most {$maxDays} days.");
        }
        $editions = (array) config('reports.signing.approved_editions', []);
        $edition = $editions[$slug] ?? null;
        if (!is_array($edition) || ($edition['from'] ?? null) !== $start->toDateString() || ($edition['to'] ?? null) !== $end->toDateString()) {
            throw new InvalidArgumentException("{$slug} from {$from} to {$to} is not an approved edition (reports.signing.approved_editions); only an approved slug and its exact period run.");
        }
        $rules ??= CohortRules::fromConfig();

        return ReadOnlySnapshot::run(fn () => $this->collect($slug, $from, $to, $start, $end, $rules));
    }

    private function collect(string $slug, string $from, string $to, CarbonImmutable $start, CarbonImmutable $end, CohortRules $rules): array
    {
        $startUtc = $start->utc()->format('Y-m-d H:i:s');
        $endUtc = $end->utc()->format('Y-m-d H:i:s');
        [$formWorkspaces, $formCreators] = $this->eligibleForms($this->excludedWorkspaces(), $this->formsEverToggledToProtected());

        $hours = array_map(fn (int $hour) => sprintf('%02d', $hour), range(0, 23));
        $tables = [
            'signature_type' => new Distribution('signature_type', 'signatures', ['in_form', 'signing_round']),
            'device' => new Distribution('device', 'signatures', self::DEVICES),
            'device_in_form' => new Distribution('device_in_form', 'in-form signatures', self::DEVICES),
            'device_signing_round' => new Distribution('device_signing_round', 'signing-round signatures', self::DEVICES),
            'weekday' => new Distribution('weekday', 'signatures', self::WEEKDAYS),
            'hour' => new Distribution('hour', 'signatures', $hours),
            'invite_to_sign' => new DurationSample('invite_to_sign', 'signing-round signatures'),
            'invite_to_sign_buckets' => new Distribution('invite_to_sign_buckets', 'signing-round signatures', [...self::DURATION_BUCKETS, 'unknown']),
            'open_to_sign' => new DurationSample('open_to_sign', 'signing-round signatures'),
            'signature_input' => new Distribution('signature_input', 'signing-round signatures', self::SIGNATURE_INPUTS),
            'round_duration' => new DurationSample('round_duration', 'completed signing rounds'),
            'round_duration_buckets' => new Distribution('round_duration_buckets', 'completed signing rounds', self::DURATION_BUCKETS),
            'form_origin' => new Distribution('form_origin', 'forms', ['template', 'other']),
            'form_templates' => new WorkspaceTally('form_templates', 'workspaces'),
            'form_template_types' => new WorkspaceTally('form_template_types', 'workspaces'),
        ];

        $this->collectInFormSignatures($tables, $formWorkspaces, $start, $end);
        $this->collectSigningRoundSignatures($tables, $formWorkspaces, $startUtc, $endUtc);
        $this->collectCompletedRounds($tables, $formWorkspaces, $startUtc, $endUtc);
        $this->collectFormOrigins($tables, $formWorkspaces, $formCreators, $startUtc, $endUtc);

        $metrics = [];
        $suppressed = [];
        foreach ($tables as $name => $table) {
            $published = $table->publish($rules);
            $metrics[$name] = $published['metric'];
            array_push($suppressed, ...$published['suppressed']);
        }
        $this->suppressLinkedDeviceTables($metrics, $suppressed);

        return [
            'schema' => self::SCHEMA,
            'slug' => $slug,
            'generated_at' => CarbonImmutable::now('UTC')->toIso8601ZuluString(),
            'generator' => ['command' => self::COMMAND, 'version' => 1],
            'environment' => app()->environment(),
            'database' => ReadOnlySnapshot::describe(),
            'period' => ['from' => $from, 'to_exclusive' => $to, 'timezone' => self::TIMEZONE],
            'cohort_rules' => $rules->toArray(),
            'metrics' => $metrics,
            'suppressed' => $suppressed,
        ];
    }

    /**
     * The two device tables by signature type add up, cell by cell, to the
     * device table of all signatures. Published next to it, either one would
     * give away any cell the other hides: all signatures minus in-form is
     * signing-round. So they are published only together, and only when
     * neither hides a cell; otherwise both are suppressed as linked.
     */
    private function suppressLinkedDeviceTables(array &$metrics, array &$suppressed): void
    {
        $linked = ['device_in_form', 'device_signing_round'];
        // A table with no signatures at all hides nothing: the other one equals the total.
        $complete = fn (array $metric) => ($metric['status'] === 'published' && !isset($metric['remainder']))
            || ($metric['reason'] ?? null) === 'no_data';
        if ($complete($metrics[$linked[0]]) && $complete($metrics[$linked[1]])) {
            return;
        }
        foreach ($linked as $name) {
            foreach ($metrics[$name]['cells'] ?? [] as $cell) {
                if ($cell['n'] > 0) {
                    $suppressed[] = ['metric' => $name, 'key' => $cell['key'], 'reason' => 'linked'];
                }
            }
            if ($metrics[$name]['status'] === 'published') {
                $metrics[$name] = ['unit' => $metrics[$name]['unit'], 'status' => 'suppressed', 'reason' => 'linked'];
            }
        }
    }

    /**
     * A respondent who signed a signature field inside the form: the completed
     * submission is flagged `is_signed`, and its evidence bundle holds the
     * server time of the signing and the signer's user agent.
     *
     * The period is matched on the signing time, as every figure is: a
     * response saved as partial before the period and signed in it counts,
     * one signed after it does not. The signing save sets `updated_at`, so
     * nothing signed in the period was last updated before it.
     */
    private function collectInFormSignatures(array $tables, array $formWorkspaces, CarbonImmutable $start, CarbonImmutable $end): void
    {
        $startUtc = $start->utc()->format('Y-m-d H:i:s');
        $endUtc = $end->utc()->format('Y-m-d H:i:s');
        $rows = DB::table('form_submissions')
            ->select([
                'id',
                'form_id',
                'created_at',
                'meta->signature_evidence->signed_at as signed_at',
                'meta->signature_evidence->user_agent as user_agent',
            ])
            ->whereIn('form_id', $this->nonEnterpriseForms())
            ->where('is_signed', true)
            ->where('status', FormSubmission::STATUS_COMPLETED)
            ->where('created_at', '<', $endUtc)
            ->where('updated_at', '>=', $startUtc)
            ->lazyById(1000);

        foreach ($rows as $row) {
            $workspace = $formWorkspaces[(int) $row->form_id] ?? null;
            $signedAt = $this->instant($row->signed_at) ?? $this->instant($row->created_at);
            if ($workspace === null || $signedAt === null || $signedAt->lessThan($start) || !$signedAt->lessThan($end)) {
                continue;
            }
            $device = $this->device($row->user_agent);
            $tables['signature_type']->add('in_form', $workspace);
            $tables['device']->add($device, $workspace);
            $tables['device_in_form']->add($device, $workspace);
            $this->addWhen($tables, $signedAt, $workspace);
        }
    }

    /**
     * A participant in a signing round who signed a `sign` step: invited,
     * opened and decided at recorded server times, with the user agent of the
     * request that carried the decision.
     */
    private function collectSigningRoundSignatures(array $tables, array $formWorkspaces, string $startUtc, string $endUtc): void
    {
        $rows = DB::table('form_submission_participants as participants')
            ->join('form_submissions as submissions', 'submissions.id', '=', 'participants.form_submission_id')
            ->select([
                'participants.id',
                'submissions.form_id',
                'participants.invited_at',
                'participants.first_viewed_at',
                'participants.completed_at',
                'participants.signature_kind',
                'participants.meta->decided_user_agent as user_agent',
            ])
            ->whereIn('submissions.form_id', $this->nonEnterpriseForms())
            ->where('participants.action', FormSigningStep::ACTION_SIGN)
            ->where('participants.decision', FormSubmissionParticipant::DECISION_APPROVED)
            ->where('participants.status', FormSubmissionParticipant::STATUS_COMPLETED)
            ->where('participants.completed_at', '>=', $startUtc)
            ->where('participants.completed_at', '<', $endUtc)
            ->lazyById(1000, 'participants.id', 'id');

        foreach ($rows as $row) {
            $workspace = $formWorkspaces[(int) $row->form_id] ?? null;
            $signedAt = $this->instant($row->completed_at);
            if ($workspace === null || $signedAt === null) {
                continue;
            }
            $device = $this->device($row->user_agent);
            $tables['signature_type']->add('signing_round', $workspace);
            $tables['device']->add($device, $workspace);
            $tables['device_signing_round']->add($device, $workspace);
            $this->addWhen($tables, $signedAt, $workspace);

            $invitedAt = $this->instant($row->invited_at);
            if ($invitedAt !== null && $invitedAt->lessThanOrEqualTo($signedAt)) {
                $seconds = $signedAt->getTimestamp() - $invitedAt->getTimestamp();
                $tables['invite_to_sign']->add($seconds, $workspace);
                $tables['invite_to_sign_buckets']->add($this->bucket($seconds), $workspace);
            } else {
                $tables['invite_to_sign']->addMissing($workspace);
                $tables['invite_to_sign_buckets']->add('unknown', $workspace);
            }
            $openedAt = $this->instant($row->first_viewed_at);
            if ($openedAt !== null && $openedAt->lessThanOrEqualTo($signedAt)) {
                $tables['open_to_sign']->add($signedAt->getTimestamp() - $openedAt->getTimestamp(), $workspace);
            } else {
                $tables['open_to_sign']->addMissing($workspace);
            }
            $tables['signature_input']->add(
                in_array($row->signature_kind, ['drawn', 'typed'], true) ? $row->signature_kind : 'unknown',
                $workspace,
            );
        }
    }

    /**
     * A signing round that every participant completed, from the moment the
     * chain started to the moment its last step was completed (a signature,
     * an approval or an acknowledgement).
     */
    private function collectCompletedRounds(array $tables, array $formWorkspaces, string $startUtc, string $endUtc): void
    {
        $rows = DB::table('form_submissions')
            ->select(['id', 'form_id', 'routing_started_at', 'routing_completed_at'])
            ->whereIn('form_id', $this->nonEnterpriseForms())
            ->where('routing_status', FormSubmission::ROUTING_COMPLETED)
            ->whereNotNull('routing_started_at')
            ->where('routing_completed_at', '>=', $startUtc)
            ->where('routing_completed_at', '<', $endUtc)
            ->lazyById(1000);

        foreach ($rows as $row) {
            $workspace = $formWorkspaces[(int) $row->form_id] ?? null;
            $started = $this->instant($row->routing_started_at);
            $completed = $this->instant($row->routing_completed_at);
            if ($workspace === null || $started === null || $completed === null || $completed->lessThan($started)) {
                continue;
            }
            $seconds = $completed->getTimestamp() - $started->getTimestamp();
            $tables['round_duration']->add($seconds, $workspace);
            $tables['round_duration_buckets']->add($this->bucket($seconds), $workspace);
        }
    }

    /**
     * Forms created in the period whose creation recorded where they started
     * (`template-origin-v1`, recorded since 2026-09-05): from a public Formy
     * template, or not. Only the template's slug is read from the event, never
     * the form's title or address, and only the form's own creator counts,
     * as in TemplateActivationReport.
     */
    private function collectFormOrigins(array $tables, array $formWorkspaces, array $formCreators, string $startUtc, string $endUtc): void
    {
        $rows = DB::table('admin_audit_logs')
            ->select([
                'id',
                'target_id',
                'actor_id',
                'meta->template_source->status as source_status',
                'meta->template_source->slug as source_slug',
            ])
            ->whereIn('target_id', $this->nonEnterpriseForms()->select(DB::raw('CAST(id AS TEXT)')))
            ->where('action', 'form.created')
            ->where('status', AdminAuditLog::STATUS_SUCCESS)
            ->where('actor_type', AdminAuditLog::ACTOR_USER)
            ->whereNull('impersonator_id')
            ->where('target_type', (new Form())->getMorphClass())
            ->where('meta->template_source->contract', TemplateSourceAttribution::CONTRACT)
            ->where('created_at', '>=', $startUtc)
            ->where('created_at', '<', $endUtc)
            ->lazyById(1000);

        foreach ($rows as $row) {
            $formId = (int) $row->target_id;
            $workspace = $formWorkspaces[$formId] ?? null;
            if ($workspace === null || (int) $row->actor_id !== ($formCreators[$formId] ?? null)) {
                continue;
            }
            // What the creation recorded is what happened: a form started from a
            // template that has since been withdrawn still started from one.
            // Only naming it needs the template to be public today.
            $fromTemplate = $row->source_status === 'public_template';
            $tables['form_origin']->add($fromTemplate ? 'template' : 'other', $workspace);
            $slug = is_string($row->source_slug) ? $row->source_slug : null;
            if ($fromTemplate && $slug !== null && $this->isPublicTemplate($slug)) {
                $tables['form_templates']->add($slug, $workspace);
                foreach ($this->typesOf($slug) as $type) {
                    $tables['form_template_types']->add($type, $workspace);
                }
            }
        }
    }

    /**
     * Workspaces with any member outside RevenueMetricsReport's eligible
     * population (Formy staff, blocked accounts, internal and example
     * domains): their activity is Formy's own, a test, or abuse.
     * Enterprise associations are excluded permanently, regardless of current
     * membership, contract phase, or the period being reported.
     *
     * @return array<int, true>
     */
    private function excludedWorkspaces(): array
    {
        $eligible = $this->eligibility->eligibleUsers()->select('users.id');
        $excluded = [];
        foreach (DB::table('user_workspace')->whereNotIn('user_id', $eligible)->distinct()->pluck('workspace_id') as $workspace) {
            $excluded[(int) $workspace] = true;
        }
        foreach (DB::table('public_statistics_workspace_exclusions')->pluck('workspace_id') as $workspace) {
            $excluded[(int) $workspace] = true;
        }

        return $excluded;
    }

    private function nonEnterpriseForms(): Builder
    {
        return DB::table('forms')->select('id')
            ->whereNotIn('workspace_id', DB::table('public_statistics_workspace_exclusions')->select('workspace_id'));
    }

    /**
     * Forms whose privacy preset was ever changed, as far as the audit log
     * reaches (the form category is kept 365 days). A form switched back from
     * the protected questionnaire keeps no trace of it on its row
     * (`privacy_activated_at` is cleared), and its responses from the
     * protected period must not count, so any form that changed preset is
     * left out entirely.
     *
     * @return array<int, true>
     */
    private function formsEverToggledToProtected(): array
    {
        $forms = [];
        $ids = DB::table('admin_audit_logs')
            ->where('action', 'form.updated')
            ->where('target_type', (new Form())->getMorphClass())
            ->whereJsonContains('meta->changed', 'privacy_preset')
            ->distinct()
            ->pluck('target_id');
        foreach ($ids as $id) {
            $forms[(int) $id] = true;
        }

        return $forms;
    }

    /**
     * Forms that may contribute: in an eligible workspace, not in the trash,
     * not under the protected-questionnaire preset (whose owner asked for the
     * least collection Formy offers), and never switched in or out of it.
     *
     * @param array<int, true> $excluded workspaces
     * @param array<int, true> $toggled forms
     * @return array{0: array<int, int>, 1: array<int, int>} workspace and creator per form id
     */
    private function eligibleForms(array $excluded, array $toggled): array
    {
        $workspaces = [];
        $creators = [];
        $rows = DB::table('forms')
            ->select(['id', 'workspace_id', 'creator_id'])
            ->whereNull('deleted_at')
            ->whereNotNull('workspace_id')
            ->where(fn ($query) => $query->whereNull('privacy_preset')
                ->orWhere('privacy_preset', '!=', FormPrivacyPolicy::PRESET_PROTECTED))
            ->lazyById(5000);
        foreach ($rows as $form) {
            $workspace = (int) $form->workspace_id;
            if (isset($excluded[$workspace]) || isset($toggled[(int) $form->id])) {
                continue;
            }
            $workspaces[(int) $form->id] = $workspace;
            $creators[(int) $form->id] = (int) $form->creator_id;
        }

        return [$workspaces, $creators];
    }

    private function addWhen(array $tables, ?CarbonImmutable $instant, int $workspace): void
    {
        if ($instant === null) {
            return;
        }
        $local = $instant->setTimezone(self::TIMEZONE);
        $tables['weekday']->add(self::WEEKDAYS[$local->dayOfWeek], $workspace);
        $tables['hour']->add($local->format('H'), $workspace);
    }

    /**
     * The same device classes Formy's own form statistics use
     * (BrowserDetection, as in UserAgentHelper). The user agent is classified
     * in memory and dropped; only the class is counted.
     */
    private function device(mixed $userAgent): string
    {
        $agent = is_string($userAgent) ? trim($userAgent) : '';
        if ($agent === '') {
            return 'unknown';
        }
        if (count($this->deviceCache) > 5000) {
            $this->deviceCache = [];
        }

        return $this->deviceCache[$agent] ??= match ((new BrowserDetection())->getDevice($agent)['device_type'] ?? 'unknown') {
            'mobile' => 'mobile',
            'desktop' => 'desktop',
            'unknown' => 'unknown',
            default => 'other',
        };
    }

    private function bucket(int $seconds): string
    {
        return match (true) {
            $seconds < 3600 => 'under_1h',
            $seconds < 86400 => '1h_to_24h',
            $seconds < 7 * 86400 => '1d_to_7d',
            default => 'over_7d',
        };
    }

    /**
     * A stored timestamp (UTC, as the application writes them) or an ISO 8601
     * string with its own offset, as the signature evidence records it.
     */
    private function instant(mixed $value): ?CarbonImmutable
    {
        if (!is_string($value) || trim($value) === '') {
            return null;
        }
        try {
            return CarbonImmutable::parse($value, 'UTC');
        } catch (\Throwable) {
            return null;
        }
    }

    private function isPublicTemplate(string $slug): bool
    {
        return $this->publicTemplates[$slug] ??= $this->sources->isPublic($slug, allowCatalog: false);
    }

    /**
     * @return list<string>
     */
    private function typesOf(string $slug): array
    {
        if (!isset($this->templateTypes[$slug])) {
            $types = $this->templateFiles->ownedRecord($slug)['types']
                ?? Template::query()->where('slug', $slug)->value('types')
                ?? [];
            if (is_string($types)) {
                $types = json_decode($types, true) ?: [];
            }
            $this->templateTypes[$slug] = array_values(array_unique(array_filter(
                (array) $types,
                fn ($type) => is_string($type) && preg_match('/^[a-z0-9_-]{1,80}$/D', $type) === 1,
            )));
        }

        return $this->templateTypes[$slug];
    }

    private function day(string $value, string $option): CarbonImmutable
    {
        $day = preg_match('/^\d{4}-\d{2}-\d{2}$/D', $value)
            ? CarbonImmutable::createFromFormat('!Y-m-d', $value, self::TIMEZONE)
            : false;
        if ($day === false || $day->format('Y-m-d') !== $value) {
            throw new InvalidArgumentException("--{$option} must be a calendar date, YYYY-MM-DD.");
        }

        return $day;
    }
}
