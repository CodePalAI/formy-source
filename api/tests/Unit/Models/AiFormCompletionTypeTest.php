<?php

use App\Models\Forms\AI\AiFormCompletion;

/**
 * Keeps the `type` enum in the database and the one in the model from drifting.
 *
 * `ai_form_completions.type` is an enum, and each driver implements that
 * differently: Postgres backs it with a CHECK constraint, MySQL with a native
 * ENUM, SQLite not at all. Doctrine cannot rewrite an enum in place, so every
 * new type needs a migration that drops and recreates the constraint with the
 * full list spelled out again.
 *
 * That makes the set of legal types two copies of one fact — the constants on
 * the model, and a `TYPES` array in the newest migration — with nothing tying
 * them together. When they drifted, production answered a real user request
 * with a 500:
 *
 *   SQLSTATE[23514]: Check violation: 7 ERROR: new row for relation
 *   "ai_form_completions" violates check constraint
 *   "ai_form_completions_type_check"
 *   DETAIL: Failing row contains (30, ..., form_document, ...)
 *
 * The code was writing `form_document` while the database still allowed only
 * four types. Ten events over two days, from `/forms/ai/read-document`.
 *
 * Tests run on SQLite, which ignores the enum, so asserting against the live
 * schema would pass no matter how wrong the constraint was. Instead this reads
 * the authoritative list out of the most recent migration that rebuilds the
 * constraint and compares it to the model. Adding a `TYPE_*` constant without
 * the matching migration now fails here rather than in production.
 */
describe('ai completion type enum', function () {
    /**
     * The `TYPES` list from the newest migration that rebuilds the constraint.
     *
     * @return list<string>
     */
    $declaredTypes = function (): array {
        $migrations = glob(__DIR__ . '/../../../database/migrations/*_ai_form_completions_table.php');

        // Migration filenames are date-prefixed, so the last one wins — the same
        // order the migrator applies them in.
        sort($migrations);

        foreach (array_reverse($migrations) as $path) {
            $source = file_get_contents($path);

            if (! preg_match('/private const TYPES = \[(.*?)\];/s', $source, $match)) {
                continue;
            }

            preg_match_all("/'([^']+)'/", $match[1], $types);

            return $types[1];
        }

        throw new RuntimeException('No migration declares the ai_form_completions type list.');
    };

    it('allows exactly the types the model can produce', function () use ($declaredTypes) {
        $inDatabase = $declaredTypes();
        $inModel = AiFormCompletion::types();

        sort($inDatabase);
        sort($inModel);

        // A type the model writes but the constraint rejects is a 500 on a user
        // request; one the constraint allows but the model never writes is dead
        // schema. Neither should survive review.
        expect($inDatabase)->toBe($inModel);
    });

    it('lists every TYPE_ constant declared on the model', function () {
        $constants = (new ReflectionClass(AiFormCompletion::class))->getConstants();

        $fromConstants = array_values(array_filter(
            $constants,
            fn ($value, $name) => str_starts_with($name, 'TYPE_'),
            ARRAY_FILTER_USE_BOTH,
        ));

        sort($fromConstants);
        $types = AiFormCompletion::types();
        sort($types);

        // Guards the canonical list itself: a constant added but left out of
        // types() would slip past the migration check above.
        expect($fromConstants)->toBe($types);
    });

    it('can build a job for every allowed type', function () {
        foreach (AiFormCompletion::types() as $type) {
            $completion = new AiFormCompletion(['type' => $type]);

            // A type nobody can dispatch is a row that will sit pending forever.
            expect($completion->generationJob())->toBeObject();
        }
    });
});
