<?php

use App\Models\AdminAuditLog;
use App\Models\Payments\PaymentConnection;
use App\Models\User;
use App\Models\Workspace;
use App\Notifications\Payments\PaymentConnectionInvalidNotification;
use App\Service\Payments\Providers\Cardcom\CardcomClient;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Tests\Helpers\CardcomFakes;

/*
|--------------------------------------------------------------------------
| Payment connection endpoints
|--------------------------------------------------------------------------
|
| The HTTP surface for a workspace's own Cardcom terminals. Gates, in order:
| membership, availability, then the admin-only policy. Listing and
| disconnecting stay open once something is stored, so credentials can always
| be removed. Nothing is stored unless Cardcom accepted the credentials, and
| the API name never travels back to the browser.
|
*/

const PAYMENT_LP_ID = '5f0c3a62-6e0b-4a4f-9d1e-3d9a3b8d1a11';

beforeEach(function () {
    Http::preventStrayRequests();
    config([
        'payments.cardcom.enabled' => true,
        'payments.cardcom.customers_enabled' => true,
        'payments.cardcom.workspace_allowlist' => [],
        'payments.cardcom.base_url' => CardcomClient::DEFAULT_BASE_URL,
        'payments.cardcom.webhook_base_url' => 'https://formy.test/api',
        'app.front_url' => 'https://formy.test',
        // Integration audit rows are off under test (phpunit.xml).
        'audit.categories.integration' => true,
    ]);
});

/** @return array{0: User, 1: Workspace} */
function paymentsAdminWorkspace(object $test, string $tier = 'lite'): array
{
    $user = $test->actingAsTierUser($tier);

    return [$user, $test->createUserWorkspace($user)];
}

function fakeCardcomConnectCheck(int $terminal = 123456): void
{
    Http::fake([
        CardcomFakes::CREATE => CardcomFakes::created(PAYMENT_LP_ID),
        CardcomFakes::RESULT => CardcomFakes::pending(PAYMENT_LP_ID, 'formy-connection-check', $terminal),
    ]);
}

function paymentConnectionsUrl(Workspace $workspace, ?PaymentConnection $connection = null, string $suffix = ''): string
{
    $url = route('open.workspaces.payment-connections.index', $workspace->id);

    return $connection === null ? $url : $url.'/'.$connection->public_id.$suffix;
}

describe('listing', function () {
    it('lists the workspace terminals with the forms that use them, and never their API names', function () {
        [$user, $workspace] = paymentsAdminWorkspace($this);
        $connection = PaymentConnection::factory()->create([
            'workspace_id' => $workspace->id,
            'credentials' => ['api_name' => 'never-in-a-response'],
        ]);
        PaymentConnection::factory()->revoked()->create(['workspace_id' => $workspace->id]);
        $this->createForm($user, $workspace, ['properties' => [
            ['id' => 'pay', 'name' => 'תשלום', 'type' => 'payment', 'provider' => 'cardcom', 'connection_id' => $connection->public_id],
        ]]);

        $response = $this->getJson(paymentConnectionsUrl($workspace))
            ->assertSuccessful()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $connection->public_id)
            ->assertJsonPath('data.0.account_identifier', $connection->account_identifier)
            ->assertJsonPath('data.0.status', PaymentConnection::STATUS_VERIFIED)
            ->assertJsonPath('data.0.accepts_payments', true)
            ->assertJsonPath('data.0.forms_count', 1);

        expect($response->getContent())->not->toContain('never-in-a-response')
            ->and(array_keys($response->json('data.0')))->not->toContain('credentials')
            ->and(array_keys($response->json('data.0')))->not->toContain('credentials_fingerprint');
    });

    it('lets a member see the terminals, since editors pick one for a form', function () {
        [, $workspace] = paymentsAdminWorkspace($this);
        PaymentConnection::factory()->create(['workspace_id' => $workspace->id]);
        $member = $this->createUser();
        $workspace->users()->attach($member->id, ['role' => 'user']);

        $this->actingAs($member)->getJson(paymentConnectionsUrl($workspace))
            ->assertSuccessful()
            ->assertJsonCount(1, 'data');
    });

    it('refuses someone outside the workspace', function () {
        [, $workspace] = paymentsAdminWorkspace($this);
        PaymentConnection::factory()->create(['workspace_id' => $workspace->id]);

        $this->actingAs($this->createUser())->getJson(paymentConnectionsUrl($workspace))
            ->assertForbidden();
    });

    it('answers 404 while payments are off and nothing is stored', function () {
        [, $workspace] = paymentsAdminWorkspace($this);
        config(['payments.cardcom.enabled' => false]);

        $this->getJson(paymentConnectionsUrl($workspace))
            ->assertNotFound()
            ->assertJsonPath('type', 'integration_unavailable');
    });

    it('still lists stored terminals after the kill switch, so they can be removed', function () {
        [, $workspace] = paymentsAdminWorkspace($this);
        PaymentConnection::factory()->create(['workspace_id' => $workspace->id]);
        config(['payments.cardcom.enabled' => false]);

        $this->getJson(paymentConnectionsUrl($workspace))
            ->assertSuccessful()
            ->assertJsonCount(1, 'data');
    });

    it('asks a Free workspace to upgrade', function () {
        $user = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($user);

        $this->getJson(paymentConnectionsUrl($workspace))
            ->assertForbidden()
            ->assertJsonPath('code', 'form_payments');
    });

    it('opens to an allowlisted workspace before launch, and to nobody else', function () {
        config(['payments.cardcom.customers_enabled' => false]);
        [, $workspace] = paymentsAdminWorkspace($this);

        $this->getJson(paymentConnectionsUrl($workspace))->assertNotFound();

        config(['payments.cardcom.workspace_allowlist' => [$workspace->id]]);

        $this->getJson(paymentConnectionsUrl($workspace))->assertSuccessful()->assertJsonCount(0, 'data');
    });
});

describe('connecting', function () {
    it('refuses to connect a terminal for an account that never verified its email', function () {
        // FORMY-SEC-1c: whoever registered someone else's address could route
        // that owner's payments to their own terminal before the owner claims it.
        [$user, $workspace] = paymentsAdminWorkspace($this);
        $user->forceFill(['email_verified_at' => null])->save();
        $this->actingAs($user->fresh());
        Http::fake();

        $this->postJson(paymentConnectionsUrl($workspace), [
            'terminal_number' => '123456',
            'api_name' => 'shop-api-name',
        ])->assertForbidden()
            ->assertJsonPath('type', 'email_verification_required')
            ->assertJsonPath('code', 'connect_payments')
            ->assertJsonPath('feature', 'payments')
            ->assertJsonPath('message', trans('messages.email_verification.connect_payments'));

        expect(PaymentConnection::query()->exists())->toBeFalse();
        Http::assertNothingSent();
    });

    it('connects a terminal only after Cardcom accepted the credentials', function () {
        [$user, $workspace] = paymentsAdminWorkspace($this);
        fakeCardcomConnectCheck();

        $response = $this->postJson(paymentConnectionsUrl($workspace), [
            'terminal_number' => ' 123456 ',
            'api_name' => 'shop-api-name',
        ])->assertCreated()
            ->assertJsonPath('message', trans('messages.payments.connection.connected'))
            ->assertJsonPath('data.account_identifier', '123456')
            ->assertJsonPath('data.environment', PaymentConnection::ENVIRONMENT_LIVE)
            ->assertJsonPath('data.status', PaymentConnection::STATUS_VERIFIED)
            ->assertJsonPath('data.label', trans('messages.payments.connection.default_label', ['terminal' => '123456']))
            ->assertJsonPath('data.forms_count', 0);

        expect($response->getContent())->not->toContain('shop-api-name');

        $connection = PaymentConnection::query()->sole();
        expect($connection->credential('api_name'))->toBe('shop-api-name')
            ->and($connection->created_by)->toBe($user->id)
            ->and($connection->credentials_fingerprint)->not->toBeNull()
            ->and((string) DB::table('payment_connections')->value('credentials'))->not->toContain('shop-api-name');

        expect(AdminAuditLog::query()->where('action', 'integration.payment_connection_created')->exists())->toBeTrue();
        $audit = AdminAuditLog::query()->where('action', 'integration.payment_connection_created')->sole();
        expect(json_encode($audit->meta))->not->toContain('shop-api-name');
    });

    it('stores nothing when Cardcom refuses the API name, and says which field', function (Closure $answer, string $reason, Closure $message) {
        [, $workspace] = paymentsAdminWorkspace($this);
        Http::fake([CardcomFakes::CREATE => $answer()]);

        $this->postJson(paymentConnectionsUrl($workspace), ['terminal_number' => '123456', 'api_name' => 'wrong-name'])
            ->assertUnprocessable()
            ->assertJsonPath('outcome', 'invalid')
            ->assertJsonPath('reason', $reason)
            ->assertJsonPath('errors.api_name.0', $message());

        expect(PaymentConnection::query()->count())->toBe(0);
    })->with([
        'wrong API name' => [fn () => CardcomFakes::wrongApiName(), 'wrong_api_name', fn () => trans('messages.payments.connection.reasons.wrong_api_name')],
        'API name of another terminal' => [fn () => CardcomFakes::notLinked(), 'api_name_not_on_terminal', fn () => trans('messages.payments.connection.reasons.api_name_not_on_terminal', ['terminal' => '123456'])],
    ]);

    it('says it could not check, rather than that the details are wrong, when Cardcom is unreachable', function () {
        [, $workspace] = paymentsAdminWorkspace($this);
        Http::fake([CardcomFakes::CREATE => Http::failedConnection('timed out')]);

        $this->postJson(paymentConnectionsUrl($workspace), ['terminal_number' => '123456', 'api_name' => 'shop-api-name'])
            ->assertUnprocessable()
            ->assertJsonPath('outcome', 'inconclusive')
            ->assertJsonPath('reason', 'network')
            ->assertJsonMissingPath('errors');

        expect(PaymentConnection::query()->count())->toBe(0);
    });

    it('answers input that cannot be credentials without calling Cardcom', function (array $input, string $field) {
        [, $workspace] = paymentsAdminWorkspace($this);
        Http::fake();

        $this->postJson(paymentConnectionsUrl($workspace), $input)
            ->assertUnprocessable()
            ->assertJsonValidationErrors([$field]);

        Http::assertNothingSent();
    })->with([
        'letters in the terminal' => [['terminal_number' => '12ab', 'api_name' => 'x'], 'terminal_number'],
        'no terminal' => [['api_name' => 'x'], 'terminal_number'],
        'no API name' => [['terminal_number' => '123456'], 'api_name'],
        'spaces in the API name' => [['terminal_number' => '123456', 'api_name' => 'two words'], 'api_name'],
        'an unknown provider' => [['provider' => 'stripe', 'terminal_number' => '123456', 'api_name' => 'x'], 'provider'],
    ]);

    it('does not connect the same terminal twice, and points at the existing one', function () {
        [, $workspace] = paymentsAdminWorkspace($this);
        $existing = PaymentConnection::factory()->create(['workspace_id' => $workspace->id, 'account_identifier' => '123456']);
        Http::fake();

        $this->postJson(paymentConnectionsUrl($workspace), ['terminal_number' => '123456', 'api_name' => 'shop-api-name'])
            ->assertUnprocessable()
            ->assertJsonPath('reason', 'already_connected')
            ->assertJsonPath('connection_id', $existing->public_id)
            ->assertJsonPath('errors.terminal_number.0', trans('messages.payments.connection.already_connected'));

        Http::assertNothingSent();
    });

    it('brings a disconnected terminal back as the same connection, with new credentials', function () {
        [, $workspace] = paymentsAdminWorkspace($this);
        $old = PaymentConnection::factory()->revoked()->create([
            'workspace_id' => $workspace->id,
            'account_identifier' => '123456',
            'label' => 'הסטודיו',
        ]);
        fakeCardcomConnectCheck();

        $this->postJson(paymentConnectionsUrl($workspace), ['terminal_number' => '123456', 'api_name' => 'fresh-name'])
            ->assertOk()
            ->assertJsonPath('data.id', $old->public_id)
            ->assertJsonPath('data.label', 'הסטודיו')
            ->assertJsonPath('data.status', PaymentConnection::STATUS_VERIFIED);

        $old->refresh();
        expect($old->credentials_version)->toBe(2)
            ->and($old->revoked_at)->toBeNull()
            ->and($old->credential('api_name'))->toBe('fresh-name')
            ->and(AdminAuditLog::query()->where('action', 'integration.payment_connection_reconnected')->exists())->toBeTrue();
    });

    it('keeps Cardcom\'s shared test terminal to Formy staff', function () {
        [, $workspace] = paymentsAdminWorkspace($this);
        Http::fake();

        $this->postJson(paymentConnectionsUrl($workspace), ['terminal_number' => '1000', 'api_name' => 'cardtest26'])
            ->assertUnprocessable()
            ->assertJsonPath('reason', 'test_terminal_staff_only')
            ->assertJsonValidationErrors(['terminal_number']);

        Http::assertNothingSent();
    });

    it('lets staff connect the test terminal as a test connection', function () {
        $staff = $this->actingAsAdmin();
        $workspace = $this->createUserWorkspace($staff);
        config(['payments.cardcom.workspace_allowlist' => [$workspace->id], 'payments.cardcom.customers_enabled' => false]);
        fakeCardcomConnectCheck(1000);

        $this->postJson(paymentConnectionsUrl($workspace), ['terminal_number' => '1000', 'api_name' => 'cardtest26'])
            ->assertCreated()
            ->assertJsonPath('data.environment', PaymentConnection::ENVIRONMENT_TEST)
            ->assertJsonPath('data.is_test', true)
            ->assertJsonPath('data.label', trans('messages.payments.connection.test_label'));
    });

    it('is for admins only', function () {
        [, $workspace] = paymentsAdminWorkspace($this);
        $member = $this->createUser();
        $workspace->users()->attach($member->id, ['role' => 'user']);
        Http::fake();

        $this->actingAs($member)
            ->postJson(paymentConnectionsUrl($workspace), ['terminal_number' => '123456', 'api_name' => 'shop-api-name'])
            ->assertForbidden();

        Http::assertNothingSent();
    });

    it('limits how often credentials can be tried', function () {
        $this->withMiddleware(ThrottleRequests::class);
        config(['payments.cardcom.throttle.connections_per_minute' => 3]);
        [, $workspace] = paymentsAdminWorkspace($this);
        Http::fake();

        foreach (range(1, 3) as $ignored) {
            $this->postJson(paymentConnectionsUrl($workspace), ['terminal_number' => 'x'])->assertUnprocessable();
        }

        $this->postJson(paymentConnectionsUrl($workspace), ['terminal_number' => 'x'])->assertStatus(429);
    });
});

describe('managing a connection', function () {
    it('renames a connection', function () {
        [, $workspace] = paymentsAdminWorkspace($this);
        $connection = PaymentConnection::factory()->create(['workspace_id' => $workspace->id]);
        Http::fake();

        $this->patchJson(paymentConnectionsUrl($workspace, $connection), ['label' => "  סטודיו\tמרכז  "])
            ->assertOk()
            ->assertJsonPath('data.label', 'סטודיו מרכז');

        Http::assertNothingSent();
    });

    it('replaces the API name only after Cardcom accepts the new one', function () {
        [, $workspace] = paymentsAdminWorkspace($this);
        $connection = PaymentConnection::factory()->invalid()->create([
            'workspace_id' => $workspace->id,
            'account_identifier' => '123456',
            'credentials' => ['api_name' => 'old-name'],
        ]);

        Http::fake([
            CardcomFakes::CREATE => Http::sequence()
                ->pushResponse(CardcomFakes::wrongApiName())
                ->pushResponse(CardcomFakes::created(PAYMENT_LP_ID)),
            CardcomFakes::RESULT => CardcomFakes::pending(PAYMENT_LP_ID, 'formy-connection-check', 123456),
        ]);
        $this->patchJson(paymentConnectionsUrl($workspace, $connection), ['api_name' => 'still-wrong'])
            ->assertUnprocessable()
            ->assertJsonPath('errors.api_name.0', trans('messages.payments.connection.reasons.wrong_api_name'));
        expect($connection->fresh()->credential('api_name'))->toBe('old-name');

        $this->patchJson(paymentConnectionsUrl($workspace, $connection), ['api_name' => 'new-name'])
            ->assertOk()
            ->assertJsonPath('data.status', PaymentConnection::STATUS_VERIFIED);

        $connection->refresh();
        expect($connection->credential('api_name'))->toBe('new-name')
            ->and($connection->credentials_version)->toBe(2)
            ->and($connection->invalid_since)->toBeNull();
    });

    it('checks a connection and reports a refusal once to the admins', function () {
        Notification::fake();
        [$user, $workspace] = paymentsAdminWorkspace($this);
        $connection = PaymentConnection::factory()->create(['workspace_id' => $workspace->id]);
        Http::fake([CardcomFakes::RESULT => CardcomFakes::notLinked()]);

        $this->postJson(paymentConnectionsUrl($workspace, $connection, '/check'))
            ->assertUnprocessable()
            ->assertJsonPath('reason', 'api_name_not_on_terminal')
            ->assertJsonPath('data.status', PaymentConnection::STATUS_INVALID)
            ->assertJsonPath('data.accepts_payments', false);
        $this->postJson(paymentConnectionsUrl($workspace, $connection, '/check'))->assertUnprocessable();

        Notification::assertSentToTimes($user, PaymentConnectionInvalidNotification::class, 1);
    });

    it('marks a connection working again after a passing check', function () {
        [, $workspace] = paymentsAdminWorkspace($this);
        $connection = PaymentConnection::factory()->invalid()->create(['workspace_id' => $workspace->id]);
        Http::fake([CardcomFakes::RESULT => CardcomFakes::response('get-lp-result-not-found')]);

        $this->postJson(paymentConnectionsUrl($workspace, $connection, '/check'))
            ->assertOk()
            ->assertJsonPath('data.status', PaymentConnection::STATUS_VERIFIED)
            ->assertJsonPath('data.last_error_code', null);
    });

    it('never reaches another workspace\'s connection through its id', function () {
        [, $workspace] = paymentsAdminWorkspace($this);
        $victim = $this->createUser();
        $theirs = PaymentConnection::factory()->create(['workspace_id' => $this->createUserWorkspace($victim)->id]);
        Http::fake();

        $this->patchJson(paymentConnectionsUrl($workspace, $theirs), ['label' => 'x'])->assertNotFound();
        $this->postJson(paymentConnectionsUrl($workspace, $theirs, '/check'))->assertNotFound();
        $this->deleteJson(paymentConnectionsUrl($workspace, $theirs))->assertNotFound();

        expect($theirs->fresh()->status)->toBe(PaymentConnection::STATUS_VERIFIED);
        Http::assertNothingSent();
    });

    it('keeps management to admins', function () {
        [, $workspace] = paymentsAdminWorkspace($this);
        $connection = PaymentConnection::factory()->create(['workspace_id' => $workspace->id]);
        $member = $this->createUser();
        $workspace->users()->attach($member->id, ['role' => 'user']);
        Http::fake();

        $this->actingAs($member);
        $this->patchJson(paymentConnectionsUrl($workspace, $connection), ['label' => 'x'])->assertForbidden();
        $this->postJson(paymentConnectionsUrl($workspace, $connection, '/check'))->assertForbidden();
        $this->deleteJson(paymentConnectionsUrl($workspace, $connection))->assertForbidden();
    });
});

describe('disconnecting', function () {
    it('disconnects at once, keeps the credentials for verification, and hides the connection', function () {
        [, $workspace] = paymentsAdminWorkspace($this);
        $connection = PaymentConnection::factory()->create(['workspace_id' => $workspace->id]);

        $this->deleteJson(paymentConnectionsUrl($workspace, $connection))
            ->assertOk()
            ->assertJsonPath('message', trans('messages.payments.connection.disconnected'));

        $connection->refresh();
        expect($connection->status)->toBe(PaymentConnection::STATUS_REVOKED)
            ->and($connection->acceptsNewPayments())->toBeFalse()
            ->and($connection->canVerifyExistingPayments())->toBeTrue()
            ->and(AdminAuditLog::query()->where('action', 'integration.payment_connection_revoked')->exists())->toBeTrue();

        $this->deleteJson(paymentConnectionsUrl($workspace, $connection))->assertNotFound();
    });

    it('disconnects even with payments switched off or the plan lapsed', function () {
        $user = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($user);
        $connection = PaymentConnection::factory()->create(['workspace_id' => $workspace->id]);
        config(['payments.cardcom.enabled' => false]);

        $this->deleteJson(paymentConnectionsUrl($workspace, $connection))->assertOk();

        expect($connection->fresh()->status)->toBe(PaymentConnection::STATUS_REVOKED);
    });
});
