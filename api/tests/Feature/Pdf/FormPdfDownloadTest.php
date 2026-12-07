<?php

declare(strict_types=1);

/*
| Formy — blank-form PDF download.
|
| "הורדת PDF" in the editor used to open the browser print dialog. These
| endpoints make it produce a real file, using the same two-step shape as the
| submission PDF: an authenticated call mints a short-lived signed URL, and the
| browser follows it as a plain download.
|
| The renderer is stubbed throughout: the point of these tests is the routing,
| authorisation and response shape, not Chromium.
*/

use App\Services\Pdf\PdfDriver;
use App\Services\Pdf\SubmissionPdfRenderer;
use Illuminate\Support\Facades\URL;

beforeEach(function () {
    config([
        'pdf.enabled' => true,
        'pdf.form_download_url_ttl_seconds' => 120,
    ]);

    bindCapablePdfDriver();
});

/**
 * The test environment binds `NullPdfDriver`, which reports that it cannot
 * render — and the endpoints refuse to serve a blank stub as if it were the
 * user's form. Every test below is about routing and response shape, so they
 * run against a driver that claims it can. `refuses to mint a url when no real
 * renderer is available` covers the other side.
 */
function bindCapablePdfDriver(bool $capable = true): void
{
    app()->instance(PdfDriver::class, new class ($capable) implements PdfDriver {
        public function __construct(private readonly bool $capable)
        {
        }

        public function producesRealPdfs(): bool
        {
            return $this->capable;
        }

        public function htmlToPdf(string $html): string
        {
            return "%PDF-1.4\nstub\n%%EOF";
        }
    });
}

/**
 * Bind a Mockery double for the renderer. The production class is `final`, so
 * an anonymous subclass is not an option.
 */
function bindFormPdfRenderer(string $bytes = "%PDF-1.4\nblank\n%%EOF"): \Mockery\MockInterface
{
    /** @var \Mockery\MockInterface $mock */
    $mock = Mockery::mock(SubmissionPdfRenderer::class);
    $mock->shouldReceive('renderForm')->andReturn($bytes);
    app()->instance(SubmissionPdfRenderer::class, $mock);

    return $mock;
}

it('returns a signed url for the blank form pdf route', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $response = $this->getJson(route('open.forms.pdf-link', ['form' => $form->id]));

    $response->assertOk();
    $response->assertJsonStructure(['url', 'expires_in']);
    expect($response->json('expires_in'))->toBe(120);

    $url = $response->json('url');
    expect($url)->toBeString();
    expect($url)->toContain('/pdf');
    expect($url)->toContain('signature=');
    expect($url)->toContain('expires=');
});

it('404s the link endpoint when the pdf feature is globally disabled', function () {
    config(['pdf.enabled' => false]);

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->getJson(route('open.forms.pdf-link', ['form' => $form->id]))->assertStatus(404);
});

it('rejects unauthenticated callers on the link endpoint', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    auth()->logout();

    $this->getJson(route('open.forms.pdf-link', ['form' => $form->id]))->assertStatus(401);
});

it('streams a pdf attachment from a signed url', function () {
    bindFormPdfRenderer("%PDF-1.4\ncanned\n%%EOF");

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $form->update(['title' => 'טופס בקשה']);

    $url = URL::temporarySignedRoute('open.forms.pdf', now()->addMinutes(2), ['form' => $form->id]);

    $response = $this->get($url);

    $response->assertOk();
    expect($response->headers->get('content-type'))->toContain('application/pdf');

    // The Hebrew title has to survive as the filename, which means the UTF-8
    // `filename*` parameter, not the ASCII `filename` one. Symfony emits the
    // charset token lower-cased, so compare case-insensitively.
    $disposition = (string) $response->headers->get('content-disposition');
    expect($disposition)->toStartWith('attachment;');
    expect(strtolower($disposition))
        ->toContain(strtolower("filename*=utf-8''" . rawurlencode('טופס בקשה.pdf')));

    // And a usable ASCII fallback beside it, for clients that ignore
    // `filename*`. This is the one part Laravel's own `streamDownload` naming
    // would not guarantee — which is why the name argument is passed as null
    // and this header is set by hand. If someone reinstates the name argument,
    // this is what breaks.
    //
    // Hebrew transliterates to nothing, so the fallback must not collapse to a
    // bare `.pdf` — a file called `.pdf` is hidden on macOS and Linux and
    // nameless everywhere else. Symfony only quotes when it has to, so the
    // value is matched unquoted.
    expect($disposition)->toMatch('/filename=[\x21-\x7e]+\.pdf/');
    expect($disposition)->not->toMatch('/filename="?\.pdf/');
    expect($disposition)->not->toContain('filename=""');

    // A blank form changes whenever its author edits it, so no copy of it is
    // ever safe to cache.
    expect((string) $response->headers->get('cache-control'))->toContain('no-store');

    expect($response->streamedContent())->toBe("%PDF-1.4\ncanned\n%%EOF");
});

it('rejects an unsigned download url', function () {
    bindFormPdfRenderer();

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->get(route('open.forms.pdf', ['form' => $form->id]))->assertStatus(403);
});

it('rejects an expired signed url', function () {
    bindFormPdfRenderer();

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $url = URL::temporarySignedRoute('open.forms.pdf', now()->subMinute(), ['form' => $form->id]);

    $this->get($url)->assertStatus(403);
});

it('404s the download when the pdf feature is globally disabled', function () {
    bindFormPdfRenderer();

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $url = URL::temporarySignedRoute('open.forms.pdf', now()->addMinutes(2), ['form' => $form->id]);

    config(['pdf.enabled' => false]);

    $this->get($url)->assertStatus(404);
});

it('502s when the renderer fails, so the client can fall back to print', function () {
    /** @var \Mockery\MockInterface $mock */
    $mock = Mockery::mock(SubmissionPdfRenderer::class);
    $mock->shouldReceive('renderForm')->andThrow(new RuntimeException('no chromium'));
    app()->instance(SubmissionPdfRenderer::class, $mock);

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $url = URL::temporarySignedRoute('open.forms.pdf', now()->addMinutes(2), ['form' => $form->id]);

    $this->get($url)->assertStatus(502);
});

it('falls back to a safe filename when the title is unusable', function () {
    bindFormPdfRenderer();

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    // Path separators and control characters are illegal in a filename and
    // would otherwise let a title steer the download target.
    $form->update(['title' => '../../etc/passwd']);

    $url = URL::temporarySignedRoute('open.forms.pdf', now()->addMinutes(2), ['form' => $form->id]);

    $disposition = (string) $this->get($url)->headers->get('content-disposition');

    expect($disposition)->not->toContain('/');
    expect($disposition)->not->toContain('\\');
});

/*
| The failure mode this guards is silent: `NullPdfDriver` returns a valid,
| blank, one-page PDF. Without the capability check an unprovisioned deploy
| would hand every author a blank file that looks like a successful download —
| strictly worse than the print dialog, because nothing about it reads as an
| error. Both endpoints refuse, and the client falls back to printing.
*/
it('refuses to mint a url when no real renderer is available', function () {
    bindCapablePdfDriver(false);

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->getJson(route('open.forms.pdf-link', $form))
        ->assertStatus(503);
});

it('refuses to stream a stub even from an already-signed url', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    // Minted while the renderer was healthy...
    $url = URL::temporarySignedRoute('open.forms.pdf', now()->addMinutes(2), ['form' => $form->id]);

    // ...followed after it stopped being.
    bindCapablePdfDriver(false);

    $this->get($url)->assertStatus(503);
});

/*
| The blank-form route strips authentication entirely — the signature *is* the
| authorisation — so the window it opens has to be small. It deliberately does
| not share `download_url_ttl_seconds`, which is a week long because it exists
| for submission links mailed to respondents.
*/
it('mints a blank form url that expires in seconds, not days', function () {
    config(['pdf.form_download_url_ttl_seconds' => null]);

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $response = $this->getJson(route('open.forms.pdf-link', $form))->assertOk();

    expect($response->json('expires_in'))->toBeLessThanOrEqual(300);
});

it('does not follow the week-long submission pdf ttl', function () {
    config([
        'pdf.download_url_ttl_seconds' => 7 * 24 * 60 * 60,
        'pdf.form_download_url_ttl_seconds' => 60,
    ]);

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $response = $this->getJson(route('open.forms.pdf-link', $form))->assertOk();

    expect($response->json('expires_in'))->toBe(60);
});
