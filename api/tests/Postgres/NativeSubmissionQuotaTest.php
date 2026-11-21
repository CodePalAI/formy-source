<?php

namespace Tests\Postgres;

use App\Exceptions\PlanLimitException;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\PlanPolicy;
use Carbon\CarbonImmutable;
use Illuminate\Support\Carbon;
use Tests\Helpers\NativeEntitlementPostgresTestCase;

final class NativeSubmissionQuotaTest extends NativeEntitlementPostgresTestCase
{
    public function test_quota_profile_derives_candidate_owner_admin_closure_without_changing_native_meter_selection(): void
    {
        [$actor, $owner, $workspace, $form] = $this->nativeFixture();
        $this->subscription($owner, 'manual_lite');
        $winner = User::factory()->create();
        $this->subscription($winner, 'manual_pro');
        $workspace->users()->attach($winner, ['role' => 'admin']);
        $loserPool = Workspace::create(['name' => 'Candidate dependency only']);
        $loserPool->users()->attach($owner, ['role' => 'admin']);
        $winnerPool = Workspace::create(['name' => 'Actual native pooled workspace']);
        $winnerPool->users()->attach($winner, ['role' => 'admin']);
        $guestPool = Workspace::create(['name' => 'Not an admin dependency']);
        $guestPool->users()->attach($winner, ['role' => 'user']);
        $readSet = new EntitlementReadSet(EntitlementProfile::SubmissionQuota, [$workspace->id], [$form->id => $workspace->id]);
        $workspace->load('users.subscriptions.items');
        app(NativeEntitlementRoots::class)->run($readSet, [$actor->id], function ($scope) use ($workspace, $loserPool, $winnerPool, $winner): void {
            $this->assertSame($winner->id, PlanPolicy::quotaOwner($workspace)->id);
            $this->assertEqualsCanonicalizing([$workspace->id, $winnerPool->id], PlanPolicy::quotaWorkspaceIds($workspace));
            $this->assertSame(
                [$workspace->id, $loserPool->id, $winnerPool->id],
                array_column($scope->witness()->value()->workspaces, 'id'),
            );
            try {
                PlanPolicy::quotaWorkspaceIds($loserPool);
                $this->fail('A dependency workspace was silently promoted to a primary target.');
            } catch (EntitlementException $exception) {
                $this->assertSame(EntitlementFailure::UndeclaredRead, $exception->failure);
            }
        });
    }

    public function test_workspace_read_cannot_silently_acquire_account_pooled_quota_authority(): void
    {
        [$actor, , $workspace, $form] = $this->nativeFixture();
        $this->expectException(EntitlementException::class);
        app(NativeEntitlementRoots::class)->run(
            new EntitlementReadSet(EntitlementProfile::WorkspaceRead, [$workspace->id], [$form->id => $workspace->id]),
            [$actor->id],
            fn () => PlanPolicy::signedSubmissionsUsed($workspace),
        );
    }

    public function test_quota_closure_overflow_is_rejected_before_the_domain_callback(): void
    {
        [$actor, $owner, $workspace, $form] = $this->nativeFixture();
        $extra = Workspace::create(['name' => 'Overflow quota dependency']);
        $extra->users()->attach($owner, ['role' => 'admin']);
        config(['native-entitlements.max_workspace_roots' => 1]);
        try {
            app(NativeEntitlementRoots::class)->run(
                new EntitlementReadSet(EntitlementProfile::SubmissionQuota, [$workspace->id], [$form->id => $workspace->id]),
                [$actor->id],
                fn () => $this->fail('Quota dependencies were truncated.'),
            );
        } catch (EntitlementException $exception) {
            $this->assertSame(EntitlementFailure::LimitExceeded, $exception->failure);
        }
    }

    public function test_after_write_quota_counts_real_net_increase_and_rolls_back_only_new_over_limit_consumption(): void
    {
        [$actor, , $workspace, $form] = $this->nativeFixture();
        config(['plans.tiers.free.limits.signed_submissions_limit' => 1]);
        $this->adoptFixtureConfiguration();
        $set = new EntitlementReadSet(EntitlementProfile::SubmissionQuota, [$workspace->id], [$form->id => $workspace->id]);
        $create = static fn () => FormSubmission::forceCreate([
            'form_id' => $form->id, 'data' => [], 'status' => FormSubmission::STATUS_COMPLETED, 'is_signed' => true,
        ]);
        app(NativeEntitlementRoots::class)->run($set, [$actor->id], function () use ($workspace, $create): void {
            $previous = PlanPolicy::signedSubmissionsUsed($workspace);
            $create();
            PlanPolicy::assertSignedUsageAfterWrite($workspace, $previous);
        });
        $this->assertSame(1, PlanPolicy::signedSubmissionsUsed($workspace->fresh()));
        app(NativeEntitlementRoots::class)->run($set, [$actor->id], function () use ($workspace): void {
            $previous = PlanPolicy::signedSubmissionsUsed($workspace);
            PlanPolicy::assertSignedUsageAfterWrite($workspace, $previous);
        });
        try {
            app(NativeEntitlementRoots::class)->run($set, [$actor->id], function () use ($workspace, $create): void {
                $previous = PlanPolicy::signedSubmissionsUsed($workspace);
                $create();
                PlanPolicy::assertSignedUsageAfterWrite($workspace, $previous);
            });
            $this->fail('New signed consumption exceeded the actual native allowance.');
        } catch (PlanLimitException) {
            $this->addToAssertionCount(1);
        }
        $this->assertSame(1, $form->submissions()->count());
    }

    public function test_scope_expires_at_native_calendar_rollover_without_extending_or_carrying_an_allowance(): void
    {
        [$actor, , $workspace, $form] = $this->nativeFixture();
        $set = new EntitlementReadSet(EntitlementProfile::SubmissionQuota, [$workspace->id], [$form->id => $workspace->id]);
        Carbon::setTestNow('2026-05-31T23:59:59.999999Z');
        CarbonImmutable::setTestNow('2026-05-31T23:59:59.999999Z');
        try {
            app(NativeEntitlementRoots::class)->run($set, [$actor->id], function ($scope): void {
                $this->assertSame('2026-06-01T00:00:00.000000Z', $scope->witness()->validUntil);
                Carbon::setTestNow('2026-06-01T00:00:00.000000Z');
                CarbonImmutable::setTestNow('2026-06-01T00:00:00.000000Z');
            });
            $this->fail('A native scope crossed its real clock boundary.');
        } catch (EntitlementException $exception) {
            $this->assertSame(EntitlementFailure::Expired, $exception->failure);
        } finally {
            Carbon::setTestNow();
            CarbonImmutable::setTestNow();
        }
    }

    public function test_native_anniversary_deadline_preserves_monthly_yearly_and_overflow_arithmetic(): void
    {
        [, $owner, $workspace] = $this->nativeFixture();
        config([
            'pricing.test.basic.product_id' => 'native-basic',
            'pricing.test.basic.pricing.yearly' => 'native-yearly',
            'pricing.test.basic.pricing.monthly' => 'native-monthly',
        ]);
        $subscription = $this->subscription($owner, 'native-basic');
        $item = $subscription->items()->firstOrFail();
        try {
            foreach ([
                ['2026-01-20 13:14:15', '2026-02-21 05:00:00', false, '2026-03-20 13:14:15'],
                ['2026-01-31 00:00:00', '2026-02-15 00:00:00', false, '2026-03-01 00:00:00'],
                ['2026-01-31 00:00:00', '2026-03-02 00:00:00', false, '2026-03-03 00:00:00'],
                ['2024-02-29 00:00:00', '2025-02-15 00:00:00', true, '2025-03-01 00:00:00'],
                ['2026-09-20 00:00:00', '2026-02-15 00:00:00', false, '2026-10-20 00:00:00'],
            ] as [$anchor, $at, $yearly, $expectedEnd]) {
                $item->update(['price_id' => $yearly ? 'native-yearly' : 'native-monthly']);
                $subscription->update(['created_at' => $anchor]);
                Carbon::setTestNow($at);
                $current = $workspace->fresh();
                $start = PlanPolicy::billingPeriodStart($current)->toDateTimeString();
                $end = PlanPolicy::signedSubmissionsWindowEnd($current);
                $this->assertSame($expectedEnd, $end->toDateTimeString());
                Carbon::setTestNow($end->copy()->subMicrosecond());
                $this->assertSame($start, PlanPolicy::billingPeriodStart($workspace->fresh())->toDateTimeString());
                Carbon::setTestNow($end);
                $this->assertNotSame($start, PlanPolicy::billingPeriodStart($workspace->fresh())->toDateTimeString());
            }
        } finally {
            Carbon::setTestNow();
        }
    }
}
