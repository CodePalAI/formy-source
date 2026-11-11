<?php

/**
 * A draft's public link says "not published yet", not "deleted".
 *
 * It stays a 404 — there is nothing to fill and nothing to index — but carries
 * a code the page can read. Only someone who can edit the form is told more
 * than that code; a respondent must not learn the title or anything inside it.
 */
function draftScenario(object $test, string $visibility = 'draft'): array
{
    $owner = $test->createUser();
    $workspace = $test->createUserWorkspace($owner);
    $form = $test->createForm($owner, $workspace, [
        'title' => 'Secret draft title',
        'visibility' => $visibility,
    ]);

    return [$owner, $workspace, $form];
}

it('tells an anonymous visitor a draft is not published, and nothing else', function () {
    [, , $form] = draftScenario($this);
    $this->actingAsGuest();

    $response = $this->getJson(route('forms.show', $form->slug))
        ->assertNotFound()
        ->assertJson([
            'code' => 'form_not_published',
            'can_edit' => false,
        ]);

    expect($response->json())->not->toHaveKeys(['slug', 'title', 'properties', 'id']);
    expect($response->getContent())->not->toContain('Secret draft title');
});

it('lets the owner of a draft know they can publish it', function () {
    [$owner, , $form] = draftScenario($this);
    $this->actingAsUser($owner);

    $this->getJson(route('forms.show', $form->slug))
        ->assertNotFound()
        ->assertJson([
            'code' => 'form_not_published',
            'can_edit' => true,
            'slug' => $form->slug,
        ])
        ->assertJsonMissingPath('title')
        ->assertJsonMissingPath('properties');
});

it('does not offer publishing to a logged-in user outside the workspace', function () {
    [, , $form] = draftScenario($this);
    $this->actingAsUser($this->createUser());

    $response = $this->getJson(route('forms.show', $form->slug))
        ->assertNotFound()
        ->assertJson([
            'code' => 'form_not_published',
            'can_edit' => false,
        ]);

    expect($response->json())->not->toHaveKey('slug');
});

it('does not offer publishing to a read-only member of the workspace', function () {
    [, $workspace, $form] = draftScenario($this);
    $readonly = $this->createUser();
    $workspace->users()->attach($readonly, ['role' => 'readonly']);
    $this->actingAsUser($readonly);

    $this->getJson(route('forms.show', $form->slug))
        ->assertNotFound()
        ->assertJson(['code' => 'form_not_published', 'can_edit' => false])
        ->assertJsonMissingPath('slug');
});

it('still serves public and closed forms', function (string $visibility) {
    [, , $form] = draftScenario($this, $visibility);
    $this->actingAsGuest();

    $this->getJson(route('forms.show', $form->slug))
        ->assertOk()
        ->assertJsonPath('slug', $form->slug);
})->with(['public', 'closed']);

it('keeps an unknown form a plain 404 without the draft code', function () {
    $this->actingAsGuest();

    $this->getJson(route('forms.show', 'no-such-form'))
        ->assertNotFound()
        ->assertJsonMissingPath('code');
});
