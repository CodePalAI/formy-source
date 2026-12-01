<?php

use App\Exceptions\Handler;
use App\Models\Mcp\McpApproval;
use App\Models\Mcp\McpOAuthClient;
use App\Models\User;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Approvals\ApprovalState;
use Illuminate\Contracts\Debug\ExceptionHandler;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpOperations::configure();
    McpOperations::schema();
    expect(app(ExceptionHandler::class))->toBeInstanceOf(Handler::class);
});

it('consumes fresh browser approval with domain ledger and frozen effect intent in one commit', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    $bound = McpOperations::bind($fixture, $started);
    expect($bound['preview']['recipient_ids'])->toBe([11, 12])
        ->and($bound['effect'])->toBe('not_executed');
    McpOperations::approve($fixture, $started, $bound)->assertOk()->assertJsonPath('state', 'queued')
        ->assertJsonPath('total', 2)->assertJsonPath('completed', 0)->assertJsonPath('accepted', 0);

    $operation = McpOperations::operation($started);
    expect($operation->approval->state)->toBe(ApprovalState::Approved)
        ->and($operation->approval->consumed_at)->not->toBeNull()
        ->and($operation->committed_at)->not->toBeNull()
        ->and($operation->effects()->count())->toBe(2)
        ->and(DB::table('mcp_test_commits')->count())->toBe(1);
    Queue::assertPushed(\App\Jobs\Mcp\ExecuteMcpEffect::class, 2);
    McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'approval_consumed');
    expect(DB::table('mcp_test_commits')->count())->toBe(1);
});

it('denies an operation without executing or enqueueing anything', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    $bound = McpOperations::bind($fixture, $started);
    McpOAuth::browser($fixture['browser'], 'POST', '/mcp/approvals/'.$bound['approval_id'].'/decision', [
        'decision' => 'deny', 'decision_token' => $bound['decision_token'],
    ])->assertOk()->assertJsonPath('state', 'denied');
    expect(McpOperations::operation($started)->effects()->count())->toBe(0)
        ->and(DB::table('mcp_test_commits')->count())->toBe(0);
    Queue::assertNotPushed(\App\Jobs\Mcp\ExecuteMcpEffect::class);
});

it('binds authoritative actor and client identifiers with only inert current display names', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    User::query()->whereKey($fixture['user']->id)->update(['name' => 'Current actor name']);
    McpOAuthClient::query()->whereKey($fixture['client']['client_id'])->update(['name' => '<script>unverified client</script>']);
    $bound = McpOperations::bind($fixture, $started);

    expect($bound['actor'])->toBe(['id' => $fixture['user']->id, 'name' => 'Current actor name'])
        ->and($bound['client'])->toBe([
            'id' => $fixture['client']['client_id'], 'name' => '<script>unverified client</script>', 'metadata_trusted' => false,
        ])
        ->and($bound['actor']['id'])->toBeInt()
        ->and($bound['client']['id'])->toBeString()
        ->and($bound['actor'])->not->toHaveKeys(['email', 'password', 'remember_token'])
        ->and($bound['client'])->not->toHaveKeys(['secret', 'redirect_uris', 'scopes']);
});

it('persists expiry despite the error response and refuses late decisions', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    $bound = McpOperations::bind($fixture, $started);
    $this->travel(301)->seconds();
    McpOperations::approve($fixture, $started, $bound)->assertStatus(410)->assertJsonPath('error', 'approval_expired');
    expect(McpOperations::operation($started)->state)->toBe('expired')
        ->and(McpOperations::operation($started)->approval->state)->toBe(ApprovalState::Expired);
});

it('persists revoked state and forbids approval after connection revocation', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    $bound = McpOperations::bind($fixture, $started);
    app(McpRevocationService::class)->connection($fixture['tokens']['connection_id']);
    McpOperations::approve($fixture, $started, $bound)->assertForbidden()->assertJsonPath('error', 'revoked');
    expect(McpOperations::operation($started)->state)->toBe('revoked')
        ->and(DB::table('mcp_test_commits')->count())->toBe(0);
});

it('refuses changes in exact revisions cost and destination and keeps explicit stale state', function (array $change) {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    $bound = McpOperations::bind($fixture, $started);
    DB::table('mcp_test_targets')->where('form_id', $fixture['form']->id)->update($change);
    McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
    expect(McpOperations::operation($started)->state)->toBe('stale')
        ->and(DB::table('mcp_test_commits')->count())->toBe(0);
})->with([
    [['revision' => 2]], [['cost_minor' => 26]], [['destination' => 'test-destination-changed']],
]);

it('does not expand a live audience after preview', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    $bound = McpOperations::bind($fixture, $started);
    DB::table('mcp_test_targets')->where('form_id', $fixture['form']->id)->update(['recipients' => '[11,12,13]']);
    McpOperations::approve($fixture, $started, $bound)->assertOk()->assertJsonPath('total', 2);
    expect(McpOperations::operation($started)->effects()->count())->toBe(2);
});

it('rolls back approval consumption domain writes and effect intent together using the default Handler', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    $bound = McpOperations::bind($fixture, $started);
    config(['mcp_test.fail_commit' => true, 'app.debug' => true]);
    McpOperations::approve($fixture, $started, $bound)->assertStatus(500)
        ->assertDontSee('synthetic-private', false)->assertJsonMissingPath('trace')
        ->assertHeader('Pragma', 'no-cache');
    $operation = McpOperations::operation($started);
    expect($operation->state)->toBe('awaiting_approval')
        ->and($operation->approval->state)->toBe(ApprovalState::Pending)
        ->and($operation->approval->consumed_at)->toBeNull()
        ->and($operation->effects()->count())->toBe(0)
        ->and(DB::table('mcp_test_commits')->count())->toBe(0);
    Queue::assertNotPushed(\App\Jobs\Mcp\ExecuteMcpEffect::class);
    config(['mcp_test.fail_commit' => false]);
    McpOperations::approve($fixture, $started, $bound)->assertOk();
});

it('binds decision proof to exact browser JWT and never accepts a same-user replacement session', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    $bound = McpOperations::bind($fixture, $started);
    [, $differentSession] = McpOAuth::login($fixture['user']);
    $fixture['browser'] = $differentSession;
    McpOperations::approve($fixture, $started, $bound)->assertForbidden()->assertJsonPath('error', 'invalid_approval');
    parse_str(parse_url($started->approval->url, PHP_URL_FRAGMENT), $fragment);
    McpOAuth::browser($differentSession, 'POST', '/mcp/approvals/'.$bound['approval_id'].'/bind', [
        'handoff' => $fragment['handoff'],
    ])->assertForbidden()->assertJsonPath('error', 'invalid_approval');
});

it('does not permit OAuth PAT local actor cookie-only or wrong-origin approval', function (string $mode) {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    $bound = McpOperations::bind($fixture, $started);
    $token = match ($mode) {
        'oauth' => $fixture['tokens']['access_token'],
        'pat' => $fixture['user']->createToken('test', ['*'])->plainTextToken,
        'cookie', 'local' => '',
        default => $fixture['browser'],
    };
    if ($mode === 'local') {
        config(['formy.actor_provider' => 'local']);
    }
    $headers = $mode === 'origin' ? ['Origin' => 'https://evil.example.test'] : [];
    McpOAuth::browser($token, 'POST', '/mcp/approvals/'.$bound['approval_id'].'/decision', [
        'decision' => 'approve', 'decision_token' => $bound['decision_token'], 'password' => 'Abcd@1234',
    ], $headers)->assertStatus($mode === 'origin' ? 403 : 401);
    expect(McpOperations::operation($started)->approval->consumed_at)->toBeNull();
})->with(['oauth', 'pat', 'cookie', 'local', 'origin']);

it('requires the current password and commits a finite failed verification count', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    $bound = McpOperations::bind($fixture, $started);
    foreach (range(1, 5) as $attempt) {
        McpOAuth::browser($fixture['browser'], 'POST', '/mcp/approvals/'.$bound['approval_id'].'/decision', [
            'decision' => 'approve', 'decision_token' => $bound['decision_token'], 'password' => 'wrong-private-password',
        ])->assertForbidden()
            ->assertJsonPath('error', 'reauthentication_required')->assertDontSee('Abcd@1234', false);
        expect(McpApproval::query()->findOrFail($bound['approval_id'])->decision_attempts)->toBe($attempt);
    }
    McpOperations::approve($fixture, $started, $bound)->assertStatus(429)->assertJsonPath('error', 'too_many_attempts');
    expect(DB::table('mcp_test_commits')->count())->toBe(0);
});

it('rejects approval when the canonical password or MFA security stamp changed', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    $bound = McpOperations::bind($fixture, $started);
    $fixture['user']->forceFill(['password' => Hash::make('new-current-password')])->save();
    McpOperations::approve($fixture, $started, $bound)->assertForbidden()->assertJsonPath('error', 'revoked');
    expect(McpOperations::operation($started)->state)->toBe('revoked');
});

it('cannot substitute approval IDs or assert model-controlled confirmation flags', function () {
    $fixture = McpOperations::fixture();
    $one = McpOperations::start($fixture);
    $two = McpOperations::start($fixture, 'operation-key-0002');
    $bound = McpOperations::bind($fixture, $one);
    McpOperations::approve($fixture, $two, $bound)->assertForbidden()->assertJsonPath('error', 'invalid_approval');
    McpOAuth::browser($fixture['browser'], 'POST', '/mcp/approvals/'.$bound['approval_id'].'/decision', [
        'decision' => 'approve', 'decision_token' => $bound['decision_token'],
        'password' => 'Abcd@1234', 'approved' => true,
    ])->assertUnprocessable()->assertJsonPath('error', 'invalid_input');
    expect(DB::table('mcp_test_commits')->count())->toBe(0);
});

it('requires a fresh canonical second factor and atomically consumes a recovery code only once', function () {
    $fixture = McpOperations::fixture(mfa: true);
    $one = McpOperations::start($fixture);
    $bound = McpOperations::bind($fixture, $one);
    expect($bound['verification']['two_factor_required'])->toBeTrue();
    McpOperations::approve($fixture, $one, $bound)->assertForbidden()->assertJsonPath('error', 'reauthentication_required');
    $recovery = $fixture['user']->getRecoveryCodes()->first();
    $code = is_array($recovery) ? $recovery['code'] : $recovery;
    McpOAuth::browser($fixture['browser'], 'POST', '/mcp/approvals/'.$bound['approval_id'].'/decision', [
        'decision' => 'approve', 'decision_token' => $bound['decision_token'],
        'password' => 'Abcd@1234', 'two_factor_code' => $code,
    ])->assertOk();
    $two = McpOperations::start($fixture, 'operation-key-0002');
    $second = McpOperations::bind($fixture, $two);
    McpOAuth::browser($fixture['browser'], 'POST', '/mcp/approvals/'.$second['approval_id'].'/decision', [
        'decision' => 'approve', 'decision_token' => $second['decision_token'],
        'password' => 'Abcd@1234', 'two_factor_code' => $code,
    ])->assertForbidden()->assertJsonPath('error', 'reauthentication_required');
});

it('accepts a current TOTP while rejecting an old or missing second factor', function () {
    $fixture = McpOperations::fixture(mfa: true);
    $started = McpOperations::start($fixture);
    $bound = McpOperations::bind($fixture, $started);
    $code = $fixture['user']->makeTwoFactorCode();
    McpOAuth::browser($fixture['browser'], 'POST', '/mcp/approvals/'.$bound['approval_id'].'/decision', [
        'decision' => 'approve', 'decision_token' => $bound['decision_token'],
        'password' => 'Abcd@1234', 'two_factor_code' => $code,
    ])->assertOk();
});

it('marks a removed frozen recipient stale instead of silently reducing or expanding scope', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    $bound = McpOperations::bind($fixture, $started);
    DB::table('mcp_test_targets')->where('form_id', $fixture['form']->id)->update(['recipients' => '[11]']);
    McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
    expect(McpOperations::operation($started)->state)->toBe('stale');
});

it('rotates same-session decision tokens without permitting replay of the older token', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    $old = McpOperations::bind($fixture, $started);
    $current = McpOperations::bind($fixture, $started);
    expect($current['decision_token'])->not->toBe($old['decision_token']);
    McpOperations::approve($fixture, $started, $old)->assertForbidden();
    McpOperations::approve($fixture, $started, $current)->assertOk();
});

it('does not let another actor learn or bind a proposal from its URL', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    [, $otherBrowser] = McpOAuth::login();
    parse_str(parse_url($started->approval->url, PHP_URL_FRAGMENT), $fragment);
    McpOAuth::browser($otherBrowser, 'POST', '/mcp/approvals/'.$started->approval->approval_id.'/bind', [
        'handoff' => $fragment['handoff'],
    ])->assertNotFound()->assertJsonPath('error', 'not_found');
    expect(McpOperations::operation($started)->approval->bound_user_id)->toBeNull();
});

it('fails closed for a passwordless identity without treating its JWT as fresh human verification', function () {
    $fixture = McpOperations::fixture(passwordless: true);
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertForbidden()->assertJsonPath('error', 'reauthentication_required');
    expect(McpOperations::operation($started)->state)->toBe('awaiting_approval')
        ->and(DB::table('mcp_test_commits')->count())->toBe(0)
        ->and(McpOperations::operation($started)->effects()->count())->toBe(0);
});

it('does not treat a valid browser JWT cookie as a decision bearer credential', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    parse_str(parse_url($started->approval->url, PHP_URL_FRAGMENT), $fragment);
    McpOAuth::resetAuth();
    $this->withUnencryptedCookie('token', $fixture['browser'])
        ->postJson('/mcp/approvals/'.$started->approval->approval_id.'/bind', [
            'handoff' => $fragment['handoff'],
        ], ['Origin' => 'https://formy.example.test', 'Authorization' => ''])->assertUnauthorized();
});

it('persists revocation when the canonical domain gate denies the previously prepared target', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    $bound = McpOperations::bind($fixture, $started);
    Gate::before(static fn (): bool => false);
    McpOperations::approve($fixture, $started, $bound)->assertForbidden()->assertJsonPath('error', 'revoked');
    expect(McpOperations::operation($started)->state)->toBe('revoked')
        ->and(DB::table('mcp_test_commits')->count())->toBe(0);
});
