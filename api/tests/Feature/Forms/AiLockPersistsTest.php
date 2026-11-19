<?php

use Illuminate\Support\Str;

/**
 * The AI lock is a property on the block, and `FormChatEditor` refuses to touch
 * a block carrying it. Both halves were already true and tested. What was never
 * checked is the join between them: that the flag an author sets in the panel
 * survives a save and comes back on the block it was set on.
 *
 * It matters most for layout blocks. The lock's own help text names terms of
 * service, privacy policy and signature declaration as what it is for, and all
 * three are `nf-text`. Until the toggle was added to `BlockOptions.vue` no
 * interface could set the flag on one, so nothing had ever written an
 * `ai_locked` layout block through the update endpoint.
 */
function formWithBlock(array $block): array
{
    return [
        array_merge([
            'id' => (string) Str::uuid(),
            'width' => 'full',
        ], $block),
    ];
}

it('keeps the AI lock on a layout block through a save', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $properties = formWithBlock([
        'name' => 'תנאי השירות',
        'type' => 'nf-text',
        'content' => '<p>ההתקשרות כפופה להסכם ותנאי השירות המלאים.</p>',
        'ai_locked' => true,
    ]);

    $this->putJson(route('open.forms.update', $form->id), array_merge(formDefinitionWriteData($form), [
        'properties' => $properties,
    ]))->assertSuccessful();

    $saved = $form->fresh()->properties;

    expect($saved)->toHaveCount(1)
        ->and($saved[0]['type'])->toBe('nf-text')
        ->and($saved[0]['ai_locked'])->toBeTrue();
});

it('lets the lock be taken off again', function () {
    // A one-way switch would be its own bug: an owner who locks the wrong block
    // has to be able to undo it without deleting and rebuilding the block.
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $locked = formWithBlock([
        'name' => 'מדיניות פרטיות',
        'type' => 'nf-text',
        'content' => '<p>מדיניות הפרטיות המלאה.</p>',
        'ai_locked' => true,
    ]);

    $this->putJson(route('open.forms.update', $form->id), array_merge(formDefinitionWriteData($form), [
        'properties' => $locked,
    ]))->assertSuccessful();

    $unlocked = $locked;
    $unlocked[0]['ai_locked'] = false;

    $this->putJson(route('open.forms.update', $form->id), array_merge(formDefinitionWriteData($form->fresh()), [
        'properties' => $unlocked,
    ]))->assertSuccessful();

    expect($form->fresh()->properties[0]['ai_locked'])->toBeFalse();
});

it('keeps the lock on an input field too, which is where it started', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $properties = formWithBlock([
        'name' => 'אישור תנאי השירות',
        'type' => 'checkbox',
        'required' => true,
        'ai_locked' => true,
    ]);

    $this->putJson(route('open.forms.update', $form->id), array_merge(formDefinitionWriteData($form), [
        'properties' => $properties,
    ]))->assertSuccessful();

    expect($form->fresh()->properties[0]['ai_locked'])->toBeTrue();
});
