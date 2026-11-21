<?php

use App\Models\User;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Runtime\McpReadSnapshots;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use Illuminate\Support\Facades\DB;
use Tests\Helpers\McpAccountReadFixtures as Account;

function accountSourceProjection(User $user, int $bytes = 262144): stdClass
{
    $projector = new MetadataProjector(OperationSchemaRegistry::application());
    $snapshot = (new McpReadSnapshots($projector))->account(Account::source($bytes)->account($user->id));

    return $projector->account($snapshot, $user->id);
}

it('preserves the real native can-change-email predicate without selecting the password', function (?string $password) {
    $user = Account::user($password);
    $expected = Account::native($user);
    DB::flushQueryLog();
    DB::enableQueryLog();
    $projection = accountSourceProjection($user);
    $queries = DB::getQueryLog();
    DB::disableQueryLog();

    expect(get_object_vars($projection))->toBe($expected)
        ->and($queries)->toHaveCount(2);
    foreach ($queries as $query) {
        expect($query['query'])->not->toContain('shared_secret', 'recovery_codes', 'oauth_providers', 'workspaces', 'licenses', 'subscriptions')
            ->and($query['bindings'])->not->toContain($user->password);
    }
    expect(array_keys(get_object_vars($projection)))
        ->toBe(['user_id', 'name', 'email', 'email_verified', 'two_factor_enabled', 'can_change_email']);
})->with(Account::passwords());

it('preserves verification and native absent pending or confirmed MFA flags', function (bool $verified, string $mfa) {
    $user = Account::user(verified: $verified, mfa: $mfa);
    expect(get_object_vars(accountSourceProjection($user)))->toBe(Account::native($user));
})->with([
    [true, 'absent'], [false, 'absent'], [true, 'pending'],
    [false, 'pending'], [true, 'confirmed'], [false, 'confirmed'],
]);

it('qualifies SQLite-only NUL whitespace without claiming PostgreSQL can store it', function (string $password) {
    expect(DB::connection()->getDriverName())->toBe('sqlite');
    $user = Account::user($password);
    expect(get_object_vars(accountSourceProjection($user)))->toBe(Account::native($user));
})->with(["\0", "\0x", " \0\tx\0 ", "\0 \t\x0B\0"]);

it('uses the native polymorphic owner and never another accounts MFA record', function (string $mfa) {
    $user = Account::user(mfa: $mfa);
    $other = Account::user(mfa: 'confirmed');
    Account::duplicateMfa($other, false);
    $otherRow = $other->twoFactorAuth->getRawOriginal();
    unset($otherRow['id']);
    DB::table($other->twoFactorAuth->getTable())->insert([
        [...$otherRow, 'authenticatable_id' => $user->id, 'authenticatable_type' => 'foreign-model'],
        [...$otherRow, 'authenticatable_id' => $user->id, 'authenticatable_type' => 'foreign-model', 'enabled_at' => null],
    ]);
    $before = DB::table($other->twoFactorAuth->getTable())->count();
    expect(accountSourceProjection($user)->two_factor_enabled)->toBe($mfa === 'confirmed')
        ->and(DB::table($other->twoFactorAuth->getTable())->count())->toBe($before);
})->with(['absent', 'pending', 'confirmed']);

it('checks the metadata byte budget before fetching selected account scalars', function () {
    $user = Account::user();
    DB::table('users')->where('id', $user->id)->update(['name' => str_repeat('PRIVATE_NAME_CANARY', 1000)]);
    DB::flushQueryLog();
    DB::enableQueryLog();
    try {
        accountSourceProjection($user, 1024);
        $this->fail('An oversized account snapshot must not be fetched.');
    } catch (ContractViolation $exception) {
        expect($exception->errorCode)->toBe(ErrorCode::Limit)
            ->and($exception->getMessage())->not->toContain('PRIVATE_NAME_CANARY');
    } finally {
        $queries = DB::getQueryLog();
        DB::disableQueryLog();
    }
    expect($queries)->toHaveCount(1)
        ->and($queries[0]['query'])->toContain('source_bytes');
});

it('rejects ambiguous native MFA rows instead of inferring status from any enabled row', function (string $first, bool $second) {
    $user = Account::user(mfa: $first);
    Account::duplicateMfa($user, $second);
    expect($user->hasTwoFactorEnabled())->toBe($first === 'confirmed')
        ->and($user->twoFactorAuth()->count())->toBe(2);
    DB::flushQueryLog();
    DB::enableQueryLog();
    try {
        accountSourceProjection($user);
        $this->fail('An ambiguous native MFA relation must not produce account metadata.');
    } catch (ContractViolation $exception) {
        expect($exception->errorCode)->toBe(ErrorCode::InvalidOutput)
            ->and($exception->getMessage())->not->toContain('ACCOUNT_MFA_SECRET_CANARY', 'ACCOUNT_RECOVERY_CANARY');
    } finally {
        $queries = DB::getQueryLog();
        DB::disableQueryLog();
    }
    expect($queries)->toHaveCount(2);
    foreach ($queries as $query) {
        expect($query['query'])->toContain('limit 2', 'CASE WHEN COUNT(*) > 1')
            ->not->toContain('shared_secret', 'recovery_codes');
    }
    expect($user->twoFactorAuth()->count())->toBe(2);
})->with(Account::ambiguousMfaStates());

it('caps the private native MFA input at two rows even when more duplicates exist', function () {
    $user = Account::user(mfa: 'pending');
    Account::duplicateMfa($user, false);
    Account::duplicateMfa($user);
    DB::flushQueryLog();
    DB::enableQueryLog();
    expect(fn () => accountSourceProjection($user))->toThrow(ContractViolation::class);
    $queries = DB::getQueryLog();
    DB::disableQueryLog();
    expect($user->twoFactorAuth()->count())->toBe(3)
        ->and($queries)->toHaveCount(2);
    foreach ($queries as $query) {
        expect($query['query'])->toContain('limit 2) as "mcp_mfa"', 'MAX(mcp_enabled)');
    }
});

it('fails closed for a vanished user or an invalid persisted metadata type', function () {
    $user = Account::user();
    DB::table('users')->where('id', $user->id)->update(['email' => '']);
    expect(fn () => accountSourceProjection($user))->toThrow(ContractViolation::class);
    DB::table('users')->where('id', $user->id)->delete();
    expect(fn () => Account::source()->account($user->id))->toThrow(ContractViolation::class);
});
