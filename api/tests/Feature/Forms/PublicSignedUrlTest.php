<?php

use App\Models\Forms\FormSubmission;
use App\Service\Storage\FilenameUrlEncoder;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;

/**
 * The links we hand out publicly — submission files, PDFs, temporary local-disk
 * downloads — are signed over the *relative* URL so they survive a host that
 * changes between minting and clicking. That is the whole point of the
 * `publicSignedRoute` macros and the `signed.public` middleware.
 *
 * @see \App\Providers\AppServiceProvider::registerPublicSignedUrlMacros()
 * @see \App\Http\Middleware\ValidatePublicSignature
 */
afterEach(function () {
    URL::forceRootUrl(null);
});

function relativeOf(string $url): string
{
    $query = parse_url($url, PHP_URL_QUERY);

    return parse_url($url, PHP_URL_PATH) . ($query ? '?' . $query : '');
}

function storeSubmissionFile($form, string $fileName): void
{
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, $fileName), 'hello');

    $form->submissions()->create([
        'form_id' => $form->id,
        'data' => ['files_field' => [$fileName]],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
}

it('mints a link whose signature does not depend on the host', function () {
    $url = URL::publicSignedRoute('open.forms.submissions.file', [1, 'a.pdf']);

    $request = Request::create('https://somewhere-else.example' . relativeOf($url));

    expect(URL::hasValidSignature($request, false))->toBeTrue()
        ->and(URL::hasValidSignature($request, true))->toBeFalse();
});

it('keeps the origin the caller is already on so a custom domain stays white-labelled', function () {
    config(['app.url' => 'https://canonical.example.com']);
    URL::forceRootUrl('https://forms.customer.co.il');

    $url = URL::publicSignedRoute('open.forms.submissions.file', [1, 'a.pdf']);

    expect(parse_url($url, PHP_URL_HOST))->toBe('forms.customer.co.il');
});

it('falls back to the app url the way a queued job with no request would', function () {
    config(['app.url' => 'https://canonical.example.com']);
    URL::forceRootUrl('https://canonical.example.com');

    $url = URL::temporaryPublicSignedRoute(
        'open.forms.submissions.pdf',
        now()->addMinute(),
        ['form' => 1, 'submission' => 2]
    );

    expect(parse_url($url, PHP_URL_HOST))->toBe('canonical.example.com');
});

it('does not double-encode a filename that already went through the encoder', function () {
    $encoded = FilenameUrlEncoder::encode('דוח סופי (1).pdf');

    $url = URL::publicSignedRoute('open.forms.submissions.file', [1, $encoded]);

    expect($url)->not->toContain('%25');
});

it('carries the expiry through the temporary variant', function () {
    $url = URL::temporaryPublicSignedRoute(
        'open.forms.submissions.file',
        now()->addMinutes(5),
        [1, 'a.pdf']
    );

    expect($url)->toContain('expires=');
});

it('serves a file even when a proxy rewrites the host between minting and clicking', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    Storage::fake();
    $fileName = 'proxied_' . uniqid() . '.txt';
    storeSubmissionFile($form, $fileName);

    $url = URL::temporaryPublicSignedRoute(
        'open.forms.submissions.file',
        now()->addMinutes(5),
        [$form->id, FilenameUrlEncoder::encode($fileName)]
    );

    // A signature minted for one host, presented on another: exactly what a
    // reverse proxy or a Docker network does. Before relative signing this 403'd.
    $this->get(relativeOf($url), ['Host' => 'internal-container.local'])->assertOk();
});

it('still rejects a link whose parameters were edited', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $url = URL::temporaryPublicSignedRoute(
        'open.forms.submissions.file',
        now()->addMinutes(5),
        [$form->id, FilenameUrlEncoder::encode('mine.pdf')]
    );

    $tampered = str_replace(
        FilenameUrlEncoder::encode('mine.pdf'),
        FilenameUrlEncoder::encode('yours.pdf'),
        relativeOf($url)
    );

    $this->get($tampered)->assertStatus(403);
});

it('still rejects a link whose expiry has passed', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $url = URL::temporaryPublicSignedRoute(
        'open.forms.submissions.file',
        now()->addMinutes(5),
        [$form->id, FilenameUrlEncoder::encode('mine.pdf')]
    );

    $this->travel(6)->minutes();

    $this->get(relativeOf($url))->assertStatus(403);
});

it('honours a link that was signed the old absolute way', function () {
    // Non-expiring file links are already sitting in webhook payloads and
    // exported spreadsheets. Tightening to relative-only would break them all.
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    Storage::fake();
    $fileName = 'legacy_' . uniqid() . '.txt';
    storeSubmissionFile($form, $fileName);

    $url = URL::temporarySignedRoute(
        'open.forms.submissions.file',
        now()->addMinutes(5),
        [$form->id, FilenameUrlEncoder::encode($fileName)]
    );

    $this->get(relativeOf($url))->assertOk();
});

it('lets a temporary local-disk download past the signature check behind a rewritten host', function () {
    $url = URL::temporaryPublicSignedRoute(
        'local.temp',
        now()->addMinutes(5),
        ['path' => 'nested/dir/file.txt']
    );

    // Not found is fine — what matters is that the signature check let it past.
    expect($this->get(relativeOf($url), ['Host' => 'internal-container.local'])->getStatusCode())
        ->not->toBe(401);
});
