<?php

use App\Integrations\Handlers\MakeIntegration;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;

/*
 * The monday.com guide ships a Make blueprint,
 * client/public/files/formy-to-monday.blueprint.json, whose mappings name
 * Formy payload keys. Rename one and every scenario imported from it keeps
 * running and creating items, only with an empty name or no PDF link, and Make
 * reports success. This pins every `{{1.key}}` the blueprint maps to the
 * payload the Make card really sends, and the PDF link's lifetime to the
 * seven days the guide promises.
 */

function mondayBlueprint(): array
{
    return json_decode(
        file_get_contents(base_path('../client/public/files/formy-to-monday.blueprint.json')),
        true,
        flags: JSON_THROW_ON_ERROR
    );
}

/** @return list<string> top-level payload keys the blueprint maps from the webhook module */
function mondayBlueprintKeys(): array
{
    preg_match_all('/\{\{1\.([a-z_]+)/', json_encode(mondayBlueprint()['flow']), $matches);

    return array_values(array_unique($matches[1]));
}

beforeEach(function () {
    Queue::fake();
});

it('maps only keys the Make card sends with every response', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $payload = MakeIntegration::shapeWebhookData(
        MakeIntegration::formatWebhookData($form->fresh(), ['submission_id' => 42])
    );

    $keys = mondayBlueprintKeys();
    expect($keys)->not->toBeEmpty();

    foreach ($keys as $key) {
        expect($payload)->toHaveKey($key);
        expect($payload[$key])->not->toBeEmpty();
    }
});

it('creates the item through the monday.com module the guide names', function () {
    [$webhook, $createItem] = mondayBlueprint()['flow'];

    expect($webhook['module'])->toBe('gateway:CustomWebHook');
    expect($createItem['module'])->toBe('monday:createItem2V2');
    expect($createItem['version'])->toBe(2);
    expect($createItem['mapper']['name'])
        ->toContain('{{1.form_title}}')
        ->toContain('{{1.submission_id}}');
});

it('sends the pdf_url the guide maps once the form opts in, valid for seven days', function () {
    config(['pdf.enabled' => true, 'pdf.disk' => 'local']);
    Storage::fake('local');

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $form->pdf_settings = ['enabled' => true, 'include_in_webhooks' => 'url'];
    $form->save();

    $submission = $form->submissions()->create();
    $pdfPath = 'pdfs/forms/'.$form->id.'/'.uniqid().'.pdf';
    $submission->forceFill(['pdf_path' => $pdfPath])->save();
    Storage::disk('local')->put($pdfPath, 'fake-pdf-bytes');

    $payload = MakeIntegration::shapeWebhookData(
        MakeIntegration::formatWebhookData($form->fresh(), ['submission_id' => $submission->id])
    );

    expect($payload)->toHaveKey('pdf_url');
    expect($payload)->not->toHaveKey('pdf_base64');

    parse_str((string) parse_url($payload['pdf_url'], PHP_URL_QUERY), $query);
    $lifetime = (int) $query['expires'] - now()->getTimestamp();

    expect(config('pdf.download_url_ttl_seconds'))->toBe(7 * 24 * 60 * 60);
    expect($lifetime)->toBeGreaterThan(7 * 24 * 60 * 60 - 60)
        ->toBeLessThanOrEqual(7 * 24 * 60 * 60);
});

it('omits pdf_url when the form has not opted in, as the guide warns', function () {
    config(['pdf.enabled' => true]);

    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $payload = MakeIntegration::shapeWebhookData(
        MakeIntegration::formatWebhookData($form->fresh(), ['submission_id' => 42])
    );

    expect($payload)->not->toHaveKey('pdf_url');
});
