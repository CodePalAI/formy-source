<?php

use App\Events\Models\FormCreated;
use App\Models\Forms\Form;
use App\Models\Mcp\McpFormCreationClaim;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\NativeFormInitialization;
use App\Service\Forms\NativeFormInitializationFrame;
use App\Service\Mcp\Lifecycle\FormCreateAdapter;
use App\Service\Mcp\Lifecycle\FormCreationDiscovery;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Tests\Helpers\McpFormCreation;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(fn () => McpFormCreation::configure());

function mcpIssuedInitializationFrame(): NativeFormInitializationFrame
{
    // Read-only test observation of the real issued proof, not an injection or fabricated scope.
    return (new ReflectionProperty(NativeFormInitialization::class, 'frame'))
        ->getValue(app(NativeFormInitialization::class));
}

it('derives exactly one newborn result scope and restores the unchanged parent without expanding its read set', function () {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $held = [];
    $created = McpFormCreation::within($fixture, $input, function ($context, FormCreateAdapter $adapter) use ($fixture, $input, &$held) {
        $roots = app(NativeEntitlementRoots::class);
        $parent = $roots->current();
        $parentWitness = $parent->witness();
        $definition = json_decode(json_encode($adapter->prepare($context, $input)->changes->definition, JSON_THROW_ON_ERROR), true, flags: JSON_THROW_ON_ERROR);
        $initializer = app(NativeFormInitialization::class);
        $saved = $initializer->run($context->actor(), $fixture['workspace'], $definition, function () use ($initializer, $context, $fixture, $definition, $roots, $parent, $parentWitness, &$held) {
            $frame = mcpIssuedInitializationFrame();
            $forged = new NativeFormInitializationFrame($initializer, $parent, $context->actor(), $fixture['workspace'], $definition);
            foreach ([$forged, clone $frame] as $copy) {
                expect(fn () => $roots->openInitializedResult($copy))->toThrow(EntitlementException::class)
                    ->and(fn () => $roots->closeInitializedResult($copy))->toThrow(EntitlementException::class);
            }
            expect(fn () => serialize($frame))->toThrow(LogicException::class)
                ->and(fn () => (clone $initializer)->create($context->actor(), $fixture['workspace'], $definition))
                ->toThrow(EntitlementException::class)
                ->and(fn () => $initializer->run($context->actor(), $fixture['workspace'], $definition, fn () => null))
                ->toThrow(EntitlementException::class);
            $saved = $initializer->create($context->actor(), $fixture['workspace'], $definition);
            $derived = $roots->current();
            $readSet = new EntitlementReadSet(EntitlementProfile::FormDefinition, [$fixture['workspace']->id], [
                $saved['form']->id => $fixture['workspace']->id,
            ]);
            $derived->assertReadSet($readSet);
            $frame->assertComplete();
            expect($derived)->not->toBe($parent)
                ->and($derived->witness()->equals($parentWitness))->toBeTrue()
                ->and($derived->transactionLevel())->toBe($frame->level)
                ->and(DB::connection()->getPdo()->inTransaction())->toBeTrue()
                ->and(fn () => $initializer->create($context->actor(), $fixture['workspace'], $definition))
                ->toThrow(EntitlementException::class);
            $held = [$frame, $derived, $readSet];

            return $saved;
        });
        expect($roots->current())->toBe($parent)
            ->and(fn () => $parent->assertReadSet($held[2]))->toThrow(EntitlementException::class);

        return $saved;
    });
    expect(Form::findOrFail($created['form']->id)->definition_revision)->toBe(1)
        ->and(fn () => $held[0]->assertComplete())->toThrow(EntitlementException::class)
        ->and(fn () => $held[1]->assertOpen())->toThrow(EntitlementException::class)
        ->and(app(NativeEntitlementRoots::class)->current())->toBeNull();
});

it('never treats an existing row or matching workspace witnesses as an initialization proof', function () {
    $fixture = McpFormCreation::fixture();
    $definitions = app(FormDefinitionOperations::class);
    $existing = $definitions->create($fixture['user'], $fixture['workspace'], [
        'title' => 'Existing row', 'visibility' => 'draft', 'properties' => [],
    ])['form'];
    $before = $existing->getAttributes();
    $input = McpFormCreation::input($fixture);
    $checked = false;
    Event::listen(FormCreated::class, function (FormCreated $event) use ($existing, &$checked): void {
        $frame = mcpIssuedInitializationFrame();
        expect(fn () => $frame->saved([
            'form' => $existing, 'status' => 'created', 'definition_revision' => 1, 'etag' => $existing->definitionEtag(),
        ]))->toThrow(EntitlementException::class)
            ->and(fn () => app(NativeEntitlementRoots::class)->openInitializedResult($frame))
            ->toThrow(EntitlementException::class);
        $checked = true;
    });
    $created = McpFormCreation::start($fixture, $input);
    expect($checked)->toBeTrue()
        ->and($created->result->form_id)->not->toBe($existing->id)
        ->and($existing->fresh()->getAttributes())->toBe($before);
});

it('invalidates its actual proof on a deeper real savepoint rollback even while the inserted row remains visible', function () {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $reached = false;
    McpFormCreation::within($fixture, $input, function ($context, FormCreateAdapter $adapter) use ($fixture, $input, &$reached): void {
        $definition = json_decode(json_encode($adapter->prepare($context, $input)->changes->definition, JSON_THROW_ON_ERROR), true, flags: JSON_THROW_ON_ERROR);
        $initializer = app(NativeFormInitialization::class);
        $work = function () use ($initializer, $context, $fixture, $definition, &$reached): void {
            $saved = $initializer->create($context->actor(), $fixture['workspace'], $definition);
            $frame = mcpIssuedInitializationFrame();
            $derived = app(NativeEntitlementRoots::class)->current();
            $level = DB::transactionLevel();
            DB::beginTransaction();
            expect(DB::transactionLevel())->toBe($level + 1)->and(DB::connection()->getPdo()->inTransaction())->toBeTrue();
            DB::rollBack();
            expect(DB::transactionLevel())->toBe($level)
                ->and(Form::find($saved['form']->id))->not->toBeNull()
                ->and(fn () => $derived->assertOpen())->toThrow(EntitlementException::class)
                ->and(app(NativeEntitlementRoots::class)->current())->toBe($frame->parent)
                ->and(fn () => $frame->assertComplete())->toThrow(EntitlementException::class);
            $reached = true;
        };
        expect(fn () => $initializer->run($context->actor(), $fixture['workspace'], $definition, $work))
            ->toThrow(EntitlementException::class);
        expect(Form::count())->toBe(0);
    });
    expect($reached)->toBeTrue()->and(Form::count())->toBe(0)->and(DB::transactionLevel())->toBe(0);
});

it('rolls back the owned initialization transaction when its first result callback fails', function () {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $savedId = null;
    McpFormCreation::within($fixture, $input, function ($context, FormCreateAdapter $adapter) use ($fixture, $input, &$savedId): void {
        $definition = json_decode(json_encode($adapter->prepare($context, $input)->changes->definition, JSON_THROW_ON_ERROR), true, flags: JSON_THROW_ON_ERROR);
        $initializer = app(NativeFormInitialization::class);
        $work = function () use ($initializer, $context, $fixture, $definition, &$savedId): never {
            $saved = $initializer->create($context->actor(), $fixture['workspace'], $definition);
            $savedId = $saved['form']->id;
            expect(Form::find($savedId))->not->toBeNull();
            throw new RuntimeException('Synthetic first result failure.');
        };
        expect(fn () => $initializer->run($context->actor(), $fixture['workspace'], $definition, $work))
            ->toThrow(RuntimeException::class, 'Synthetic first result failure.');
        expect(Form::find($savedId))->toBeNull();
    });
    expect($savedId)->toBeInt()->and(Form::count())->toBe(0)->and(app(NativeEntitlementRoots::class)->current())->toBeNull();
});

it('closes and rolls back the derived scope even if its canonical initializer binding is withdrawn', function () {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $held = null;
    $initializer = app(NativeFormInitialization::class);
    try {
        McpFormCreation::within($fixture, $input, function ($context, FormCreateAdapter $adapter) use ($fixture, $input, $initializer, &$held): void {
            $definition = json_decode(json_encode($adapter->prepare($context, $input)->changes->definition, JSON_THROW_ON_ERROR), true, flags: JSON_THROW_ON_ERROR);
            $parent = app(NativeEntitlementRoots::class)->current();
            $work = function () use ($initializer, $context, $fixture, $definition, &$held): void {
                $initializer->create($context->actor(), $fixture['workspace'], $definition);
                $held = app(NativeEntitlementRoots::class)->current();
                app()->forgetInstance(NativeFormInitialization::class);
            };
            expect(fn () => $initializer->run($context->actor(), $fixture['workspace'], $definition, $work))
                ->toThrow(EntitlementException::class);
            expect(Form::count())->toBe(0)
                ->and(app(NativeEntitlementRoots::class)->current())->toBe($parent)
                ->and(fn () => $held->assertOpen())->toThrow(EntitlementException::class);
        });
    } finally {
        app()->instance(NativeFormInitialization::class, $initializer);
    }
    expect(Form::count())->toBe(0)->and(DB::transactionLevel())->toBe(0)
        ->and(app(NativeEntitlementRoots::class)->current())->toBeNull();
});

it('refuses a PDO transaction end rather than trusting surviving Laravel transaction counters', function (string $end) {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $refused = false;
    try {
        McpFormCreation::within($fixture, $input, function ($context, FormCreateAdapter $adapter) use ($fixture, $input, $end, &$refused): void {
            $definition = json_decode(json_encode($adapter->prepare($context, $input)->changes->definition, JSON_THROW_ON_ERROR), true, flags: JSON_THROW_ON_ERROR);
            $initializer = app(NativeFormInitialization::class);
            $initializer->run($context->actor(), $fixture['workspace'], $definition, function () use ($initializer, $context, $fixture, $definition, $end, &$refused): void {
                $frame = mcpIssuedInitializationFrame();
                $derived = null;
                if ($end === 'rollBack') {
                    $initializer->create($context->actor(), $fixture['workspace'], $definition);
                    $derived = app(NativeEntitlementRoots::class)->current();
                }
                DB::connection()->getPdo()->{$end}();
                expect(DB::transactionLevel())->toBeGreaterThan(0)->and(DB::connection()->getPdo()->inTransaction())->toBeFalse()
                    ->and(fn () => $frame->assertOpen())->toThrow(EntitlementException::class)
                    ->and(fn () => $initializer->create($context->actor(), $fixture['workspace'], $definition))
                    ->toThrow(EntitlementException::class);
                if ($derived !== null) {
                    expect(fn () => $derived->assertOpen())->toThrow(EntitlementException::class);
                }
                $refused = true;
            });
        });
        $this->fail('An ended real transaction was accepted.');
    } catch (Throwable $exception) {
        if (! $refused) {
            throw $exception;
        }
    } finally {
        if (DB::transactionLevel() > 0) {
            DB::rollBack(0);
        }
    }
    expect($refused)->toBeTrue()->and(Form::count())->toBe(0)->and(app(NativeEntitlementRoots::class)->current())->toBeNull();
})->with(['commit', 'rollBack']);

it('keeps discovery nonauthorizing detached one-context and nonserializable with exact finally cleanup', function () {
    $fixture = McpFormCreation::fixture();
    $other = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $discovery = app(FormCreationDiscovery::class);
    $hash = app(OperationPayloads::class)->digest($input, app(OperationLimits::class)->get('request_bytes'));
    $held = null;
    $discovery->run($fixture['context'], $input, $hash, function ($context) use ($fixture, $other, $input, $hash, $discovery, &$held): void {
        $held = $discovery->forArguments($input, $context);
        $copy = $held->input();
        $copy->title = 'Unbound title';
        expect($held->input()->title)->toBe($input->title)
            ->and(fn () => $held->assertArguments($copy))->toThrow(OperationException::class)
            ->and(fn () => $held->assertCredential($other['context']))->toThrow(OperationException::class)
            ->and(fn () => (clone $held)->assertOpen())->toThrow(OperationException::class)
            ->and(fn () => (clone $discovery)->forArguments($input, $context))->toThrow(OperationException::class)
            ->and(fn () => serialize($held))->toThrow(LogicException::class)
            ->and(fn () => app(NativeEntitlementRoots::class)->active($held->readSet()))->toThrow(EntitlementException::class)
            ->and(fn () => $discovery->run($fixture['context'], $input, $hash, fn () => null))
            ->toThrow(OperationException::class);
    });
    expect(fn () => $held->assertOpen())->toThrow(OperationException::class)
        ->and(fn () => $discovery->forArguments($input))->toThrow(OperationException::class);
});

it('does not decrypt claim payloads or read source receipts to obtain bounded DB0 form hints', function () {
    $fixture = McpFormCreation::fixture();
    $input = McpFormCreation::input($fixture);
    $created = McpFormCreation::start($fixture, $input);
    DB::table('mcp_form_creation_claims')->update(['payload_ciphertext' => 'Intentionally unreadable test ciphertext.']);
    $queries = [];
    DB::listen(function (QueryExecuted $query) use (&$queries): void {
        if (str_contains($query->sql, 'mcp_form_creation_claims') || str_contains($query->sql, 'mcp_operations')) {
            $queries[] = $query->sql;
        }
    });
    $hash = app(OperationPayloads::class)->digest($input, app(OperationLimits::class)->get('request_bytes'));
    app(FormCreationDiscovery::class)->run($fixture['context'], $input, $hash, function ($context) use ($input, $fixture, $created): void {
        $readSet = app(FormCreationDiscovery::class)->forArguments($input, $context)->readSet();
        expect(DB::transactionLevel())->toBe(0)
            ->and($readSet->formWorkspaces)->toBe([$created->result->form_id => $fixture['workspace']->id]);
    });
    expect($queries)->toHaveCount(1)
        ->and($queries[0])->not->toContain('payload_ciphertext', 'select *', 'mcp_operations');
});

it('requires fresh discovery when another real consent creates the claimed row after the DB0 hint was read', function () {
    $first = McpFormCreation::fixture();
    $second = McpFormCreation::renew($first, replace: false);
    $input = McpFormCreation::input($first);
    $winner = null;
    $interleaved = false;
    DB::listen(function (QueryExecuted $query) use ($second, $input, &$winner, &$interleaved): void {
        if (! $interleaved && DB::transactionLevel() === 0
            && str_starts_with($query->sql, 'select') && str_contains($query->sql, 'mcp_form_creation_claims')) {
            // The original select already returned no row; the second real admission commits before root acquisition.
            $interleaved = true;
            $winner = McpFormCreation::start($second, $input);
        }
    });
    expect(fn () => McpFormCreation::start($first, $input))
        ->toThrow(OperationException::class, OperationFailure::IdempotencyConflict->message())
        ->and($interleaved)->toBeTrue()->and(Form::count())->toBe(1)->and(McpFormCreationClaim::count())->toBe(1);
    $recovered = McpFormCreation::start($first, $input);
    expect($recovered->result->form_id)->toBe($winner->result->form_id)
        ->and($recovered->result->outcome)->toBe('recovered')
        ->and(Form::count())->toBe(1);
});
