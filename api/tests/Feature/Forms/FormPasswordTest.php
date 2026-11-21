<?php

use Illuminate\Testing\Fluent\AssertableJson;

beforeEach(function () {
    $this->password = '12345';
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $this->form = $this->createForm($user, $workspace, [
        'password' => $this->password,
    ]);
    $this->formData = $this->generateFormSubmissionData($this->form);
});

it('can allow form owner to access and submit form without password', function () {
    // As Form Owner so can access form without password
    $this->getJson(route('forms.show', $this->form->slug))
        ->assertSuccessful()
        ->assertJson(function (AssertableJson $json) {
            return $json->where('id', $this->form->id)
                ->where('has_password', true)
                ->where('is_password_protected', false)
                ->etc();
        });

    // As Form Owner so can submit form without password
    $this->postJson(route('forms.answer', $this->form->slug), $this->formData + ['expected_form_revision' => $this->form->definition_revision])
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission accepted for processing.',
            'processing_status' => 'accepted',
        ]);
});

it('can not access form without password for guest user', function () {
    $this->actingAsGuest();

    $this->getJson(route('forms.show', $this->form->slug))
        ->assertSuccessful()
        ->assertJson(function (AssertableJson $json) {
            return $json->where('id', $this->form->id)
                ->where('has_password', true)
                ->where('is_password_protected', true)
                ->etc();
        });
});

it('keeps the protected form canonical on its custom domain', function () {
    $this->form->update(['custom_domain' => 'forms.example.test']);
    $this->actingAsGuest();

    $this->getJson(route('forms.show', $this->form->slug))
        ->assertSuccessful()
        ->assertJsonPath('is_password_protected', true)
        ->assertJsonPath('custom_domain', 'forms.example.test')
        ->assertJsonPath('share_url', 'https://forms.example.test/forms/' . $this->form->slug);
});

it('can not submit form without password for guest user', function () {
    $this->actingAsGuest();

    $this->postJson(route('forms.answer', $this->form->slug), $this->formData + ['expected_form_revision' => $this->form->definition_revision])
        ->assertStatus(403)
        ->assertJson([
            'status' => 'Unauthorized',
            'message' => 'הטופס מוגן.',
        ]);
});

it('can not submit form with wrong password for guest user', function () {
    $this->actingAsGuest();

    $this->withHeaders(['form-password' => hash('sha256', 'WRONGPASSWORD')])
        ->postJson(route('forms.answer', $this->form->slug), $this->formData + ['expected_form_revision' => $this->form->definition_revision])
        ->assertStatus(403)
        ->assertJson([
            'status' => 'Unauthorized',
            'message' => 'הטופס מוגן.',
        ]);
});

it('can access form with right password for guest user', function () {
    $this->actingAsGuest();

    $this->withHeaders(['form-password' => hash('sha256', $this->password)])
        ->getJson(route('forms.show', $this->form->slug))
        ->assertSuccessful()
        ->assertJson(function (AssertableJson $json) {
            return $json->where('id', $this->form->id)
                ->where('has_password', true)
                ->where('is_password_protected', false)
                ->etc();
        });
});

it('can submit form with right password for guest user', function () {
    $this->actingAsGuest();

    $this->withHeaders(['form-password' => hash('sha256', $this->password)])
        ->postJson(route('forms.answer', $this->form->slug), $this->formData + ['expected_form_revision' => $this->form->definition_revision])
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission accepted for processing.',
            'processing_status' => 'accepted',
        ]);
});
