<?php

use App\Events\Forms\FormSubmitted;
use App\Integrations\External\AutomationProvider;
use App\Integrations\External\AutomationWebhookSubscription;
use App\Integrations\Handlers\ZapierIntegration;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| Deliveries to Formy's Zapier app
|--------------------------------------------------------------------------
|
| One POST per new response to the hook URL Zapier registered when the Zap was
| switched on. Pinned here: the payload is the automation family's trimmed
| shape and matches the sample the Zap editor maps against; edits are not sent,
| because Zapier does not de-duplicate hooks; a 410 removes the subscription
| Zapier already dropped; and a workspace the app is not open to gets nothing.
|
*/

beforeEach(function () {
    config([
        'services.zapier.enabled' => true,
        'services.zapier.pilot_emails' => [],
    ]);

    $this->owner = $this->createUser(['email' => 'owner@formy.test']);
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'properties' => [
            ['id' => 'name', 'name' => 'שם מלא', 'type' => 'text', 'hidden' => false, 'required' => true],
        ],
    ]);

    $this->hookUrl = 'https://hooks.zapier.com/hooks/standard/1/delivery/';
    $this->integration = FormIntegration::factory()->for($this->form)->create([
        'integration_id' => 'zapier',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => ['hook_url' => $this->hookUrl],
    ]);
});

function deliverToZapier(object $test, bool $isEdit = false, int $submissionId = 77, bool $matchedExisting = false): void
{
    $event = new FormSubmitted($test->form, ['name' => 'Dana Cohen', 'submission_id' => $submissionId], [], [], $isEdit, $matchedExisting);

    (new ZapierIntegration($event, $test->integration->fresh(), ['name' => 'Zapier']))->run();
}

function lastZapierEvent(object $test): FormIntegrationsEvent
{
    return FormIntegrationsEvent::where('integration_id', $test->integration->id)->latest('id')->firstOrFail();
}

it('sends a new response in the trimmed automation shape, bounded at ten seconds', function () {
    $timeouts = [];
    Http::fake(function (Request $request, array $options) use (&$timeouts) {
        $timeouts[] = $options['timeout'] ?? null;

        return Http::response(['status' => 'success'], 200);
    });

    deliverToZapier($this);

    Http::assertSent(function (Request $request) {
        $payload = $request->data();

        return $request->url() === $this->hookUrl
            && $payload['submission_id'] === 77
            && $payload['form_id'] === $this->form->id
            && $payload['data']['name']['value'] === 'Dana Cohen'
            && $payload['data']['name']['name'] === 'שם מלא'
            && !array_key_exists('submission', $payload)
            && !array_key_exists('message', $payload);
    });

    expect($timeouts)->toBe([10])
        ->and(lastZapierEvent($this)->status)->toBe(FormIntegrationsEvent::STATUS_SUCCESS);
});

it('does not send an edited response, and says why', function () {
    Http::fake();

    deliverToZapier($this, isEdit: true);

    Http::assertNothingSent();
    expect(lastZapierEvent($this)->status)->toBe(FormIntegrationsEvent::STATUS_SKIPPED)
        ->and(lastZapierEvent($this)->data->reason)->toBe('zapier_edit_not_sent');
});

it('sends a submission the form saved onto the record it matches: nobody edited it', function () {
    Http::fake([$this->hookUrl => Http::response(['status' => 'success'], 200)]);

    deliverToZapier($this, isEdit: true, matchedExisting: true);

    Http::assertSentCount(1);
    expect(lastZapierEvent($this)->status)->toBe(FormIntegrationsEvent::STATUS_SUCCESS);
});

it('sends every submission of a form that updates the record it matches', function () {
    // Updating the matching record is a paid feature.
    $owner = $this->createBusinessUser();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), [
        'properties' => [
            ['id' => 'email', 'name' => 'Email', 'type' => 'email', 'hidden' => false, 'required' => true],
            ['id' => 'name', 'name' => 'שם מלא', 'type' => 'text', 'hidden' => false, 'required' => true],
        ],
    ]);
    $form->database_fields_update = ['email'];
    $form->update();
    FormIntegration::factory()->for($form)->create([
        'integration_id' => 'zapier',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => ['hook_url' => $this->hookUrl],
    ]);
    Http::fake([$this->hookUrl => Http::response(['status' => 'success'], 200)]);

    foreach (['Dana', 'Dana Cohen'] as $name) {
        $this->postJson(route('forms.answer', $form->slug), [
            'email' => 'dana@example.com',
            'name' => $name,
            'expected_form_revision' => $form->fresh()->definition_revision,
        ])->assertSuccessful();
    }

    // One record, updated in place; two submissions, two runs of the Zap.
    expect($form->submissions()->count())->toBe(1);
    Http::assertSentCount(2);
    Http::assertSent(fn (Request $request) => ($request->data()['data']['name']['value'] ?? null) === 'Dana Cohen');
});

it('removes the subscription when Zapier answers 410, instead of failing on every response', function () {
    Mail::fake();
    Http::fake([$this->hookUrl => Http::response('', 410)]);

    deliverToZapier($this);

    expect($this->integration->fresh()->trashed())->toBeTrue()
        ->and(lastZapierEvent($this)->status)->toBe(FormIntegrationsEvent::STATUS_SKIPPED)
        ->and(lastZapierEvent($this)->data->reason)->toBe('zapier_unsubscribed');

    Mail::assertNothingQueued();
    Mail::assertNothingSent();
});

it('keeps the subscription and records a failure for any other refusal', function () {
    Http::fake([$this->hookUrl => Http::response('', 500)]);

    deliverToZapier($this);

    expect($this->integration->fresh()->trashed())->toBeFalse()
        ->and(lastZapierEvent($this)->status)->toBe(FormIntegrationsEvent::STATUS_ERROR);
});

it('sends nothing to a workspace the app is not open to', function () {
    config([
        'services.zapier.enabled' => false,
        'services.zapier.pilot_emails' => ['someone-else@formy.test'],
    ]);
    Http::fake();

    deliverToZapier($this);

    Http::assertNothingSent();
    expect(lastZapierEvent($this)->data->reason)->toBe('zapier_unavailable');
});

it('reaches a listed workspace through the ordinary submission pipeline while the switch is off', function () {
    config([
        'services.zapier.enabled' => false,
        'services.zapier.pilot_emails' => ['owner@formy.test'],
    ]);
    Http::fake([$this->hookUrl => Http::response(['status' => 'success'], 200)]);

    $this->postJson(route('forms.answer', $this->form->slug), $this->generateFormSubmissionData($this->form))
        ->assertSuccessful();

    Http::assertSent(fn (Request $request) => $request->url() === $this->hookUrl
        && is_int($request->data()['submission_id'] ?? null));
});

it('leaves Zapier rows out of delivery entirely while the switch is off and nobody is listed', function () {
    config(['services.zapier.enabled' => false]);
    Http::fake();

    $this->postJson(route('forms.answer', $this->form->slug), $this->generateFormSubmissionData($this->form))
        ->assertSuccessful();

    Http::assertNothingSent();
    expect(FormIntegrationsEvent::where('integration_id', $this->integration->id)->count())->toBe(0);
});

it('never sends the inline PDF copy, only the signed link', function () {
    $shaped = ZapierIntegration::shapeWebhookData([
        'form_id' => 1,
        'data' => [],
        'submission' => ['שם' => 'x'],
        'message' => 'deprecated',
        'pdf_url' => 'https://formy.test/pdf',
        'pdf_base64' => 'JVBERi0x',
    ]);

    expect($shaped)->toHaveKey('pdf_url')
        ->and($shaped)->not->toHaveKeys(['pdf_base64', 'submission', 'message']);
});

it('serves a sample with exactly the keys a delivery of the same response carries', function () {
    $submission = $this->form->submissions()->create([
        'data' => ['name' => 'Dana Cohen'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    $sample = AutomationWebhookSubscription::for(AutomationProvider::Zapier)->sample($this->form)[0];

    Http::fake([$this->hookUrl => Http::response(['status' => 'success'], 200)]);
    deliverToZapier($this, submissionId: $submission->id);

    $delivered = null;
    Http::assertSent(function (Request $request) use (&$delivered) {
        $delivered = $request->data();

        return true;
    });

    expect(array_keys($sample))->toEqualCanonicalizing(array_keys($delivered))
        ->and($sample['submission_id'])->toBe($submission->id);
});

it('replaces generated sample answers as soon as the first real response exists', function () {
    $subscriptions = AutomationWebhookSubscription::for(AutomationProvider::Zapier);

    $generated = $subscriptions->sample($this->form)[0];

    $submission = $this->form->submissions()->create([
        'data' => ['name' => 'Dana Cohen'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    $real = $subscriptions->sample($this->form)[0];

    expect($generated)->not->toHaveKey('submission_id')
        ->and($real['submission_id'])->toBe($submission->id)
        ->and($real['data']['name']['value'])->toBe('Dana Cohen');
});

it('never builds the sample from a draft', function () {
    $this->form->submissions()->create([
        'data' => ['name' => 'Half typed'],
        'status' => FormSubmission::STATUS_PARTIAL,
    ]);

    $sample = AutomationWebhookSubscription::for(AutomationProvider::Zapier)->sample($this->form)[0];

    expect($sample)->not->toHaveKey('submission_id')
        ->and($sample['data']['name']['value'])->not->toBe('Half typed');
});
