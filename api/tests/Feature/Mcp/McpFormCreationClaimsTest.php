<?php

use App\Models\Forms\Form;
use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpFormCreationClaim;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpOAuthClient;
use App\Service\Mcp\Lifecycle\FormCreateTool;
use App\Service\Mcp\Lifecycle\FormCreationClaims;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\OperationMaintenance;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Tests\Helpers\McpFormCreation;
use Tests\Helpers\McpOAuth;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    DB::statement('PRAGMA foreign_keys = ON');
    expect(DB::selectOne('PRAGMA foreign_keys')->foreign_keys)->toBe(1);
    McpFormCreation::configure();
});

it('enforces stable key uniqueness in the database rather than only in an application lookup', function () {
    $fixture = McpFormCreation::fixture();
    McpFormCreation::start($fixture, McpFormCreation::input($fixture));
    $claim = McpFormCreationClaim::sole()->getAttributes();
    $claim['id'] = (string) Str::uuid();
    // Remove the independent source uniqueness collision: the namespace/key constraint must reject this first.
    $second = McpFormCreation::start($fixture, McpFormCreation::input($fixture));
    $claim['source_operation_id'] = $second->receipt->operation_id;
    DB::table('mcp_form_creation_claims')->where('source_operation_id', $second->receipt->operation_id)->delete();
    expect(fn () => DB::table('mcp_form_creation_claims')->insert($claim))->toThrow(QueryException::class)
        ->and(McpFormCreationClaim::count())->toBe(1)
        ->and(app(FormCreationClaims::class)->available())->toBeTrue();
});

it('requires the real unique claim constraint before advertising creation readiness', function () {
    expect(app(FormCreationClaims::class)->available())->toBeTrue();
    Schema::table('mcp_form_creation_claims', fn ($table) => $table->dropUnique('mcp_form_creation_identity'));
    expect(app(FormCreationClaims::class)->available())->toBeFalse()
        ->and(app(FormCreateTool::class)->ready())->toBeFalse();
});

it('retires a permanently deleted client namespace without undoing its ordinary committed form', function () {
    $fixture = McpFormCreation::fixture();
    $created = McpFormCreation::start($fixture, McpFormCreation::input($fixture));
    $formBefore = Form::findOrFail($created->result->form_id)->getAttributes();
    expect(McpOAuthClient::findOrFail($fixture['client']['client_id'])->delete())->toBeTrue()
        ->and(McpOAuthClient::find($fixture['client']['client_id']))->toBeNull()
        ->and(McpFormCreationClaim::count())->toBe(0)
        ->and(McpOperation::whereKey($created->receipt->operation_id)->exists())->toBeTrue()
        ->and(Form::findOrFail($created->result->form_id)->getAttributes())->toBe($formBefore)
        ->and(fn () => app(OperationLedger::class)->result($fixture['context'], $created->receipt->operation_id))
        ->toThrow(\App\Service\Mcp\Auth\McpOAuthException::class);
});

it('preserves immutable provenance completion identity and ciphertext', function (Closure $mutate) {
    $fixture = McpFormCreation::fixture();
    McpFormCreation::start($fixture, McpFormCreation::input($fixture));
    $claim = McpFormCreationClaim::sole();
    $before = $claim->getAttributes();
    $mutate($claim);
    expect(fn () => $claim->save())->toThrow(OperationException::class, OperationFailure::InvalidState->message())
        ->and($claim->fresh()->getAttributes())->toBe($before);
})->with([
    'consent ownership' => [fn ($claim) => $claim->consent_id = (string) Str::uuid()],
    'connection ownership' => [fn ($claim) => $claim->connection_id = (string) Str::uuid()],
    'request hash' => [fn ($claim) => $claim->request_hash = str_repeat('0', 64)],
    'key hash' => [fn ($claim) => $claim->key_hash = str_repeat('0', 64)],
    'form identity' => [fn ($claim) => $claim->form_id = $claim->form_id + 1],
    'completion time' => [fn ($claim) => $claim->completed_at = now()->addMinute()],
    'retention extension' => [fn ($claim) => $claim->retain_until = $claim->retain_until->addDay()],
    'ciphertext replacement' => [fn ($claim) => $claim->payload_ciphertext = 'different ciphertext'],
    'unmarked erasure' => [fn ($claim) => $claim->payload_ciphertext = null],
    'backward state' => [fn ($claim) => $claim->state = 'reserved'],
]);

it('erases the entire creation receipt family without erasing the stable spent key or ordinary form', function (bool $eraseRecovery) {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $original = McpFormCreation::start($fixture, $input);
    $current = McpFormCreation::renew($fixture);
    $recovered = McpFormCreation::start($current, $input);
    $claim = McpFormCreationClaim::sole();
    $before = $claim->getAttributes();
    $form = Form::findOrFail($original->result->form_id);
    $formBefore = $form->getAttributes();
    $selected = $eraseRecovery ? $recovered->receipt->operation_id : $original->receipt->operation_id;
    config(['mcp.formy.operations.modules' => [], 'mcp.formy.operations.admission_enabled' => false]);
    app(OperationMaintenance::class)->erase(McpOperation::findOrFail($selected));
    $claim->refresh();
    expect($claim->payload_ciphertext)->toBeNull()->and($claim->payload_pruned_at)->not->toBeNull()
        ->and($claim->state)->toBe('pruned')
        ->and($claim->identity_scope)->toBe($before['identity_scope'])
        ->and($claim->key_hash)->toBe($before['key_hash'])
        ->and($claim->request_hash)->toBe($before['request_hash'])
        ->and($claim->source_operation_id)->toBe($before['source_operation_id'])
        ->and($claim->getRawOriginal('retain_until'))->toBe($before['retain_until'])
        ->and($form->fresh()->getAttributes())->toBe($formBefore);
    foreach ([$original->receipt->operation_id, $recovered->receipt->operation_id] as $id) {
        $record = McpOperation::findOrFail($id);
        expect($record->payload_pruned_at)->not->toBeNull()
            ->and($record->request_ciphertext)->toBeNull()
            ->and($record->proposal_ciphertext)->toBeNull()
            ->and($record->result_ciphertext)->toBeNull();
    }
    $new = McpFormCreation::renew($current);
    expect(fn () => McpFormCreation::start($new, $input))
        ->toThrow(OperationException::class, OperationFailure::ResultExpired->message())
        ->and(Form::count())->toBe(1)->and(McpOperation::count())->toBe(2)->and(McpFormCreationClaim::count())->toBe(1);
    $claim->payload_ciphertext = $before['payload_ciphertext'];
    expect(fn () => $claim->save())->toThrow(OperationException::class);
})->with([false, true]);

it('enforces expiry before reconstruction and prunes expired claim facts with admissions disabled', function () {
    config(['mcp-operations.retention_seconds' => 60]);
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $first = McpFormCreation::start($fixture, $input);
    $deadline = McpFormCreationClaim::sole()->retain_until->addSecond();
    $current = McpFormCreation::renew($fixture, replace: false);
    expect(McpAccessToken::findOrFail($current['context']->tokenId)->expires_at->gt($deadline))->toBeTrue();
    try {
        $this->travelTo($deadline);
        expect(fn () => McpFormCreation::start($current, $input))
            ->toThrow(OperationException::class, OperationFailure::ResultExpired->message());
        config(['mcp.formy.operations.admission_enabled' => false]);
        app(OperationMaintenance::class)->run();
        expect(McpFormCreationClaim::sole()->payload_ciphertext)->toBeNull()
            ->and(McpFormCreationClaim::sole()->state)->toBe('pruned')
            ->and(McpOperation::findOrFail($first->receipt->operation_id)->payload_pruned_at)->not->toBeNull()
            ->and(Form::count())->toBe(1);
    } finally {
        $this->travelBack();
    }
});

it('retains a tombstone after actual permanent deletion instead of using the old key to create a replacement', function () {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $created = McpFormCreation::start($fixture, $input);
    expect(Form::findOrFail($created->result->form_id)->forceDelete())->toBeTrue()
        ->and(Form::withTrashed()->find($created->result->form_id))->toBeNull();
    $claim = McpFormCreationClaim::sole();
    expect($claim->form_id)->toBeNull()->and($claim->key_hash)->toBe(hash('sha256', $input->idempotency_key));
    $current = McpFormCreation::renew($fixture);
    expect(fn () => McpFormCreation::start($current, $input))
        ->toThrow(OperationException::class, OperationFailure::IdempotencyConflict->message())
        ->and(Form::withTrashed()->count())->toBe(0)
        ->and(McpOperation::count())->toBe(1)->and(McpFormCreationClaim::count())->toBe(1);
});

it('does not use a committed failed denied or stale reservation as permission to create again', function (string $state) {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $created = McpFormCreation::start($fixture, $input);
    // Explicit persisted terminal-state fixture; this is not claimed as a domain savepoint simulation.
    DB::table('mcp_operations')->where('id', $created->receipt->operation_id)->update([
        'state' => $state, 'committed_at' => null, 'result_ciphertext' => null, 'completed_at' => now(),
    ]);
    DB::table('mcp_form_creation_claims')->update([
        'state' => 'reserved', 'form_id' => null, 'completed_at' => null,
        'result_hash' => null, 'payload_ciphertext' => null,
    ]);
    $current = McpFormCreation::renew($fixture);
    expect(fn () => McpFormCreation::start($current, $input))
        ->toThrow(OperationException::class, OperationFailure::IdempotencyConflict->message())
        ->and(Form::count())->toBe(1)->and(McpOperation::count())->toBe(1)
        ->and(McpFormCreationClaim::sole()->state)->toBe('reserved');
})->with(['failed', 'denied', 'stale']);

it('keeps revocation separate from creation deletion and denies the old connection receipt', function () {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $created = McpFormCreation::start($fixture, $input);
    $before = Form::findOrFail($created->result->form_id)->getAttributes();
    McpOAuth::browser($fixture['browser'], 'DELETE', '/mcp/connections/'.$fixture['tokens']['connection_id'])->assertNoContent();
    expect(fn () => app(OperationLedger::class)->result($fixture['context'], $created->receipt->operation_id))
        ->toThrow(\App\Service\Mcp\Auth\McpOAuthException::class)
        ->and(Form::findOrFail($created->result->form_id)->getAttributes())->toBe($before)
        ->and(McpFormCreationClaim::sole()->state)->toBe('created');
});
