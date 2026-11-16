<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

return new class () extends Migration {
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        DB::table('forms')->whereNull('deleted_at')->orderBy('id')->chunk(100, function ($forms) {
            foreach ($forms as $form) {
                if (!empty($form->description)) {
                    $properties = $this->decodeProperties($form->properties);
                    if ($properties === null) {
                        throw new RuntimeException('Cannot prepend a historical description to null form properties.');
                    }
                    array_unshift($properties, [
                        'type' => 'nf-text',
                        'content' => $form->description,
                        'name' => 'Description',
                        'id' => Str::uuid()
                    ]);
                    DB::table('forms')->where('id', $form->id)
                        ->update(['properties' => json_encode($properties, JSON_THROW_ON_ERROR)]);
                }
            }
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        DB::table('forms')->whereNull('deleted_at')->orderBy('id')->chunk(100, function ($forms) {
            foreach ($forms as $form) {
                $properties = $this->decodeProperties($form->properties);
                $first = $properties[0] ?? null;
                if (is_object($first) && ($first->type ?? null) === 'nf-text' && ($first->name ?? null) === 'Description') {
                    array_shift($properties);
                    DB::table('forms')->where('id', $form->id)
                        ->update(['properties' => json_encode($properties, JSON_THROW_ON_ERROR), 'updated_at' => now()]);
                }
            }
        });
    }

    private function decodeProperties(#[SensitiveParameter] ?string $encoded): ?array
    {
        // The historical Eloquent array cast preserved these as null, not [].
        if ($encoded === null || $encoded === '') {
            return null;
        }
        try {
            $properties = json_decode($encoded, false, 512, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            throw new RuntimeException('Cannot migrate historical form properties: malformed JSON.');
        }
        if ($properties !== null && !is_array($properties)) {
            throw new RuntimeException('Cannot migrate historical form properties: expected a JSON list.');
        }

        return $properties;
    }
};
