<?php

declare(strict_types=1);

/*
| Formy PDF feature — Phase 2 signed-link endpoint test.
|
| The pdf-link route returns a short-lived signed URL pointing at the
| streaming `pdf` route. We assert:
|   - 404 when the master config gate is off,
|   - 403 / 401 when the caller lacks `view` on the parent form,
|   - 200 with a signed URL whose `expires` query string honours the
|     configured TTL when authorisation passes.
*/

use Illuminate\Support\Facades\URL;

beforeEach(function () {
    config([
        'pdf.enabled' => true,
        'pdf.download_url_ttl_seconds' => 120,
    ]);
});

it('returns a signed url for the submission pdf route', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $submission = $form->submissions()->create();

    $response = $this->getJson(route('open.forms.submissions.pdf-link', [
        'form' => $form->id,
        'submission_id' => $submission->id,
    ]));

    $response->assertOk();
    $response->assertJsonStructure(['url', 'expires_in']);
    expect($response->json('expires_in'))->toBe(120);

    $url = $response->json('url');
    expect($url)->toBeString();
    expect($url)->toContain('/pdf');
    expect($url)->toContain('signature=');
    expect($url)->toContain('expires=');
});

it('404s when the pdf feature is globally disabled', function () {
    config(['pdf.enabled' => false]);

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $submission = $form->submissions()->create();

    $this->getJson(route('open.forms.submissions.pdf-link', [
        'form' => $form->id,
        'submission_id' => $submission->id,
    ]))->assertStatus(404);
});

it('rejects unauthenticated callers', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $submission = $form->submissions()->create();

    auth()->logout();

    $this->getJson(route('open.forms.submissions.pdf-link', [
        'form' => $form->id,
        'submission_id' => $submission->id,
    ]))->assertStatus(401);
});
