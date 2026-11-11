<?php

/**
 * An option that is not on offer is not an acceptable answer.
 *
 * The client filters the list, but a submission is just JSON — so the same
 * conditions have to narrow the allowlist here, or "only offer this town once
 * the northern region is chosen" is a suggestion rather than a rule.
 *
 * Deliberately evaluated with the same checker field-level logic uses, so there
 * is one definition of what a condition means rather than two that drift.
 */
function regionCondition(string $regionId, string $value, string $operatorIdentifier = 'and'): array
{
    return [
        'operatorIdentifier' => $operatorIdentifier,
        'children' => [
            [
                'identifier' => $regionId,
                'value' => [
                    'operator' => 'equals',
                    'property_meta' => ['id' => $regionId, 'type' => 'select'],
                    'value' => $value,
                ],
            ],
        ],
    ];
}

/**
 * A form with a region `select` and a town `multi_select`, where the town
 * options carry whatever conditions the caller builds from the region's id.
 *
 * @param  callable(string): array<string, array> $conditionsFor
 * @return array{0: \App\Models\Forms\Form, 1: string, 2: string}
 */
function regionAndTownForm(object $test, callable $conditionsFor): array
{
    $user = $test->actingAsUser();
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace);

    $regionId = collect($form->properties)->firstWhere('type', 'select')['id'];
    $townId = collect($form->properties)->firstWhere('type', 'multi_select')['id'];

    $conditions = $conditionsFor($regionId);

    $form->properties = collect($form->properties)->map(function ($property) use ($regionId, $townId, $conditions) {
        if ($property['id'] === $regionId) {
            $property['select']['options'] = [
                ['id' => 'n', 'name' => 'צפון'],
                ['id' => 'c', 'name' => 'מרכז'],
            ];
        }

        if ($property['id'] === $townId) {
            $property['multi_select']['options'] = collect(['חיפה', 'תל אביב', 'אחר'])
                ->map(fn ($name, $index) => array_filter([
                    'id' => (string) $index,
                    'name' => $name,
                    'conditions' => $conditions[$name] ?? null,
                ], fn ($value) => $value !== null))
                ->all();
        }

        return $property;
    })->toArray();

    $form->update();

    return [$form, $regionId, $townId];
}

it('accepts an option the earlier answer puts on offer', function () {
    [$form, $regionId, $townId] = regionAndTownForm($this, fn ($regionId) => [
        'חיפה' => regionCondition($regionId, 'צפון'),
    ]);

    $data = $this->generateFormSubmissionData($form, [
        $regionId => 'צפון',
        $townId => ['חיפה'],
    ]);

    $this->postJson(route('forms.answer', $form->slug), $data)->assertSuccessful();
});

it('refuses an option the earlier answer withholds', function () {
    [$form, $regionId, $townId] = regionAndTownForm($this, fn ($regionId) => [
        'חיפה' => regionCondition($regionId, 'צפון'),
    ]);

    $data = $this->generateFormSubmissionData($form, [
        $regionId => 'מרכז',
        $townId => ['חיפה'],
    ]);

    // The client never renders this option for a "מרכז" respondent, so the only
    // way to send it is by hand.
    $this->postJson(route('forms.answer', $form->slug), $data)
        ->assertStatus(422)
        ->assertJsonValidationErrors([$townId . '.0']);
});

it('leaves an option carrying no conditions acceptable to everyone', function () {
    [$form, $regionId, $townId] = regionAndTownForm($this, fn ($regionId) => [
        'חיפה' => regionCondition($regionId, 'צפון'),
    ]);

    $data = $this->generateFormSubmissionData($form, [
        $regionId => 'מרכז',
        $townId => ['אחר'],
    ]);

    $this->postJson(route('forms.answer', $form->slug), $data)->assertSuccessful();
});

it('does not narrow the list on a condition tree it cannot read', function () {
    [$form, $regionId, $townId] = regionAndTownForm($this, fn ($regionId) => [
        'חיפה' => regionCondition($regionId, 'צפון', 'xor'),
    ]);

    $data = $this->generateFormSubmissionData($form, [
        $regionId => 'מרכז',
        $townId => ['חיפה'],
    ]);

    // An unreadable tree is an authoring fault. Narrowing on it would make the
    // field unanswerable and fail every submission to it.
    $this->postJson(route('forms.answer', $form->slug), $data)->assertSuccessful();
});

it('leaves a form with no option conditions validating exactly as before', function () {
    [$form, $regionId, $townId] = regionAndTownForm($this, fn () => []);

    $data = $this->generateFormSubmissionData($form, [
        $regionId => 'צפון',
        $townId => ['חיפה', 'תל אביב'],
    ]);

    $this->postJson(route('forms.answer', $form->slug), $data)->assertSuccessful();

    $rejected = $this->generateFormSubmissionData($form, [$townId => ['לא קיים']]);

    $this->postJson(route('forms.answer', $form->slug), $rejected)
        ->assertStatus(422)
        ->assertJsonValidationErrors([$townId . '.0']);
});

it('narrows a single select the same way', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $properties = collect($form->properties);
    $regionId = $properties->firstWhere('type', 'select')['id'];
    $townId = 'town-single';

    $form->properties = $properties->map(function ($property) use ($regionId) {
        if ($property['id'] === $regionId) {
            $property['select']['options'] = [
                ['id' => 'n', 'name' => 'צפון'],
                ['id' => 'c', 'name' => 'מרכז'],
            ];
        }

        return $property;
    })->push([
        'id' => $townId,
        'name' => 'יישוב',
        'type' => 'select',
        'select' => [
            'options' => [
                ['id' => '1', 'name' => 'חיפה', 'conditions' => regionCondition($regionId, 'צפון')],
                ['id' => '2', 'name' => 'תל אביב'],
            ],
        ],
    ])->toArray();
    $form->update();

    $allowed = $this->generateFormSubmissionData($form, [$regionId => 'צפון', $townId => 'חיפה']);
    $this->postJson(route('forms.answer', $form->slug), $allowed)->assertSuccessful();

    $withheld = $this->generateFormSubmissionData($form, [$regionId => 'מרכז', $townId => 'חיפה']);
    $this->postJson(route('forms.answer', $form->slug), $withheld)
        ->assertStatus(422)
        ->assertJsonValidationErrors([$townId]);
});

it('still refuses a withheld option on a field that also accepts free text', function () {
    [$form, $regionId, $townId] = regionAndTownForm($this, fn ($regionId) => [
        'חיפה' => regionCondition($regionId, 'צפון'),
    ]);

    $form->properties = collect($form->properties)->map(function ($property) use ($townId) {
        if ($property['id'] === $townId) {
            $property['allow_other'] = true;
        }

        return $property;
    })->toArray();
    $form->update();

    $data = $this->generateFormSubmissionData($form, [
        $regionId => 'מרכז',
        $townId => ['חיפה'],
    ]);

    // "Anything goes" is only true of answers the field never offered. Reading
    // a withheld option as free text would make option conditions decorative on
    // exactly the fields that also accept typing.
    $this->postJson(route('forms.answer', $form->slug), $data)
        ->assertStatus(422)
        ->assertJsonValidationErrors([$townId . '.0']);
});

it('still accepts a genuinely unlisted answer on that same field', function () {
    [$form, $regionId, $townId] = regionAndTownForm($this, fn ($regionId) => [
        'חיפה' => regionCondition($regionId, 'צפון'),
    ]);

    $form->properties = collect($form->properties)->map(function ($property) use ($townId) {
        if ($property['id'] === $townId) {
            $property['allow_other'] = true;
        }

        return $property;
    })->toArray();
    $form->update();

    $data = $this->generateFormSubmissionData($form, [
        $regionId => 'מרכז',
        $townId => ['קרית שמונה'],
    ]);

    $this->postJson(route('forms.answer', $form->slug), $data)->assertSuccessful();
});

it('accepts every option of a list whose names look like the same number', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $fieldId = collect($form->properties)->firstWhere('type', 'select')['id'];

    $form->properties = collect($form->properties)->map(function ($property) use ($fieldId) {
        if ($property['id'] === $fieldId) {
            // Prices, quantities and leading-zero codes are ordinary option
            // names. Deduplicating the allowlist loosely collapses them, and
            // the survivor's twin becomes an answer the form still offers and
            // the server has quietly stopped accepting.
            $property['select']['options'] = [
                ['id' => '1', 'name' => '100'],
                ['id' => '2', 'name' => '100.00'],
                ['id' => '3', 'name' => '1e3'],
                ['id' => '4', 'name' => '1000'],
            ];
        }

        return $property;
    })->toArray();
    $form->update();

    foreach (['100', '100.00', '1e3', '1000'] as $answer) {
        $this->postJson(
            route('forms.answer', $form->slug),
            $this->generateFormSubmissionData($form, [$fieldId => $answer])
        )->assertSuccessful();
    }
});
