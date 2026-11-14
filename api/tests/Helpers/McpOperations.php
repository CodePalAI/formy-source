<?php

namespace Tests\Helpers;

use App\Models\Forms\Form;
use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Operations\EffectExecutors;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\OperationRecordPolicy;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\ResultEnvelope;
use App\Service\Mcp\Schemas\SafeContractValidator;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Schema;

final class McpOperations
{
    public static function configure(bool $durable = false): void
    {
        McpOAuth::configure();
        $durable = $durable || config('mcp_test.durable', false);
        config([
            'app.key' => 'base64:'.base64_encode(str_repeat('k', 32)),
            'app.front_url' => 'https://formy.example.test',
            'mcp_test.durable' => $durable,
        ]);
        app()->forgetInstance('encrypter');
        Route::group([], base_path('routes/mcp-approvals.php'));
        app()->singleton(OperationAdapters::class);
        app()->singleton(EffectExecutors::class);
        app()->singleton(ApprovalPreviewContracts::class);
        foreach (['sending.dispatch', 'forms.fields.draft'] as $id) {
            app(OperationAdapters::class)->register(new McpOperationTestAdapter($id));
            app(ApprovalPreviewContracts::class)->register(new McpOperationTestPreviewContract($id));
            if ($durable) {
                app(McpOperationPolicies::class)->register($id, new McpExecutionTestPolicy($id));
                continue;
            }
            McpOAuth::policy($id, static function (McpCredentialContext $context, $contract, array $arguments): McpOperationAuthorization {
                $form = Form::query()->findOrFail($arguments['form_id']);
                Gate::forUser($context->actor())->authorize('update', $form);

                return new McpOperationAuthorization([McpAuthorizationTarget::form($form)]);
            });
        }
        foreach (['operations.status', 'operations.result', 'operations.cancel'] as $id) {
            app(McpOperationPolicies::class)->register($id, app(OperationRecordPolicy::class));
        }
        Http::preventStrayRequests();
        Http::fake(static fn () => throw new \RuntimeException('No external HTTP in operation tests.'));
        Queue::fake();
        Mail::fake();
    }

    public static function schema(): void
    {
        Schema::create('mcp_test_entitlements', function (Blueprint $table): void {
            $table->unsignedBigInteger('workspace_id')->primary();
            $table->boolean('entitled')->default(true);
            $table->unsignedInteger('revision')->default(1);
        });
        Schema::create('mcp_test_targets', function (Blueprint $table): void {
            $table->unsignedBigInteger('form_id')->primary();
            $table->integer('revision');
            $table->text('recipients');
            $table->string('destination');
            $table->integer('cost_minor');
        });
        Schema::create('mcp_test_commits', function (Blueprint $table): void {
            $table->uuid('operation_id')->primary();
            $table->text('value');
        });
        Schema::create('mcp_test_provider_effects', function (Blueprint $table): void {
            $table->char('effect_key', 64)->primary();
            $table->unsignedBigInteger('recipient_id');
        });
    }

    public static function nativeModelEvents(): void
    {
        Event::fake([static fn (string $name): bool => ! str_starts_with($name, 'eloquent.')
            && $name !== \App\Events\Models\FormSubmissionDeleting::class]);
        config(['audit.enabled' => true]);
        foreach (\App\Models\AdminAuditLog::categories() as $category) {
            config(["audit.categories.$category" => true, "audit.sample_rates.$category" => 1.0]);
        }
    }

    public static function grants(): array
    {
        $grants = ['operations.read', 'operations.cancel'];
        foreach (['sending.dispatch', 'forms.fields.draft'] as $id) {
            $auth = OperationRegistry::application()->get($id)->authorization;
            foreach ([...$auth->grants, ...$auth->disclosureGrants] as $grant) {
                $grants[] = $grant->value;
            }
        }

        return array_values(array_unique($grants));
    }

    public static function target(Form $form, array $recipients = [11, 12]): void
    {
        DB::table('mcp_test_entitlements')->insertOrIgnore([
            'workspace_id' => $form->workspace_id, 'entitled' => true, 'revision' => 1,
        ]);
        DB::table('mcp_test_targets')->insert([
            'form_id' => $form->id, 'revision' => 1, 'recipients' => json_encode($recipients, JSON_THROW_ON_ERROR),
            'destination' => 'test-destination-v1', 'cost_minor' => 25,
        ]);
    }

    public static function fixture(bool $mfa = false, bool $passwordless = false, array $formData = []): array
    {
        [$user, $browser] = McpOAuth::login();
        $workspace = test()->createUserWorkspace($user);
        $form = test()->createForm($user, $workspace, $formData);
        self::target($form);
        if ($mfa) {
            $user->createTwoFactorAuth();
            $user->enableTwoFactorAuth();
        }
        if ($passwordless) {
            $user->forceFill(['password' => null])->save();
        }
        $client = McpOAuth::client();
        $grants = self::grants();
        $tokens = McpOAuth::tokens($client, $browser, [
            'account_grants' => [],
            'workspaces' => [['workspace_id' => $workspace->id, 'grants' => $grants, 'forms' => null]],
        ], ['scope' => 'mcp:use '.implode(' ', $grants)]);

        return [
            'user' => $user, 'browser' => $browser, 'workspace' => $workspace, 'form' => $form,
            'client' => $client, 'tokens' => $tokens, 'context' => McpOAuth::context($tokens['access_token']),
        ];
    }

    public static function start(array $fixture, string $key = 'operation-key-0001', string $operation = 'sending.dispatch', ?\stdClass $arguments = null): \stdClass
    {
        return app(OperationLedger::class)->start(
            $fixture['context'],
            $operation,
            $arguments ?? (object) ['form_id' => $fixture['form']->id, 'value' => 'synthetic-private-value'],
            $key,
        );
    }

    public static function startDurable(array $fixture, string $key = 'operation-key-0001', string $operation = 'sending.dispatch', ?\stdClass $arguments = null): \stdClass
    {
        return app(OperationLedger::class)->startDurable(
            $fixture['context'],
            $operation,
            $arguments ?? (object) ['form_id' => $fixture['form']->id, 'value' => 'synthetic-private-value'],
            $key,
        );
    }

    public static function bind(array $fixture, \stdClass $started): array
    {
        parse_str(parse_url($started->approval->url, PHP_URL_FRAGMENT), $fragment);

        return McpOAuth::browser($fixture['browser'], 'POST', '/mcp/approvals/'.$started->approval->approval_id.'/bind', [
            'handoff' => $fragment['handoff'],
        ])->assertOk()->json();
    }

    public static function approve(array $fixture, \stdClass $started, ?array $bound = null)
    {
        $bound ??= self::bind($fixture, $started);

        return McpOAuth::browser($fixture['browser'], 'POST', '/mcp/approvals/'.$started->approval->approval_id.'/decision', [
            'decision' => 'approve', 'decision_token' => $bound['decision_token'], 'password' => 'Abcd@1234',
        ]);
    }

    public static function operation(\stdClass $started): McpOperation
    {
        return McpOperation::query()->findOrFail($started->receipt->operation_id);
    }

    public static function approvedDurable(array $fixture, string $key = 'operation-key-0001'): McpOperation
    {
        $started = self::startDurable($fixture, $key);
        self::approve($fixture, $started)->assertOk();

        return self::operation($started);
    }

    public static function assertReceipt(\stdClass $receipt): void
    {
        $registry = new OperationSchemaRegistry(OperationRegistry::application(), ['webhook']);
        (new ResultEnvelope($registry, new SafeContractValidator($registry)))->make(
            'operations.status',
            'read',
            $receipt,
            arguments: (object) ['operation_id' => $receipt->operation_id],
        );
    }
}
