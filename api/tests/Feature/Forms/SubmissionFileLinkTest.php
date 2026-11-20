<?php

use App\Models\Forms\FormSubmission;
use App\Service\Storage\FileUploadPathService;
use App\Service\Storage\FilenameUrlEncoder;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;

/**
 * The submissions table embeds short-lived signed file URLs. A dashboard tab
 * open longer than the TTL used to send the browser to a dead link that
 * rendered as raw JSON, so the table now re-mints a link on demand and the
 * API answers a browser navigation with a real page.
 */
function seedSubmissionFile($form): string
{
    $fileName = 'sign_' . Str::uuid()->toString() . '.png';
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, $fileName), 'png-bytes');

    $form->submissions()->create([
        'form_id' => $form->id,
        'data' => ['signature_field' => [$fileName]],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    return $fileName;
}

it('mints a fresh, working signed URL for a submission file', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    Storage::fake();
    $fileName = seedSubmissionFile($form);

    $response = $this->getJson(
        route('open.forms.submissions.file-link', $form->id) . '?name=' . urlencode($fileName)
    );

    $response->assertSuccessful()
        ->assertJsonStructure(['url', 'expires_in']);

    // The minted URL must actually work.
    $this->get($response->json('url'))->assertOk();
});

it('accepts the base64url-encoded filename the listing hands out', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    Storage::fake();
    $fileName = seedSubmissionFile($form);

    $response = $this->getJson(
        route('open.forms.submissions.file-link', $form->id)
        . '?name=' . urlencode(FilenameUrlEncoder::encode($fileName))
    );

    $response->assertSuccessful();
    $this->get($response->json('url'))->assertOk();
});

it('returns 404 for a file that does not belong to the form', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    Storage::fake();

    $this->getJson(route('open.forms.submissions.file-link', $form->id) . '?name=nope.png')
        ->assertNotFound();
});

it('rejects a filename that tries to escape the form directory', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    Storage::fake();

    $this->getJson(
        route('open.forms.submissions.file-link', $form->id) . '?name=' . urlencode('../../.env')
    )->assertNotFound();
});

it('does not let another user mint links for a form they cannot view', function () {
    $owner = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);

    Storage::fake();
    $fileName = seedSubmissionFile($form);

    $this->actingAsGuest();
    $this->actingAsUser();

    $this->getJson(
        route('open.forms.submissions.file-link', $form->id) . '?name=' . urlencode($fileName)
    )->assertForbidden();
});

it('requires authentication', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    Storage::fake();
    $fileName = seedSubmissionFile($form);

    $this->actingAsGuest();

    $this->getJson(
        route('open.forms.submissions.file-link', $form->id) . '?name=' . urlencode($fileName)
    )->assertUnauthorized();
});

it('handles filenames with special characters', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    Storage::fake();
    $fileName = "John's-report-(Q1)_" . Str::uuid()->toString() . '.pdf';
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, $fileName), 'pdf');

    $response = $this->getJson(
        route('open.forms.submissions.file-link', $form->id) . '?name=' . urlencode($fileName)
    );

    $response->assertSuccessful();
    $this->get($response->json('url'))->assertOk();
});

it('renders an HTML page (not raw JSON) when a browser opens an expired file link', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    Storage::fake();
    $fileName = seedSubmissionFile($form);

    $expiredUrl = URL::temporarySignedRoute(
        'open.forms.submissions.file',
        now()->subMinute(),
        [$form->id, FilenameUrlEncoder::encode($fileName)]
    );

    $response = $this->get($expiredUrl, ['Accept' => 'text/html,application/xhtml+xml']);

    $response->assertForbidden();
    expect($response->headers->get('Content-Type'))->toContain('text/html');
    $response->assertSee(trans('messages.http.invalid_signature_title'));
    $response->assertDontSee('{"message"', false);
});

it('still answers API clients with JSON for an expired file link', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    Storage::fake();
    $fileName = seedSubmissionFile($form);

    $expiredUrl = URL::temporarySignedRoute(
        'open.forms.submissions.file',
        now()->subMinute(),
        [$form->id, FilenameUrlEncoder::encode($fileName)]
    );

    $this->getJson($expiredUrl)
        ->assertForbidden()
        ->assertJson(['message' => trans('messages.http.invalid_signature')]);
});
