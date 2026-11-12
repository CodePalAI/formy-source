<?php

use App\Http\Resources\FormResource;
use App\Models\Forms\Form;
use Illuminate\Support\Str;

/**
 * Option images are additionally gated on the `file_upload` plan feature, so
 * every "flag on" expectation here needs a workspace that actually has it.
 */
function grantOptionImagePlan($user): void
{
    $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => Str::random(),
        'status' => 'active',
    ]);
    $user->flush();
}

function withUpstreamV2FieldMetadata(array $properties): array
{
    return collect($properties)->map(function ($property) {
        if (($property['type'] ?? null) === 'text') {
            $property['input_mask'] = '(999) 999-9999';
            $property['slot_char'] = '_';
        }

        if (($property['type'] ?? null) === 'select') {
            $property['option_display_mode'] = 'text_and_image';
            $property['option_image_size'] = 'md';
            $property['select']['options'] = collect($property['select']['options'])
                ->map(fn ($option) => [...$option, 'image' => 'https://example.com/option.png'])
                ->all();
        }

        return $property;
    })->all();
}

it('strips input-mask and option-image metadata while their flags are disabled', function () {
    config([
        'formy.upstream_v2.input_masks' => false,
        'formy.upstream_v2.select_option_images' => false,
    ]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);
    $form->properties = withUpstreamV2FieldMetadata($form->properties);

    $payload = (new FormResource($form))->toArray(request());
    $response = $this->postJson(route('open.forms.store'), $payload)->assertSuccessful();
    $created = Form::findOrFail($response->json('form.id'));
    $text = collect($created->properties)->firstWhere('type', 'text');
    $select = collect($created->properties)->firstWhere('type', 'select');

    expect($text)->not->toHaveKeys(['input_mask', 'slot_char'])
        ->and($select)->not->toHaveKeys(['option_display_mode', 'option_image_size'])
        ->and(collect($select['select']['options'])->every(fn ($option) => ! array_key_exists('image', $option)))->toBeTrue();
});

it('preserves valid V2 field metadata and rejects invalid masks while enabled', function () {
    config([
        'formy.upstream_v2.input_masks' => true,
        'formy.upstream_v2.select_option_images' => true,
    ]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    grantOptionImagePlan($user);
    $form = $this->makeForm($user, $workspace);
    $form->properties = withUpstreamV2FieldMetadata($form->properties);
    $payload = (new FormResource($form))->toArray(request());

    $response = $this->postJson(route('open.forms.store'), $payload)->assertSuccessful();
    $created = Form::findOrFail($response->json('form.id'));
    $text = collect($created->properties)->firstWhere('type', 'text');
    $select = collect($created->properties)->firstWhere('type', 'select');

    expect($text['input_mask'])->toBe('(999) 999-9999')
        ->and($text['slot_char'])->toBe('_')
        ->and($select['option_display_mode'])->toBe('text_and_image')
        ->and($select['option_image_size'])->toBe('md')
        ->and($select['select']['options'][0]['image'])->toBe('https://example.com/option.png');

    $payload['properties'] = collect($payload['properties'])->map(function ($property) {
        if (($property['type'] ?? null) === 'text') {
            $property['input_mask'] = '<script>';
        }

        return $property;
    })->all();

    $this->postJson(route('open.forms.store'), $payload)
        ->assertUnprocessable()
        ->assertJsonValidationErrors('properties');
});

it('enforces respondent masks only while the input-mask flag is enabled', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $textId = collect($form->properties)->firstWhere('type', 'text')['id'];
    $properties = collect($form->properties)->map(function ($property) use ($textId) {
        if (($property['id'] ?? null) === $textId) {
            $property['input_mask'] = '(999) 999-9999';
        }

        return $property;
    })->all();
    $form->update(['properties' => $properties]);
    $text = collect($properties)->firstWhere('id', $textId);

    config(['formy.upstream_v2.input_masks' => false]);
    $offPayload = $this->generateFormSubmissionData($form, [$text['id'] => '1234567890']);
    $this->postJson(route('forms.answer', $form->slug), $offPayload)->assertSuccessful();

    config(['formy.upstream_v2.input_masks' => true]);
    $this->postJson(route('forms.answer', $form->slug), $offPayload)
        ->assertUnprocessable()
        ->assertJsonValidationErrors($text['id']);

    $onPayload = $this->generateFormSubmissionData($form, [$text['id'] => '(123) 456-7890']);
    $this->postJson(route('forms.answer', $form->slug), $onPayload)->assertSuccessful();
});

it('strips option images for workspaces without the file_upload plan feature even while the flag is on', function () {
    config([
        'formy.upstream_v2.input_masks' => true,
        'formy.upstream_v2.select_option_images' => true,
    ]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);
    $form->properties = withUpstreamV2FieldMetadata($form->properties);
    $payload = (new FormResource($form))->toArray(request());

    $response = $this->postJson(route('open.forms.store'), $payload)->assertSuccessful();
    $created = Form::findOrFail($response->json('form.id'));
    $text = collect($created->properties)->firstWhere('type', 'text');
    $select = collect($created->properties)->firstWhere('type', 'select');

    // The mask is not plan-gated, so it survives; the images do not.
    expect($text['input_mask'])->toBe('(999) 999-9999')
        ->and($select)->not->toHaveKeys(['option_display_mode', 'option_image_size'])
        ->and(collect($select['select']['options'])->every(fn ($option) => ! array_key_exists('image', $option)))->toBeTrue();

    // The gate reuses the existing `file_upload` plan key so client and server
    // share one source of truth and the upsell resolves to the right tier.
    $codes = collect($response->json('plan_strip_warnings'))->pluck('code')->all();
    expect($codes)->toContain('file_upload');
});
