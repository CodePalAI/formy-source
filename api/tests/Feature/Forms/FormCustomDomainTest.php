<?php

use App\Http\Resources\FormResource;
use App\Models\Forms\Form;

/*
 * A form's custom domain counts only when custom domains are on and the form's
 * workspace has that domain connected. Only then does the public form carry
 * the owner's code blocks.
 */

function connectFormCustomDomain($workspace, string $domain = 'forms.example.com'): void
{
    config()->set('custom-domains.enabled', true);
    $workspace->forceFill(['custom_domains' => [$domain]])->save();
}

function formCustomDomainCodeBlock(): array
{
    return ['id' => 'code1', 'name' => 'Code', 'type' => 'nf-code', 'content' => '<p>owner code</p>'];
}

beforeEach(function () {
    config()->set('app.self_hosted', false);
    config()->set('opnform.custom_code.enable_self_hosted', false);
});

describe('saving a custom domain', function () {
    it('refuses a domain the workspace has not connected, or while custom domains are off', function (bool $enabled, array $connected) {
        config()->set('custom-domains.enabled', $enabled);
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        $workspace->forceFill(['custom_domains' => $connected])->save();
        $form = $this->makeForm($user, $workspace, ['custom_domain' => 'attacker.example']);

        $response = $this->postJson(route('open.forms.store', (new FormResource($form))->toArray(request())))
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['custom_domain']);

        expect($response->json('errors')['custom_domain'][0])->toBe(trans('validation.form_custom_domain.not_connected'));
    })->with([
        'another domain' => [true, ['forms.example.com']],
        'no domains' => [true, []],
        'custom domains off' => [false, ['attacker.example']],
    ]);

    it('accepts a domain the workspace has connected', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        connectFormCustomDomain($workspace);
        $form = $this->makeForm($user, $workspace, ['custom_domain' => 'forms.example.com']);

        $response = $this->postJson(route('open.forms.store', (new FormResource($form))->toArray(request())))
            ->assertSuccessful();

        expect(Form::find($response->json('form.id'))->custom_domain)->toBe('forms.example.com');
    });

    it('lets go of a stored domain that is no longer served, without blocking other edits', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace, ['custom_domain' => 'attacker.example']);

        $form->title = 'A new title';
        $data = (new FormResource($form))->toArray(request());
        $this->putJson(route('open.forms.update', $form->id), $data, ['If-Match' => $data['etag']])
            ->assertSuccessful();

        $form->refresh();
        expect($form->title)->toBe('A new title')
            ->and($form->custom_domain)->toBeNull();
    });

    it('does not store a code block on a form whose stored domain is no longer served', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace, ['custom_domain' => 'attacker.example']);

        $form->properties = array_merge($form->properties, [formCustomDomainCodeBlock()]);
        $data = (new FormResource($form))->toArray(request());
        $this->putJson(route('open.forms.update', $form->id), $data, ['If-Match' => $data['etag']])
            ->assertSuccessful();

        expect(collect($form->fresh()->properties)->pluck('type'))->not->toContain('nf-code');
    });
});

describe('copies and moves', function () {
    it('does not carry a domain the workspace does not serve into a copy', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace, ['custom_domain' => 'attacker.example']);

        $copyId = $this->postJson(route('open.forms.duplicate', $form->id), [
            'expected_revision' => $form->definition_revision,
        ])->assertSuccessful()->json('new_form.id');

        expect(Form::findOrFail($copyId)->custom_domain)->toBeNull();
    });

    it('keeps a served domain on a copy in the same workspace', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        connectFormCustomDomain($workspace);
        $form = $this->createForm($user, $workspace, ['custom_domain' => 'forms.example.com']);

        $copyId = $this->postJson(route('open.forms.duplicate', $form->id), [
            'expected_revision' => $form->definition_revision,
        ])->assertSuccessful()->json('new_form.id');

        expect(Form::findOrFail($copyId)->custom_domain)->toBe('forms.example.com');
    });

    it('lets go of the domain when the form moves to a workspace that does not serve it', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        connectFormCustomDomain($workspace);
        $form = $this->createForm($user, $workspace, ['custom_domain' => 'forms.example.com']);
        $destination = $this->createUserWorkspace($user);

        $this->postJson(route('open.forms.workspace.update', [$form, $destination]), [
            'expected_revision' => $form->definition_revision,
        ])->assertSuccessful();

        expect($form->fresh()->custom_domain)->toBeNull();
    });
});

describe('the public form', function () {
    it('carries the code block only for a domain the workspace serves', function (bool $enabled, ?string $connected, bool $kept) {
        config()->set('custom-domains.enabled', $enabled);
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        $workspace->forceFill(['custom_domains' => $connected ? [$connected] : []])->save();
        $form = $this->createForm($user, $workspace, ['custom_domain' => 'forms.example.com', 'visibility' => 'public']);
        $form->properties = array_merge($form->properties, [formCustomDomainCodeBlock()]);
        $form->save();
        $this->actingAsGuest();

        $types = collect($this->getJson(route('forms.show', $form->slug))->assertSuccessful()->json('properties'))->pluck('type');

        expect($types->contains('nf-code'))->toBe($kept);
    })->with([
        'served' => [true, 'forms.example.com', true],
        'not connected to the workspace' => [true, null, false],
        'custom domains off' => [false, 'forms.example.com', false],
    ]);
});

describe('the custom domain middleware', function () {
    it('refuses a custom host no workspace has', function () {
        config()->set('custom-domains.enabled', true);
        $this->getJson('/forms/anything', ['x-custom-domain' => 'unknown.example.test'])
            ->assertStatus(420)->assertJsonPath('error', 'invalid_domain');
    });
});

it('reports custom code as off on the hosted service, whatever the environment says', function () {
    config()->set('app.self_hosted', true);
    config()->set('opnform.custom_code.enable_self_hosted', true);
    config()->set('formy.allow_public_registration', true);

    expect(\App\Service\Forms\FormCustomDomainPolicy::selfHostedRunsCustomCode())->toBeFalse();
    $this->getJson(route('content.feature-flags'))->assertOk()->assertJsonPath('custom_code.enable_self_hosted', false);
});
