<?php

use App\Mail\AccountClaimedEmail;
use App\Models\User;
use App\Service\Auth\AccountClaimConflict;
use App\Service\Auth\UnverifiedAccountClaim;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/*
| The claim reads the account again under its lock. A caller looks the
| account up by the address it proved, but by the time the lock is held the
| account may have verified through its own link, or moved to another
| address. Only an account that still holds the proven address unverified
| is claimed.
*/

function uacClaim(User $user, string $provenEmail): User
{
    return app(UnverifiedAccountClaim::class)->claim(
        $user,
        $provenEmail,
        'fireberry_code',
        'Fireberry',
        'Test claim',
    );
}

beforeEach(fn () => Mail::fake());

it('claims the locked row, not the caller\'s copy', function () {
    $user = User::factory()->create(['email' => 'owner@company.test', 'email_verified_at' => null]);
    $user->createToken('registrant');

    $claimed = uacClaim($user, 'Owner@Company.test');

    expect($claimed)->not->toBe($user)
        ->and($claimed->email_verified_at)->not->toBeNull()
        ->and($claimed->password)->toBeNull()
        ->and($claimed->tokens()->count())->toBe(0);
    Mail::assertQueued(AccountClaimedEmail::class, 1);
});

it('claims nothing from an account that verified in the meantime', function () {
    $user = User::factory()->create(['email' => 'owner@company.test', 'email_verified_at' => null]);
    $user->createToken('owner');
    DB::table('users')->where('id', $user->id)->update(['email_verified_at' => now()]);
    Log::spy();

    $result = uacClaim($user, 'owner@company.test');

    expect($result->email_verified_at)->not->toBeNull()
        ->and($result->password)->not->toBeNull()
        ->and($result->tokens_valid_after)->toBeNull()
        ->and($result->tokens()->count())->toBe(1);
    Mail::assertNotQueued(AccountClaimedEmail::class);
    Log::shouldNotHaveReceived('warning');
});

it('refuses an account that moved to another address in the meantime', function () {
    $user = User::factory()->create(['email' => 'owner@company.test', 'email_verified_at' => null]);
    $user->createToken('holder');
    DB::table('users')->where('id', $user->id)->update(['email' => 'elsewhere@company.test']);

    expect(fn () => uacClaim($user, 'owner@company.test'))->toThrow(AccountClaimConflict::class);

    $fresh = $user->fresh();
    expect($fresh->email_verified_at)->toBeNull()
        ->and($fresh->password)->not->toBeNull()
        ->and($fresh->tokens()->count())->toBe(1);
    Mail::assertNotQueued(AccountClaimedEmail::class);
});

it('logs a failed claim email by its class only', function () {
    $user = User::factory()->create(['email' => 'owner@company.test', 'email_verified_at' => null]);
    Mail::shouldReceive('to')->andThrow(new RuntimeException('queue said owner@company.test'));
    Log::spy();

    uacClaim($user, 'owner@company.test');

    Log::shouldHaveReceived('error')->withArgs(fn (string $message, array $context) => $message === 'Account-claimed email failed to queue'
        && $context === ['user_id' => $user->id, 'provider' => 'fireberry_code', 'exception' => RuntimeException::class])->once();
});
