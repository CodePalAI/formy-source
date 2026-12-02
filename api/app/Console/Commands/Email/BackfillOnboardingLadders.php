<?php

namespace App\Console\Commands\Email;

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\EmailConsentService;
use App\Service\Email\EmailEventBus;
use Illuminate\Console\Command;
use Illuminate\Support\Collection;

/**
 * Enrol people who signed up before the onboarding ladders existed.
 *
 * {@see \App\Console\Commands\SendActivationWebhooks} looks back two days on
 * purpose, so that a scheduler outage cannot turn into a retroactive flood of
 * stale onboarding mail. That bound is correct and this command does not widen
 * it. The consequence is that everybody who registered before the ladders were
 * written is permanently unreachable by the automatic path, including the
 * accounts that most need reaching: the ones that never verified and the ones
 * that never built anything.
 *
 * Reaching them is a decision, not a side effect, so it is a command an
 * operator runs rather than a window that quietly moves. Three properties make
 * it safe to run against real people:
 *
 *  - **It reports by default.** Enrolling requires --commit. Every run without
 *    it is a preview of exactly what the committing run would do.
 *  - **It is throttled.** --limit bounds one run, and the intended use is a
 *    small batch a day rather than one sweep. A backlog delivered slowly is
 *    indistinguishable from normal volume to a mailbox provider; the same
 *    backlog delivered at once is what a spam filter is for.
 *  - **It only opens the journey.** Nothing is sent from here. The ladder's own
 *    conditions are re-checked before each message, the send window still
 *    applies, and the contact ceiling still holds anybody who is already
 *    hearing from us.
 *
 * Newest registrations first. Somebody who signed up last week has a live
 * memory of doing so; somebody who signed up a year ago is likelier to read the
 * same message as mail they never asked for, and to say so to their provider.
 */
class BackfillOnboardingLadders extends Command
{
    protected $signature = 'formy:email:backfill-onboarding
        {--cohort=all : Which group to enrol — unverified, no-forms, or all}
        {--limit=50 : How many people this run may enrol}
        {--registered-within-days=365 : Ignore accounts older than this}
        {--commit : Actually enrol. Without it the command only reports.}';

    protected $description = 'Enrol pre-existing signups into the onboarding email ladders, deliberately and in batches';

    /**
     * The cohorts, in funnel order.
     *
     * Order matters: somebody who is both unverified and form-less belongs to
     * the earlier problem only. They cannot usefully build a form while their
     * account is unusable, and hearing about both in one day is how a helpful
     * nudge becomes noise. This mirrors the precedence the live 1-hour window
     * already applies.
     */
    private const COHORTS = [
        'unverified' => [
            'event' => 'user.email_unverified',
            'automation' => 'onboarding.verify-nudge',
            'category' => EmailMessage::CATEGORY_TRANSACTIONAL,
            'label' => 'Never verified their email',
        ],
        'no-forms' => [
            'event' => 'user.no_form_created',
            'automation' => 'onboarding.no-form-nudge',
            'category' => EmailMessage::CATEGORY_LIFECYCLE,
            'label' => 'Verified but never created a form',
        ],
    ];

    public function __construct(
        private readonly EmailEventBus $events,
        private readonly EmailConsentService $consent,
    ) {
        parent::__construct();
    }

    public function handle(): int
    {
        $cohort = (string) $this->option('cohort');
        $commit = (bool) $this->option('commit');
        $limit = max(0, (int) $this->option('limit'));

        $cohorts = $cohort === 'all'
            ? array_keys(self::COHORTS)
            : [$cohort];

        foreach ($cohorts as $name) {
            if (! isset(self::COHORTS[$name])) {
                $this->error("Unknown cohort [{$name}]. Use: unverified, no-forms, or all.");

                return Command::FAILURE;
            }
        }

        $remaining = $limit;
        $enrolled = 0;

        foreach ($cohorts as $name) {
            $enrolled += $this->processCohort($name, $remaining, $commit, $used);
            $remaining = max(0, $remaining - $used);
        }

        $this->newLine();

        if (! $commit) {
            $this->warn('Nothing was enrolled. Re-run with --commit to act on this preview.');

            return Command::SUCCESS;
        }

        $this->info("Enrolled {$enrolled} person(s). Run again tomorrow to continue the backlog.");

        return Command::SUCCESS;
    }

    /**
     * @param  int|null  $used  Set to how much of the shared limit this cohort consumed.
     */
    private function processCohort(string $name, int $limit, bool $commit, ?int &$used): int
    {
        $used = 0;
        $spec = self::COHORTS[$name];

        $this->newLine();
        $this->line("<options=bold>{$name}</> — {$spec['label']}");

        $automation = EmailAutomation::query()
            ->where('key', $spec['automation'])
            ->first();

        if ($automation === null) {
            $this->error("  Automation [{$spec['automation']}] is not imported. Run email:automations:import first.");

            return 0;
        }

        // Shadow is not an error — it is how a journey is proven before it is
        // trusted — but an operator running a backfill almost always means to
        // send, and a silent simulation is the one outcome they would not
        // notice.
        if ($automation->status !== EmailAutomation::STATUS_ACTIVE) {
            $this->warn("  Automation is [{$automation->status}], not active: runs will open but no mail will be sent.");
        }

        // A journey is only as importable as its messages. The engine fails a
        // run whose send step points at a template that is not active, and an
        // import lands new templates as drafts unless asked otherwise — so the
        // ordinary way to get here is to import the ladder, enrol a hundred
        // people, and have every one of them fail at the third step. Refusing
        // up front costs one command; the alternative is a hundred dead runs
        // and a journey nobody trusts afterwards.
        $inactive = $this->inactiveTemplates($automation);

        if ($inactive !== []) {
            $this->error('  These templates are not active, and the engine fails any run that reaches them:');

            foreach ($inactive as $key => $status) {
                $this->line("    - {$key} [{$status}]");
            }

            $this->line('  Fix with: <options=bold>php artisan email:templates:import --activate</>');

            return 0;
        }

        $candidates = $this->candidates($name);

        if ($candidates->isEmpty()) {
            $this->line('  Nobody matches. Nothing to do.');

            return 0;
        }

        $alreadyEnrolled = $this->alreadyEnrolled($automation, $candidates);
        $blocked = $this->consent->blockReasonsForUsers($candidates, $spec['category']);

        $skipped = [];
        $eligible = new Collection();

        foreach ($candidates as $user) {
            // blockReasonsForUsers answers for everybody and uses null to mean
            // "allowed", so the key is always present: test the value.
            $consentBlock = $blocked[$user->id] ?? null;

            $reason = match (true) {
                in_array($user->id, $alreadyEnrolled, true) => 'already in this journey',
                $user->blocked_at !== null => 'account blocked',
                blank($user->email) => 'no email address',
                $consentBlock !== null => 'consent: '.$consentBlock,
                default => null,
            };

            if ($reason === null) {
                $eligible->push($user);

                continue;
            }

            $skipped[$reason] = ($skipped[$reason] ?? 0) + 1;
        }

        $this->line(sprintf(
            '  %d matched, %d eligible, %d skipped.',
            $candidates->count(),
            $eligible->count(),
            array_sum($skipped),
        ));

        foreach ($skipped as $reason => $count) {
            $this->line("    <fg=gray>- {$count} {$reason}</>");
        }

        if ($eligible->isEmpty()) {
            return 0;
        }

        $batch = $eligible->take($limit);

        if ($batch->count() < $eligible->count()) {
            $days = (int) ceil($eligible->count() / max(1, $limit));
            $this->line("  <fg=gray>Limit allows {$batch->count()} now; at this rate the cohort takes ~{$days} run(s).</>");
        }

        $this->table(
            ['#', 'Email', 'Registered', 'Last seen'],
            $batch->values()->map(fn (User $user, int $i) => [
                $i + 1,
                $user->email,
                $user->created_at?->toDateString() ?? '—',
                $user->last_seen_at?->diffForHumans() ?? 'never',
            ])->all(),
        );

        if (! $commit) {
            return 0;
        }

        $opened = 0;

        foreach ($batch as $user) {
            // The event, not a direct run insert: enrolment is where re-entry
            // policy, trigger filters and the dedupe key are enforced, and a
            // backfill that bypassed them would be the one caller able to
            // enrol somebody twice.
            $this->events->dispatch($spec['event'], $user, ['stage' => 'backfill']);

            // Claim the 1-hour window too. It has genuinely been decided for
            // this person now, and leaving it null means any future change to
            // that window's bounds would reconsider somebody already handled.
            if ($user->activation_1h_checked_at === null) {
                $user->forceFill(['activation_1h_checked_at' => now()])->saveQuietly();
            }

            $opened++;
        }

        $used = $opened;

        return $opened;
    }

    /**
     * @return Collection<int, User>
     */
    private function candidates(string $cohort): Collection
    {
        $query = User::query()
            ->whereNull('blocked_at')
            ->whereNotNull('email')
            ->where('created_at', '>=', now()->subDays((int) $this->option('registered-within-days')))
            ->orderByDesc('created_at');

        if ($cohort === 'unverified') {
            $query->whereNull('email_verified_at');
        }

        if ($cohort === 'no-forms') {
            // Verified only, matching the live window's precedence: the
            // unverified cohort owns anybody who is both.
            $query->whereNotNull('email_verified_at')->whereDoesntHave('forms');
        }

        return $query->get();
    }

    /**
     * Which of these people already have a run on this automation.
     *
     * @param  Collection<int, User>  $users
     * @return array<int, int>
     */
    private function alreadyEnrolled(EmailAutomation $automation, Collection $users): array
    {
        return EmailAutomationRun::query()
            ->where('email_automation_id', $automation->id)
            ->whereIn('user_id', $users->pluck('id'))
            ->pluck('user_id')
            ->unique()
            ->values()
            ->all();
    }

    /**
     * Templates this journey sends that would fail if it ran right now.
     *
     * Keyed by template key, valued by the status that disqualifies it — an
     * operator needs to see whether a message is a draft they forgot to
     * activate or one that was archived on purpose, because the two call for
     * different fixes. A key with no template row at all reports as `missing`
     * rather than being skipped quietly.
     *
     * @return array<string, string>
     */
    private function inactiveTemplates(EmailAutomation $automation): array
    {
        $keys = $automation->steps()
            ->where('type', EmailAutomationStep::TYPE_SEND)
            ->pluck('template_key')
            ->filter()
            ->unique();

        if ($keys->isEmpty()) {
            return [];
        }

        $statuses = EmailTemplate::query()
            ->whereIn('key', $keys)
            ->pluck('status', 'key');

        $problems = [];

        foreach ($keys as $key) {
            $status = $statuses[$key] ?? 'missing';

            if ($status !== EmailTemplate::STATUS_ACTIVE) {
                $problems[$key] = $status;
            }
        }

        return $problems;
    }
}
