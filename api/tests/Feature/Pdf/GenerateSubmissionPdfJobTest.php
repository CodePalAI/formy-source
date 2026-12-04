<?php

declare(strict_types=1);

/*
| Formy PDF feature — `GenerateSubmissionPdfJob` integration test.
|
| The job orchestrates the renderer and the storage write. We bind a
| stub renderer in the container so the test never touches HTTP /
| Chromium, then assert the canonical artifact lands at the expected
| path and the submission row's `pdf_path` is updated.
*/

use App\Jobs\Form\GenerateSubmissionPdfJob;
use App\Models\Forms\FormSubmission;
use App\Services\Pdf\SubmissionPdfPathResolver;
use App\Services\Pdf\SubmissionPdfRenderer;
use Illuminate\Support\Facades\Storage;

beforeEach(function () {
    config([
        'pdf.enabled' => true,
        'pdf.driver' => 'null',
        'pdf.disk' => 'local',
        'pdf.filename' => 'render.pdf',
    ]);
    Storage::fake('local');
});

/**
 * Bind a Mockery double for `SubmissionPdfRenderer` in the container so
 * the job resolves the same instance the test inspects. Mockery is
 * required because the production class is `final` (cannot subclass
 * with anonymous test doubles).
 */
function bindStubRenderer(string $bytes = "%PDF-1.4\nfake\n%%EOF"): \Mockery\MockInterface
{
    /** @var \Mockery\MockInterface $mock */
    $mock = Mockery::mock(SubmissionPdfRenderer::class);
    // Default expectation: any number of `renderSubmission` calls return
    // the canned bytes. Tests then assert call counts against the mock.
    $mock->shouldReceive('renderSubmission')->andReturn($bytes);

    app()->instance(SubmissionPdfRenderer::class, $mock);

    return $mock;
}

it('renders a submission PDF, writes it to disk, and updates pdf_path', function () {
    $mock = bindStubRenderer("%PDF-1.4\ncanned\n%%EOF");

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => ['hello' => 'world'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    (new GenerateSubmissionPdfJob($submission->id))->handle(app(SubmissionPdfRenderer::class));

    $expectedPath = SubmissionPdfPathResolver::pathFor($form, $submission->refresh());
    expect(Storage::disk('local')->exists($expectedPath))->toBeTrue();
    expect(Storage::disk('local')->get($expectedPath))->toContain('canned');
    expect($submission->refresh()->pdf_path)->toBe($expectedPath);
    $mock->shouldHaveReceived('renderSubmission')->once();
});

it('is idempotent when the artefact already exists and submission is unchanged', function () {
    $mock = bindStubRenderer();

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    (new GenerateSubmissionPdfJob($submission->id))->handle(app(SubmissionPdfRenderer::class));
    // Re-running the job should hit the idempotency short-circuit.
    (new GenerateSubmissionPdfJob($submission->id))->handle(app(SubmissionPdfRenderer::class));

    $mock->shouldHaveReceived('renderSubmission')->once();
});

it('does nothing when the feature is disabled', function () {
    config(['pdf.enabled' => false]);
    $mock = bindStubRenderer();

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    (new GenerateSubmissionPdfJob($submission->id))->handle(app(SubmissionPdfRenderer::class));

    expect($submission->refresh()->pdf_path)->toBeNull();
    $mock->shouldNotHaveReceived('renderSubmission');
});

it('exits cleanly when the submission no longer exists', function () {
    $mock = bindStubRenderer();

    (new GenerateSubmissionPdfJob(999_999_999))->handle(app(SubmissionPdfRenderer::class));

    $mock->shouldNotHaveReceived('renderSubmission');
});
