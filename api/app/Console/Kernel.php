<?php

namespace App\Console;

use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Foundation\Console\Kernel as ConsoleKernel;

class Kernel extends ConsoleKernel
{
    /** How late the watchdog's hourly check-in may land before Sentry calls it missed. */
    public const WATCHDOG_CHECK_IN_MARGIN = 15;

    /** The run that stands in for an hour's watchdog run the scheduler was not there for. */
    public const WATCHDOG_CATCH_UP = 'scheduler:watchdog catch-up';

    /**
     * The seat's monitor, named as Sentry's integration named it from the
     * command, so its history carries on. Named explicitly because the
     * integration sends a monitor's schedule with every check-in that names
     * none, whatever `updateMonitorConfig` says: the catch-up's every-minute
     * schedule replaced the hourly one at each catch-up (FORMY-PHP-26, 27.10).
     */
    public const WATCHDOG_MONITOR = 'scheduled_artisan-scheduler-watchdog';

    /**
     * The Artisan commands provided by your application.
     *
     * @var array
     */
    protected $commands = [
        //
    ];

    /**
     * Define the application's command schedule.
     *
     * Formy: the scheduler is the one tier that can fail completely silently. It
     * runs as a *singleton* ECS service on FARGATE_SPOT (infra/terraform/
     * scheduler.tf), so a Spot reclaim that fails to reschedule, a task stuck in
     * a crash loop, or a `desired_count` left at 0 stops every job below —
     * activation webhooks, dunning mail, SES ingestion, file cleanup — while the
     * API and queue stay green and nothing is ever reported. The absence of work
     * looks exactly like a quiet period.
     *
     * Every entry is therefore monitored, but through one of two channels, and
     * which one is not a style choice:
     *
     *   - `->sentryMonitor()` (a native Sentry Cron Monitor) for the commands
     *     listed in `formy.scheduler.native_monitors`. Sentry bills these per
     *     *monitor seat* and this organisation has one, so the list holds one
     *     command. It is the every-minute SES consumer, which doubles as a
     *     scheduler heartbeat: a dead scheduler trips it within a minute.
     *
     *   - The watchdog for everything else. Wiring `->sentryMonitor()` onto all
     *     ten commands did not work — nine monitors sat `disabled` and their
     *     check-ins were rejected `over_quota` (~3,200/day), leaving dunning
     *     mail, activation webhooks, pro grants and file checks unmonitored
     *     while the test asserting monitoring stayed green. The watchdog reports
     *     the same two failures (a run that fails, a run that never happens)
     *     through the error channel, which costs nothing and is barely used.
     *
     * See App\Service\Observability\SchedulerWatchdog. Both channels are inert
     * without a DSN, so local, CI and self-hosted installs are unaffected.
     *
     * @return void
     */
    protected function schedule(Schedule $schedule)
    {
        $this->monitor($schedule->command('journey:prune')->daily()->withoutOverlapping());

        // The admin console's signed-in page history keeps 30 days.
        $this->monitor($schedule->command('activity:prune-pages')->dailyAt('03:35')->withoutOverlapping());

        // slug, checkInMargin (min), maxRuntime (min)
        $this->monitor($schedule->command('forms:database-cleanup')
            ->hourly());

        $this->monitor($schedule->command('forms:exports-cleanup')
            ->hourly()
            ->withoutOverlapping());

        $this->monitor($schedule->command('forms:ai-attachments-cleanup')
            ->hourly()
            ->withoutOverlapping());

        // The AI usage log keeps ids and token counts, not content, but it
        // still ties accounts to what they did; `ai_usage.retention_days`
        // bounds it. Off-peak, between the audit prune and the CashCow jobs.
        $this->monitor($schedule->command('formy:ai-usage-prune')
            ->dailyAt('03:25')
            ->withoutOverlapping());

        // What a guest conversion leaves behind - an upload a worker never
        // reached, a result nobody claimed - is cleared within minutes of its
        // window closing. Inert while the converter has never been used.
        $this->monitor($schedule->command('formy:guest-ai-maintain')
            ->everyFiveMinutes()
            ->withoutOverlapping());

        // Nonprofit/student eligibility proofs are personal data with a fixed
        // life after the decision; see PurgeDiscountProofs.
        $this->monitor($schedule->command('billing:purge-discount-proofs')
            ->hourly()
            ->withoutOverlapping());

        $this->monitor($schedule->command('forms:purge-expired-submissions')
            ->hourly()
            ->withoutOverlapping());

        $this->monitor($schedule->command('forms:retry-pending-submission-file-deletions')
            ->everyFifteenMinutes()
            ->withoutOverlapping());

        $this->monitor($schedule->command('forms:integration-events-cleanup')
            ->daily());

        // Public send keys answer a repeated send for seven days; see
        // PruneSubmissionSendKeys.
        $this->monitor($schedule->command('forms:prune-send-keys')
            ->dailyAt('03:50')
            ->withoutOverlapping());

        // "שמירה והמשך אחר כך": drafts nobody came back to; see PurgeResumeLinks.
        $this->monitor($schedule->command('forms:purge-resume-links')
            ->dailyAt('04:05')
            ->withoutOverlapping());

        $this->monitor($schedule->command('native-oauth:prune-logins --limit=1000')
            ->everyFifteenMinutes()
            ->withoutOverlapping());

        $this->monitor($schedule->command('mcp:operations:maintain --limit=100')
            ->everyMinute()
            ->withoutOverlapping());

        $this->monitor($schedule->command('mcp:artifacts:maintain --limit=100')
            ->everyMinute()
            ->withoutOverlapping());

        $this->monitor($schedule->command('formy:admin-alert-deliveries-maintain --limit=100')
            ->everyMinute()
            ->withoutOverlapping());

        // Document Studio: a documents worker that dies mid-document leaves
        // its job reserved for an hour; this grades the document red and
        // closes the run so its progress always finishes. Its output and log
        // lines (the documents queue's depth, which the dashboard charts) go
        // to the container's own stdout where there is one: the scheduler
        // sends a command's output to /dev/null otherwise. Kept inside one
        // `$this->monitor($schedule->command(` call, which
        // scripts/check-sentry-wiring.sh counts.
        $this->monitor($schedule->command('studio:watchdog')
            ->everyMinute()
            ->withoutOverlapping()
            ->appendOutputTo(file_exists('/proc/1/fd/1') ? '/proc/1/fd/1' : '/dev/null'));

        // Document Studio's power switch: how many docs engines and documents
        // workers run, decided every minute (config/studio_power.php,
        // docs/studio-power-runbook.md). In `fixed` it only keeps the
        // deploy's counts and logs its heartbeat. A tick stuck on AWS frees
        // the next one's lock after three minutes.
        $this->monitor($schedule->command('studio:power')
            ->everyMinute()
            ->withoutOverlapping(3)
            ->appendOutputTo(file_exists('/proc/1/fd/1') ? '/proc/1/fd/1' : '/dev/null'));

        // Proposal review ("עין שנייה"): a check whose worker died is failed
        // out loud within minutes, and health data never outlives its
        // retention period (config review.retention_days).
        $this->monitor($schedule->command('review:watchdog')
            ->everyMinute()
            ->withoutOverlapping());

        $this->monitor($schedule->command('review:purge')
            ->hourly()
            ->withoutOverlapping());

        // Hourly, so a grant ends within the hour its access does. Run daily,
        // a trial kept its plan for up to a day past the date its banner and
        // emails had promised, showing "0 days left" all the while.
        $this->monitor($schedule->command('subscriptions:process-pro-grants')
            ->hourly()
            ->withoutOverlapping());

        $this->monitor($schedule->command('formy:send-activation-webhooks')
            ->everyFifteenMinutes()
            ->withoutOverlapping());

        $this->monitor($schedule->command('formy:send-form-no-responses-webhooks')
            ->everyFifteenMinutes()
            ->withoutOverlapping());

        // Hourly is precise enough for a "24 hours after publishing" nudge; the
        // engine's send window decides the hour it actually lands.
        $this->monitor($schedule->command('formy:send-form-never-shared-nudges')
            ->hourly()
            ->withoutOverlapping());

        // 09:00 Israel time, not `->daily()`. `app.timezone` is UTC, so the
        // bare daily fired at 02:00–03:00 local and every dunning email — the
        // one mail we most need someone to act on — arrived in the middle of
        // the night. Shabbat is deliberately *not* skipped: dunning is
        // transactional, the grace period can expire over a weekend, and
        // losing a subscription unwarned is worse than a Saturday notification.
        $this->monitor($schedule->command('formy:send-past-due-webhooks')
            ->dailyAt('09:00')
            ->timezone(config('email.send_window.timezone', 'Asia/Jerusalem'))
            ->withoutOverlapping());

        // Every minute, because the engine is what makes a "wait 3 days" step
        // land at the right hour rather than whenever a daily sweep happens to
        // run. The mutex is a courtesy — the engine claims each step with a
        // conditional update, so overlapping ticks cannot double-send.
        $this->monitor($schedule->command('formy:email:run-automations')
            ->everyMinute()
            ->withoutOverlapping());

        // Every minute, alongside the engine. Two of its three jobs are about
        // latency — a verification reminder measured in minutes cannot be
        // produced by a quarter-hourly sweep — and the third, reclaiming slots
        // held open by an interrupted send, is cheap and wants to be prompt.
        // Every query it runs is bounded by the cohort line and the onboarding
        // window, so its cost does not grow with the user table.
        $this->monitor($schedule->command('formy:email:reconcile-recovery')
            ->everyMinute()
            ->withoutOverlapping());

        // Also every minute, because the broadcast throttle is expressed per
        // minute — one tick is one minute's allowance, so a slower schedule
        // would quietly slow every campaign by the same factor.
        $this->monitor($schedule->command('formy:email:run-broadcasts')
            ->everyMinute()
            ->withoutOverlapping());

        // Every five minutes. This is the aggregate that gates bulk sending,
        // and the interval is the window of damage: at the default throttle a
        // bad campaign can put out a few hundred more emails before the
        // breaker catches it. Running it every minute would triple the load on
        // the largest table in the product to shave off seconds that a bounce
        // notification's own latency gives straight back.
        $this->monitor($schedule->command('formy:email:check-deliverability')
            ->everyFiveMinutes()
            ->withoutOverlapping());

        // Hourly, because the failure it looks for is a run that has stopped
        // moving — a condition that does not get worse quickly, but which
        // nothing else in the system will ever report on its own.
        $this->monitor($schedule->command('formy:email:check-automations')
            ->hourly()
            ->withoutOverlapping());

        // Hourly rather than daily: this is what closes an expired signing
        // link. A link that outlives its window is a forwarded email that can
        // still sign a contract, so the lag between "expired" and "actually
        // dead" should be an hour, not a day.
        $this->monitor($schedule->command('formy:process-signing-reminders')
            ->hourly()
            ->withoutOverlapping());

        $this->monitor($schedule->command('formy:maintain-signing-reminder-publications --limit=100')
            ->everyMinute()
            ->withoutOverlapping());

        // Every minute with a mutex: a batch scheduled for 09:00 that goes out
        // at 09:14 is not the feature that was sold. The mutex matters because
        // a large release legitimately overruns the tick, and two overlapping
        // runs would both claim the same due rows.
        // CashCow (קאש קאו): read recent orders of stores with an active
        // after-purchase rule. The API is the source of truth — AppMarket
        // events cannot say which store an order belongs to — and the nightly
        // two-week sweep catches orders marked paid long after checkout. Each
        // (order, rule) is sent at most once whichever path sees it first.
        $this->monitor($schedule->command('cashcow:poll-orders')
            ->everyFiveMinutes()
            ->withoutOverlapping());
        $this->monitor($schedule->command('cashcow:poll-orders --days=14')
            ->dailyAt('03:40')
            ->withoutOverlapping());
        $this->monitor($schedule->command('cashcow:prune')
            ->dailyAt('04:20')
            ->withoutOverlapping());

        // Formy for Fireberry: the trial's day-10, day-13 and ended recaps
        // (held to the lifecycle send window), and the nightly sweep that
        // purges personal fill-link values and spent sign-in material.
        $this->monitor($schedule->command('fireberry:trial-recaps')
            ->hourly()
            ->withoutOverlapping());
        $this->monitor($schedule->command('fireberry:prune')
            ->dailyAt('04:35')
            ->withoutOverlapping());

        $this->monitor($schedule->command('formy:release-scheduled-bulk-sends')
            ->everyMinute()
            ->withoutOverlapping());

        // Batch fill: hand a run whose worker stopped, or whose hourly pause
        // is over, to a fresh job; and drop row answers and runs past their
        // retention. See SweepBatchFillRuns and PruneBatchFillRuns.
        $this->monitor($schedule->command('formy:batch-fill-sweep')
            ->everyFiveMinutes()
            ->withoutOverlapping());
        $this->monitor($schedule->command('formy:batch-fill-prune')
            ->dailyAt('04:40')
            ->withoutOverlapping());

        // Every minute: the WhatsApp welcome is worth sending while the person
        // is still setting up. Rows are claimed with a conditional update, so
        // the mutex is a courtesy; with the welcome off it finds nothing due.
        $this->monitor($schedule->command('formy:whatsapp:send-welcomes')
            ->everyMinute()
            ->withoutOverlapping());

        // Daily: a balance warning is useful the morning it becomes true and
        // actively harmful if it arrives more often than that.
        $this->monitor($schedule->command('formy:notify-signature-quota')
            ->dailyAt('07:30')
            ->withoutOverlapping());

        // Daily, after it: the same warning for a workspace's file storage,
        // whatever filled it since the last response that was checked.
        $this->monitor($schedule->command('formy:notify-storage-quota')
            ->dailyAt('07:35')
            ->withoutOverlapping());

        // Hourly: an enterprise contract's 80%/100% alerts for AI requests,
        // SMS/WhatsApp messages and the hours bank, and its renewal
        // reminders. A charge that crosses a threshold queues them at once;
        // this is the backstop, and retries an alert whose email failed.
        $this->monitor($schedule->command('formy:enterprise-alerts')
            ->hourlyAt(20)
            ->withoutOverlapping());

        // Daily: public responses against each enterprise customer's monthly
        // coordination threshold. Staff only, and never a block.
        $this->monitor($schedule->command('formy:enterprise-responses')
            ->dailyAt('07:40')
            ->withoutOverlapping());

        // Daily: the quarterly usage report of each enterprise contract, once
        // a quarter of its contract year has closed, emailed to the customer.
        $this->monitor($schedule->command('formy:enterprise-quarterly-reports')
            ->dailyAt('07:45')
            ->withoutOverlapping());

        // Before the working day starts in Israel, so the founder can write to
        // yesterday's hottest accounts the same morning. Internal mail only.
        $this->monitor($schedule->command('formy:sales-digest')
            ->dailyAt('08:15')
            ->timezone(config('email.send_window.timezone', 'Asia/Jerusalem'))
            ->withoutOverlapping());

        // The same morning list's most urgent row, an hour after it happens: a
        // non-paying account that opened checkout or failed to pay and left.
        // Every five minutes, so the alert lands 60-65 minutes after their last
        // checkout activity. Internal mail only; the customer is never emailed.
        // Registered only when enabled, like the evidence jobs below.
        if (config('formy.sales.abandoned_checkout_alert.enabled')) {
            $this->monitor($schedule->command('formy:abandoned-checkout-alerts')
                ->everyFiveMinutes()
                ->withoutOverlapping());
        }

        // Every minute with a mutex: a run that overruns 60s legitimately skips
        // the next tick, so the margin has to absorb more than one interval.
        $this->monitor($schedule->command('formy:consume-ses-email-events')
            ->everyMinute()
            ->withoutOverlapping());

        $this->monitor($schedule->command('submissions:check-files')
            ->dailyAt('04:30')
            ->withoutOverlapping());

        // Off-peak on purpose: the audit table is append-only and every other
        // write in the app contends with it, so the one job that takes long
        // locks on it runs when nothing else is.
        $this->monitor($schedule->command('audit:prune')
            ->dailyAt('03:15')
            ->withoutOverlapping());

        // Ongoing monitoring of hosted forms, required by clause 1.9.א of the
        // Isracard hosting declaration — the `/report-abuse` route only ever
        // sees what a visitor chose to report. Weekly and off-peak: it reads
        // every public form definition plus a week of submissions, and none of
        // what it looks for changes by the hour. `maxRuntime` is generous
        // because the sweep grows with the form count.
        $this->monitor($schedule->command('formy:scan-hosted-content')
            ->weeklyOn(0, '05:00')
            ->withoutOverlapping(), checkInMargin: 120, maxRuntime: 30);

        // The queue's equivalent of the watchdog below, and the one check that
        // does not measure the scheduler. A dead *worker* raises nothing on its
        // own — no target group to 503, no failed_jobs row, no Sentry
        // transaction — so it is detected here, from the tier that is still
        // running. Every five minutes because the thing it gates is account
        // verification: an hour of undelivered sign-up mail is a lost day of
        // conversions, not a delayed cleanup job.
        $this->monitor($schedule->command('queue:watchdog')
            ->everyFiveMinutes()
            ->withoutOverlapping(), checkInMargin: 15, maxRuntime: 5);

        // The AI provider, checked before an author has to find out. On
        // 2026-09-30 the OpenAI credit ran out and every AI feature failed for
        // about a day, found only when authors' generations did. Every five
        // minutes, inside the ten for which an outage keeps new requests
        // answered at once, so the probe holds that answer for as long as the
        // outage lasts and lifts it within five minutes of the account working
        // again. A no-op without an OpenAI key.
        $this->monitor($schedule->command('ai:probe-provider')
            ->everyFiveMinutes()
            ->withoutOverlapping());

        // /admin/costs: every vendor's balance, quota and spend, and an admin
        // alert when one needs a top-up. Hourly; Cost Explorer ($0.01 a
        // request) holds itself to every six hours. docs/admin-costs-runbook.md.
        $this->monitor($schedule->command('formy:api-costs-check')
            ->hourlyAt(17)
            ->withoutOverlapping(10), maxRuntime: 5);

        // Catches drift between the plans we advertise and the Paddle prices we
        // can actually charge, before a customer discovers it at checkout.
        $this->monitor($schedule->command('plans:verify-purchasable')
            ->hourly()
            ->withoutOverlapping());

        // The companion check: the price ids above exist, but only this one
        // reads what Paddle will actually charge for them. Daily rather than
        // hourly because it costs one Paddle API call per configured price and
        // a catalogue edit is a rare, deliberate act.
        $this->monitor($schedule->command('plans:verify-paddle-prices')
            ->dailyAt('06:00')
            ->withoutOverlapping());

        // A deploy that changes the plans, prices or feature-flag catalog
        // leaves the native entitlement state stale, and every paid upgrade's
        // branding sync fails until an operator re-seals it. On 2026-09-24 a
        // new catalog flag did that and nothing showed for ten days. The
        // scheduler's entrypoint runs the same check once per deploy, where
        // CloudWatch sees it; this keeps reporting through the watchdog for
        // as long as the state stays stale.
        $this->monitor($schedule->command('native-entitlements:check')
            ->everyFifteenMinutes()
            ->withoutOverlapping());

        // The safety net under the one integration that writes something a
        // customer cannot undo. A worker killed between claiming an issuance
        // and recording its outcome leaves a row that nothing will ever touch
        // again — no retry, no reconcile action, no alert — while a real tax
        // document may already exist in the customer's books. Every fifteen
        // minutes because the resolution it applies is what sends the email
        // that tells a human to go and look.
        $this->monitor($schedule->command('morning:recover-stranded')
            ->everyFifteenMinutes()
            ->withoutOverlapping());

        // Removing Formy inside Morning revokes the key Formy holds without
        // telling Formy. Daily, so an owner hears "reconnect" from us rather
        // than from a submission that silently failed to issue.
        $this->monitor($schedule->command('morning:partner-reconcile')
            ->dailyAt('06:30')
            ->timezone('Asia/Jerusalem')
            ->withoutOverlapping());

        // A business can delete or regenerate its Cardcom API name without
        // telling Formy. Daily, so the owner hears "update the details" from
        // us before a client fails to pay; it also forgets the credentials of
        // disconnected terminals once their grace period ends. Scheduled
        // unconditionally (the watchdog ignores filters): with payments
        // switched off it only purges.
        $this->monitor($schedule->command('payments:check-connections')
            ->dailyAt('06:45')
            ->timezone('Asia/Jerusalem')
            ->withoutOverlapping());

        // The safety net under payments in forms: webhooks get lost and payers
        // close the tab, so every payment page Formy opened is checked with
        // the provider on a backoff until it is paid or expires. It also gives
        // unpaid places back, resends paid responses whose notifications never
        // went out, and purges disconnected credentials after their 48 hours.
        // Unconditional like the daily check: with the kill switch off, money
        // already in flight is still verified (PaymentReconciler).
        $this->monitor($schedule->command('payments:reconcile')
            ->everyFiveMinutes()
            ->withoutOverlapping(10));

        // Detection only: an approval request waiting 40+ minutes for an
        // address Morning lists as connected, with no live Formy connection —
        // a callback that has not landed, or a stale listing at Morning.
        // Nothing is removed automatically.
        $this->monitor($schedule->command('morning:partner-overdue')
            ->everyTenMinutes()
            ->withoutOverlapping());

        // The same safety net under the other integration that writes
        // something a customer cannot undo. A spreadsheet append has no
        // idempotency key, so a delivery whose worker died mid-append cannot
        // simply be retried — and a delivery whose job never reached the queue
        // would otherwise leave an owner staring at a spreadsheet that is
        // silently missing a response. Every five minutes because one of the
        // two things this does is send work that was only ever delayed.
        $this->monitor($schedule->command('sheets:recover-deliveries')
            ->everyFiveMinutes()
            ->withoutOverlapping());

        $this->monitor($schedule->command('drive:recover-deliveries')
            ->everyFiveMinutes()
            ->withoutOverlapping());

        // Registered only when enabled, not scheduled behind `->when()`: the
        // watchdog sweeps every scheduled event without evaluating filters, so
        // a dormant command that is scheduled but skipped would be reported as
        // a missed run on every sweep.
        if (config('evidence.enabled')) {
            $this->monitor($schedule->command('evidence:dispatch-outbox')
                ->everyMinute()
                ->withoutOverlapping());

            $this->monitor($schedule->command('evidence:reconcile')
                ->everyFiveMinutes()
                ->withoutOverlapping());

            $this->monitor($schedule->command('evidence:mirror-roots')
                ->hourlyAt(20)
                ->withoutOverlapping());

            $this->monitor($schedule->command('evidence:sync-holds')
                ->hourlyAt(35)
                ->withoutOverlapping());

            $this->monitor($schedule->command('evidence:sweep-scratch')
                ->dailyAt('02:40')
                ->withoutOverlapping());

            if (filled(config('evidence.legacy_blinding_secret'))) {
                $this->monitor($schedule->command('evidence:legacy-freeze')
                    ->dailyAt('03:30')
                    ->withoutOverlapping());
            }
        }

        if (config('app.self_hosted')) {
            $this->monitor($schedule->command('app:scheduler-status --mode=record')
                ->everyMinute());
        }

        // Registered last, and it must stay last: `schedule:run` runs a
        // minute's due commands in the order they were registered, so every
        // command due in the sweep's own minute has run by the time the sweep
        // asks about it. Registered earlier, a command due that same minute
        // was still waiting its turn, its deadline fell back a whole cycle, and
        // one run skipped by a deploy or a Spot reclaim read as missed (R23e).
        //
        // The watchdog that reports the rest, and the holder of the
        // organisation's single native monitor seat.
        //
        // Hourly rather than every minute: its own deadlines grant a full cycle
        // of grace, so a finer sweep would find nothing new while multiplying
        // process spawns.
        //
        // The seat sits here rather than on the every-minute SES command because
        // an every-minute check-in costs ~29,600 a week and the organisation's
        // cron quota — shared with six sibling projects — tops out well below
        // that: 26% were being rejected `over_quota`, which is exactly the
        // silent-failure mode this whole file exists to avoid, and it starved
        // the siblings too. Hourly costs ~336 a week and always lands.
        //
        // Coverage is strictly better despite the lower cadence. This command is
        // what reports every other command, so monitoring it closes the one hole
        // the old arrangement left open: a watchdog that silently stopped being
        // scheduled while SES kept ticking would have gone unnoticed. A dead
        // scheduler still stops these check-ins, so it is still detected — the
        // cost is detection latency, up to ~75 minutes instead of ~10.
        $this->monitor($schedule->command('scheduler:watchdog')
            ->hourly()
            ->createMutexNameUsing('scheduler-watchdog')
            ->withoutOverlapping(), checkInMargin: self::WATCHDOG_CHECK_IN_MARGIN, maxRuntime: 10, monitorSlug: self::WATCHDOG_MONITOR);

        // The same run, caught up after a restart. The scheduler is a singleton
        // that a deploy stops before it starts the next, so a deploy landing on
        // the hour's turn skipped the run that holds the seat: of the ten missed
        // check-ins Sentry opened in twelve days (FORMY-PHP-26), eight were a
        // deploy replacing the scheduler at :58 or :59 and one a re-seal that
        // stopped it for five minutes across the hour. From the hour's tenth
        // minute to the end of the margin, an hour whose run has not happened
        // gets it once, under the same monitor and without rewriting its hourly
        // schedule; earlier, the hourly run may only be waiting for the rest of
        // the :00 batch. A scheduler still gone when the margin ends sends
        // nothing, and is reported as before.
        $watchdog = app(\App\Service\Observability\SchedulerWatchdog::class);
        if (in_array('scheduler:watchdog', $watchdog->nativelyMonitored(), true)) {
            $this->monitor($schedule->command('scheduler:watchdog')
                ->everyMinute()
                ->name(self::WATCHDOG_CATCH_UP)
                ->when(fn () => $watchdog->claimMissedHourlyRun('scheduler:watchdog', self::WATCHDOG_CHECK_IN_MARGIN))
                ->createMutexNameUsing('scheduler-watchdog')
                ->withoutOverlapping(), checkInMargin: self::WATCHDOG_CHECK_IN_MARGIN, maxRuntime: 10, updatesMonitor: false, monitorSlug: self::WATCHDOG_MONITOR);
        }
    }

    /**
     * Attach monitoring to a scheduled command.
     *
     * Commands in `formy.scheduler.native_monitors` get a real Sentry Cron
     * Monitor; the rest are covered by the watchdog. Every command gets the
     * watchdog's success/failure hooks either way — recording a success is what
     * makes a *later* missed run detectable, and it costs a single cache write.
     *
     * @param  \Illuminate\Console\Scheduling\Event  $event
     * @param  bool  $updatesMonitor  false for a run that checks in to a monitor
     *                                another event's schedule defines; only
     *                                honoured with a `$monitorSlug`
     * @param  string|null  $monitorSlug  the monitor to check in to; by default
     *                                    the one Sentry names after the command
     */
    private function monitor($event, int $checkInMargin = 15, int $maxRuntime = 60, bool $updatesMonitor = true, ?string $monitorSlug = null)
    {
        $watchdog = app(\App\Service\Observability\SchedulerWatchdog::class);
        $command = $watchdog->commandName($event);

        if ($command !== null) {
            $event->onSuccess(fn () => $watchdog->recordSuccess($command))
                ->onFailure(fn () => $watchdog->reportFailure($command));
        }

        if ($command !== null && in_array($command, $watchdog->nativelyMonitored(), true)) {
            $event->sentryMonitor(monitorSlug: $monitorSlug, checkInMargin: $checkInMargin, maxRuntime: $maxRuntime, updateMonitorConfig: $updatesMonitor);
        }

        return $event;
    }

    /**
     * Register the commands for the application.
     *
     * @return void
     */
    protected function commands()
    {
        $this->load(__DIR__ . '/Commands');

        require base_path('routes/console.php');
    }
}
