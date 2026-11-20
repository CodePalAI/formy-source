<?php

use App\Jobs\Admin\SendAdminAlert;
use App\Jobs\Enterprise\EvaluateEnterpriseAlerts;
use App\Mail\AdminAlertMail;
use App\Mail\Enterprise\EnterpriseNoticeMail;
use App\Models\AdminAlert;
use App\Models\AdminAlertDelivery;
use App\Models\Enterprise\EnterpriseAlert;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseHoursEntry;
use App\Models\Enterprise\EnterpriseQuotaGrant;
use App\Models\Enterprise\EnterpriseUsageLedgerEntry;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Admin\AdminAlertMailManager;
use App\Service\Admin\AdminAlertNotification;
use App\Service\Enterprise\EnterpriseAiQuota;
use App\Service\Enterprise\EnterpriseAlerts;
use App\Service\Enterprise\EnterpriseContractLifecycle;
use App\Service\Enterprise\EnterpriseHoursBank;
use App\Service\Enterprise\EnterpriseMessagingQuota;
use App\Service\Enterprise\EnterpriseQuota;
use App\Service\Enterprise\EnterpriseUsage;
use App\Service\Plans\MessagingCreditReceipt;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\Support\EnterpriseFixtures;

/*
 * The alerts an enterprise contract promises: AI requests and messages at 80%
 * and 100% of the year's pool, the hours bank at 80% and 100%, the renewal
 * reminders, and the staff-only responses watch. The customer's people are
 * emailed (EnterpriseNoticeMail); staff get an AdminAlert, which the admin
 * alert queue emails to ADMIN_EMAILS through SendAdminAlert.
 *
 * The evaluation a crossing charge queues runs for real (the sync queue,
 * after commit) unless a test fakes it.
 */

beforeEach(function () {
    Mail::fake();
    Queue::fake([SendAdminAlert::class]);
    config([
        'opnform.admin_emails' => ['ops@example.test'],
        'formy.moderation.recipient' => null,
    ]);
});

/**
 * A customer in its term with one linked workspace and three people: an
 * admin who receives alerts, one who does not, and a finance contact who does.
 *
 * @param  array<string, mixed>  $attributes
 * @return array{customer: \App\Models\Enterprise\EnterpriseCustomer, contract: EnterpriseContract, workspace: \App\Models\Workspace, user: User}
 */
function alertsTestCustomer(array $attributes = [], ?CarbonInterface $startsAt = null, ?CarbonInterface $endsAt = null): array
{
    $customer = EnterpriseFixtures::customer();
    $contract = EnterpriseFixtures::activeContract($customer, $attributes, $startsAt, $endsAt);

    EnterpriseFixtures::customerAdmin($customer, User::factory()->create(['email' => 'dana@customer.test']));
    EnterpriseFixtures::customerAdmin($customer, User::factory()->create(['email' => 'quiet@customer.test']), receivesAlerts: false);
    $customer->contacts()->create(['name' => 'רונית, כספים', 'email' => 'finance@customer.test', 'receives_alerts' => true]);

    $user = User::factory()->create();
    $workspace = test()->createUserWorkspace($user);
    EnterpriseFixtures::link($customer, $workspace);

    return ['customer' => $customer, 'contract' => $contract, 'workspace' => $workspace, 'user' => $user];
}

/** The year's quotas with `$overrides`, the rest at the quote's defaults. */
function alertsTestQuotas(array $overrides): array
{
    return ['quotas' => $overrides + (array) config('enterprise.defaults.quotas')];
}

/** Take `$units` from a pool in one charge, the way a run of requests or messages would. */
function alertsTestCharge(EnterpriseContract $contract, int $units, string $metric = EnterpriseContract::METRIC_AI, ?CarbonInterface $at = null): void
{
    app(EnterpriseQuota::class)->charge($contract, $metric, $units, 'alerts-test:' . Str::uuid(), [
        'operation' => $metric === EnterpriseContract::METRIC_AI ? EnterpriseAiQuota::OP_ADJUSTMENT : 'sms',
    ], false, $at);
}

/** @return list<string> the address each customer email went to */
function alertsTestMailedTo(): array
{
    return Mail::sent(EnterpriseNoticeMail::class)
        ->map(fn (EnterpriseNoticeMail $mail): string => (string) $mail->to[0]['address'])
        ->values()
        ->all();
}

function alertsTestLastMail(): EnterpriseNoticeMail
{
    return Mail::sent(EnterpriseNoticeMail::class)->last();
}

function alertsTestPeriodKey(EnterpriseContract $contract, int $limit): string
{
    return $contract->periodFor()[0]->utc()->format('Y-m-d') . ':' . $limit;
}

describe('AI requests', function () {
    it('emails the customer\'s alert recipients and staff once when the year passes 80%', function () {
        ['customer' => $customer, 'contract' => $contract, 'workspace' => $workspace, 'user' => $user] = alertsTestCustomer();
        alertsTestCharge($contract, 3999);
        expect(EnterpriseAlert::query()->count())->toBe(0);
        Mail::assertNothingSent();

        // The request that reaches 80% queues the evaluation, which runs once
        // the charge has committed.
        app(EnterpriseAiQuota::class)->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:4000');

        $alert = EnterpriseAlert::query()->sole();
        $staff = AdminAlert::query()->sole();
        expect($alert->metric)->toBe(EnterpriseAlert::METRIC_AI)
            ->and($alert->threshold)->toBe(80)
            ->and($alert->period_key)->toBe(alertsTestPeriodKey($contract, 5000))
            ->and($alert->level)->toBe(EnterpriseAlert::LEVEL_WARNING)
            ->and($alert->payload)->toMatchArray(['used' => 4000, 'limit' => 5000, 'percent' => 80])
            ->and($alert->notified_at)->not->toBeNull()
            ->and($alert->recipients_count)->toBe(2)
            ->and((int) $alert->admin_alert_id)->toBe($staff->id);

        expect(alertsTestMailedTo())->toEqualCanonicalizing(['dana@customer.test', 'finance@customer.test']);
        $mail = alertsTestLastMail();
        expect($mail->subjectLine)->toBe(trans('enterprise.mail.ai.subject_80', ['customer' => $customer->name, 'percent' => '80'], 'he'))
            ->and($mail->lines[1])->toBe(trans('enterprise.mail.ai.line_80', ['pack_units' => '1,000'], 'he'))
            ->and($mail->actionUrl)->toBe(front_url('/home?workspace-settings=enterprise-usage'));

        expect($staff->type)->toBe(AdminAlert::TYPE_ENTERPRISE_AI_QUOTA)
            ->and($staff->severity)->toBe(AdminAlert::SEVERITY_WARNING)
            ->and($staff->target_type)->toBe('EnterpriseCustomer')
            ->and($staff->target_id)->toBe((string) $customer->id)
            ->and($staff->title)->toContain($customer->name)->toContain('80%')
            ->and($staff->meta)->toMatchArray([
                'customer_slug' => $customer->slug,
                'contract_id' => $contract->id,
                'metric' => 'ai_units',
                'threshold' => 80,
                'enterprise_alert_id' => $alert->id,
                'used' => 4000,
                'limit' => 5000,
            ]);

        $delivery = AdminAlertDelivery::query()->sole();
        expect($delivery->alert_id)->toBe($staff->id)
            ->and($delivery->state)->toBe('pending');
        Queue::assertPushed(SendAdminAlert::class, fn (SendAdminAlert $job): bool => $job->deliveryId === $delivery->id);

        // Again, from the job, the hourly run or further use: nothing new.
        expect(app(EnterpriseAlerts::class)->evaluate($contract))->toBe(0);
        $this->artisan('formy:enterprise-alerts')->expectsOutputToContain('enterprise alerts: 0 sent')->assertSuccessful();
        alertsTestCharge($contract, 10);

        expect(EnterpriseAlert::query()->count())->toBe(1)
            ->and(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(2)
            ->and(AdminAlert::query()->count())->toBe(1)
            ->and(AdminAlertDelivery::query()->count())->toBe(1);
        Queue::assertPushed(SendAdminAlert::class, 1);
    });

    it('delivers the staff copy to ADMIN_EMAILS', function () {
        ['customer' => $customer, 'contract' => $contract] = alertsTestCustomer();
        alertsTestCharge($contract, 4000);
        $delivery = AdminAlertDelivery::query()->sole();

        config(['mail.default' => 'array']);
        $manager = new AdminAlertMailManager(app());
        app()->instance(AdminAlertMailManager::class, $manager);
        app(AdminAlertNotification::class)->send($delivery->id);

        $message = $manager->mailer()->getSymfonyTransport()->messages()->sole()->getOriginalMessage();
        expect(array_map(fn ($address) => $address->getAddress(), $message->getTo()))->toBe(['ops@example.test'])
            ->and($message->getSubject())->toContain($customer->name)->toContain('80%')
            ->and($delivery->fresh()->state)->toBe('accepted');
    });

    it('falls back to the customer\'s owner when nobody is marked to receive alerts', function () {
        $owner = User::factory()->create(['email' => 'owner@customer.test']);
        $customer = EnterpriseFixtures::customer(['owner_user_id' => $owner->id]);
        $contract = EnterpriseFixtures::activeContract($customer);
        EnterpriseFixtures::customerAdmin($customer, User::factory()->create(['email' => 'quiet@customer.test']), receivesAlerts: false);

        alertsTestCharge($contract, 4000);

        expect(alertsTestMailedTo())->toBe(['owner@customer.test'])
            ->and(EnterpriseAlert::query()->sole()->recipients_count)->toBe(1);
    });

    it('emails once at 100%, saying what happens next under the overage policy', function (string $policy, string $line) {
        ['customer' => $customer, 'contract' => $contract, 'workspace' => $workspace, 'user' => $user] = alertsTestCustomer(['ai_overage_policy' => $policy]);
        alertsTestCharge($contract, 4000);
        $this->travel(3)->days();

        alertsTestCharge($contract, 999);
        expect(EnterpriseAlert::query()->where('threshold', 100)->exists())->toBeFalse();
        app(EnterpriseAiQuota::class)->charge($workspace, $user, EnterpriseAiQuota::OP_FORM_CHAT, 1, 'ai_completion:last');

        $alert = EnterpriseAlert::query()->where('threshold', 100)->sole();
        expect($alert->level)->toBe(EnterpriseAlert::LEVEL_CRITICAL)
            ->and($alert->period_key)->toBe(alertsTestPeriodKey($contract, 5000))
            ->and($alert->payload)->toMatchArray(['used' => 5000, 'limit' => 5000, 'percent' => 100])
            ->and($alert->recipients_count)->toBe(2);

        $mail = alertsTestLastMail();
        expect(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(4)
            ->and($mail->subjectLine)->toBe(trans('enterprise.mail.ai.subject_100', ['customer' => $customer->name], 'he'))
            ->and($mail->lines[1])->toBe(trans($line, ['pack_units' => '1,000'], 'he'));

        $staff = AdminAlert::query()->latest('id')->first();
        expect(AdminAlert::query()->count())->toBe(2)
            ->and($staff->severity)->toBe(AdminAlert::SEVERITY_CRITICAL)
            ->and($staff->title)->toContain('100%')
            ->and($staff->meta)->toMatchArray(['threshold' => 100, 'enterprise_alert_id' => $alert->id])
            ->and(AdminAlertDelivery::query()->where('alert_id', $staff->id)->count())->toBe(1);

        expect(app(EnterpriseAlerts::class)->evaluate($contract))->toBe(0);
        $this->artisan('formy:enterprise-alerts')->assertSuccessful();
        expect(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(4)
            ->and(EnterpriseAlert::query()->count())->toBe(2)
            ->and(AdminAlertDelivery::query()->count())->toBe(2);
    })->with([
        'pause' => [EnterpriseContract::OVERAGE_PAUSE, 'enterprise.mail.ai.line_100_pause'],
        'allow' => [EnterpriseContract::OVERAGE_ALLOW, 'enterprise.mail.ai.line_100_allow'],
    ]);

    it('sends only the 100% alert when one charge passes both thresholds', function () {
        ['customer' => $customer, 'contract' => $contract] = alertsTestCustomer();
        alertsTestCharge($contract, 3000);
        alertsTestCharge($contract, 2000);

        $eighty = EnterpriseAlert::query()->where('threshold', 80)->sole();
        $hundred = EnterpriseAlert::query()->where('threshold', 100)->sole();
        expect($eighty->level)->toBe('silent')
            ->and($eighty->notified_at)->toBeNull()
            ->and($eighty->payload['suppressed'])->toBe('higher_threshold')
            ->and($hundred->level)->toBe(EnterpriseAlert::LEVEL_CRITICAL)
            ->and($hundred->notified_at)->not->toBeNull();

        expect(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(2)
            ->and(Mail::sent(EnterpriseNoticeMail::class)->pluck('subjectLine')->unique()->all())
            ->toBe([trans('enterprise.mail.ai.subject_100', ['customer' => $customer->name], 'he')])
            ->and(AdminAlert::query()->sole()->severity)->toBe(AdminAlert::SEVERITY_CRITICAL);

        // The silent 80% is never sent later, by the retry or anything else.
        expect(app(EnterpriseAlerts::class)->evaluate($contract))->toBe(0)
            ->and(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(2);
    });

    it('fires the 80% alert again once a pack is added and usage reaches 80% of the new limit', function () {
        ['contract' => $contract] = alertsTestCustomer();
        $alerts = app(EnterpriseAlerts::class);
        alertsTestCharge($contract, 4000);
        $this->travel(3)->days();

        app(EnterpriseQuota::class)->addGrant($contract, EnterpriseContract::METRIC_AI, EnterpriseQuotaGrant::KIND_PACK, 1000, ['packs' => 1]);
        $alerts->armAfterGrant($contract, EnterpriseContract::METRIC_AI);
        expect($alerts->evaluate($contract))->toBe(0);

        alertsTestCharge($contract, 799);
        expect(EnterpriseAlert::query()->count())->toBe(1);
        alertsTestCharge($contract, 1);

        $rearmed = EnterpriseAlert::query()->where('period_key', alertsTestPeriodKey($contract, 6000))->sole();
        expect($rearmed->threshold)->toBe(80)
            ->and($rearmed->level)->toBe(EnterpriseAlert::LEVEL_WARNING)
            ->and($rearmed->payload)->toMatchArray(['used' => 4800, 'limit' => 6000, 'percent' => 80])
            ->and(alertsTestMailedTo())->toHaveCount(4)
            ->and(alertsTestLastMail()->lines[0])->toContain('4,800')->toContain('6,000');

        $staff = AdminAlert::query()->latest('id')->first();
        expect(AdminAlert::query()->count())->toBe(2)
            ->and($staff->meta)->toMatchArray(['threshold' => 80, 'limit' => 6000, 'enterprise_alert_id' => $rearmed->id])
            ->and(AdminAlertDelivery::query()->where('alert_id', $staff->id)->count())->toBe(1);

        expect($alerts->evaluate($contract))->toBe(0);
    });

    it('does not set off 80% when a pack lands above it, and fires 100% of the new limit', function () {
        ['contract' => $contract] = alertsTestCustomer();
        $alerts = app(EnterpriseAlerts::class);
        alertsTestCharge($contract, 5000);
        $this->travel(3)->days();
        $sent = Mail::sent(EnterpriseNoticeMail::class)->count();

        app(EnterpriseQuota::class)->addGrant($contract, EnterpriseContract::METRIC_AI, EnterpriseQuotaGrant::KIND_PACK, 1000, ['packs' => 1]);
        $alerts->armAfterGrant($contract, EnterpriseContract::METRIC_AI);

        $passed = EnterpriseAlert::query()->where('period_key', alertsTestPeriodKey($contract, 6000))->sole();
        expect($passed->threshold)->toBe(80)
            ->and($passed->level)->toBe('silent')
            ->and($passed->payload)->toBe(['suppressed' => 'grant'])
            ->and($alerts->evaluate($contract))->toBe(0)
            ->and(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount($sent);

        alertsTestCharge($contract, 1000);

        $hundred = EnterpriseAlert::query()->where('period_key', alertsTestPeriodKey($contract, 6000))->where('threshold', 100)->sole();
        expect($hundred->level)->toBe(EnterpriseAlert::LEVEL_CRITICAL)
            ->and($hundred->payload)->toMatchArray(['used' => 6000, 'limit' => 6000])
            ->and(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount($sent + 2);
    });

    it('waits for the exact threshold: 3,999 of 5,000 is not 80% and 4,999 is not 100%', function () {
        ['contract' => $contract] = alertsTestCustomer();
        $alerts = app(EnterpriseAlerts::class);

        alertsTestCharge($contract, 3999);
        expect($alerts->evaluate($contract))->toBe(0)
            ->and(EnterpriseAlert::query()->count())->toBe(0);
        Mail::assertNothingSent();
        // The meters agree with the alerts.
        expect(EnterpriseUsage::meter(app(EnterpriseQuota::class)->snapshot($contract, EnterpriseContract::METRIC_AI)))
            ->toMatchArray(['percent' => 79.9, 'level' => 'ok']);

        alertsTestCharge($contract, 1);
        expect(EnterpriseAlert::query()->where('threshold', 80)->sole()->level)->toBe(EnterpriseAlert::LEVEL_WARNING);

        alertsTestCharge($contract, 999);
        expect($alerts->evaluate($contract))->toBe(0)
            ->and(EnterpriseAlert::query()->where('threshold', 100)->exists())->toBeFalse()
            ->and(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(2)
            ->and(EnterpriseUsage::meter(app(EnterpriseQuota::class)->snapshot($contract, EnterpriseContract::METRIC_AI)))
            ->toMatchArray(['percent' => 99.9, 'level' => 'warn']);

        alertsTestCharge($contract, 1);
        expect(EnterpriseAlert::query()->where('threshold', 100)->sole()->level)->toBe(EnterpriseAlert::LEVEL_CRITICAL);
    });

    it('keeps 80% armed when a pack leaves usage just under it', function () {
        ['contract' => $contract] = alertsTestCustomer();
        $alerts = app(EnterpriseAlerts::class);
        alertsTestCharge($contract, 4799);
        $this->travel(3)->days();

        app(EnterpriseQuota::class)->addGrant($contract, EnterpriseContract::METRIC_AI, EnterpriseQuotaGrant::KIND_PACK, 1000, ['packs' => 1]);
        $alerts->armAfterGrant($contract, EnterpriseContract::METRIC_AI);
        expect(EnterpriseAlert::query()->where('period_key', alertsTestPeriodKey($contract, 6000))->exists())->toBeFalse();

        alertsTestCharge($contract, 1);

        expect(EnterpriseAlert::query()->where('period_key', alertsTestPeriodKey($contract, 6000))->sole())
            ->threshold->toBe(80)
            ->level->toBe(EnterpriseAlert::LEVEL_WARNING);
    });

    it('does not repeat an alert when staff lower the limit, and fires the threshold the lower limit reaches', function () {
        ['contract' => $contract] = alertsTestCustomer();
        $alerts = app(EnterpriseAlerts::class);
        $quota = app(EnterpriseQuota::class);
        alertsTestCharge($contract, 4000);
        expect(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(2);

        // 4,000 of 4,800 is still past 80% only: nothing new to say.
        $quota->addGrant($contract, EnterpriseContract::METRIC_AI, EnterpriseQuotaGrant::KIND_ADJUSTMENT, -200, ['reason' => 'תיקון']);
        $alerts->armAfterGrant($contract, EnterpriseContract::METRIC_AI, 5000);
        expect($alerts->evaluate($contract))->toBe(0)
            ->and(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(2);

        // 4,000 of 4,000 is the whole pool: that is news.
        $quota->addGrant($contract, EnterpriseContract::METRIC_AI, EnterpriseQuotaGrant::KIND_ADJUSTMENT, -800, ['reason' => 'תיקון']);
        $alerts->armAfterGrant($contract, EnterpriseContract::METRIC_AI, 4800);
        expect($alerts->evaluate($contract))->toBe(1)
            ->and(EnterpriseAlert::query()->where('period_key', alertsTestPeriodKey($contract, 4000))->where('level', '!=', 'silent')->sole()->threshold)->toBe(100)
            ->and(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(4)
            ->and(alertsTestLastMail()->subjectLine)->toBe(trans('enterprise.mail.ai.subject_100', ['customer' => $contract->customer->name, 'percent' => '100'], 'he'));
    });
});

describe('messages', function () {
    it('emails at 80% and 100% of the messages once each, and again after the cap is raised', function () {
        ['customer' => $customer, 'contract' => $contract, 'workspace' => $workspace] = alertsTestCustomer(alertsTestQuotas(['messages' => 10]));
        $messaging = app(EnterpriseMessagingQuota::class);
        $alerts = app(EnterpriseAlerts::class);

        foreach (range(1, 7) as $ignored) {
            $messaging->reserve($workspace, ['channel' => 'sms', 'purpose' => 'otp']);
        }
        expect(EnterpriseAlert::query()->count())->toBe(0);
        $messaging->reserve($workspace, ['channel' => 'whatsapp', 'purpose' => 'reminder']);

        $eighty = EnterpriseAlert::query()->sole();
        expect($eighty->metric)->toBe(EnterpriseAlert::METRIC_MESSAGES)
            ->and($eighty->threshold)->toBe(80)
            ->and($eighty->period_key)->toBe(alertsTestPeriodKey($contract, 10))
            ->and(alertsTestMailedTo())->toEqualCanonicalizing(['dana@customer.test', 'finance@customer.test'])
            ->and(alertsTestLastMail()->subjectLine)->toBe(trans('enterprise.mail.messages.subject_80', ['customer' => $customer->name, 'percent' => '80'], 'he'))
            ->and(AdminAlert::query()->sole()->type)->toBe(AdminAlert::TYPE_ENTERPRISE_MESSAGING_QUOTA)
            ->and($alerts->evaluate($contract))->toBe(0);

        $this->travel(3)->days();
        $messaging->reserve($workspace, ['channel' => 'sms', 'purpose' => 'otp']);
        $messaging->reserve($workspace, ['channel' => 'sms', 'purpose' => 'otp']);
        $refused = $messaging->reserve($workspace, ['channel' => 'sms', 'purpose' => 'otp']);

        $hundred = EnterpriseAlert::query()->where('threshold', 100)->sole();
        expect($refused->status)->toBe(MessagingCreditReceipt::DENIED)
            ->and($hundred->level)->toBe(EnterpriseAlert::LEVEL_CRITICAL)
            ->and($hundred->payload)->toMatchArray(['used' => 10, 'limit' => 10])
            ->and(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(4)
            ->and(alertsTestLastMail()->subjectLine)->toBe(trans('enterprise.mail.messages.subject_100', ['customer' => $customer->name], 'he'))
            ->and(alertsTestLastMail()->lines[1])->toBe(trans('enterprise.mail.messages.line_100', [], 'he'))
            ->and(AdminAlert::query()->latest('id')->first())
            ->type->toBe(AdminAlert::TYPE_ENTERPRISE_MESSAGING_QUOTA)
            ->severity->toBe(AdminAlert::SEVERITY_CRITICAL)
            ->and($alerts->evaluate($contract))->toBe(0);

        $this->travel(3)->days();
        app(EnterpriseQuota::class)->addGrant($contract, EnterpriseContract::METRIC_MESSAGES, EnterpriseQuotaGrant::KIND_ADJUSTMENT, 10, ['reason' => 'הגדלת מכסת ההודעות']);
        $alerts->armAfterGrant($contract, EnterpriseContract::METRIC_MESSAGES);
        expect($alerts->evaluate($contract))->toBe(0);

        foreach (range(1, 6) as $ignored) {
            $messaging->reserve($workspace, ['channel' => 'sms', 'purpose' => 'reminder']);
        }

        $rearmed = EnterpriseAlert::query()->where('period_key', alertsTestPeriodKey($contract, 20))->sole();
        expect($rearmed->threshold)->toBe(80)
            ->and($rearmed->payload)->toMatchArray(['used' => 16, 'limit' => 20])
            ->and(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(6)
            ->and(AdminAlert::query()->where('type', AdminAlert::TYPE_ENTERPRISE_MESSAGING_QUOTA)->count())->toBe(3);
    });
});

describe('the evaluation a charge queues', function () {
    it('is queued after commit, only by a charge that crosses 80% or 100%', function () {
        Queue::fake([SendAdminAlert::class, EvaluateEnterpriseAlerts::class]);
        ['contract' => $contract] = alertsTestCustomer();

        alertsTestCharge($contract, 3999);
        Queue::assertNotPushed(EvaluateEnterpriseAlerts::class);

        alertsTestCharge($contract, 1);
        Queue::assertPushed(EvaluateEnterpriseAlerts::class, fn (EvaluateEnterpriseAlerts $job): bool => $job->contractId === $contract->id && $job->afterCommit === true);
        Queue::releaseUniqueJobLocks();

        alertsTestCharge($contract, 999);
        Queue::assertPushed(EvaluateEnterpriseAlerts::class, 1);

        alertsTestCharge($contract, 1);
        Queue::assertPushed(EvaluateEnterpriseAlerts::class, 2);
        Queue::releaseUniqueJobLocks();

        alertsTestCharge($contract, 4800, EnterpriseContract::METRIC_MESSAGES);
        Queue::assertPushed(EvaluateEnterpriseAlerts::class, 3);

        // The faked job never ran, so nothing was sent yet: the hourly run would.
        Mail::assertNothingSent();
        expect(EnterpriseAlert::query()->count())->toBe(0);
    });

    it('sends nothing until the charge commits, and nothing at all when it rolls back', function () {
        ['contract' => $contract] = alertsTestCustomer();
        alertsTestCharge($contract, 3999);

        try {
            DB::transaction(function () use ($contract): void {
                alertsTestCharge($contract, 1);

                throw new RuntimeException('the import failed after the charge');
            });
        } catch (RuntimeException) {
        }
        expect(app(EnterpriseQuota::class)->counter($contract, EnterpriseContract::METRIC_AI)->used)->toBe(3999)
            ->and(EnterpriseAlert::query()->count())->toBe(0);
        Mail::assertNothingSent();

        DB::transaction(function () use ($contract): void {
            alertsTestCharge($contract, 1);

            expect(EnterpriseAlert::query()->count())->toBe(0);
            Mail::assertNothingSent();
        });

        expect(EnterpriseAlert::query()->sole())
            ->threshold->toBe(80)
            ->notified_at->not->toBeNull()
            ->and(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(2);
    });
});

describe('formy:enterprise-alerts', function () {
    it('sends what the after-charge job missed, once', function () {
        Queue::fake([SendAdminAlert::class, EvaluateEnterpriseAlerts::class]);
        ['contract' => $contract] = alertsTestCustomer();
        alertsTestCharge($contract, 4100);
        alertsTestCharge($contract, 8, EnterpriseContract::METRIC_MESSAGES);
        Mail::assertNothingSent();

        $this->artisan('formy:enterprise-alerts')->expectsOutputToContain('enterprise alerts: 1 sent')->assertSuccessful();

        expect(EnterpriseAlert::query()->sole())
            ->metric->toBe(EnterpriseAlert::METRIC_AI)
            ->threshold->toBe(80)
            ->and(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(2)
            ->and(AdminAlert::query()->count())->toBe(1);

        $this->artisan('formy:enterprise-alerts')->expectsOutputToContain('enterprise alerts: 0 sent')->assertSuccessful();
        expect(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(2);
    });

    it('does nothing while pricing is off', function () {
        Queue::fake([SendAdminAlert::class, EvaluateEnterpriseAlerts::class]);
        ['contract' => $contract] = alertsTestCustomer();
        alertsTestCharge($contract, 4100);
        config(['formy.pricing_enabled' => false]);

        $this->artisan('formy:enterprise-alerts')->expectsOutputToContain('pricing is off')->assertSuccessful();
        $this->artisan('formy:enterprise-responses')->expectsOutputToContain('pricing is off')->assertSuccessful();

        expect(EnterpriseAlert::query()->count())->toBe(0);
        Mail::assertNothingSent();
    });
});

describe('the hours bank', function () {
    it('alerts at 80% and 100% of the bank, once each, on the actual time in half hours', function () {
        ['customer' => $customer, 'contract' => $contract] = alertsTestCustomer();
        $bank = app(EnterpriseHoursBank::class);
        $alerts = app(EnterpriseAlerts::class);
        $finish = function (string $category, float $estimate, float $actual, array $attributes = []) use ($bank, $contract): EnterpriseHoursEntry {
            $entry = $bank->create($contract, ['title' => 'עבודה: ' . $category, 'category' => $category, 'estimate_hours' => $estimate] + $attributes, null);
            $entry = $bank->transition($entry, EnterpriseHoursEntry::STATUS_APPROVED, ['approved_by_name' => 'דנה כהן', 'approval_ref' => 'Written scope TEST']);

            return $bank->transition($entry, EnterpriseHoursEntry::STATUS_DONE, ['actual_hours' => $actual]);
        };

        // Approved work counts as committed, not used, until its time is in.
        $approved = $bank->create($contract, ['title' => 'דוח מותאם', 'category' => 'feature', 'estimate_hours' => 16], null);
        $bank->transition($approved, EnterpriseHoursEntry::STATUS_APPROVED, ['approved_by_name' => 'דנה כהן', 'approval_ref' => 'Written scope TEST']);
        expect($bank->summary($contract))->toMatchArray(['bank_hours' => 20, 'used_hours' => 0, 'committed_hours' => 16])
            ->and($alerts->evaluate($contract))->toBe(0);
        $bank->transition($approved, EnterpriseHoursEntry::STATUS_CANCELLED);

        // Actual work, within the approved cap, is deducted.
        $finish('feature', 16, 15.5);
        expect($bank->summary($contract))->toMatchArray(['used_hours' => 15.5, 'percent' => 77])
            ->and($alerts->evaluate($contract))->toBe(0);

        $finish('customization', 1, 0.5);
        expect($alerts->evaluate($contract))->toBe(1)
            ->and($alerts->evaluate($contract))->toBe(0);

        $eighty = EnterpriseAlert::query()->sole();
        expect($eighty->metric)->toBe(EnterpriseAlert::METRIC_HOURS)
            ->and($eighty->threshold)->toBe(80)
            ->and($eighty->period_key)->toBe('term:' . $contract->id . ':20')
            ->and($eighty->level)->toBe(EnterpriseAlert::LEVEL_WARNING)
            ->and($eighty->payload)->toMatchArray(['used' => 16, 'bank' => 20, 'remaining' => 4, 'percent' => 80])
            ->and(alertsTestMailedTo())->toEqualCanonicalizing(['dana@customer.test', 'finance@customer.test'])
            ->and(alertsTestLastMail()->subjectLine)->toBe(trans('enterprise.mail.hours.subject_80', ['customer' => $customer->name, 'percent' => '80'], 'he'))
            ->and(AdminAlert::query()->sole())
            ->type->toBe(AdminAlert::TYPE_ENTERPRISE_HOURS_BANK)
            ->severity->toBe(AdminAlert::SEVERITY_WARNING);

        // This historical contract has no separate support allowance.
        $this->travel(3)->days();
        $finish('support', 6, 6);
        $finish('onboarding', 4, 4);
        $finish('bugfix', 2, 2.5);
        expect($bank->summary($contract))->toMatchArray(['used_hours' => 16, 'free_hours' => 12.5, 'percent' => 80])
            ->and($alerts->evaluate($contract))->toBe(0);

        $finish('integration', 4, 4);
        expect($alerts->evaluate($contract))->toBe(1)
            ->and($alerts->evaluate($contract))->toBe(0);

        $hundred = EnterpriseAlert::query()->where('threshold', 100)->sole();
        expect($hundred->level)->toBe(EnterpriseAlert::LEVEL_CRITICAL)
            ->and($hundred->payload)->toMatchArray(['used' => 20, 'remaining' => 0, 'percent' => 100])
            ->and(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(4)
            ->and(alertsTestLastMail()->subjectLine)->toBe(trans('enterprise.mail.hours.subject_100', ['customer' => $customer->name], 'he'))
            ->and(alertsTestLastMail()->lines[1])->toContain(EnterpriseAlerts::money((int) $contract->hour_rate_agorot))
            ->and(AdminAlert::query()->latest('id')->first()->severity)->toBe(AdminAlert::SEVERITY_CRITICAL);
    });

    it('alerts as soon as staff record the time in the backoffice', function () {
        $staff = User::factory()->create(['email' => 'ops@example.test']);
        ['contract' => $contract] = alertsTestCustomer();
        $bank = app(EnterpriseHoursBank::class);
        $entry = $bank->create($contract, ['title' => 'חיבור למערכת השכר', 'category' => 'integration', 'estimate_hours' => 12], $staff);
        $entry = $bank->transition($entry, EnterpriseHoursEntry::STATUS_APPROVED, ['approved_by_name' => 'דנה כהן', 'approval_ref' => 'Written scope TEST']);

        $this->actingAs($staff)->postJson("/admin/enterprise/hours/{$entry->id}/transition", ['status' => 'done', 'actual_hours' => 16.5])
            ->assertUnprocessable();
        expect(EnterpriseAlert::query()->count())->toBe(0);
        $entry = $bank->transition($entry, EnterpriseHoursEntry::STATUS_ESTIMATE);
        $entry = $bank->update($entry, ['estimate_hours' => 16.5]);
        $bank->transition($entry, EnterpriseHoursEntry::STATUS_APPROVED, ['approval_ref' => 'New written cap TEST']);

        $this->actingAs($staff)->postJson("/admin/enterprise/hours/{$entry->id}/transition", ['status' => 'done', 'actual_hours' => 16.5])
            ->assertOk()
            ->assertJsonPath('summary.percent', 82);

        expect(EnterpriseAlert::query()->sole())
            ->metric->toBe(EnterpriseAlert::METRIC_HOURS)
            ->threshold->toBe(80)
            ->and(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(2);
    });
});

describe('renewal reminders', function () {
    it('reminds 60, 14 and 0 days before the end, once each', function () {
        $start = CarbonImmutable::parse('2025-01-01 00:00:00');
        $end = $start->addYear();
        $this->travelTo($start->addDays(5));
        ['customer' => $customer, 'contract' => $contract] = alertsTestCustomer([], $start, $end);
        $alerts = app(EnterpriseAlerts::class);

        $this->travelTo($end->subDays(61));
        expect($alerts->evaluate($contract))->toBe(0);

        // 60 days out: staff's cue to send the renewal offer. Not the customer's.
        $this->travelTo($end->subDays(60));
        expect($alerts->evaluate($contract))->toBe(1)
            ->and($alerts->evaluate($contract))->toBe(0);
        expect(EnterpriseAlert::query()->sole())
            ->metric->toBe(EnterpriseAlert::METRIC_RENEWAL)
            ->threshold->toBe(60)
            ->period_key->toBe('ends:2026-01-01')
            ->level->toBe(EnterpriseAlert::LEVEL_INFO)
            ->recipients_count->toBe(0)
            ->and(AdminAlert::query()->sole())
            ->type->toBe(AdminAlert::TYPE_ENTERPRISE_RENEWAL)
            ->severity->toBe(AdminAlert::SEVERITY_INFO);
        Mail::assertNothingSent();

        $this->travelTo($end->subDays(14));
        expect($alerts->evaluate($contract))->toBe(1)
            ->and($alerts->evaluate($contract))->toBe(0)
            ->and(EnterpriseAlert::query()->where('threshold', 14)->sole()->level)->toBe(EnterpriseAlert::LEVEL_WARNING)
            ->and(alertsTestMailedTo())->toEqualCanonicalizing(['dana@customer.test', 'finance@customer.test'])
            ->and(alertsTestLastMail()->subjectLine)->toBe(trans('enterprise.mail.renewal.subject', ['customer' => $customer->name, 'days' => 14], 'he'));

        // Not on the last day itself, which already counts 0 days to go.
        $this->travelTo($end->subHours(6));
        expect($contract->daysUntilEnd())->toBe(0)
            ->and($alerts->evaluate($contract))->toBe(0);

        // The day it ends: grace begins and the customer is told so.
        $this->travelTo($end);
        expect($contract->phaseAt())->toBe(EnterpriseContract::PHASE_GRACE)
            ->and($alerts->evaluate($contract))->toBe(1)
            ->and($alerts->evaluate($contract))->toBe(0)
            ->and(EnterpriseAlert::query()->where('threshold', 0)->sole()->payload['days'])->toBe(0)
            ->and(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(4)
            ->and(alertsTestLastMail()->subjectLine)->toBe(trans('enterprise.mail.renewal.subject_ended', ['customer' => $customer->name], 'he'))
            ->and(alertsTestLastMail()->lines[0])->toContain(EnterpriseAlerts::lastDay($contract->graceEndsAt()))->toContain(EnterpriseAlerts::lastDay($contract->exportEndsAt()));

        $this->travelTo($end->addDays(20));
        expect($contract->phaseAt())->toBe(EnterpriseContract::PHASE_EXPORT_ONLY)
            ->and($alerts->evaluate($contract))->toBe(0)
            ->and(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(4)
            ->and(AdminAlert::query()->where('type', AdminAlert::TYPE_ENTERPRISE_RENEWAL)->count())->toBe(3);
    });

    it('sends only the nearest reminder after a gap, and none once the renewal is active', function () {
        $start = CarbonImmutable::parse('2025-01-01 00:00:00');
        $end = $start->addYear();
        $this->travelTo($end->subDays(10));
        ['contract' => $contract] = alertsTestCustomer([], $start, $end);
        $alerts = app(EnterpriseAlerts::class);

        $this->artisan('formy:enterprise-alerts')->expectsOutputToContain('enterprise alerts: 1 sent')->assertSuccessful();
        expect(EnterpriseAlert::query()->where('threshold', 60)->sole()->level)->toBe('silent')
            ->and(EnterpriseAlert::query()->where('threshold', 14)->sole()->level)->toBe(EnterpriseAlert::LEVEL_WARNING)
            ->and(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(2);

        $lifecycle = app(EnterpriseContractLifecycle::class);
        $renewal = $lifecycle->renew($contract, ['support_hours' => 12]);
        $renewal->forceFill(['readiness_version' => null])->save();
        $lifecycle->activate($renewal);

        $this->travelTo($end);
        expect($alerts->evaluate($contract))->toBe(0)
            ->and(EnterpriseAlert::query()->where('threshold', 0)->exists())->toBeFalse()
            ->and(Mail::sent(EnterpriseNoticeMail::class))->toHaveCount(2);
    });
});

describe('the responses watch', function () {
    it('tells staff, never the customer, at 80% and 100% of the month\'s responses, and blocks nothing', function () {
        $this->travelTo(CarbonImmutable::parse('2026-05-10 09:00:00'));
        ['contract' => $contract, 'workspace' => $workspace, 'user' => $user] = alertsTestCustomer(alertsTestQuotas(['responses_per_month' => 5]));
        $form = $this->createForm($user, $workspace);
        $submit = fn () => $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form))->assertSuccessful();

        foreach (range(1, 4) as $ignored) {
            $submit();
        }

        // The hourly run leaves responses to the daily watch.
        $this->artisan('formy:enterprise-alerts')->expectsOutputToContain('enterprise alerts: 0 sent')->assertSuccessful();
        $this->artisan('formy:enterprise-responses')->expectsOutputToContain('1 alerts sent')->assertSuccessful();

        expect(EnterpriseAlert::query()->sole())
            ->metric->toBe(EnterpriseAlert::METRIC_RESPONSES)
            ->threshold->toBe(80)
            ->period_key->toBe('2026-05')
            ->level->toBe(EnterpriseAlert::LEVEL_INFO)
            ->recipients_count->toBe(0)
            ->payload->toMatchArray(['count' => 4, 'threshold' => 5])
            ->and(AdminAlert::query()->sole())
            ->type->toBe(AdminAlert::TYPE_ENTERPRISE_RESPONSES)
            ->severity->toBe(AdminAlert::SEVERITY_INFO);
        Mail::assertNotSent(EnterpriseNoticeMail::class);

        $this->artisan('formy:enterprise-responses')->expectsOutputToContain('0 alerts sent')->assertSuccessful();

        $this->travel(2)->days();
        $submit();
        $this->artisan('formy:enterprise-alerts', ['--responses' => true])->expectsOutputToContain('enterprise alerts: 1 sent')->assertSuccessful();

        // Past the threshold, responses keep coming in.
        $submit();
        $submit();

        expect(EnterpriseAlert::query()->where('threshold', 100)->sole())
            ->level->toBe(EnterpriseAlert::LEVEL_WARNING)
            ->payload->toMatchArray(['count' => 5])
            ->and(AdminAlert::query()->latest('id')->first())
            ->type->toBe(AdminAlert::TYPE_ENTERPRISE_RESPONSES)
            ->severity->toBe(AdminAlert::SEVERITY_WARNING)
            ->and(FormSubmission::query()->where('form_id', $form->id)->count())->toBe(7);
        Mail::assertNotSent(EnterpriseNoticeMail::class);
    });
});

describe('contracts and workspaces that get none', function () {
    it('sends no usage alerts for a cancelled contract', function () {
        ['contract' => $contract] = alertsTestCustomer();
        alertsTestCharge($contract, 3500);
        $contract = app(EnterpriseContractLifecycle::class)->cancel($contract, 'הסתיים מוקדם');

        // A late charge (a retried import) that crosses both thresholds.
        alertsTestCharge($contract, 1500);
        alertsTestCharge($contract, 6000, EnterpriseContract::METRIC_MESSAGES);

        $this->artisan('formy:enterprise-alerts', ['--responses' => true])->expectsOutputToContain('enterprise alerts: 0 sent')->assertSuccessful();
        expect(app(EnterpriseAlerts::class)->evaluate($contract))->toBe(0)
            ->and(EnterpriseAlert::query()->count())->toBe(0)
            ->and(AdminAlert::query()->count())->toBe(0);
        Mail::assertNothingSent();
    });

    it('sends no usage or renewal alerts once the contract has closed', function () {
        $start = CarbonImmutable::now()->subYear()->subDays(60);
        $end = $start->addYear();
        ['contract' => $contract] = alertsTestCustomer([], $start, $end);
        alertsTestCharge($contract, 4500, EnterpriseContract::METRIC_AI, $end->subDay());
        alertsTestCharge($contract, 6000, EnterpriseContract::METRIC_MESSAGES, $end->subDay());

        expect($contract->phaseAt())->toBe(EnterpriseContract::PHASE_CLOSED);
        $this->artisan('formy:enterprise-alerts')->expectsOutputToContain('enterprise alerts: 0 sent')->assertSuccessful();
        expect(app(EnterpriseAlerts::class)->evaluate($contract))->toBe(0)
            ->and(EnterpriseAlert::query()->count())->toBe(0)
            ->and(AdminAlert::query()->count())->toBe(0);
        Mail::assertNothingSent();
    });

    it('never raises an enterprise alert for a self-serve workspace', function () {
        $user = User::factory()->create();
        $workspace = $this->createUserWorkspace($user);

        // A customer whose contract is still a draft is not under contract yet.
        $customer = EnterpriseFixtures::customer();
        app(EnterpriseContractLifecycle::class)->draft($customer);
        $drafted = $this->createUserWorkspace(User::factory()->create());
        EnterpriseFixtures::link($customer, $drafted);
        EnterpriseFixtures::customerAdmin($customer, User::factory()->create(['email' => 'dana@customer.test']));

        foreach ([$workspace, $drafted] as $each) {
            expect(app(EnterpriseAiQuota::class)->charge($each, $user, EnterpriseAiQuota::OP_FORM_GENERATE, 3, 'ai_completion:' . $each->id))->toBeNull()
                ->and(app(EnterpriseMessagingQuota::class)->reserve($each, ['channel' => 'sms', 'purpose' => 'otp']))->toBeNull();
        }

        $this->artisan('formy:enterprise-alerts', ['--responses' => true])->expectsOutputToContain('enterprise alerts: 0 sent')->assertSuccessful();
        expect(EnterpriseUsageLedgerEntry::query()->count())->toBe(0)
            ->and(EnterpriseAlert::query()->count())->toBe(0)
            ->and(AdminAlert::query()->where('type', 'like', 'enterprise.%')->count())->toBe(0);
        Mail::assertNothingSent();
    });
});

it('writes the customer email in Hebrew, right to left, whatever the worker\'s locale', function (string $locale) {
    app()->setLocale($locale);
    ['customer' => $customer, 'contract' => $contract] = alertsTestCustomer();
    alertsTestCharge($contract, 4000);

    $mail = alertsTestLastMail();
    $html = $mail->render();
    $periodEnd = EnterpriseAlerts::lastDay($contract->periodFor()[1]);

    expect($mail->locale)->toBe('he')
        ->and($mail->subjectLine)->toBe($customer->name . ': נוצלו 80% מיחידות ה-AI של שנת החוזה')
        ->and($mail->lines)->toBe([
            'נוצלו 4,000 מתוך 5,000 יחידות AI משוקללות (80%). נותרו 1,000 עד ' . $periodEnd . '.',
            'כדאי לתכנן מראש: כשהמכסה תיגמר אפשר להוסיף חבילה של 1,000 יחידות AI.',
        ])
        ->and($html)->toContain('lang="he"', 'dir="rtl"', 'שלום,', 'צוות Formy', 'לפירוט השימוש')
        ->toContain('נוצלו 4,000 מתוך 5,000 יחידות AI משוקללות (80%). נותרו 1,000 עד ' . $periodEnd)
        ->not->toContain('Hello,')
        ->not->toContain('AI requests used')
        ->and(app()->getLocale())->toBe($locale);
})->with([
    'production locale' => 'he',
    'a worker that drifted to English' => 'en',
]);

it('resends an alert to the same audience, and sends staff a sample marked as a test, in Hebrew too', function () {
    app()->setLocale('en');
    ['customer' => $customer, 'contract' => $contract] = alertsTestCustomer();
    alertsTestCharge($contract, 4000);
    $alert = EnterpriseAlert::query()->sole();
    $alerts = app(EnterpriseAlerts::class);
    $this->travel(3)->days();

    expect($alerts->resend($alert))->toBe(1);
    $alerts->sendTest($contract, 'ops@example.test');

    $mails = Mail::sent(EnterpriseNoticeMail::class);
    $subject = trans('enterprise.mail.ai.subject_80', ['customer' => $customer->name, 'percent' => '80'], 'he');
    $lead = trans('enterprise.mail.test.lead', ['threshold' => 80], 'he');
    $sample = $mails->last();
    expect($mails)->toHaveCount(5)
        ->and($mails->map(fn (EnterpriseNoticeMail $mail): string => (string) $mail->to[0]['address'])->all())
        ->toBe(['dana@customer.test', 'finance@customer.test', 'dana@customer.test', 'finance@customer.test', 'ops@example.test'])
        ->and($mails->take(4)->pluck('subjectLine')->unique()->all())->toBe([$subject])
        ->and($mails->take(4)->pluck('lines')->flatten()->all())->not->toContain($lead)
        ->and($sample->subjectLine)->toBe('[בדיקה] ' . $subject)
        ->and($sample->lines)->toBe([$lead, ...$mails->first()->lines])
        ->and($lead)->toStartWith('זו הודעת בדיקה מצוות Formy')->toContain('ל-80%')
        ->and($sample->lines[2])->toBe(trans('enterprise.mail.ai.line_80', ['pack_units' => '1,000'], 'he'))
        ->and($sample->render())->toContain($lead)
        ->and(EnterpriseAlert::query()->count())->toBe(1)
        ->and(AdminAlert::query()->count())->toBe(2)
        ->and((int) $alert->fresh()->admin_alert_id)->toBe(AdminAlert::query()->max('id'));
});

it('gives every enterprise alert its own staff alert and email, even within a day of the last one', function () {
    ['contract' => $contract] = alertsTestCustomer();
    alertsTestCharge($contract, 4000);
    alertsTestCharge($contract, 1000);

    $staff = AdminAlert::query()->where('type', AdminAlert::TYPE_ENTERPRISE_AI_QUOTA)->orderBy('id')->get();
    expect($staff)->toHaveCount(2)
        ->and($staff[1]->severity)->toBe(AdminAlert::SEVERITY_CRITICAL)
        ->and($staff[1]->title)->toContain('100%');

    app(EnterpriseQuota::class)->addGrant($contract, EnterpriseContract::METRIC_AI, EnterpriseQuotaGrant::KIND_PACK, 1000, ['packs' => 1]);
    app(EnterpriseAlerts::class)->armAfterGrant($contract, EnterpriseContract::METRIC_AI);
    alertsTestCharge($contract, 1000);

    expect(AdminAlert::query()->where('type', AdminAlert::TYPE_ENTERPRISE_AI_QUOTA)->count())->toBe(3)
        ->and(AdminAlertDelivery::query()->count())->toBe(3);
});

it('calls a contract alert at 100% an action for staff, not abuse', function () {
    ['customer' => $customer, 'contract' => $contract] = alertsTestCustomer();
    alertsTestCharge($contract, 5000);
    $staff = AdminAlert::query()->sole();

    $mail = new AdminAlertMail($staff);
    $html = $mail->render();

    expect($staff->severity)->toBe(AdminAlert::SEVERITY_CRITICAL)
        ->and($mail->subject)->toContain('Action needed')->toContain($customer->name)->not->toContain('Abuse')
        ->and($html)->toContain('Action needed')->not->toContain('confident this is abuse');

    $spam = AdminAlert::create(['type' => AdminAlert::TYPE_SPAM_FORM, 'severity' => AdminAlert::SEVERITY_CRITICAL, 'title' => 'Phishing form']);
    $spamMail = new AdminAlertMail($spam);
    expect($spamMail->render())->toContain('confident this is abuse')
        ->and($spamMail->subject)->toContain('Abuse alert');
});

it('reads a contract\'s last day in UTC, where its dates are cut', function () {
    expect(EnterpriseAlerts::lastDay(CarbonImmutable::parse('2027-03-01T00:00:00Z')))->toBe('28.02.2027')
        ->and(EnterpriseAlerts::lastDay(CarbonImmutable::parse('2027-03-01T08:42:00Z')))->toBe('01.03.2027')
        ->and(EnterpriseAlerts::lastDay(CarbonImmutable::parse('2026-08-01T00:00:00Z')))->toBe('31.07.2026');
});
