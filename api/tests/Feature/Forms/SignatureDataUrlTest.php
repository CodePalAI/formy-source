<?php

use App\Events\Forms\FormSubmitted;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\SignatureDataUrl;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;

/*
 * A drawn signature on a public form is stored as a file on the owner's
 * account. It used to accept any `data:` value, decode it loosely and save
 * the bytes as `sign_<uuid>.png`: HTML, an SVG or 100 MB of filler, against
 * the owner's storage quota.
 */

const VALID_SIGNATURE_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function signatureOnlyForm()
{
    $user = test()->createUser();

    return test()->createForm($user, test()->createUserWorkspace($user), [
        'properties' => [
            ['id' => 'full_name', 'name' => 'Full name', 'type' => 'text'],
            ['id' => 'sig', 'name' => 'Signature', 'type' => 'signature', 'required' => true],
        ],
    ]);
}

beforeEach(function () {
    Storage::fake();
    Mail::fake();
    Queue::fake();
    Event::fake([FormSubmitted::class]);
});

it('accepts a drawn PNG signature', function () {
    $form = signatureOnlyForm();

    $this->postJson('/forms/' . $form->slug . '/answer', [
        'full_name' => 'Dana',
        'sig' => VALID_SIGNATURE_PNG,
        'expected_form_revision' => $form->definition_revision,
    ])->assertOk();
});

it('refuses a signature that is not a PNG or JPEG picture', function (string $value) {
    $form = signatureOnlyForm();

    $this->postJson('/forms/' . $form->slug . '/answer', [
        'full_name' => 'Dana',
        'sig' => $value,
        'expected_form_revision' => $form->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors('sig');
})->with([
    'html under another type' => ['data:x,' . base64_encode('<html><script>alert(1)</script></html>')],
    'html labelled as png' => ['data:image/png;base64,' . base64_encode('<html><script>alert(1)</script></html>')],
    'svg' => ['data:image/svg+xml;base64,' . base64_encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')],
    'png header only' => ['data:image/png;base64,iVBORw0KGgo='],
    'not base64' => ['data:image/png;base64,***'],
    'png bytes labelled as jpeg' => [str_replace('image/png', 'image/jpeg', VALID_SIGNATURE_PNG)],
]);

it('refuses an oversized signature before decoding it', function () {
    $huge = 'data:image/png;base64,' . str_repeat('A', SignatureDataUrl::MAX_BYTES * 2);

    expect(SignatureDataUrl::decode($huge))->toBeNull();
});

it('accepts a stamped composite as large as the stamp layer the server allows', function () {
    $composite = \Tests\Helpers\SignatureFixtures::png(str_repeat("\0", \App\Services\Signature\SignatureStamps::MAX_LAYER_BYTES));

    expect(SignatureDataUrl::decode($composite))->not->toBeNull();
});

it('stores a drawn signature as the picture it is', function () {
    $form = signatureOnlyForm();

    $job = new StoreFormSubmissionJob($form, ['full_name' => 'Dana', 'sig' => VALID_SIGNATURE_PNG]);
    $job->handle();

    $file = FormSubmission::findOrFail($job->getSubmissionId())->data['sig'];
    expect($file)->toStartWith('sign_')->toEndWith('.png');
    $stored = collect(Storage::allFiles())->first(fn ($path) => str_ends_with($path, $file));
    expect(Storage::get($stored))->toStartWith("\x89PNG");
});

it('does not store a non-image signature that reached the queue', function () {
    $form = signatureOnlyForm();

    $job = new StoreFormSubmissionJob($form, [
        'full_name' => 'Dana',
        'sig' => 'data:x,' . base64_encode('<html><script>alert(1)</script></html>'),
    ]);

    expect(fn () => $job->handle())->toThrow(\Illuminate\Validation\ValidationException::class)
        ->and(FormSubmission::query()->where('form_id', $form->id)->count())->toBe(0)
        ->and(collect(Storage::allFiles())->filter(fn ($path) => str_contains($path, 'sign_')))->toBeEmpty();
});
