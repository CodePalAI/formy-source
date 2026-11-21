<?php

namespace Tests\Postgres;

use App\Service\Plans\EntitlementProfile;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Tests\Helpers\NativeEntitlementInstallation;

final class NativeEntitlementBootTest extends TestCase
{
    protected function setUp(): void
    {
        if (! getenv('MCP_TEST_PG_DATABASE')) {
            $this->markTestSkipped('Run NativeEntitlementBootTest in the owned PostgreSQL launcher.');
        }
        parent::setUp();
    }

    public function test_ordinary_fresh_provider_boot_qualifies_exactly_three_profiles_without_enabling_exposure(): void
    {
        $result = NativeEntitlementInstallation::run('scenario');
        $this->assertSame([
            EntitlementProfile::FormDefinition->value => true,
            EntitlementProfile::WorkspaceRead->value => true,
            EntitlementProfile::AccountWorkspaces->value => true,
            EntitlementProfile::SubmissionQuota->value => false,
        ], $result['profiles']);
        $this->assertSame([], $result['support_queries']);
        $this->assertFalse($result['resource']);
        $this->assertFalse($result['admission']);
        $this->assertFalse($result['artifacts']);
        $this->assertSame([], $result['modules']);
    }

    #[DataProvider('unqualifiedInstallations')]
    public function test_actual_first_provider_boot_fails_closed_for_unqualified_installations(string $case): void
    {
        $result = NativeEntitlementInstallation::run('scenario', $case);
        foreach (EntitlementProfile::cases() as $profile) {
            $this->assertFalse($result['profiles'][$profile->value], $case.': '.$profile->value);
        }
        $this->assertSame([], $result['support_queries']);
        $this->assertFalse($result['resource']);
        $this->assertFalse($result['admission']);
        $this->assertFalse($result['artifacts']);
        $this->assertSame([], $result['modules']);
    }

    public static function unqualifiedInstallations(): array
    {
        return array_combine($cases = [
            'default-off', 'unsupported-generation', 'string-generation', 'wrong-driver',
            'missing-table', 'missing-user-history', 'missing-workspace-history', 'missing-state',
            'state-generation', 'invalid-operator-revision', 'invalid-global-revision', 'fingerprint',
        ], array_map(static fn (string $case): array => [$case], $cases));
    }
}
