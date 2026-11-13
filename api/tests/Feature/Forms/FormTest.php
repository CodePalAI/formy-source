<?php

use Illuminate\Testing\Fluent\AssertableJson;
use Illuminate\Support\Facades\Cache;

it('can create a contact form', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);
    $formData = new \App\Http\Resources\FormResource($form);

    $response = $this->postJson(route('open.forms.store', $formData->toArray(request())))
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form created.',
            'users_first_form' => true,
            'marketing_event' => [
                'name' => 'ActivatedAccount',
                'id' => 'activation:' . $user->id,
                'data' => [
                    'content_name' => 'First form created',
                    'status' => 'activated',
                ],
            ],
        ]);

    expect($workspace->forms()->count())->toBe(1);
    $this->assertDatabaseHas('forms', [
        'id' => $response->json('form.id'),
    ]);
});

it('can create and update an empty draft', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace, [
        'visibility' => 'draft',
        'properties' => [],
    ]);
    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());

    $response = $this->postJson(route('open.forms.store'), $formData)
        ->assertSuccessful()
        ->assertJsonPath('form.visibility', 'draft')
        ->assertJsonPath('form.properties', []);

    $draft = \App\Models\Forms\Form::findOrFail($response->json('form.id'));
    $updatedData = (new \App\Http\Resources\FormResource($draft))->toArray(request());
    $updatedData['title'] = 'Empty draft renamed';
    $updatedData['expected_revision'] = $response->json('form.definition_revision');

    $this->putJson(route('open.forms.update', $draft), $updatedData)
        ->assertSuccessful()
        ->assertJsonPath('form.title', 'Empty draft renamed')
        ->assertJsonPath('form.properties', []);
});

it('backfills missing select option ids when creating a form', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);

    $form->properties = array_merge($form->properties, [[
        'id' => 'legacy_select',
        'name' => 'Legacy Select',
        'type' => 'select',
        'required' => false,
        'select' => [
            'options' => [
                ['name' => 'First legacy option'],
                ['name' => 'Second legacy option', 'id' => 'existing-option-id'],
            ],
        ],
    ]]);

    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());
    $response = $this->postJson(route('open.forms.store'), $formData)->assertSuccessful();

    $createdForm = \App\Models\Forms\Form::findOrFail($response->json('form.id'));
    $legacySelect = collect($createdForm->properties)->firstWhere('id', 'legacy_select');

    expect($legacySelect['select']['options'][0]['id'])->toBe('First legacy option')
        ->and($legacySelect['select']['options'][1]['id'])->toBe('existing-option-id');
});

it('backfills missing multi-select option ids when updating a form', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $form->properties = array_merge($form->properties, [[
        'id' => 'legacy_multi_select',
        'name' => 'Legacy Multi Select',
        'type' => 'multi_select',
        'required' => false,
        'multi_select' => [
            'options' => [
                ['name' => 'Legacy choice'],
                ['name' => 'Existing choice', 'id' => 'existing-choice-id'],
            ],
        ],
    ]]);

    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());
    $this->putJson(route('open.forms.update', $form), $formData, ['If-Match' => $formData['etag']])->assertSuccessful();

    $form->refresh();
    $legacyMultiSelect = collect($form->properties)->firstWhere('id', 'legacy_multi_select');

    expect($legacyMultiSelect['multi_select']['options'][0]['id'])->toBe('Legacy choice')
        ->and($legacyMultiSelect['multi_select']['options'][1]['id'])->toBe('existing-choice-id');
});

it('strips auto-next settings while the gated feature is disabled', function () {
    config(['formy.upstream_v2.auto_next' => false]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);
    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());
    $formData['settings'] = ['navigation_arrows' => true, 'auto_next' => false];

    $response = $this->postJson(route('open.forms.store'), $formData)->assertSuccessful();
    $createdForm = \App\Models\Forms\Form::findOrFail($response->json('form.id'));

    expect($createdForm->settings)->toMatchArray(['navigation_arrows' => true])
        ->not->toHaveKey('auto_next');
});

it('persists and validates auto-next settings while the gated feature is enabled', function () {
    config(['formy.upstream_v2.auto_next' => true]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);
    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());
    $formData['settings'] = ['auto_next' => false];

    $response = $this->postJson(route('open.forms.store'), $formData)->assertSuccessful();
    expect(\App\Models\Forms\Form::findOrFail($response->json('form.id'))->settings['auto_next'])->toBeFalse();

    $formData['settings']['auto_next'] = 'invalid';
    $this->postJson(route('open.forms.store'), $formData)
        ->assertUnprocessable()
        ->assertJsonValidationErrors('settings.auto_next');
});

it('rejects empty public forms on create and publish', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace, [
        'visibility' => 'public',
        'properties' => [],
    ]);
    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());

    $this->postJson(route('open.forms.store'), $formData)
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['properties']);

    $draft = $this->createForm($user, $workspace, [
        'visibility' => 'draft',
        'properties' => [],
    ]);
    $publishData = (new \App\Http\Resources\FormResource($draft))->toArray(request());
    $publishData['visibility'] = 'public';

    $this->putJson(route('open.forms.update', $draft), $publishData, ['If-Match' => $publishData['etag']])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['properties']);

    expect($draft->fresh()->visibility)->toBe('draft');
});

it('records and preserves the first public timestamp', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $publicForm = $this->makeForm($user, $workspace, ['visibility' => 'public']);
    $publicData = (new \App\Http\Resources\FormResource($publicForm))->toArray(request());

    $publicResponse = $this->postJson(route('open.forms.store'), $publicData)
        ->assertSuccessful();
    $createdPublicForm = \App\Models\Forms\Form::findOrFail($publicResponse->json('form.id'));

    expect($createdPublicForm->published_at)->not->toBeNull();

    $draft = $this->createForm($user, $workspace, [
        'visibility' => 'draft',
        'published_at' => null,
    ]);
    $publishData = (new \App\Http\Resources\FormResource($draft))->toArray(request());
    $publishData['visibility'] = 'public';

    $this->putJson(route('open.forms.update', $draft), $publishData, ['If-Match' => $publishData['etag']])
        ->assertSuccessful();

    $publishedAt = $draft->fresh()->published_at;
    expect($publishedAt)->not->toBeNull();

    $editData = (new \App\Http\Resources\FormResource($draft->fresh()))->toArray(request());
    $editData['title'] = 'Published form edited';

    $this->putJson(route('open.forms.update', $draft), $editData, ['If-Match' => $editData['etag']])
        ->assertSuccessful();

    expect($draft->fresh()->published_at?->equalTo($publishedAt))->toBeTrue();
});

it('can fetch forms', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    // Phase 4 dashboard wiring adds a top-level `counts` meta to the
    // paginated payload (alongside `data`/`meta`/`links`). The shape contract
    // is pinned by `Tests\Feature\Forms\DashboardListFilterTest`; here we
    // just verify the row data still matches the freshly-created form.
    $this->getJson(route('open.workspaces.forms.index', $workspace->id))
        ->assertSuccessful()
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('data.0.id', $form->id)
        ->assertJsonPath('data.0.title', $form->title);
});

it('returns lightweight form list without properties', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $response = $this->getJson(route('open.workspaces.forms.index', $workspace->id))
        ->assertSuccessful();

    // Verify expected FormListResource fields are present
    $response->assertJsonStructure([
        'data' => [
            '*' => [
                'id',
                'slug',
                'title',
                'visibility',
                'tags',
                'views_count',
                'submissions_count',
                'created_at',
                'updated_at',
                'last_edited_human',
                'closes_at',
                'is_closed',
                'max_submissions_count',
                'max_number_of_submissions_reached',
                'plan_tier',
                'workspace_id',
                'share_url',
            ],
        ],
    ]);

    // Verify heavy 'properties' field is NOT included (key optimization)
    $response->assertJsonMissingPath('data.0.properties');
    $response->assertJsonMissingPath('data.0.removed_properties');

    // Verify timestamps are ISO 8601 format
    $formData = $response->json('data.0');
    expect($formData['created_at'])->toMatch('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+\d{2}:\d{2}$/');
    expect($formData['updated_at'])->toMatch('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+\d{2}:\d{2}$/');
});

it('can fetch a form', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $response = $this->getJson(route('open.forms.show', $form->slug))
        ->assertSuccessful()
        ->assertJson([
            'id' => $form->id,
            'title' => $form->title
        ]);
});

it('preserves saved no_branding for owners before public response cleaning', function () {
    config()->set('app.self_hosted', true);
    Cache::flush();

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'no_branding' => true,
    ]);

    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());

    expect($formData['no_branding'])->toBeTrue();
});

it('does not leak workspace details on public form fetch', function () {
    $user = \App\Models\User::factory()->create();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $response = $this->getJson(route('forms.show', $form->slug))
        ->assertSuccessful()
        ->assertJsonPath('id', $form->id)
        ->assertJsonPath('workspace_id', $workspace->id)
        ->assertJsonPath('workspace.id', $workspace->id)
        ->assertJsonPath('workspace.max_file_size', $workspace->max_file_size / 1000000);

    $response->assertJsonMissingPath('workspace.users');
    $response->assertJsonMissingPath('workspace.is_admin');
    $response->assertJsonMissingPath('workspace.is_readonly');
    $response->assertJsonMissingPath('workspace.users_count');
});

it('can update a form', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $newFormData = $this->makeForm($user, $workspace);
    $form->fill((new \App\Http\Resources\FormResource($newFormData))->toArray(request()));

    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());

    $this->putJson(route('open.forms.update', $form->id), $formData, ['If-Match' => $formData['etag']])
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form updated.',
        ]);

    $this->assertDatabaseHas('forms', [
        'id' => $form->id,
        'title' => $form->title
    ]);
});

it('preserves safe strikethrough formatting in field help text', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());
    $formData['properties'][0]['help'] = '<p><s onclick="alert(1)">Unavailable option</s></p><script>alert(1)</script>';

    $this->putJson(route('open.forms.update', $form->id), $formData, ['If-Match' => $formData['etag']])
        ->assertSuccessful()
        ->assertJsonPath('form.properties.0.help', '<p><s>Unavailable option</s></p>');

    expect($form->fresh()->properties[0]['help'])
        ->toBe('<p><s>Unavailable option</s></p>')
        ->not->toContain('onclick')
        ->not->toContain('<script>');
});

it('truncates form titles longer than the database limit when updating a form', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());
    $formData['title'] = str_repeat('a', 300);

    $this->putJson(route('open.forms.update', $form->id), $formData, ['If-Match' => $formData['etag']])
        ->assertSuccessful()
        ->assertJsonPath('form.title', str_repeat('a', 255));

    $this->assertDatabaseHas('forms', [
        'id' => $form->id,
        'title' => str_repeat('a', 255),
    ]);
});

it('can regenerate a form url', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $newFormData = $this->makeForm($user, $workspace);
    $form->update([
        'title' => $newFormData->title,
    ]);
    $form->generateSlug();
    $newSlug = $form->slug;

    $regenerated = $this->putJson(route('open.forms.regenerate-link', [$form->id, 'uuid']), ['expected_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJson(function (AssertableJson $json) {
            return $json->where('type', 'success')
                ->where('form.slug', function ($value) {
                    if (!is_string($value) || (preg_match(
                        '/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/',
                        $value
                    ) !== 1)) {
                        return false;
                    }

                    return true;
                })
                ->etc();
        });

    $this->putJson(route('open.forms.regenerate-link', [$form->id, 'slug']), ['expected_revision' => $regenerated->json('form.definition_revision')])
        ->assertSuccessful()
        ->assertJson(function (AssertableJson $json) use ($newSlug) {
            return $json->where('type', 'success')
                ->where('form.slug', function ($slug) use ($newSlug) {
                    return substr($slug, 0, -6) == substr($newSlug, 0, -6);
                })
                ->etc();
        });
});

it('can duplicate a form', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $response = $this->postJson(route('open.forms.duplicate', $form->id), ['expected_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form successfully duplicated. You are now editing the duplicated version of the form.',
        ]);

    expect($user->forms()->count())->toBe(2);
    expect($workspace->forms()->count())->toBe(2);
    $this->assertDatabaseHas('forms', [
        'id' => $response->json('new_form.id'),
        'title' => 'Copy of ' . $form->title
    ]);
});

it('can delete a form', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->deleteJson(route('open.forms.destroy', $form->id), ['expected_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form was deleted.',
        ]);
    expect($user->forms()->count())->toBe(0);
    expect($workspace->forms()->count())->toBe(0);
});

it('can create form with dark mode', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'dark_mode' => 'dark',
    ]);
    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());

    $this->postJson(route('open.forms.store', $formData))
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form created.',
        ]);

    $this->getJson(route('forms.show', $form->slug))
        ->assertSuccessful()
        ->assertJson(function (AssertableJson $json) use ($form) {
            return $json->where('id', $form->id)
                ->where('dark_mode', 'dark')
                ->etc();
        });
});

it('can create form with custom scripts', function () {
    $user = $this->actingAsTrialingUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'custom_code' => "<script>console.log('Hello')</script>",
    ]);
    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());
    $this->postJson(route('open.forms.store', $formData))
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form successfully created, but some features you used are unavailable and will be disabled when sharing your form:',
            'form' => ['custom_code' => null]
        ]);

    $this->getJson(route('forms.show', $form->slug))
        ->assertSuccessful()->assertJson([
            'id' => $form->id,
            'title' => $form->title,
            'custom_code'  => null
        ]);
})->skip(true, 'Trialing custom script form cleaning disabled for now.');

it('can not set custom slug when not self hosted', function () {
    config(['app.self_hosted' => false]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);
    $form->slug = 'my-custom-slug-123';
    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());

    $response = $this->postJson(route('open.forms.store', $formData))
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form created.'
        ]);
    $this->assertNotEquals($response->json('form.slug'), 'my-custom-slug-123');
});

it('can set custom slug when self hosted', function () {
    config(['app.self_hosted' => true]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);
    $form->slug = 'my-custom-slug-123';
    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());

    $response = $this->postJson(route('open.forms.store', $formData))
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form created.'
        ]);
    $this->assertEquals($response->json('form.slug'), 'my-custom-slug-123');
});

it('rejects invalid custom slug format when self hosted', function () {
    config(['app.self_hosted' => true]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);
    $form->slug = 'Invalid Slug!@#';
    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());

    $this->postJson(route('open.forms.store', $formData))
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['slug']);
});

it('rejects duplicate custom slug when self hosted', function () {
    config(['app.self_hosted' => true]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    // Create first form with custom slug
    $form1 = $this->createForm($user, $workspace);
    $form1->update(['slug' => 'duplicate-slug']);

    // Try to create second form with same slug
    $form2 = $this->makeForm($user, $workspace);
    $form2->slug = $form1->slug;
    $formData = (new \App\Http\Resources\FormResource($form2))->toArray(request());

    $this->postJson(route('open.forms.store', $formData))
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['slug']);
});

it('allows empty custom slug when self hosted', function () {
    config(['app.self_hosted' => true]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);
    $form->slug = null;
    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());

    $this->postJson(route('open.forms.store', $formData))
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form created.',
        ]);
});

it('can update form with custom slug when self hosted', function () {
    config(['app.self_hosted' => true]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $form->slug = 'updated-custom-slug';
    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());

    $this->putJson(route('open.forms.update', $form->id), $formData, ['If-Match' => $formData['etag']])
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form updated.',
        ]);

    $this->assertDatabaseHas('forms', [
        'id' => $form->id,
        'slug' => 'updated-custom-slug'
    ]);
});

it('can create form with multi select min/max selection constraints', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);

    // Add multi_select field with min/max constraints
    $form->properties = array_merge($form->properties, [
        [
            'id' => 'multi_select_field',
            'name' => 'Multi Select Field',
            'type' => 'multi_select',
            'required' => true,
            'min_selection' => 2,
            'max_selection' => 4,
            'multi_select' => [
                'options' => [
                    ['id' => 'option1', 'name' => 'Option 1'],
                    ['id' => 'option2', 'name' => 'Option 2'],
                    ['id' => 'option3', 'name' => 'Option 3'],
                    ['id' => 'option4', 'name' => 'Option 4'],
                    ['id' => 'option5', 'name' => 'Option 5'],
                ]
            ]
        ]
    ]);

    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());

    $response = $this->postJson(route('open.forms.store', $formData))
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form created.',
        ]);

    // Verify the constraints are saved
    $createdForm = \App\Models\Forms\Form::find($response->json('form.id'));
    $multiSelectField = collect($createdForm->properties)->firstWhere('id', 'multi_select_field');

    expect($multiSelectField)->not->toBeNull('Multi select field should exist');
    expect($multiSelectField)->toHaveKey('min_selection');
    expect($multiSelectField)->toHaveKey('max_selection');
    expect($multiSelectField['min_selection'])->toBe('2');
    expect($multiSelectField['max_selection'])->toBe('4');
});

it('can update form with multi select min/max selection constraints', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    // Update form to add multi_select field with constraints
    $form->properties = array_merge($form->properties, [
        [
            'id' => 'updated_multi_select',
            'name' => 'Updated Multi Select',
            'type' => 'multi_select',
            'required' => false,
            'min_selection' => 1,
            'max_selection' => 3,
            'multi_select' => [
                'options' => [
                    ['id' => 'opt1', 'name' => 'Choice 1'],
                    ['id' => 'opt2', 'name' => 'Choice 2'],
                    ['id' => 'opt3', 'name' => 'Choice 3'],
                ]
            ]
        ]
    ]);

    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());

    $this->putJson(route('open.forms.update', $form->id), $formData, ['If-Match' => $formData['etag']])
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form updated.',
        ]);

    // Verify the constraints are updated correctly
    $form->refresh();
    $multiSelectField = collect($form->properties)->firstWhere('id', 'updated_multi_select');

    expect($multiSelectField['min_selection'])->toBe(1);
    expect($multiSelectField['max_selection'])->toBe(3);
});

it('validates min/max selection constraints format in form creation', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);

    // Add invalid constraints (negative min, zero max)
    $form->properties = array_merge($form->properties, [
        [
            'id' => 'invalid_field',
            'name' => 'Invalid Field',
            'type' => 'multi_select',
            'min_selection' => -1,  // Invalid: negative
            'max_selection' => 0,   // Invalid: zero
            'multi_select' => [
                'options' => [
                    ['id' => 'option1', 'name' => 'Option 1'],
                ]
            ]
        ]
    ]);

    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());

    $this->postJson(route('open.forms.store', $formData))
        ->assertUnprocessable()
        ->assertJsonValidationErrors([
            'properties.14.min_selection',
            'properties.14.max_selection'
        ]);
});

it('accepts hebrew as a supported form language', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);
    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());
    $formData['language'] = 'he';

    $this->postJson(route('open.forms.store', $formData))
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form created.',
        ]);

    $this->assertDatabaseHas('forms', [
        'workspace_id' => $workspace->id,
        'language' => 'he',
    ]);
});

it('rejects an unsupported form language', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);
    $formData = (new \App\Http\Resources\FormResource($form))->toArray(request());
    $formData['language'] = 'xx';

    $this->postJson(route('open.forms.store', $formData))
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['language']);
});
