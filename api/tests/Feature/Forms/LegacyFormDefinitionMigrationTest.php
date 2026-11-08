<?php

use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

beforeEach(function () {
    $this->originalMigrationConnection = DB::getDefaultConnection();
    config(['database.connections.revision_legacy_migrations' => [
        'driver' => 'sqlite', 'database' => ':memory:', 'prefix' => '', 'foreign_key_constraints' => true,
    ]]);
    DB::setDefaultConnection('revision_legacy_migrations');
    Schema::clearResolvedInstance('db.schema');
    $this->travelTo(now()->setDate(2026, 9, 21)->startOfDay());
    Schema::create('users', fn (Blueprint $table) => $table->id());
    Schema::create('workspaces', function (Blueprint $table) {
        $table->id();
        $table->unsignedBigInteger('user_id');
        $table->string('access_token');
    });
    Schema::create('forms', function (Blueprint $table) {
        $table->id();
        $table->unsignedBigInteger('workspace_id');
        $table->string('theme')->default('default');
        $table->text('description')->nullable();
        $table->text('properties')->nullable();
        $table->timestamp('deleted_at')->nullable();
        $table->timestamps();
    });
    DB::table('users')->insert([['id' => 1], ['id' => 2]]);
    DB::table('workspaces')->insert(['id' => 1, 'user_id' => 1, 'access_token' => 'synthetic-migration-token']);
});

afterEach(function () {
    DB::setDefaultConnection($this->originalMigrationConnection);
    Schema::clearResolvedInstance('db.schema');
    DB::purge('revision_legacy_migrations');
    $this->travelBack();
});

function legacyDefinitionRow(array $attributes = []): int
{
    return DB::table('forms')->insertGetId(array_replace([
        'workspace_id' => 1,
        'theme' => 'default',
        'description' => null,
        'properties' => '[]',
        'deleted_at' => null,
        'created_at' => '2020-01-01 00:00:00',
        'updated_at' => '2020-01-01 00:00:00',
    ], $attributes));
}

it('preserves the old live-form scope and Eloquent timestamps in the border-radius backfill', function () {
    $live = legacyDefinitionRow(['theme' => 'simple']);
    $trashed = legacyDefinitionRow(['theme' => 'simple', 'deleted_at' => '2020-02-01 00:00:00']);
    $other = legacyDefinitionRow();
    $migration = require database_path('migrations/2024_06_26_092038_add_border_radius_and_size_to_forms_table.php');
    $migration->up();

    expect(DB::table('forms')->find($live)->border_radius)->toBe('none')
        ->and(DB::table('forms')->find($live)->updated_at)->toBe(now()->toDateTimeString())
        ->and(DB::table('forms')->find($trashed)->border_radius)->toBe('small')
        ->and(DB::table('forms')->find($trashed)->updated_at)->toBe('2020-01-01 00:00:00')
        ->and(DB::table('forms')->find($other)->border_radius)->toBe('small')
        ->and(DB::table('forms')->find($other)->updated_at)->toBe('2020-01-01 00:00:00');
    $migration->down();
    expect(Schema::hasColumn('forms', 'border_radius'))->toBeFalse()
        ->and(DB::table('forms')->find($trashed)->updated_at)->toBe('2020-01-01 00:00:00');
});

it('preserves nested JSON shapes and the historical description up/down timestamp and trash behavior', function () {
    $properties = '[{"id":"original","type":"text","empty_object":{},"numeric_object":{"0":"keep"},"empty_list":[]}]';
    $live = legacyDefinitionRow(['description' => 'Description content', 'properties' => $properties]);
    $trashed = legacyDefinitionRow([
        'description' => 'Trashed content', 'properties' => $properties, 'deleted_at' => '2020-02-01 00:00:00',
    ]);
    $empty = legacyDefinitionRow(['description' => 'Empty definition']);
    $migration = require database_path('migrations/2024_09_23_054851_add_description_to_form_properties.php');
    $migration->up();
    $up = json_decode(DB::table('forms')->find($live)->properties, flags: JSON_THROW_ON_ERROR);

    expect($up[0]->type)->toBe('nf-text')
        ->and($up[0]->content)->toBe('Description content')
        ->and($up[0]->id)->toBeString()->not->toBeEmpty()
        ->and($up[1]->id)->toBe('original')
        ->and($up[1]->empty_object)->toBeInstanceOf(stdClass::class)
        ->and($up[1]->numeric_object)->toBeInstanceOf(stdClass::class)
        ->and($up[1]->empty_list)->toBe([])
        ->and(DB::table('forms')->find($live)->updated_at)->toBe('2020-01-01 00:00:00')
        ->and(DB::table('forms')->find($trashed)->properties)->toBe($properties)
        ->and(json_decode(DB::table('forms')->find($empty)->properties))->toHaveCount(1);

    $migration->down();
    $down = json_decode(DB::table('forms')->find($live)->properties, flags: JSON_THROW_ON_ERROR);
    expect(json_encode($down))->toBe($properties)
        ->and(DB::table('forms')->find($live)->updated_at)->toBe(now()->toDateTimeString())
        ->and(DB::table('forms')->find($trashed)->properties)->toBe($properties)
        ->and(DB::table('forms')->find($trashed)->updated_at)->toBe('2020-01-01 00:00:00')
        ->and(DB::table('forms')->find($empty)->properties)->toBe('[]');
});

it('does not coerce legacy null properties into a new definition on description up', function ($properties) {
    $id = legacyDefinitionRow(['description' => 'Private description', 'properties' => $properties]);
    $before = DB::table('forms')->find($id);
    $migration = require database_path('migrations/2024_09_23_054851_add_description_to_form_properties.php');

    expect(fn () => $migration->up())->toThrow(RuntimeException::class, 'null form properties');
    expect(DB::table('forms')->find($id))->toEqual($before);
})->with([null, '', 'null']);

it('preserves known null and empty values without touching timestamps on description down', function ($properties) {
    $id = legacyDefinitionRow(['properties' => $properties]);
    $before = DB::table('forms')->find($id);
    $migration = require database_path('migrations/2024_09_23_054851_add_description_to_form_properties.php');
    $migration->down();

    expect(DB::table('forms')->find($id))->toEqual($before);
})->with([null, '', 'null', '[]']);

it('rejects malformed or non-list description migration data without revealing or replacing it', function (string $direction, string $properties) {
    $id = legacyDefinitionRow(['description' => 'Private description', 'properties' => $properties]);
    $before = DB::table('forms')->find($id);
    $migration = require database_path('migrations/2024_09_23_054851_add_description_to_form_properties.php');
    try {
        $migration->{$direction}();
        $this->fail('The malformed definition must be rejected.');
    } catch (RuntimeException $exception) {
        expect($exception->getMessage())->toStartWith('Cannot migrate historical form properties:')
            ->not->toContain('Private description', 'private-value');
    }
    expect(DB::table('forms')->find($id))->toEqual($before);
})->with(['up', 'down'])->with([
    '{"private-value":',
    '{"private-value":{}}',
    '{}',
    '"private-value"',
    'false',
    '0',
]);

it('retains the original no-description skip instead of touching unrelated legacy properties', function ($description) {
    $id = legacyDefinitionRow(['description' => $description, 'properties' => null]);
    $before = DB::table('forms')->find($id);
    $migration = require database_path('migrations/2024_09_23_054851_add_description_to_form_properties.php');
    $migration->up();

    expect(DB::table('forms')->find($id))->toEqual($before);
})->with([null, '', '0']);

it('timestamps only changed creator backfills including trashed forms without hydrating current models', function () {
    $ids = [];
    DB::listen(function (QueryExecuted $query) use (&$ids) {
        if ($ids !== [] || !str_starts_with($query->sql, 'insert into "user_workspace"')) {
            return;
        }
        // Seed at the real backfill boundary, after SQLite adds the required creator column.
        $ids = [
            legacyDefinitionRow(['creator_id' => 2]),
            legacyDefinitionRow(['creator_id' => 1]),
            legacyDefinitionRow(['creator_id' => 2, 'deleted_at' => '2020-02-01 00:00:00']),
        ];
    });
    require_once database_path('migrations/2021_10_13_142022_create_users_workspaces_table.php');
    (new CreateUsersWorkspacesTable())->up();

    expect($ids)->toHaveCount(3);
    foreach ([$ids[0], $ids[2]] as $id) {
        $row = DB::table('forms')->find($id);
        expect($row->creator_id)->toBe(1)
            ->and($row->updated_at)->toBe(now()->toDateTimeString());
    }
    expect(DB::table('forms')->find($ids[1])->updated_at)->toBe('2020-01-01 00:00:00')
        ->and(Schema::hasColumn('forms', 'definition_revision'))->toBeFalse();
});
