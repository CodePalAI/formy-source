<?php

namespace App\Service\Enterprise;

use App\Mail\Enterprise\EnterpriseNoticeMail;
use App\Models\AdminAlert;
use App\Models\Enterprise\EnterpriseAlert;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseCustomer;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Workspace;
use App\Service\Admin\AdminAlertService;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Traits\Localizable;
use Throwable;

/**
 * The alerts an enterprise contract promises: AI requests and SMS/WhatsApp
 * messages at 80% and 100% of the year's pool, the hours bank at 80% and
 * 100%, the renewal coming up, and (for staff only) public responses above
 * the month's coordination threshold.
 *
 * Each alert is one row in `enterprise_alerts`, unique per contract, metric,
 * threshold and period; claiming the row is what makes an alert go out at
 * most once, whichever of the hourly command and the after-charge job gets
 * there first. A pool's period key includes its limit, so adding a pack
 * re-arms the thresholds above where usage then stands. A row whose emails
 * could not be sent stays unsent and is retried by the next run.
 *
 * In-app banners are not stored here: they are computed from the usage
 * snapshot every time it is read.
 */
final class EnterpriseAlerts
{
    use Localizable;

    // The customer's emails are written in Hebrew whatever locale the worker
    // was left in, like the mail around them (OpenFormMail).
    private const LOCALE = 'he';

    public function __construct(
        private EnterpriseQuota $quota,
        private EnterpriseHoursBank $hours,
        private AdminAlertService $adminAlerts,
    ) {
    }

    /** @return int alerts sent */
    public function evaluateAll(?CarbonInterface $at = null, bool $withResponses = false): int
    {
        $sent = 0;

        EnterpriseContract::query()
            ->where('status', EnterpriseContract::STATUS_ACTIVE)
            ->with('customer')
            ->chunkById(100, function ($contracts) use (&$sent, $at, $withResponses): void {
                foreach ($contracts as $contract) {
                    try {
                        $sent += $this->evaluate($contract, $at, $withResponses);
                    } catch (Throwable $exception) {
                        report($exception);
                    }
                }
            });

        return $sent;
    }

    /** @return int alerts sent */
    public function evaluate(EnterpriseContract $contract, ?CarbonInterface $at = null, bool $withResponses = false): int
    {
        $at = CarbonImmutable::instance($at ?? now());
        $phase = $contract->phaseAt($at);
        $sent = $this->retryUnsent($contract);

        if (in_array($phase, [EnterpriseContract::PHASE_ACTIVE, EnterpriseContract::PHASE_GRACE], true)) {
            foreach (EnterpriseContract::POOLED_METRICS as $metric) {
                $sent += $this->usage($contract, $metric, $at);
            }
            $sent += $this->hoursBank($contract);
            if ($withResponses) {
                $sent += $this->responses($contract, $at);
            }
        }

        if (in_array($phase, [EnterpriseContract::PHASE_ACTIVE, EnterpriseContract::PHASE_GRACE, EnterpriseContract::PHASE_EXPORT_ONLY], true)) {
            $sent += $this->renewal($contract, $at);
        }

        return $sent;
    }

    /**
     * After a pack or an adjustment, which changes the limit and so re-arms
     * every threshold: the ones usage stood at under the old limit too
     * (`$previousLimit`; every one reached when it is not known) are recorded
     * as passed, so a pack does not set off "80% used" the moment it lands,
     * nor a correction repeat an alert already sent. A threshold only the
     * lower limit reaches is left to fire.
     */
    public function armAfterGrant(EnterpriseContract $contract, string $metric, ?int $previousLimit = null): void
    {
        $snapshot = $this->quota->snapshot($contract, $metric);
        if (! $snapshot['limited'] || (int) $snapshot['limit'] <= 0) {
            return;
        }

        $periodKey = self::poolPeriodKey($snapshot);
        foreach (self::thresholds() as $threshold) {
            $before = $previousLimit === null || self::reached(['used' => $snapshot['used'], 'limit' => $previousLimit], $threshold);
            if ($before && self::reached($snapshot, $threshold)) {
                $this->claim($contract, $metric, $threshold, $periodKey, EnterpriseAlert::LEVEL_INFO, ['suppressed' => 'grant'], silent: true);
            }
        }
    }

    /**
     * Send one alert again, to the same audience. For /admin/enterprise.
     */
    public function resend(EnterpriseAlert $alert): int
    {
        $contract = $alert->contract()->with('customer')->first();
        if ($contract === null) {
            return 0;
        }

        return $this->deliver($contract, $alert, force: true) ? 1 : 0;
    }

    /**
     * A sample of the 80% AI alert to one address, so staff can check what
     * the customer receives. Its subject and opening line say it is a test,
     * so it can't be mistaken for a real alert. Nothing is recorded.
     */
    public function sendTest(EnterpriseContract $contract, string $email): void
    {
        $threshold = 80;
        $snapshot = $this->quota->snapshot($contract, EnterpriseContract::METRIC_AI);
        $mail = $this->withLocale(self::LOCALE, function () use ($contract, $snapshot, $threshold): EnterpriseNoticeMail {
            $mail = $this->usageMail($contract, EnterpriseContract::METRIC_AI, $threshold, $snapshot);
            $mail->subjectLine = trans('enterprise.mail.test.subject', ['subject' => $mail->subjectLine]);
            array_unshift($mail->lines, trans('enterprise.mail.test.lead', ['threshold' => $threshold]));

            return $mail;
        });
        Mail::to($email)->send($mail);
    }

    /** @return list<int> */
    public static function thresholds(): array
    {
        $values = array_map('intval', (array) config('enterprise.thresholds', [80, 100]));
        sort($values);

        return array_values(array_unique(array_filter($values, fn (int $value): bool => $value > 0)));
    }

    private function usage(EnterpriseContract $contract, string $metric, CarbonImmutable $at): int
    {
        $snapshot = $this->quota->snapshot($contract, $metric, $at);
        if (! $snapshot['limited'] || (int) $snapshot['limit'] <= 0) {
            return 0;
        }

        $crossed = array_values(array_filter(self::thresholds(), fn (int $threshold): bool => self::reached($snapshot, $threshold)));
        if ($crossed === []) {
            return 0;
        }

        $top = max($crossed);
        $periodKey = self::poolPeriodKey($snapshot);
        $payload = [
            'used' => $snapshot['used'],
            'limit' => $snapshot['limit'],
            'percent' => $snapshot['percent'],
            'period_start' => $snapshot['period_start'],
            'period_end' => $snapshot['period_end'],
        ];

        foreach ($crossed as $threshold) {
            if ($threshold !== $top) {
                $this->claim($contract, $metric, $threshold, $periodKey, EnterpriseAlert::LEVEL_WARNING, $payload + ['suppressed' => 'higher_threshold'], silent: true);
            }
        }

        $alert = $this->claim($contract, $metric, $top, $periodKey, $top >= 100 ? EnterpriseAlert::LEVEL_CRITICAL : EnterpriseAlert::LEVEL_WARNING, $payload);

        return $alert !== null && $this->deliver($contract, $alert) ? 1 : 0;
    }

    private function hoursBank(EnterpriseContract $contract): int
    {
        $summary = $this->hours->summary($contract);
        if ($summary['bank_hours'] === null || $summary['bank_hours'] <= 0 || $summary['percent'] === null) {
            return 0;
        }

        $crossed = array_values(array_filter(self::thresholds(), fn (int $threshold): bool => $summary['percent'] >= $threshold));
        if ($crossed === []) {
            return 0;
        }

        $top = max($crossed);
        $periodKey = 'term:' . $contract->id . ':' . $summary['bank_hours'];
        $payload = [
            'used' => $summary['used_hours'],
            'bank' => $summary['bank_hours'],
            'remaining' => $summary['remaining_hours'],
            'percent' => $summary['percent'],
        ];

        foreach ($crossed as $threshold) {
            if ($threshold !== $top) {
                $this->claim($contract, EnterpriseAlert::METRIC_HOURS, $threshold, $periodKey, EnterpriseAlert::LEVEL_WARNING, $payload + ['suppressed' => 'higher_threshold'], silent: true);
            }
        }

        $alert = $this->claim($contract, EnterpriseAlert::METRIC_HOURS, $top, $periodKey, $top >= 100 ? EnterpriseAlert::LEVEL_CRITICAL : EnterpriseAlert::LEVEL_WARNING, $payload);

        return $alert !== null && $this->deliver($contract, $alert) ? 1 : 0;
    }

    /**
     * Staff only: the quote asks for coordination above the month's threshold,
     * never a block.
     */
    private function responses(EnterpriseContract $contract, CarbonImmutable $at): int
    {
        $threshold = $contract->quota('responses_per_month');
        $customer = $contract->customer;
        if ($threshold === null || $threshold <= 0 || $customer === null) {
            return 0;
        }

        $count = self::responsesThisMonth($customer, $at);
        $percent = $count * 100 / $threshold;
        $levels = array_map('intval', (array) config('enterprise.responses_thresholds', [80, 100]));
        $crossed = array_values(array_filter($levels, fn (int $level): bool => $percent >= $level));
        if ($crossed === []) {
            return 0;
        }

        $top = max($crossed);
        $month = $at->timezone(self::timezone())->format('Y-m');
        $payload = ['count' => $count, 'threshold' => $threshold, 'month' => $month];

        foreach ($crossed as $level) {
            if ($level !== $top) {
                $this->claim($contract, EnterpriseAlert::METRIC_RESPONSES, $level, $month, EnterpriseAlert::LEVEL_INFO, $payload + ['suppressed' => 'higher_threshold'], silent: true);
            }
        }

        $alert = $this->claim($contract, EnterpriseAlert::METRIC_RESPONSES, $top, $month, $top >= 100 ? EnterpriseAlert::LEVEL_WARNING : EnterpriseAlert::LEVEL_INFO, $payload);

        return $alert !== null && $this->deliver($contract, $alert) ? 1 : 0;
    }

    private function renewal(EnterpriseContract $contract, CarbonImmutable $at): int
    {
        if ($contract->ends_at === null) {
            return 0;
        }

        $renewed = EnterpriseContract::query()
            ->where('renewed_from_id', $contract->id)
            ->where('status', EnterpriseContract::STATUS_ACTIVE)
            ->exists();
        if ($renewed) {
            return 0;
        }

        $days = $contract->daysUntilEnd($at);
        $marks = array_map('intval', (array) config('enterprise.renewal_reminder_days', [60, 14, 0]));
        $marks[] = max(0, (int) $contract->renewal_notice_days);
        $marks = array_values(array_unique(array_filter($marks, fn (int $mark): bool => $mark >= 0)));

        // "Ended" waits for the end itself: the day count rounds down, so
        // it reads 0 for the whole last day.
        $ended = $at->gte($contract->ends_at);
        $crossed = array_values(array_filter($marks, fn (int $mark): bool => $mark === 0 ? $ended : $days <= $mark));
        if ($crossed === []) {
            return 0;
        }

        $nearest = min($crossed);
        $periodKey = 'ends:' . $contract->ends_at->toDateString();
        $payload = ['days' => max(0, $days), 'ends_at' => $contract->ends_at->toIso8601String()];

        foreach ($crossed as $mark) {
            if ($mark !== $nearest) {
                $this->claim($contract, EnterpriseAlert::METRIC_RENEWAL, $mark, $periodKey, EnterpriseAlert::LEVEL_INFO, $payload + ['suppressed' => 'nearer_mark'], silent: true);
            }
        }

        $alert = $this->claim($contract, EnterpriseAlert::METRIC_RENEWAL, $nearest, $periodKey, $nearest <= 14 ? EnterpriseAlert::LEVEL_WARNING : EnterpriseAlert::LEVEL_INFO, $payload);

        return $alert !== null && $this->deliver($contract, $alert) ? 1 : 0;
    }

    /**
     * Rows claimed earlier whose emails failed: tried again, once per run.
     */
    private function retryUnsent(EnterpriseContract $contract): int
    {
        $sent = 0;

        EnterpriseAlert::query()
            ->where('enterprise_contract_id', $contract->id)
            ->whereNull('notified_at')
            ->where('level', '!=', 'silent')
            ->where('created_at', '>=', now()->subDays(3))
            ->orderBy('id')
            ->limit(20)
            ->get()
            ->each(function (EnterpriseAlert $alert) use ($contract, &$sent): void {
                if (! ($alert->payload['suppressed'] ?? false) && $this->deliver($contract, $alert)) {
                    $sent++;
                }
            });

        return $sent;
    }

    /**
     * The row for one alert, or null when it was already claimed.
     *
     * @param  array<string, mixed>  $payload
     */
    private function claim(EnterpriseContract $contract, string $metric, int $threshold, string $periodKey, string $level, array $payload, bool $silent = false): ?EnterpriseAlert
    {
        $inserted = EnterpriseAlert::query()->insertOrIgnore([
            'enterprise_contract_id' => $contract->id,
            'metric' => $metric,
            'threshold' => $threshold,
            'period_key' => mb_substr($periodKey, 0, 64),
            'level' => $silent ? 'silent' : $level,
            'payload' => json_encode($payload, JSON_UNESCAPED_UNICODE),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        if ($inserted === 0 || $silent) {
            return null;
        }

        return EnterpriseAlert::query()
            ->where('enterprise_contract_id', $contract->id)
            ->where('metric', $metric)
            ->where('threshold', $threshold)
            ->where('period_key', mb_substr($periodKey, 0, 64))
            ->first();
    }

    /**
     * Email the customer's alert recipients (not for responses, which are a
     * staff matter, nor for the first renewal mark, which is staff's cue to
     * send the renewal offer) and raise the staff alert. True once sent.
     */
    private function deliver(EnterpriseContract $contract, EnterpriseAlert $alert, bool $force = false): bool
    {
        if ($alert->notified_at !== null && ! $force) {
            return false;
        }

        $customer = $contract->customer;
        if ($customer === null) {
            return false;
        }

        $mail = $this->mailFor($contract, $alert);
        $recipients = $this->customerAudience($contract, $alert) ? self::recipients($customer) : [];
        $failed = false;

        foreach ($recipients as $email) {
            try {
                Mail::to($email)->send(clone $mail);
            } catch (Throwable $exception) {
                $failed = true;
                Log::warning('Enterprise alert email failed', [
                    'enterprise_alert_id' => $alert->id,
                    'exception_class' => $exception::class,
                ]);
            }
        }

        if ($failed && ! $force) {
            return false;
        }

        $adminAlert = $alert->admin_alert_id === null || $force ? $this->raiseStaffAlert($contract, $customer, $alert) : null;

        $alert->forceFill([
            'notified_at' => now(),
            'recipients_count' => count($recipients),
            'admin_alert_id' => $adminAlert?->id ?? $alert->admin_alert_id,
        ])->save();

        return true;
    }

    private function customerAudience(EnterpriseContract $contract, EnterpriseAlert $alert): bool
    {
        return match ($alert->metric) {
            EnterpriseAlert::METRIC_RESPONSES => false,
            EnterpriseAlert::METRIC_RENEWAL => (int) $alert->threshold <= 14,
            default => true,
        };
    }

    private function raiseStaffAlert(EnterpriseContract $contract, EnterpriseCustomer $customer, EnterpriseAlert $alert): ?AdminAlert
    {
        $payload = is_array($alert->payload) ? $alert->payload : [];
        $name = (string) $customer->name;

        [$type, $title] = match ($alert->metric) {
            EnterpriseAlert::METRIC_AI => [AdminAlert::TYPE_ENTERPRISE_AI_QUOTA, trans('enterprise.admin_alerts.ai_quota', ['customer' => $name, 'percent' => self::number($payload['percent'] ?? $alert->threshold)])],
            EnterpriseAlert::METRIC_MESSAGES => [AdminAlert::TYPE_ENTERPRISE_MESSAGING_QUOTA, trans('enterprise.admin_alerts.messaging_quota', ['customer' => $name, 'percent' => self::number($payload['percent'] ?? $alert->threshold)])],
            EnterpriseAlert::METRIC_HOURS => [AdminAlert::TYPE_ENTERPRISE_HOURS_BANK, trans('enterprise.admin_alerts.hours_bank', ['customer' => $name, 'percent' => self::number($payload['percent'] ?? $alert->threshold)])],
            EnterpriseAlert::METRIC_RESPONSES => [AdminAlert::TYPE_ENTERPRISE_RESPONSES, trans('enterprise.admin_alerts.responses', ['customer' => $name, 'count' => self::number($payload['count'] ?? 0)])],
            default => [AdminAlert::TYPE_ENTERPRISE_RENEWAL, trans('enterprise.admin_alerts.renewal', ['customer' => $name, 'days' => (int) ($payload['days'] ?? $alert->threshold)])],
        };

        // Each enterprise alert is raised once, so none folds into another:
        // a 100% alert the day of the 80% one is its own entry and email.
        return $this->adminAlerts->raise(
            type: $type,
            title: mb_substr($title, 0, 191),
            user: null,
            reason: null,
            severity: $alert->level === EnterpriseAlert::LEVEL_CRITICAL ? AdminAlert::SEVERITY_CRITICAL : ($alert->level === EnterpriseAlert::LEVEL_INFO ? AdminAlert::SEVERITY_INFO : AdminAlert::SEVERITY_WARNING),
            target: $customer,
            fold: false,
            meta: [
                'customer_slug' => $customer->slug,
                'contract_id' => $contract->id,
                'metric' => $alert->metric,
                'threshold' => $alert->threshold,
                'enterprise_alert_id' => $alert->id,
            ] + $payload,
        );
    }

    private function mailFor(EnterpriseContract $contract, EnterpriseAlert $alert): EnterpriseNoticeMail
    {
        $payload = is_array($alert->payload) ? $alert->payload : [];

        return $this->withLocale(self::LOCALE, fn (): EnterpriseNoticeMail => match ($alert->metric) {
            EnterpriseAlert::METRIC_AI, EnterpriseAlert::METRIC_MESSAGES => $this->usageMail($contract, $alert->metric, (int) $alert->threshold, $payload),
            EnterpriseAlert::METRIC_HOURS => $this->hoursMail($contract, (int) $alert->threshold, $payload),
            EnterpriseAlert::METRIC_RESPONSES => $this->responsesMail($contract, $payload),
            default => $this->renewalMail($contract, $payload),
        });
    }

    /** @param  array<string, mixed>  $data  used, limit, percent, period_end */
    private function usageMail(EnterpriseContract $contract, string $metric, int $threshold, array $data): EnterpriseNoticeMail
    {
        $group = $metric === EnterpriseContract::METRIC_AI ? 'ai' : 'messages';
        $customer = (string) $contract->customer?->name;
        $used = (int) ($data['used'] ?? 0);
        $limit = (int) ($data['limit'] ?? 0);
        $replace = [
            'customer' => $customer,
            'percent' => self::number($data['percent'] ?? $threshold),
            'used' => self::number($used),
            'limit' => self::number($limit),
            'remaining' => self::number(max(0, $limit - $used)),
            'period_end' => isset($data['period_end']) ? self::lastDay(CarbonImmutable::parse((string) $data['period_end'])) : '',
            'pack_units' => self::number((int) $contract->ai_pack_units),
        ];

        $lines = [trans("enterprise.mail.{$group}.line_usage", $replace)];
        if ($threshold >= 100) {
            $lines[] = $group === 'ai'
                ? trans($contract->pausesAiWhenExhausted() ? 'enterprise.mail.ai.line_100_pause' : 'enterprise.mail.ai.line_100_allow', $replace)
                : trans('enterprise.mail.messages.line_100', $replace);
        } else {
            $lines[] = trans("enterprise.mail.{$group}.line_80", $replace);
        }

        return new EnterpriseNoticeMail(
            trans($threshold >= 100 ? "enterprise.mail.{$group}.subject_100" : "enterprise.mail.{$group}.subject_80", $replace),
            $lines,
            self::usageUrl(),
        );
    }

    /** @param  array<string, mixed>  $data */
    private function hoursMail(EnterpriseContract $contract, int $threshold, array $data): EnterpriseNoticeMail
    {
        $replace = [
            'customer' => (string) $contract->customer?->name,
            'percent' => self::number($data['percent'] ?? $threshold),
            'used' => self::hoursLabel((float) ($data['used'] ?? 0)),
            'bank' => self::hoursLabel((float) ($data['bank'] ?? 0)),
            'remaining' => self::hoursLabel((float) ($data['remaining'] ?? 0)),
            'rate' => self::money((int) $contract->hour_rate_agorot),
        ];

        $lines = [trans('enterprise.mail.hours.line_usage', $replace)];
        if ($threshold >= 100) {
            $lines[] = trans('enterprise.mail.hours.line_100', $replace);
        }

        return new EnterpriseNoticeMail(
            trans($threshold >= 100 ? 'enterprise.mail.hours.subject_100' : 'enterprise.mail.hours.subject_80', $replace),
            $lines,
        );
    }

    /** @param  array<string, mixed>  $data */
    private function responsesMail(EnterpriseContract $contract, array $data): EnterpriseNoticeMail
    {
        $replace = [
            'customer' => (string) $contract->customer?->name,
            'count' => self::number((int) ($data['count'] ?? 0)),
            'threshold' => self::number((int) ($data['threshold'] ?? 0)),
        ];

        return new EnterpriseNoticeMail(
            trans('enterprise.mail.responses.subject', $replace),
            [trans('enterprise.mail.responses.line', $replace)],
        );
    }

    /** @param  array<string, mixed>  $data */
    private function renewalMail(EnterpriseContract $contract, array $data): EnterpriseNoticeMail
    {
        $days = (int) ($data['days'] ?? 0);
        $replace = [
            'customer' => (string) $contract->customer?->name,
            'days' => $days,
            'ends_at' => $contract->ends_at ? self::lastDay($contract->ends_at) : '',
            'grace_ends_at' => $contract->graceEndsAt() ? self::lastDay($contract->graceEndsAt()) : '',
            'export_ends_at' => $contract->exportEndsAt() ? self::lastDay($contract->exportEndsAt()) : '',
        ];
        $ended = $days <= 0;

        return new EnterpriseNoticeMail(
            trans($ended ? 'enterprise.mail.renewal.subject_ended' : 'enterprise.mail.renewal.subject', $replace),
            [trans($ended ? 'enterprise.mail.renewal.line_ended' : 'enterprise.mail.renewal.line', $replace)],
        );
    }

    /**
     * Addresses for a customer's alerts: its people and contacts marked to
     * receive them, or its owner when nobody is.
     *
     * @return list<string>
     */
    public static function recipients(EnterpriseCustomer $customer, string $flag = 'receives_alerts'): array
    {
        $emails = [];

        foreach ($customer->customerUsers()->where($flag, true)->with('user:id,email')->get() as $person) {
            if ($person->user?->email) {
                $emails[] = (string) $person->user->email;
            }
        }

        foreach ($customer->contacts()->where($flag, true)->whereNotNull('email')->pluck('email') as $email) {
            $emails[] = (string) $email;
        }

        if ($emails === [] && $customer->owner?->email) {
            $emails[] = (string) $customer->owner->email;
        }

        $unique = [];
        foreach ($emails as $email) {
            $key = mb_strtolower(trim($email));
            if ($key !== '' && filter_var($key, FILTER_VALIDATE_EMAIL)) {
                $unique[$key] = trim($email);
            }
        }

        return array_values($unique);
    }

    public static function responsesThisMonth(EnterpriseCustomer $customer, ?CarbonInterface $at = null): int
    {
        $workspaceIds = $customer->liveWorkspaceIds();
        if ($workspaceIds === []) {
            return 0;
        }

        $local = CarbonImmutable::instance($at ?? now())->timezone(self::timezone());
        $start = $local->startOfMonth()->utc();
        $end = $local->startOfMonth()->addMonthNoOverflow()->utc();

        return FormSubmission::query()
            ->whereIn('form_id', Form::query()->withTrashed()->whereIn('workspace_id', $workspaceIds)->select('id'))
            ->where('created_at', '>=', $start)
            ->where('created_at', '<', $end)
            ->count();
    }

    /**
     * Responses per local calendar month across the customer's live
     * workspaces, oldest first, ending with the month of `$at`; plus this
     * month's split by workspace and its busiest forms, so staff can see
     * which public form to coordinate about.
     *
     * @return array{months: list<array{month: string, count: int}>, workspaces: list<array{workspace_id: int, name: ?string, count: int}>, forms: list<array{form_id: int, title: ?string, slug: ?string, workspace_id: int, count: int}>}
     */
    public static function responsesHistory(EnterpriseCustomer $customer, int $months = 12, ?CarbonInterface $at = null): array
    {
        $local = CarbonImmutable::instance($at ?? now())->timezone(self::timezone())->startOfMonth();
        $workspaceIds = $customer->liveWorkspaceIds();
        $history = [];

        for ($offset = max(1, $months) - 1; $offset >= 0; $offset--) {
            $month = $local->subMonthsNoOverflow($offset);
            $history[] = [
                'month' => $month->format('Y-m'),
                'count' => $workspaceIds === [] ? 0 : self::responsesThisMonth($customer, $month),
            ];
        }

        if ($workspaceIds === []) {
            return ['months' => $history, 'workspaces' => [], 'forms' => []];
        }

        $start = $local->utc();
        $end = $local->addMonthNoOverflow()->utc();
        $base = fn () => FormSubmission::query()
            ->join('forms', 'forms.id', '=', 'form_submissions.form_id')
            ->whereIn('forms.workspace_id', $workspaceIds)
            ->where('form_submissions.created_at', '>=', $start)
            ->where('form_submissions.created_at', '<', $end)
            ->reorder();

        $names = Workspace::query()->whereIn('id', $workspaceIds)->pluck('name', 'id');
        $workspaces = $base()
            ->groupBy('forms.workspace_id')
            ->selectRaw('forms.workspace_id as workspace_id, count(*) as aggregate')
            ->get()
            ->map(fn ($row) => [
                'workspace_id' => (int) $row->workspace_id,
                'name' => $names[(int) $row->workspace_id] ?? null,
                'count' => (int) $row->aggregate,
            ])
            ->sortByDesc('count')
            ->values()
            ->all();

        $forms = $base()
            ->groupBy('forms.id', 'forms.title', 'forms.slug', 'forms.workspace_id')
            ->selectRaw('forms.id as form_id, forms.title as title, forms.slug as slug, forms.workspace_id as workspace_id, count(*) as aggregate')
            ->orderByDesc('aggregate')
            ->limit(10)
            ->get()
            ->map(fn ($row) => [
                'form_id' => (int) $row->form_id,
                'title' => $row->title,
                'slug' => $row->slug,
                'workspace_id' => (int) $row->workspace_id,
                'count' => (int) $row->aggregate,
            ])
            ->values()
            ->all();

        return ['months' => $history, 'workspaces' => $workspaces, 'forms' => $forms];
    }

    /**
     * Whether a pool has reached `$threshold`% of its limit, counted in whole
     * units as the after-charge check does. The snapshot's percent, rounded
     * down to one decimal, agrees: 3,999 of 5,000 reads 79.9.
     *
     * @param  array<string, mixed>  $snapshot
     */
    private static function reached(array $snapshot, int $threshold): bool
    {
        return (int) $snapshot['used'] * 100 >= (int) $snapshot['limit'] * $threshold;
    }

    /** @param  array<string, mixed>  $snapshot */
    private static function poolPeriodKey(array $snapshot): string
    {
        return CarbonImmutable::parse((string) $snapshot['period_start'])->utc()->format('Y-m-d') . ':' . (int) $snapshot['limit'];
    }

    /** The "שימוש ומכסות" tab of the workspace settings, where the meters are. */
    public static function usageUrl(): string
    {
        return front_url('/home?workspace-settings=enterprise-usage');
    }

    public static function timezone(): string
    {
        return (string) config('enterprise.timezone', 'Asia/Jerusalem');
    }

    /**
     * The last day of a contract period that ends (exclusive) at `$end`, as
     * d.m.Y. A term, its contract years and its grace and export windows are
     * cut at UTC midnight, so the day is read in UTC: read in Israel, an end
     * at midnight would show the next day.
     */
    public static function lastDay(CarbonInterface $end): string
    {
        return CarbonImmutable::instance($end)->utc()->subSecond()->format('d.m.Y');
    }

    public static function number(int|float|string|null $value): string
    {
        $number = (float) $value;

        return floor($number) === $number ? number_format($number) : number_format($number, 1);
    }

    public static function hoursLabel(float $hours): string
    {
        return floor($hours) === $hours ? number_format($hours) : number_format($hours, 1);
    }

    public static function money(int $agorot): string
    {
        return '₪' . ($agorot % 100 === 0 ? number_format(intdiv($agorot, 100)) : number_format($agorot / 100, 2));
    }
}
