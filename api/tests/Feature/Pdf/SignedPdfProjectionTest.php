<?php

use App\Events\Forms\FormSubmitted;
use App\Http\Resources\FormResource;
use App\Jobs\Form\GenerateSubmissionPdfJob;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\RepeaterSnapshot;
use App\Services\Pdf\PdfDriver;
use App\Services\Pdf\SignedPdfArtifact;
use App\Services\Pdf\SubmissionPdfRenderer;
use App\Services\Signature\SignatureEvidenceIntegrity;
use App\Services\Signature\SignatureEvidenceVerifier;
use App\Services\Signing\SigningFlowService;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;

beforeEach(function () {
    config([
        'pdf.enabled' => true,
        'pdf.disk' => 'local',
        'pdf.html_render_url' => 'http://nuxt.test/__pdf/render',
        'pdf.signing_secret' => 'test-only-projection-secret',
        'pdf.image_optimization.enabled' => false,
    ]);
    Storage::fake('local');
    Event::fake([FormSubmitted::class]);
    Http::preventStrayRequests();
    $this->payload = null;
    Http::fake([
        'nuxt.test/__pdf/render' => function (HttpRequest $request) {
            $this->payload = $request->data();

            return Http::response('<!doctype html><html>Signed document</html>');
        },
    ]);
    app()->instance(PdfDriver::class, new class () implements PdfDriver {
        public function htmlToPdf(string $html): string
        {
            return '%PDF-1.4 signed projection';
        }

        public function producesRealPdfs(): bool
        {
            return true;
        }
    });
    $user = $this->actingAsUser();
    $this->form = $this->createForm($user, $this->createUserWorkspace($user), [
        'title' => 'Original agreement',
        'properties' => [
            [
                'id' => 'items', 'type' => 'repeater', 'name' => 'Agreed items',
                'entry_label' => 'Agreed item',
                'total_field' => 'amount',
                'total_label' => 'Agreed total',
                'repeater' => [
                    'fields' => [
                        ['id' => 'amount', 'type' => 'number', 'name' => 'Agreed amount', 'decimal_places' => 2],
                        ['id' => 'description', 'type' => 'text', 'name' => 'Item description'],
                    ],
                ],
            ],
            ['id' => 'signature', 'type' => 'signature', 'name' => 'Signature'],
        ],
        'pdf_settings' => ['include_signature_certificate' => true],
    ]);
});

function storeProjectionSignature(): FormSubmission
{
    $job = new StoreFormSubmissionJob(test()->form, [
        'items' => [
            ['amount' => 12.5, 'description' => 'First item'],
            ['amount' => 37.5, 'description' => 'Second item'],
        ],
        'signature' => \Tests\Helpers\SignatureFixtures::png(),
        'signature_consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ]);
    $job->handle();

    return test()->form->submissions()->findOrFail($job->getSubmissionId());
}

it('projects repeater wording only from the authenticated snapshot', function (bool $legacyRouted) {
    if ($legacyRouted) {
        $submission = $this->form->submissions()->create([
            'data' => ['items' => [
                ['amount' => 12.5, 'description' => 'First item'],
                ['amount' => 37.5, 'description' => 'Second item'],
            ]],
            'status' => FormSubmission::STATUS_COMPLETED,
            'meta' => ['repeaters' => RepeaterSnapshot::capture($this->form->properties)],
        ]);
        $properties = $this->form->properties;
        $properties[0]['name'] = 'Renamed live group';
        $properties[0]['repeater']['fields'][0]['name'] = 'Renamed live amount';
        $properties[0]['entry_label'] = 'Renamed live item';
        $properties[0]['total_label'] = 'Renamed live total';
        $this->form->update(['signing_flow_enabled' => true, 'properties' => $properties]);
        FormSigningStep::factory()->forForm($this->form)->create();
        SigningFlowService::make()->initiate($submission, $this->form);
    } else {
        $submission = storeProjectionSignature();
    }
    $answers = $submission->data;
    $state = SignedPdfArtifact::stateHash($submission);
    $meta = $submission->meta;
    $meta['repeaters']['groups']['items']['name'] = 'Debt admitted';
    $meta['repeaters']['groups']['items']['total_label'] = 'Debt total';
    $meta['repeaters']['groups']['items']['fields'][0] = [
        'id' => 'amount', 'type' => 'text', 'name' => 'Debt admitted', 'hidden' => true,
    ];
    $submission->update(['meta' => $meta]);
    $storedRepeaters = $submission->fresh()->meta['repeaters'];

    expect(SignedPdfArtifact::stateHash($submission))->toBe($state);
    if ($legacyRouted) {
        expect(SignatureEvidenceIntegrity::verifyFormSnapshot($submission, $meta['signing_form_snapshots']['0']))->toBeTrue();
    } else {
        expect(SignatureEvidenceVerifier::verify($submission)['checks']['evidence_authentication'])->toBe('verified');
    }
    $this->form->update(['properties' => [], 'title' => 'Changed after signing']);
    $this->actingAsGuest();

    $artifact = app(SignedPdfArtifact::class)->ensure(
        $this->form,
        $submission,
        app(SubmissionPdfRenderer::class),
    );

    Http::assertSentCount(1);
    $property = $this->payload['form']['properties'][0];
    $group = $this->payload['submission']['meta']['repeaters']['groups']['items'];
    expect($property['name'])->toBe('Agreed items')
        ->and($property['repeater']['fields'][0]['name'])->toBe('Agreed amount')
        ->and($property['repeater']['fields'][0]['type'])->toBe('number')
        ->and($property['repeater']['fields'][0]['decimal_places'])->toBe(2)
        ->and($group['name'])->toBe('Agreed items')
        ->and($group['fields'][0]['name'])->toBe('Agreed amount')
        ->and($group['entry_label'])->toBe('Agreed item')
        ->and($group['total_label'])->toBe('Agreed total')
        ->and($this->payload['submission']['data']['items'])->toBe($answers['items'])
        ->and($submission->fresh()->data)->toBe($answers)
        ->and($submission->fresh()->meta['repeaters'])->toBe($storedRepeaters)
        ->and(SignedPdfArtifact::verifyRecord($submission, $artifact))->toBeTrue();
})->with(['respondent snapshot' => false, 'legacy labels pinned before routing' => true]);

it('renders protected signed answers in a queue without weakening public password protection', function (bool $legacy, bool $passwordAtSigning) {
    if ($passwordAtSigning) {
        $this->form->update(['password' => 'password-at-signing']);
    }
    $submission = storeProjectionSignature();
    if ($legacy) {
        $meta = $submission->meta;
        unset($meta['signature_evidence']['integrity'], $meta['signature_evidence']['version'], $meta['signature_evidence']['form_snapshot']);
        $submission->update(['meta' => $meta]);
    }
    $answers = $submission->data;
    $this->form->update(['password' => 'changed-live-password']);
    $this->actingAsGuest();
    $request = Request::create('/public-form');

    expect((new FormResource($this->form))->toArray($request)['properties'])->toBe([]);
    (new GenerateSubmissionPdfJob($submission->id))->handle(app(SubmissionPdfRenderer::class));

    Http::assertSentCount(1);
    expect($this->payload['form']['properties'][0]['name'])->toBe('Agreed items')
        ->and($this->payload['submission']['data']['items'])->toBe($answers['items'])
        ->and($this->payload['form']['password'] ?? null)->toBeNull()
        ->and($this->form->fresh()->password)->toBe('changed-live-password')
        ->and((new FormResource($this->form->fresh()))->toArray($request)['properties'])->toBe([])
        ->and($submission->fresh()->data)->toBe($answers);
    $record = collect($submission->fresh()->meta['signed_pdf_artifacts'])->sole();
    expect($record['provenance'])->toBe($legacy ? 'legacy_reconstruction' : 'signing_snapshot')
        ->and(SignedPdfArtifact::verifyRecord($submission, $record))->toBeTrue();
})->with([false, true])->with([false, true]);
