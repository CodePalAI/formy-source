<?php

declare(strict_types=1);

/*
| Formy PDF feature — `SubmissionPdfRenderer` integration test.
|
| The renderer has two collaborators: an HTTP client (calls Nuxt) and a
| `PdfDriver` (turns HTML into PDF bytes). Both are faked so the test
| runs without a live Nuxt or Chromium. We assert that:
|   1. The renderer POSTs to `pdf.html_render_url` with a token + form +
|      submission body of the expected shape.
|   2. The driver receives the HTML returned by Nuxt verbatim.
|   3. The renderer surfaces the driver's PDF bytes.
|   4. Non-2xx responses, connection errors, and non-HTML responses
|      bubble up as `RuntimeException`.
*/

use App\Events\Forms\FormSubmitted;
use App\Models\Forms\FormSubmission;
use App\Service\Storage\FileUploadPathService;
use App\Services\Pdf\PdfDriver;
use App\Services\Pdf\PdfPayloadSigner;
use App\Services\Pdf\SubmissionPdfImageOptimizer;
use App\Services\Pdf\SubmissionPdfRenderer;
use Illuminate\Http\Client\Factory as HttpFactory;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;

beforeEach(function () {
    config([
        'pdf.html_render_url' => 'http://nuxt.test/__pdf/render',
        'pdf.signing_secret' => 'shared-test-secret-for-renderer-tests',
        'pdf.token_ttl_seconds' => 300,
        'pdf.browsershot.timeout' => 5,
    ]);
});

afterEach(function () {
    URL::forceRootUrl(null);
    URL::forceScheme(null);
});

it('does not mutate source answers while serializing a rendered submission', function () {
    Http::fake(['nuxt.test/__pdf/render' => Http::response('<!doctype html><html>document</html>', 200, ['content-type' => 'text/html'])]);
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $submission = $form->submissions()->create([
        'data' => ['answer' => 'Original value'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    $before = $submission->data;
    makeRenderer(makeRecordingDriver())->renderSubmission($form, $submission);
    expect($submission->data)->toBe($before);
    $submission->save();
    expect($submission->fresh()->data)->toBe($before);
});

it('does not reuse respondent signatures or consent on a corrected revision', function () {
    Http::fake(['nuxt.test/__pdf/render' => Http::response('<!doctype html><html>document</html>', 200, ['content-type' => 'text/html'])]);
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user), [
        'properties' => [['id' => 'sig', 'name' => 'Signature', 'type' => 'signature']],
        'pdf_settings' => ['include_signature_certificate' => true],
    ]);
    $submission = $form->submissions()->create([
        'data' => ['sig' => 'typed:Original signer'],
        'status' => FormSubmission::STATUS_COMPLETED,
        'revision' => 1,
        'meta' => ['signature_evidence' => [
            'signed_at' => now()->toIso8601String(),
            'document_hash' => str_repeat('a', 64),
            'consent' => ['accepted' => true],
        ]],
    ]);
    makeRenderer(makeRecordingDriver())->renderSubmission($form, $submission);
    Http::assertSent(fn (HttpRequest $request) => ! isset($request->data()['submission']['data']['sig'])
        && $request->data()['signature_evidence'] === null);
    expect($submission->fresh()->data['sig'])->toBe('typed:Original signer');
});

it('includes a certificate for a routed signature without a respondent signature', function () {
    Http::fake(['nuxt.test/__pdf/render' => Http::response('<!doctype html><html>document</html>', 200, ['content-type' => 'text/html'])]);
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user), [
        'signing_flow_enabled' => true,
        'pdf_settings' => ['include_signature_certificate' => true],
    ]);
    \App\Models\Forms\FormSigningStep::factory()->forForm($form)->create();
    $submission = $form->submissions()->create([
        'data' => ['answer' => 'Agreed'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    $participant = \App\Services\Signing\SigningFlowService::make()->initiate($submission, $form)[0];
    $participant->forceFill(['decision' => 'approved', 'signature' => 'typed:Approver', 'completed_at' => now()])->save();
    \Illuminate\Support\Facades\DB::transaction(fn () => \App\Services\Signing\SigningChainEvidence::seal($submission, $participant));
    makeRenderer(makeRecordingDriver())->renderSubmission($form, $submission);

    Http::assertSent(fn (HttpRequest $request) => is_array($request->data()['signature_evidence'])
        && count($request->data()['signature_evidence']['participants']) === 1
        && $request->data()['signature_evidence']['consent'] === null);
});

function makeRecordingDriver(string $bytes = "%PDF-1.4\nfake\n%%EOF"): PdfDriver
{
    return new class ($bytes) implements PdfDriver {
        public ?string $lastHtml = null;

        public function __construct(private readonly string $bytes)
        {
        }

        public function htmlToPdf(string $html): string
        {
            $this->lastHtml = $html;

            return $this->bytes;
        }

        public function producesRealPdfs(): bool
        {
            return true;
        }
    };
}

function makeRenderer(PdfDriver $driver): SubmissionPdfRenderer
{
    return new SubmissionPdfRenderer(
        http: app(HttpFactory::class),
        driver: $driver,
        signer: PdfPayloadSigner::fromConfig(),
        imageOptimizer: app(SubmissionPdfImageOptimizer::class),
    );
}

it('POSTs to the configured Nuxt URL and returns the driver bytes', function () {
    Http::fake([
        'nuxt.test/__pdf/render' => Http::response(
            "<!doctype html><html><body>render-html</body></html>",
            200,
            ['content-type' => 'text/html'],
        ),
    ]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => ['hello' => 'world'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    $driver = makeRecordingDriver();
    $bytes = makeRenderer($driver)->renderSubmission($form, $submission);

    expect($bytes)->toContain('%PDF-1.4');
    expect($driver->lastHtml)->toContain('render-html');

    Http::assertSent(function (HttpRequest $request) use ($form, $submission) {
        if ($request->url() !== 'http://nuxt.test/__pdf/render') {
            return false;
        }
        if ($request->method() !== 'POST') {
            return false;
        }
        $body = $request->data();

        return is_array($body)
            && is_string($body['token'] ?? null) && $body['token'] !== ''
            && is_array($body['form'] ?? null)
            && (int) ($body['form']['id'] ?? 0) === (int) $form->id
            && is_array($body['submission'] ?? null)
            && (int) ($body['submission']['id'] ?? 0) === (int) $submission->id
            && is_string($body['locale'] ?? null)
            && array_key_exists('is_rtl', $body);
    });
});

it('preserves a real stored PNG signature in the render payload, inline unless optimization is off', function (string $scheme, bool $optimize) {
    Storage::fake('local');
    Mail::fake();
    Event::fake([FormSubmitted::class]);
    Http::preventStrayRequests();
    $payload = null;
    Http::fake([
        'nuxt.test/__pdf/render' => function (HttpRequest $request) use (&$payload) {
            $payload = $request->data();

            return Http::response('<!doctype html><html><body>stored-signature-boundary</body></html>', 200);
        },
    ]);
    config([
        'pdf.image_optimization.enabled' => $optimize,
        'pdf.image_optimization.skip_below_bytes' => 300 * 1024,
        'pdf.image_optimization.total_budget_bytes' => 4 * 1024 * 1024,
    ]);

    // Original 160x60 dark-ink strokes on white; static bytes also work without GD.
    $png = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAKAAAAA8CAIAAABuCSZCAAAACXBIWXMAAA7EAAAOxAGVKw4bAAACW0lEQVR4nO2bS47DIBBEyShXyDo3yP3PkRtknUN4FpasyMYYQ1cD5XqLUaKJMM2j+dm+TdMUBC9/rSsgsEgwORJMjgSTI8HkSDA5EkyOBJMjweRIMDkSTM7d+XqP52v+8P28nS99TVwzeLF7TZqE7ydYdue/zu3gJFh2E1+htFlkXWoCji473BzfHG74b4O5iODfwPfsopsCnsGXXTYnLHqmMlaw7Iad2FeOcZqBgmX3+3knYl/9F+QYJVh2MwNHO9ZRpSVl3fo3lc2Ha4jg9MbAKqd721tXBghKZftt0l6ctoI9dxqHGFZmpbY+NOMMdph6t4NY21S27WrmKy9LwT52l89NDoZWgAYSw02U2RB9aLdefw8HQ9H6+HfofMZYRf/24u3mskkq++wD60OzyWBo+mb2Ys889t/lF0dnkMHQaPMDg+4mo1XynA6KU7lWMC7a9LC8B3S4XlXJtvBDGszBULvL57OFgxz3sPPO7+gL5XPwKbtlP878Pboc26Kc8X6qMo35ocFS4OP5qt+ejaV2pnCIRsSMyJL6E4Oh7YayIfpszDm/R4+BZeWPbjcUZDDiplDBavksBSsvArvh7BwMveWHbse5/OX55MQVx11SbTmRwUPbjV4omspMdkOrs2ifYXmPhGMyuyF/iDZM3x4aMTpcc0y6K7IymMxutAKUdkPONqky8ug811UjdtXnzIG/ujLKeys1R109473I6rYRu61YJX5n0awt2DnwDJ69ym4rPF4fFQ0Z46E7UYwEkyPB5EgwORJMjgSTI8HkSDA5EkyOBJMjweT8A5wGpraVwc8wAAAAAElFTkSuQmCC', true);
    expect($png)->not->toBeFalse();
    expect(getimagesizefromstring($png))->toMatchArray([0 => 160, 1 => 60, 'mime' => 'image/png']);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'language' => 'he',
        'properties' => [['id' => 'signature', 'name' => 'Signature', 'type' => 'signature', 'required' => true]],
    ]);
    $this->postJson(route('forms.answer', $form->slug), [
        'signature' => 'data:image/png;base64,' . base64_encode($png),
        'signature_consent' => ['accepted' => true, 'disclosure_version' => 'he-v1'],
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $submission = $form->submissions()->sole();
    $storedName = $submission->data['signature'];
    expect($storedName)->toMatch('/^sign_[0-9a-f-]{36}\.png$/');
    expect($submission->is_signed)->toBeTrue();
    $path = FileUploadPathService::getFileUploadPath($form->id, $storedName);
    Storage::assertExists($path);
    expect(Storage::get($path))->toBe($png);
    expect(Storage::size($path))->toBeLessThan(config('pdf.image_optimization.skip_below_bytes'));

    URL::forceRootUrl($scheme . '://api.formy.test');
    URL::forceScheme($scheme);
    makeRenderer(makeRecordingDriver())->renderSubmission($form, $submission);

    Http::assertSentCount(1);
    expect($payload)->toBeArray();
    $files = $payload['submission']['data']['signature'];
    expect($files)->toHaveCount(1);
    expect($files[0]['file_name'])->toBe($storedName);
    $url = $files[0]['file_url'];
    if ($optimize) {
        // Inline byte for byte: the renderer must never have to fetch a
        // signature through the route's redirect to presigned storage.
        expect($url)->toBe('data:image/png;base64,' . base64_encode($png));

        return;
    }
    expect($url)->toStartWith($scheme . '://api.formy.test/');
    expect($url)->toContain('/submissions/file/');
    expect($url)->toContain('expires=');
    expect($url)->toContain('signature=');
    expect(URL::hasValidSignature(Request::create($url), false))->toBeTrue();

    $relative = parse_url($url, PHP_URL_PATH) . '?' . parse_url($url, PHP_URL_QUERY);
    $download = $this->get($relative)
        ->assertOk()
        ->assertDownload(basename($path))
        ->assertHeader('Content-Type', 'application/octet-stream')
        ->assertHeader('X-Content-Type-Options', 'nosniff');
    $this->assertStringEqualsFile($download->baseResponse->getFile()->getPathname(), $png);
    expect(Storage::get($path))->toBe($png);
})->with([
    'HTTP small image inlined unmodified' => ['http', true],
    'HTTPS small image inlined unmodified' => ['https', true],
    'HTTP optimization disabled' => ['http', false],
    'HTTPS optimization disabled' => ['https', false],
]);

it('redacts hidden fields from the rendered payload by default', function () {
    Http::fake([
        'nuxt.test/*' => Http::response('<!doctype html><html></html>', 200),
    ]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'pdf_settings' => ['enabled' => true],
    ]);
    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    makeRenderer(makeRecordingDriver())->renderSubmission($form, $submission);

    Http::assertSent(fn (HttpRequest $request) => ($request->data()['include_hidden_fields'] ?? null) === false);
});

it('prints hidden fields once the form opts in', function () {
    Http::fake([
        'nuxt.test/*' => Http::response('<!doctype html><html></html>', 200),
    ]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'pdf_settings' => ['enabled' => true, 'include_hidden_fields' => true],
    ]);
    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    makeRenderer(makeRecordingDriver())->renderSubmission($form, $submission);

    Http::assertSent(fn (HttpRequest $request) => ($request->data()['include_hidden_fields'] ?? null) === true);
});

it('omits signature certificate evidence when explicitly disabled', function () {
    Http::fake([
        'nuxt.test/*' => Http::response('<!doctype html><html></html>', 200),
    ]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'pdf_settings' => ['enabled' => true, 'include_signature_certificate' => false],
    ]);
    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [],
        'meta' => [
            'signature_evidence' => [
                'signed_at' => now()->toIso8601String(),
                'document_hash' => hash('sha256', 'signed document'),
            ],
        ],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    makeRenderer(makeRecordingDriver())->renderSubmission($form, $submission);

    Http::assertSent(fn (HttpRequest $request) => array_key_exists('signature_evidence', $request->data())
        && $request->data()['signature_evidence'] === null);
});

it('includes signature certificate evidence when explicitly enabled', function () {
    Http::fake([
        'nuxt.test/*' => Http::response('<!doctype html><html></html>', 200),
    ]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'pdf_settings' => [
            'enabled' => true,
            'include_signature_certificate' => true,
        ],
    ]);
    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [],
        'meta' => [
            'signature_evidence' => [
                'signed_at' => now()->toIso8601String(),
                'document_hash' => hash('sha256', 'signed document'),
            ],
        ],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    makeRenderer(makeRecordingDriver())->renderSubmission($form, $submission);

    Http::assertSent(fn (HttpRequest $request) => is_array($request->data()['signature_evidence'] ?? null)
        && $request->data()['signature_evidence']['document_hash'] === hash('sha256', 'signed document'));
});

it('throws when the Nuxt endpoint returns a non-2xx', function () {
    Http::fake([
        'nuxt.test/*' => Http::response('forbidden', 403),
    ]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    expect(fn () => makeRenderer(makeRecordingDriver())->renderSubmission($form, $submission))
        ->toThrow(RuntimeException::class, 'returned 403');
});

it('throws when the response body is not an HTML document', function () {
    Http::fake([
        'nuxt.test/*' => Http::response('{"oops":"json"}', 200, ['content-type' => 'application/json']),
    ]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    expect(fn () => makeRenderer(makeRecordingDriver())->renderSubmission($form, $submission))
        ->toThrow(RuntimeException::class, 'did not return an HTML document');
});

it('throws when the html render url is not configured', function () {
    config(['pdf.html_render_url' => '']);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    expect(fn () => makeRenderer(makeRecordingDriver())->renderSubmission($form, $submission))
        ->toThrow(RuntimeException::class, 'render URL is not configured');
});

it('renders a blank-form preview without a submission body', function () {
    Http::fake([
        'nuxt.test/*' => Http::response('<!doctype html><html></html>', 200),
    ]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $bytes = makeRenderer(makeRecordingDriver())->renderForm($form);
    expect($bytes)->toContain('%PDF-1.4');

    Http::assertSent(function (HttpRequest $request) {
        $body = $request->data();
        // Preview tokens carry kind=preview; the body's `submission`
        // slot must be null so the Nuxt endpoint takes the preview path.
        // `array_key_exists` matters here — `?? null` would conflate a
        // missing key with a null value and miss the regression.
        return is_array($body)
            && array_key_exists('submission', $body)
            && $body['submission'] === null;
    });
});

it('keeps the render-error excerpt valid UTF-8 when the body is Hebrew', function () {
    // A Hebrew error page. The single leading ASCII byte puts the character
    // boundaries on odd offsets, so a byte-based cut at 500 lands mid-sequence
    // and leaves an invalid tail in the exception message — which then makes
    // json_encode() of the log context return false.
    $body = 'x' . str_repeat('ש', 800);

    Http::fake([
        'nuxt.test/*' => Http::response($body, 502),
    ]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['pdf_settings' => ['enabled' => true]]);
    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    try {
        makeRenderer(makeRecordingDriver())->renderSubmission($form, $submission);
        $this->fail('Expected the non-2xx response to raise a RuntimeException.');
    } catch (RuntimeException $e) {
        $message = $e->getMessage();

        expect(mb_check_encoding($message, 'UTF-8'))->toBeTrue();
        expect(json_encode(['message' => $message]))->not->toBeFalse();
        // Truncation still happens — 500 characters plus the ellipsis.
        expect(mb_strpos($message, 'x' . str_repeat('ש', 499) . '…'))->not->toBeFalse();
    }
});
