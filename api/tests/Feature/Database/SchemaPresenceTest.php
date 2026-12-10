<?php

use App\Service\Database\SchemaPresence;
use Illuminate\Database\Events\MigrationsEnded;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

function schemaPresenceQueries(callable $callback): int
{
    $count = 0;
    DB::listen(function (QueryExecuted $query) use (&$count) {
        $count++;
    });
    $callback();

    return $count;
}

it('answers exactly as the live schema builder does', function () {
    $presence = app(SchemaPresence::class);

    foreach (['forms', 'users', 'mcp_operations', 'no_such_table'] as $table) {
        expect($presence->hasTable($table))->toBe(Schema::hasTable($table));
    }
    foreach ([
        ['forms', 'definition_revision'],
        ['forms', 'DEFINITION_REVISION'],
        ['forms', 'no_such_column'],
        ['mcp_operations', 'subject_operation_id'],
        ['no_such_table', 'id'],
    ] as [$table, $column]) {
        expect($presence->hasColumn($table, $column))->toBe(Schema::hasColumn($table, $column));
    }
    expect($presence->hasColumn('forms', 'id', DB::connection()->getName()))->toBeTrue();
});

it('asks the database once per table within a request', function () {
    $presence = app(SchemaPresence::class);

    $first = schemaPresenceQueries(function () use ($presence) {
        $presence->hasTable('forms');
        $presence->hasColumn('forms', 'id');
    });
    $again = schemaPresenceQueries(function () use ($presence) {
        foreach (range(1, 5) as $ignored) {
            expect(app(SchemaPresence::class))->toBe($presence)
                ->and($presence->hasTable('forms'))->toBeTrue()
                ->and($presence->hasColumn('forms', 'id'))->toBeTrue()
                ->and($presence->hasColumn('forms', 'no_such_column'))->toBeFalse();
        }
    });

    expect($first)->toBeGreaterThan(0)->and($again)->toBe(0);
});

it('keeps its answer for the rest of the request and job, and starts fresh for the next', function () {
    $presence = app(SchemaPresence::class);
    expect($presence->hasTable('schema_presence_probe'))->toBeFalse()
        ->and($presence->hasColumn('forms', 'schema_presence_probe'))->toBeFalse();

    Schema::create('schema_presence_probe', fn ($table) => $table->id());
    Schema::table('forms', fn ($table) => $table->string('schema_presence_probe')->nullable());

    // In production the schema only changes in the next task's migrations,
    // before that task serves, so one request or job never sees this.
    expect($presence->hasTable('schema_presence_probe'))->toBeFalse()
        ->and($presence->hasColumn('forms', 'schema_presence_probe'))->toBeFalse();

    // What PHP-FPM gives every request and the queue worker every job.
    app()->forgetScopedInstances();
    $fresh = app(SchemaPresence::class);

    expect($fresh)->not->toBe($presence)
        ->and($fresh->hasTable('schema_presence_probe'))->toBeTrue()
        ->and($fresh->hasColumn('forms', 'schema_presence_probe'))->toBeTrue();
});

it('forgets everything when migrations run in the same process', function () {
    $presence = app(SchemaPresence::class);
    expect($presence->hasTable('schema_presence_probe'))->toBeFalse();

    Schema::create('schema_presence_probe', fn ($table) => $table->id());
    event(new MigrationsEnded('up'));

    expect(app(SchemaPresence::class))->not->toBe($presence)
        ->and(app(SchemaPresence::class)->hasTable('schema_presence_probe'))->toBeTrue();
});

it('can be flushed by hand', function () {
    $presence = app(SchemaPresence::class);
    expect($presence->hasTable('schema_presence_probe'))->toBeFalse();

    Schema::create('schema_presence_probe', fn ($table) => $table->id());
    $presence->flush();

    expect($presence->hasTable('schema_presence_probe'))->toBeTrue();
});
