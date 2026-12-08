<?php

namespace Tests\Postgres;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Mcp\Projections\FieldDefinition;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Runtime\McpRuntimeLimits;
use App\Service\Mcp\Runtime\McpReadSnapshots;
use App\Service\Mcp\Runtime\McpStoredReadSource;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use Closure;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Tests\Helpers\McpPostgresHarness;
use Tests\Helpers\McpAccountReadFixtures;

final class McpStoredReadSourceTest extends TestCase
{
    public function createApplication(): Application
    {
        return McpPostgresHarness::boot();
    }

    protected function setUp(): void
    {
        if (!getenv('MCP_TEST_PG_DATABASE')) {
            $this->markTestSkipped('Run scripts/test-mcp-oauth-postgres.php --suite=runtime-source.');
        }
        parent::setUp();
        $this->assertSame('pgsql', DB::connection()->getDriverName());
    }

    protected function tearDown(): void
    {
        if (isset($this->app)) {
            Mail::assertNothingOutgoing();
            DB::disconnect();
        }
        parent::tearDown();
    }

    public function test_legacy_oversized_unselected_json_never_enters_the_php_projection(): void
    {
        $properties = [['id' => 'allowed', 'type' => 'text', 'name' => 'Allowed', 'required' => true, 'prefill' => str_repeat('PRIVATE', 100000)]];
        foreach (range(1, 300) as $id) {
            $properties[] = ['id' => 'denied_'.$id, 'type' => 'text', 'name' => str_repeat('DENIED', 500)];
        }
        $properties[] = ['id' => 'secret', 'type' => 'unsupported', 'secret_input' => true, 'name' => str_repeat('SECRET', 100000)];
        $form = $this->form($properties);
        DB::enableQueryLog();
        $result = $this->source(1024)->properties($form, ['allowed', 'secret']);
        $queries = DB::getQueryLog();
        DB::disableQueryLog();
        $this->assertCount(3, $queries);
        $this->assertCount(1, $result);
        $this->assertTrue($result[0]['required']);
        $this->assertArrayNotHasKey('file_upload', $result[0]);
        $this->assertArrayNotHasKey('secret_input', $result[0]);
        $this->assertSame(['id', 'workspace_id'], array_keys($form->getAttributes()));
        $encoded = json_encode($result, JSON_THROW_ON_ERROR);
        foreach (['PRIVATE', 'DENIED', 'SECRET', 'prefill'] as $excluded) {
            $this->assertStringNotContainsString($excluded, $encoded);
        }
        $this->assertLessThan(1024, strlen($encoded));
    }

    public function test_native_source_byte_and_count_limits_reject_before_fetching_metadata(): void
    {
        foreach (['bytes' => 10, 'count' => 201] as $budget => $count) {
            $form = $this->form(array_map(static fn (int $id): array => [
                'id' => 'field_'.$id, 'type' => 'text', 'name' => str_repeat('n', 80),
            ], range(1, $count)));
            DB::flushQueryLog();
            DB::enableQueryLog();
            $this->limit(fn () => $this->source($budget === 'bytes' ? 1024 : 262144)->properties($form, null));
            $queries = DB::getQueryLog();
            DB::disableQueryLog();
            $this->assertCount(2, $queries);
            $this->assertStringContainsString('octet_length', $queries[1]['query']);
            $this->assertStringContainsString('COUNT(*) AS source_count', $queries[1]['query']);
            $this->assertArrayNotHasKey('properties', $form->getAttributes());
        }
    }

    public function test_optional_flags_preserve_omission_and_reject_explicit_null(): void
    {
        $form = $this->form([
            ['id' => 'omitted', 'type' => 'text', 'name' => 'Optional flags'],
            ['id' => 'null_upload', 'type' => 'text', 'name' => 'Invalid upload flag', 'file_upload' => null],
            ['id' => 'null_secret', 'type' => 'text', 'name' => 'Invalid secret flag', 'secret_input' => null],
        ]);
        $fields = $this->source()->properties($form, null);
        $this->assertCount(3, $fields);
        $this->assertFalse(FieldDefinition::fromStored($fields[0])->secret);
        $this->assertArrayNotHasKey('secret_input', $fields[0]);
        $this->assertArrayNotHasKey('file_upload', $fields[0]);
        foreach ([1 => 'file_upload', 2 => 'secret_input'] as $index => $flag) {
            $this->assertArrayHasKey($flag, $fields[$index]);
            $this->assertNull($fields[$index][$flag]);
            try {
                FieldDefinition::fromStored($fields[$index]);
                $this->fail('Explicit null flags must not become permissive defaults.');
            } catch (ContractViolation $exception) {
                $this->assertSame(ErrorCode::InvalidOutput, $exception->errorCode);
            }
        }
    }

    public function test_selected_repeater_children_use_constant_queries_and_keep_archive_precedence(): void
    {
        $properties = [];
        $allowed = [];
        foreach (range(1, 10) as $id) {
            $group = 'group_'.$id;
            $allowed = [...$allowed, $group, $group.'::item', $group.'::old', $group.'::archived'];
            $properties[] = ['id' => $group, 'type' => 'repeater', 'name' => 'Group', 'repeater' => [
                'fields' => [
                    ['id' => 'item', 'type' => 'text', 'name' => 'Allowed', 'hidden' => false],
                    ['id' => 'old', 'type' => 'password', 'name' => 'SECRET'],
                    ['id' => 'denied', 'type' => 'text', 'name' => str_repeat('DENIED', 10000)],
                ],
                'removed_fields' => [
                    ['id' => 'old', 'type' => 'text', 'name' => 'SECRET-ARCHIVE'],
                    ['id' => 'archived', 'type' => 'text', 'name' => 'Archived'],
                ],
            ]];
        }
        $form = $this->form($properties);
        DB::enableQueryLog();
        $result = $this->source()->properties($form, $allowed);
        $queries = DB::getQueryLog();
        DB::disableQueryLog();
        $this->assertLessThanOrEqual(8, count($queries));
        $this->assertCount(10, $result);
        foreach ($result as $group) {
            $this->assertSame('item', $group['repeater']['fields'][0]['id']);
            $this->assertFalse($group['repeater']['fields'][0]['hidden']);
            $this->assertSame('archived', $group['repeater']['removed_fields'][0]['id']);
        }
        $encoded = json_encode($result, JSON_THROW_ON_ERROR);
        $this->assertStringNotContainsString('SECRET', $encoded);
        $this->assertStringNotContainsString('DENIED', $encoded);
    }

    public function test_large_legacy_settings_are_projected_before_their_eloquent_cast(): void
    {
        $form = $this->form([]);
        DB::table('forms')->where('id', $form->id)->update([
            'seo_meta' => json_encode(['page_title' => 'Reviewed', 'private' => str_repeat('PRIVATE', 100000)], JSON_THROW_ON_ERROR),
            'custom_code' => str_repeat('UNSELECTED', 100000),
        ]);
        $this->source(1024)->hydrateForm($form, true);
        $this->assertSame('Reviewed', $form->seo_meta->page_title);
        $this->assertObjectNotHasProperty('private', $form->seo_meta);
        foreach (['properties', 'custom_code', 'password', 'redirect_url'] as $column) {
            $this->assertArrayNotHasKey($column, $form->getAttributes());
        }
        $this->assertStringNotContainsString('PRIVATE', json_encode($form->getAttributes(), JSON_THROW_ON_ERROR));
    }

    public function test_empty_legacy_settings_lists_are_maps_but_nonempty_lists_remain_invalid(): void
    {
        $form = $this->form([]);
        DB::table('forms')->where('id', $form->id)->update(['seo_meta' => '[]']);
        $this->source()->hydrateForm($form, true);
        $this->assertInstanceOf(\stdClass::class, $form->seo_meta);
        $this->assertSame([], get_object_vars($form->seo_meta));

        $invalid = $this->form([]);
        DB::table('forms')->where('id', $invalid->id)->update(['seo_meta' => '["PRIVATE"]']);
        try {
            $this->source()->hydrateForm($invalid, true);
            $this->fail('A nonempty list is not a settings map.');
        } catch (ContractViolation $exception) {
            $this->assertSame(ErrorCode::InvalidOutput, $exception->errorCode);
        }
        $this->assertSame(['id', 'workspace_id'], array_keys($invalid->getAttributes()));
    }

    public function test_over_budget_selected_settings_do_not_populate_the_model(): void
    {
        $form = $this->form([]);
        DB::table('forms')->where('id', $form->id)->update([
            'seo_meta' => json_encode(['page_title' => str_repeat('selected', 100000)], JSON_THROW_ON_ERROR),
        ]);
        $this->limit(fn () => $this->source()->hydrateForm($form, true));
        $this->assertSame(['id', 'workspace_id'], array_keys($form->getAttributes()));
    }

    public function test_account_predicates_match_native_postgres_values_without_secret_projection(): void
    {
        $projector = new MetadataProjector(OperationSchemaRegistry::application());
        $snapshots = new McpReadSnapshots($projector);
        $cases = array_map(static fn (array $case): array => [$case[0], true, 'absent'], McpAccountReadFixtures::passwords());
        foreach ([true, false] as $verified) {
            foreach (['absent', 'pending', 'confirmed'] as $mfa) {
                $cases[] = ['native_hash', $verified, $mfa];
            }
        }
        foreach ($cases as [$password, $verified, $mfa]) {
            $user = McpAccountReadFixtures::user($password, $verified, $mfa);
            $expected = McpAccountReadFixtures::native($user);
            DB::flushQueryLog();
            DB::enableQueryLog();
            $data = $projector->account($snapshots->account($this->source()->account($user->id)), $user->id);
            $queries = DB::getQueryLog();
            DB::disableQueryLog();
            $this->assertSame($expected, get_object_vars($data));
            $this->assertCount(2, $queries);
            foreach ($queries as $query) {
                foreach (['shared_secret', 'recovery_codes', 'remember_token', 'oauth_providers', 'workspaces', 'subscriptions', 'licenses', 'select *'] as $excluded) {
                    $this->assertStringNotContainsString($excluded, $query['query']);
                }
                $this->assertNotContains($user->password, $query['bindings']);
            }
        }
        $this->assertSame(0, DB::transactionLevel());
    }

    public function test_account_postgres_morph_ownership_and_metadata_source_budget_fail_closed(): void
    {
        $other = McpAccountReadFixtures::user(mfa: 'confirmed');
        McpAccountReadFixtures::duplicateMfa($other, false);
        $attributes = $other->twoFactorAuth->getRawOriginal();
        unset($attributes['id']);
        $projector = new MetadataProjector(OperationSchemaRegistry::application());
        $snapshots = new McpReadSnapshots($projector);
        foreach (['absent', 'pending', 'confirmed'] as $mfa) {
            $user = McpAccountReadFixtures::user(mfa: $mfa);
            DB::table($other->twoFactorAuth->getTable())->insert([
                [...$attributes, 'authenticatable_id' => $user->id, 'authenticatable_type' => 'foreign-model'],
                [...$attributes, 'authenticatable_id' => $user->id, 'authenticatable_type' => 'foreign-model', 'enabled_at' => null],
            ]);
            $this->assertSame($mfa === 'confirmed', $projector->account($snapshots->account($this->source()->account($user->id)), $user->id)->two_factor_enabled);
        }
        DB::table('users')->where('id', $user->id)->update(['name' => str_repeat("\u{1F680}", 255)]);
        DB::flushQueryLog();
        DB::enableQueryLog();
        $this->limit(fn () => $this->source(1024)->account($user->id));
        $queries = DB::getQueryLog();
        DB::disableQueryLog();
        $this->assertCount(1, $queries);
        $this->assertStringContainsString('octet_length', $queries[0]['query']);
    }

    public function test_account_ambiguous_native_mfa_rows_are_not_a_security_status(): void
    {
        $projector = new MetadataProjector(OperationSchemaRegistry::application());
        foreach (McpAccountReadFixtures::ambiguousMfaStates() as [$first, $second]) {
            $user = McpAccountReadFixtures::user(mfa: $first);
            McpAccountReadFixtures::duplicateMfa($user, $second);
            $this->assertSame(2, $user->twoFactorAuth()->count());
            DB::flushQueryLog();
            DB::enableQueryLog();
            try {
                $snapshot = (new McpReadSnapshots($projector))->account($this->source()->account($user->id));
                $projector->account($snapshot, $user->id);
                $this->fail('An ambiguous native MFA relation must not produce account metadata.');
            } catch (ContractViolation $exception) {
                $this->assertSame(ErrorCode::InvalidOutput, $exception->errorCode);
            } finally {
                $queries = DB::getQueryLog();
                DB::disableQueryLog();
            }
            $this->assertCount(2, $queries);
            foreach ($queries as $query) {
                $this->assertStringContainsString('limit 2', $query['query']);
                $this->assertStringContainsString('CASE WHEN COUNT(*) > 1', $query['query']);
                $this->assertStringNotContainsString('shared_secret', $query['query']);
                $this->assertStringNotContainsString('recovery_codes', $query['query']);
            }
            $this->assertSame(2, $user->twoFactorAuth()->count());
        }
        $this->assertSame(0, DB::transactionLevel());
    }

    public function test_account_mfa_statement_bounds_more_than_two_matching_rows(): void
    {
        $user = McpAccountReadFixtures::user(mfa: 'pending');
        McpAccountReadFixtures::duplicateMfa($user, false);
        McpAccountReadFixtures::duplicateMfa($user);
        $projector = new MetadataProjector(OperationSchemaRegistry::application());
        DB::flushQueryLog();
        DB::enableQueryLog();
        try {
            $snapshot = (new McpReadSnapshots($projector))->account($this->source()->account($user->id));
            $projector->account($snapshot, $user->id);
            $this->fail('More than two matching MFA rows must still fail without returning a status.');
        } catch (ContractViolation $exception) {
            $this->assertSame(ErrorCode::InvalidOutput, $exception->errorCode);
        } finally {
            $queries = DB::getQueryLog();
            DB::disableQueryLog();
        }
        $this->assertSame(3, $user->twoFactorAuth()->count());
        $this->assertCount(2, $queries);
        foreach ($queries as $query) {
            $this->assertStringContainsString('limit 2) as "mcp_mfa"', $query['query']);
            $this->assertStringContainsString('MAX(mcp_enabled)', $query['query']);
        }
    }

    private function source(int $bytes = 262144): McpStoredReadSource
    {
        $schemas = OperationSchemaRegistry::application();

        return new McpStoredReadSource(new McpRuntimeLimits(maxSourceBytes: $bytes), $schemas, new MetadataProjector($schemas));
    }

    private function form(array $properties): Form
    {
        $user = User::factory()->create();
        $workspace = Workspace::create(['name' => 'Stored source qualification']);
        $workspace->users()->attach($user->id, ['role' => 'admin']);
        $form = Form::factory()->create([
            'workspace_id' => $workspace->id, 'creator_id' => $user->id,
            'title' => 'Stored source qualification', 'slug' => (string) Str::uuid(), 'visibility' => 'draft', 'properties' => [],
        ]);
        DB::table('forms')->where('id', $form->id)->update(['properties' => json_encode($properties, JSON_THROW_ON_ERROR)]);

        return Form::query()->select(['id', 'workspace_id'])->findOrFail($form->id);
    }

    private function limit(Closure $read): void
    {
        try {
            $read();
            $this->fail('The stored source must be rejected before hydration.');
        } catch (ContractViolation $exception) {
            $this->assertSame(ErrorCode::Limit, $exception->errorCode);
        }
    }
}
