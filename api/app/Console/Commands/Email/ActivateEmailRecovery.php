<?php

namespace App\Console\Commands\Email;

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\Recovery\RecoveryPolicy;
use App\Service\Email\Recovery\RecoveryPurpose;
use Illuminate\Console\Command;

/**
 * The one deliberate act that starts recovery emailing real people.
 *
 * Everything else in this feature ships inert. The journeys import `paused`,
 * the policy defaults to off, and the cohort line does not exist until
 * somebody draws it. That is three independent locks, and this command is the
 * only key — there is no code path where deploying, importing, bootstrapping,
 * or restarting turns any of it on as a side effect.
 *
 * The reason for that much ceremony is the failure it prevents. Recovery reads
 * "is this person stuck" from their account, not from a scheduled queue, which
 * means the moment it is enabled *every* stuck account looks due at once. On a
 * database with real history that is a mailshot to every abandoned signup the
 * product has ever had, sent in one minute, from an address whose reputation
 * pays for it.
 *
 * The cohort line is what makes that impossible. It is written once, never
 * moved backward, and everyone who registered before it is permanently out of
 * scope. Enabling recovery therefore affects nobody at the instant it happens
 * and grows only forward, one new signup at a time.
 *
 * Run without flags it changes nothing and reports what would happen.
 */
class ActivateEmailRecovery extends Command
{
    protected $signature = 'formy:email:recovery
        {--activate : Draw the cohort line, switch recovery on and resume its journeys}
        {--disable : Switch recovery off, leaving the cohort line and history intact}
        {--force : Proceed even when readiness checks report problems}';

    protected $description = 'Report on, activate or disable the stuck-user recovery emails';

    /**
     * Legacy journeys covering the same ground as a recovery purpose.
     *
     * Not disabled by this command. They still serve everybody outside the
     * cohort — which, on the day of the cutover, is everybody — and
     * {@see RecoveryPolicy::owns()} is what keeps them off the accounts that
     * have moved across. Listing them here is so the operator sees the overlap
     * and understands why both sides are running at once.
     */
    private const OVERLAPPING_LEGACY = [
        'verify_email' => 'onboarding.verify-nudge',
        'create_form' => 'onboarding.no-form-nudge',
        'first_response' => 'engagement.form-no-responses',
    ];

    private const RECOVERY_AUTOMATIONS = [
        'verify_email' => 'recovery.verify-email',
        'create_form' => 'recovery.create-form',
        'first_response' => 'recovery.first-response',
    ];

    public function __construct(private readonly RecoveryPolicy $policy)
    {
        parent::__construct();
    }

    public function handle(): int
    {
        if ($this->option('activate') && $this->option('disable')) {
            $this->error('Pick one of --activate or --disable.');

            return self::FAILURE;
        }

        $problems = $this->report();

        if ($this->option('disable')) {
            return $this->disable();
        }

        if (! $this->option('activate')) {
            $this->newLine();
            $this->line('Nothing changed. Re-run with --activate to switch recovery on.');

            return self::SUCCESS;
        }

        if ($problems !== [] && ! $this->option('force')) {
            $this->newLine();
            $this->error('Not activating: ' . count($problems) . ' readiness problem(s) above. Fix them, or pass --force.');

            return self::FAILURE;
        }

        return $this->activate();
    }

    /**
     * What is in place, what is missing, and who this would affect.
     *
     * @return array<int, string> Problems that should block activation.
     */
    private function report(): array
    {
        $problems = [];

        $this->info('Recovery readiness');
        $this->line(str_repeat('-', 60));

        $enabled = $this->policy->enabled();
        $cohortStart = $this->policy->cohortStart();

        $this->line(sprintf('  policy               : %s', $enabled ? 'enabled' : 'disabled'));
        $this->line(sprintf(
            '  cohort line          : %s',
            $cohortStart?->toDateTimeString() ?? 'not drawn (nobody is enrolled)',
        ));
        $this->line(sprintf('  onboarding window    : %d days', $this->policy->onboardingWindowDays()));

        $this->newLine();
        $this->line('  Journeys and templates');

        foreach (RecoveryPurpose::cases() as $purpose) {
            $key = self::RECOVERY_AUTOMATIONS[$purpose->value] ?? null;
            $automation = $key ? EmailAutomation::query()->where('key', $key)->first() : null;

            if ($automation === null) {
                $problems[] = "automation {$key} is missing";
                $this->line(sprintf('    %-16s : MISSING — run formy:email:import-automations', $purpose->value));

                continue;
            }

            $templates = $this->policy->templatesFor($purpose);
            $missing = $this->missingTemplates($templates);

            if ($missing !== []) {
                $problems[] = "templates missing or inactive: " . implode(', ', $missing);
            }

            $this->line(sprintf(
                '    %-16s : %s, %d/%d templates ready%s',
                $purpose->value,
                $automation->status,
                count($templates) - count($missing),
                count($templates),
                $missing === [] ? '' : ' — ' . implode(', ', $missing),
            ));
        }

        $this->newLine();
        $this->line('  Overlapping legacy journeys (left running for everyone outside the cohort)');

        foreach (self::OVERLAPPING_LEGACY as $purpose => $key) {
            $legacy = EmailAutomation::query()->where('key', $key)->first();

            $this->line(sprintf(
                '    %-16s : %s (%s)',
                $purpose,
                $key,
                $legacy?->status ?? 'not installed',
            ));
        }

        $this->newLine();
        $this->line('  Who this reaches');

        $line = $cohortStart ?? now();
        $windowStart = $line->copy()->subDays($this->policy->onboardingWindowDays());

        $this->line(sprintf(
            '    already enrolled     : %d user(s) registered on or after the cohort line',
            $cohortStart ? User::query()->where('created_at', '>=', $cohortStart)->count() : 0,
        ));
        $this->line(sprintf(
            '    excluded by the line : %d user(s) who registered earlier and never will be',
            User::query()->where('created_at', '<', $line)->count(),
        ));
        $this->line(sprintf(
            '    would be enrolled if the line moved back %d days: %d user(s) — this command cannot do that',
            $this->policy->onboardingWindowDays(),
            User::query()->whereBetween('created_at', [$windowStart, $line])->count(),
        ));

        if ($problems !== []) {
            $this->newLine();
            $this->warn('  Problems:');

            foreach (array_unique($problems) as $problem) {
                $this->warn("    - {$problem}");
            }
        }

        return array_values(array_unique($problems));
    }

    /**
     * @param  array<int, string>  $keys
     * @return array<int, string>
     */
    private function missingTemplates(array $keys): array
    {
        if ($keys === []) {
            return [];
        }

        $found = EmailTemplate::query()
            ->whereIn('key', $keys)
            ->where('status', EmailTemplate::STATUS_ACTIVE)
            ->pluck('key')
            ->all();

        return array_values(array_diff($keys, $found));
    }

    private function activate(): int
    {
        $existing = $this->policy->cohortStart();
        $line = $this->policy->ensureCohortStart();

        // Stated plainly, because it is the difference between "this affects
        // nobody today" and "this affects everyone who signed up since the
        // last time somebody tried this".
        if ($existing !== null && ! $existing->equalTo($line)) {
            $this->warn('Cohort line already existed and was left alone.');
        }

        $this->policy->update(['enabled' => true]);

        $resumed = EmailAutomation::query()
            ->whereIn('key', array_values(self::RECOVERY_AUTOMATIONS))
            ->where('status', EmailAutomation::STATUS_PAUSED)
            ->get();

        foreach ($resumed as $automation) {
            $automation->forceFill(['status' => EmailAutomation::STATUS_ACTIVE])->save();
        }

        $this->policy->flush();

        $this->newLine();
        $this->info('Recovery is on.');
        $this->line(sprintf('  cohort line : %s (never moves backward)', $line->toDateTimeString()));
        $this->line(sprintf('  resumed     : %d journey(s)', $resumed->count()));
        $this->line(sprintf(
            '  reaching    : %d user(s) today, growing by new signups only',
            User::query()->where('created_at', '>=', $line)->count(),
        ));

        return self::SUCCESS;
    }

    private function disable(): int
    {
        $this->policy->update(['enabled' => false]);

        $paused = EmailAutomation::query()
            ->whereIn('key', array_values(self::RECOVERY_AUTOMATIONS))
            ->where('status', EmailAutomation::STATUS_ACTIVE)
            ->get();

        foreach ($paused as $automation) {
            $automation->forceFill(['status' => EmailAutomation::STATUS_PAUSED])->save();
        }

        $this->policy->flush();

        $this->newLine();
        $this->info('Recovery is off.');
        $this->line(sprintf('  paused  : %d journey(s)', $paused->count()));

        // Kept on purpose. Re-enabling later must not re-enrol the accounts
        // that were excluded the first time, and the only thing preventing
        // that is this marker surviving.
        $this->line(sprintf(
            '  cohort line kept at %s so re-enabling cannot widen the audience',
            $this->policy->cohortStart()?->toDateTimeString() ?? 'unset',
        ));

        return self::SUCCESS;
    }
}
