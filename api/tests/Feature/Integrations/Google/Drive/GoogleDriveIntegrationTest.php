<?php

use App\Events\Forms\FormSubmitted;
use App\Exceptions\PlanLimitException;
use App\Integrations\Handlers\GoogleDriveIntegration;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Models\OAuthProvider;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Plans\PlanPolicy;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;

/**
 * Files a submission's uploads into Drive, in a folder named after the answers
 * that came with them.
 *
 * The two halves are gated apart on purpose — delivering into one folder
 * follows the plan that can collect files at all, and sorting them by answer is
 * the part worth paying for — so most of what matters here is which half a
 * given workspace actually gets, and that the gate is decided by the plan on
 * every run rather than by what happens to be stored in the integration.
 */
function driveIntegration(object $test, string $tier, array $data = []): array
{
    $user = $test->actingAsTierUser($tier);
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace);

    $fileField = collect($form->properties)->firstWhere('type', 'files')['id'];
    $textField = collect($form->properties)->firstWhere('type', 'text')['id'];

    $provider = OAuthProvider::factory()->for($user)->create();

    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'integration_id' => 'google_drive',
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => array_merge(['root_folder_name' => 'קבצים'], $data),
        ]);

    return [$form, $integration, $fileField, $textField];
}

/**
 * What `files.get` should answer for a given folder id.
 *
 * Read at request time rather than stubbed per test: `fakeDrive()` runs in
 * `beforeEach` and Laravel matches the first registered stub, so a stub added
 * inside a test can never override it.
 *
 * @param  array<string, mixed>|null $file null means Drive answers `$status`
 */
function driveFolder(string $id, ?array $file, int $status = 404): void
{
    $store = app()->has('drive.folders') ? app('drive.folders') : [];
    $store[$id] = ['file' => $file, 'status' => $status];
    app()->instance('drive.folders', $store);
}

function fakeDrive(): void
{
    $created = 0;
    app()->instance('drive.folders', []);

    // Matched on the method rather than the URL shape: every Drive call now
    // carries `supportsAllDrives`, so the search and the create differ only by
    // verb and a URL pattern would answer a create with an empty search.
    Http::fake([
        'https://www.googleapis.com/drive/v3/files*' => function (Request $request) use (&$created) {
            // `files.get` — one folder, addressed by id.
            if (preg_match('#/drive/v3/files/([^?]+)#', $request->url(), $matches)) {
                $id = urldecode($matches[1]);
                $known = app('drive.folders');

                if (!array_key_exists($id, $known)) {
                    return Http::response([], 404);
                }

                if ($known[$id]['file'] === null) {
                    return Http::response([], $known[$id]['status']);
                }

                return Http::response($known[$id]['file']);
            }

            // Nothing exists yet, so every level is created.
            if ($request->method() === 'GET') {
                return Http::response(['files' => []]);
            }

            // A distinct id per level, so an upload's parent says which folder
            // it actually landed in. One shared id would let a test pass while
            // every file went to the root.
            $created++;

            return Http::response(['id' => 'folder-' . $created]);
        },
        'https://www.googleapis.com/upload/drive/v3/files*' => Http::response([
            'id' => 'file-id',
            'webViewLink' => 'https://drive.google.com/file/d/file-id/view',
        ]),
    ]);
}

/**
 * The folder id an upload named as its parent.
 */
function uploadedInto(): ?string
{
    $upload = collect(Http::recorded())
        ->map(fn ($pair) => $pair[0])
        ->first(fn (Request $request) => str_starts_with($request->url(), 'https://www.googleapis.com/upload/drive/v3/files'));

    if ($upload === null) {
        return null;
    }

    foreach ($upload->data() as $part) {
        if (($part['name'] ?? null) === 'metadata') {
            return json_decode($part['contents'], true)['parents'][0] ?? null;
        }
    }

    return null;
}

function runDrive(object $form, object $integration, array $answers): GoogleDriveIntegration
{
    $handler = new GoogleDriveIntegration(
        new FormSubmitted($form, $answers),
        $integration,
        FormIntegration::getIntegration('google_drive')
    );

    $handler->handle();

    return $handler;
}

function reflectOn(object $object, string $property): mixed
{
    $reflection = new ReflectionProperty($object, $property);

    return $reflection->getValue($object);
}

function reflectCall(object $object, string $method): mixed
{
    $reflection = new ReflectionMethod($object, $method);

    return $reflection->invoke($object);
}

function storeFile(object $form, string $name): void
{
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, $name), 'contents');
}

beforeEach(function () {
    // The integration ships behind a kill switch and defaults to off, so an
    // install that has not opted in never offers it at all.
    config(['google_drive.enabled' => true]);

    Storage::fake();
    fakeDrive();
});

it('is not offered at all on an install that has not switched it on', function () {
    config(['google_drive.enabled' => false]);

    // A bad rollout has to be stoppable without a code revert, and without
    // taking Sheets and Google sign-in down with it.
    expect(FormIntegration::getIntegration('google_drive'))->toBeNull();
});

it('delivers the files a submission carried', function () {
    [$form, $integration, $fileField] = driveIntegration($this, 'lite');
    storeFile($form, 'תעודה.pdf');

    runDrive($form, $integration, [$fileField => ['תעודה.pdf']]);

    Http::assertSent(fn (Request $request) => str_starts_with($request->url(), 'https://www.googleapis.com/upload/drive/v3/files'));
});

it('does nothing at all for a submission with no files', function () {
    [$form, $integration, $fileField] = driveIntegration($this, 'lite');

    $handler = runDrive($form, $integration, [$fileField => []]);

    // Reporting success would send an owner hunting a Drive folder for a file
    // that was never sent.
    Http::assertNothingSent();
    expect(reflectOn($handler, 'skipReason'))->toBe('no_files_submitted');
});

it('sorts files into the folders the template names', function () {
    [$form, $integration, $fileField, $textField] = driveIntegration($this, 'basic', [
        'folder_path' => '<span mention="true" mention-field-id="' . '__FIELD__' . '">מוסד</span>/2026',
    ]);

    $integration->data = array_merge((array) $integration->data, [
        'folder_path' => '<span mention="true" mention-field-id="' . $textField . '">מוסד</span>/2026',
    ]);
    $integration->save();

    storeFile($form, 'תעודה.pdf');

    runDrive($form, $integration->fresh(), [
        $fileField => ['תעודה.pdf'],
        $textField => 'מרכז החינוך',
    ]);

    $created = collect(Http::recorded())
        ->map(fn ($pair) => $pair[0])
        ->filter(fn (Request $request) => $request->method() === 'POST' && str_starts_with($request->url(), 'https://www.googleapis.com/drive/v3/files'))
        ->map(fn (Request $request) => $request->data()['name'])
        ->values()
        ->all();

    expect($created)->toBe(['קבצים', 'מרכז החינוך', '2026']);

    // Creating the folders proves nothing on its own: the file has to land in
    // the innermost one. Asserting only the names let a run that filed
    // everything in the root pass.
    expect(uploadedInto())->toBe('folder-3');
});

it('withholds the sorting from a plan that does not carry it, and still delivers', function () {
    [$form, $integration, $fileField, $textField] = driveIntegration($this, 'lite', [
        'folder_path' => 'מרכז החינוך/2026',
    ]);

    storeFile($form, 'תעודה.pdf');

    $handler = runDrive($form, $integration, [$fileField => ['תעודה.pdf']]);

    // A stored template is just a string in a JSON column, and a workspace can
    // be downgraded long after it was written — so the plan is asked on every
    // run rather than trusted to have prevented the configuration.
    $created = collect(Http::recorded())
        ->map(fn ($pair) => $pair[0])
        ->filter(fn (Request $request) => $request->method() === 'POST' && str_starts_with($request->url(), 'https://www.googleapis.com/drive/v3/files'))
        ->map(fn (Request $request) => $request->data()['name'])
        ->values()
        ->all();

    expect($created)->toBe(['קבצים']);
    expect(uploadedInto())->toBe('folder-1');

    // Every file still arrives. Losing the sorting is the honest reading of
    // what they stopped paying for, and the event says so rather than showing a
    // green success that hides it.
    Http::assertSent(fn (Request $request) => str_starts_with($request->url(), 'https://www.googleapis.com/upload/drive/v3/files'));
    expect(reflectCall($handler, 'successEvent')['data']['reason'])->toBe('drive_folder_routing_unavailable');
});

/*
| The `drive_folder_routing` account flag: a Basic capability handed to one
| Lite account from the admin panel. Delivery already follows `file_upload`,
| so the flag decides only the sorting, and only for the account holding it.
*/

it('is an account flag that grants the routing feature, reversibly and without a deployment switch', function () {
    expect(FeatureFlags::definitions()['drive_folder_routing'] ?? null)->toMatchArray([
        'plan_feature' => 'drive_folder_routing',
        'deployment_flag' => null,
        'dangerous' => false,
    ]);
});

it('sorts files into subfolders on Lite when the owner holds the flag', function () {
    config(['feature-flags.enabled' => true]);

    [$form, $integration, $fileField, $textField] = driveIntegration($this, 'lite');
    $integration->data = array_merge((array) $integration->data, [
        'folder_path' => '<span mention="true" mention-field-id="' . $textField . '">מוסד</span>/2026',
    ]);
    $integration->save();

    $owner = $form->workspace->users()->first();
    FeatureFlags::set($owner, 'drive_folder_routing', true);
    FeatureFlags::invalidate($owner->fresh());
    $workspace = $form->workspace->fresh();

    expect(PlanPolicy::tierForWorkspace($workspace))->toBe('lite')
        ->and(PlanPolicy::workspaceHasFeature($workspace, 'drive_folder_routing'))->toBeTrue()
        ->and(PlanPolicy::userHasFeature($owner->fresh(), 'drive_folder_routing'))->toBeTrue()
        ->and(PlanPolicy::workspaceFeatures($workspace)['drive_folder_routing'])->toBeTrue();

    // The editor's folder-path field gates on `workspace.features`, so the
    // grant has to reach the map the client reads, not only the server gate.
    $listed = collect($this->getJson(route('open.workspaces.index'))->assertOk()->json())
        ->firstWhere('id', $workspace->id);
    expect($listed['features']['drive_folder_routing'])->toBeTrue();

    storeFile($form, 'תעודה.pdf');
    $handler = runDrive($form->fresh(), $integration->fresh(), [
        $fileField => ['תעודה.pdf'],
        $textField => 'מרכז החינוך',
    ]);

    expect(reflectCall($handler, 'folderSegments'))->toBe(['מרכז החינוך', '2026'])
        ->and(uploadedInto())->toBe('folder-3')
        ->and(reflectOn($handler, 'routingWithheld'))->toBeFalse();
});

it('keeps the routing withheld on Lite without the flag, and once it is revoked', function () {
    config(['feature-flags.enabled' => true]);

    [$form, $integration, $fileField] = driveIntegration($this, 'lite', [
        'folder_path' => 'מרכז החינוך/2026',
    ]);
    $owner = $form->workspace->users()->first();

    expect(PlanPolicy::workspaceHasFeature($form->workspace, 'drive_folder_routing'))->toBeFalse()
        ->and(PlanPolicy::workspaceFeatures($form->workspace)['drive_folder_routing'])->toBeFalse();

    FeatureFlags::set($owner, 'drive_folder_routing', true);
    FeatureFlags::set($owner->fresh(), 'drive_folder_routing', false);
    FeatureFlags::invalidate($owner->fresh());
    $workspace = $form->workspace->fresh();

    expect(PlanPolicy::workspaceHasFeature($workspace, 'drive_folder_routing'))->toBeFalse()
        ->and(PlanPolicy::workspaceFeatures($workspace)['drive_folder_routing'])->toBeFalse();

    storeFile($form, 'תעודה.pdf');
    $handler = runDrive($form->fresh(), $integration, [$fileField => ['תעודה.pdf']]);

    expect(uploadedInto())->toBe('folder-1')
        ->and(reflectCall($handler, 'successEvent')['data']['reason'])->toBe('drive_folder_routing_unavailable');
});

it('delivers a Free form\'s uploads into subfolders once the owner holds both the upload and routing flags', function () {
    config(['feature-flags.enabled' => true]);
    Event::fake([FormSubmitted::class]);
    Queue::fake();
    Mail::fake();

    $user = $this->actingAsUser($this->createUser());
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $fileField = collect($form->properties)->firstWhere('type', 'files')['id'];
    $textField = collect($form->properties)->firstWhere('type', 'text')['id'];

    expect(PlanPolicy::tierForWorkspace($workspace))->toBe('free');
    expect(fn () => PlanPolicy::assertCanUseIntegration($workspace, 'google_drive'))->toThrow(PlanLimitException::class);

    // The routing alone is not enough below Lite: Drive delivers uploads, and
    // Free collects none.
    FeatureFlags::set($user, 'drive_folder_routing', true);
    FeatureFlags::invalidate($user->fresh());
    $workspace = $workspace->fresh();
    expect(fn () => PlanPolicy::assertCanUseIntegration($workspace, 'google_drive'))->toThrow(PlanLimitException::class);

    FeatureFlags::set($user->fresh(), 'file_upload', true);
    FeatureFlags::invalidate($user->fresh());
    $workspace = $workspace->fresh();
    PlanPolicy::assertCanUseIntegration($workspace, 'google_drive');
    expect(PlanPolicy::workspaceFeatures($workspace))->toMatchArray(['file_upload' => true, 'drive_folder_routing' => true]);

    $integration = FormIntegration::factory()
        ->for($form)
        ->for(OAuthProvider::factory()->for($user)->create(), 'provider')
        ->create([
            'integration_id' => 'google_drive',
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => [
                'root_folder_name' => 'קבצים',
                'folder_path' => '<span mention="true" mention-field-id="' . $textField . '">מוסד</span>/2026',
            ],
        ]);

    // The file arrives the way a respondent's does: through the upload
    // endpoint, then adopted into the form's storage by the submission.
    $upload = $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => $fileField,
        'file' => UploadedFile::fake()->createWithContent('document.pdf', str_pad("%PDF-1.4\n", 100, 'x')),
    ])->assertCreated()->json();
    $reference = 'document_' . $upload['uuid'] . '.pdf';
    $answers = [$fileField => [$reference], $textField => 'מרכז החינוך'];
    (new StoreFormSubmissionJob($form->fresh(), $answers))->handle();
    expect(Storage::exists(FileUploadPathService::getFileUploadPath($form->id, $reference)))->toBeTrue();

    $handler = runDrive($form->fresh(), $integration->fresh(), $answers);

    expect(reflectCall($handler, 'folderSegments'))->toBe(['מרכז החינוך', '2026'])
        ->and(uploadedInto())->toBe('folder-3')
        ->and(reflectOn($handler, 'routingWithheld'))->toBeFalse();
});

it('does not let the withheld sorting speak for files that never arrived', function () {
    // Both states are reachable at once: a template stored on a plan that later
    // lost the routing, on a submission naming a file that has since been swept
    // from storage. The routing sentence asserts the files *were* saved, just
    // in the root — which is a false delivery claim for the ones that were not.
    [$form, $integration, $fileField] = driveIntegration($this, 'lite', [
        'folder_path' => 'מרכז החינוך/2026',
    ]);

    storeFile($form, 'הגיע.pdf');

    $handler = runDrive($form, $integration, [$fileField => ['הגיע.pdf', 'נעלם.pdf']]);

    $event = reflectCall($handler, 'successEvent');

    expect($event['data']['reason'])->toBe('drive_partially_delivered_no_routing')
        ->and($event['data']['delivered'])->toBe(1)
        ->and($event['data']['attempted'])->toBe(2);
});

it('keeps the plain partial reason when the sorting was never withheld', function () {
    [$form, $integration, $fileField] = driveIntegration($this, 'basic');
    storeFile($form, 'הגיע.pdf');

    $handler = runDrive($form, $integration, [$fileField => ['הגיע.pdf', 'נעלם.pdf']]);

    expect(reflectCall($handler, 'successEvent')['data']['reason'])
        ->toBe('drive_partially_delivered');
});

it('reports where the files went', function () {
    [$form, $integration, $fileField] = driveIntegration($this, 'basic');
    storeFile($form, 'תעודה.pdf');

    $handler = runDrive($form, $integration, [$fileField => ['תעודה.pdf']]);

    $event = reflectCall($handler, 'successEvent');

    expect($event['status'])->toBe(FormIntegrationsEvent::STATUS_SUCCESS)
        ->and($event['data']['folder'])->toBe('קבצים');
});

it('carries on when one file is no longer in storage', function () {
    [$form, $integration, $fileField] = driveIntegration($this, 'lite');
    storeFile($form, 'קיים.pdf');

    // A retention sweep, or a submission edited after the fact. Failing the run
    // over it would retry the same missing file forever.
    runDrive($form, $integration, [$fileField => ['נעלם.pdf', 'קיים.pdf']]);

    $uploads = collect(Http::recorded())
        ->map(fn ($pair) => $pair[0])
        ->filter(fn (Request $request) => str_starts_with($request->url(), 'https://www.googleapis.com/upload/drive/v3/files'))
        ->count();

    expect($uploads)->toBe(1);
});

it('names the root folder after the form when the author did not', function () {
    [$form, $integration, $fileField] = driveIntegration($this, 'lite');

    $integration->data = ['root_folder_name' => ''];
    $integration->save();

    storeFile($form, 'תעודה.pdf');

    runDrive($form, $integration->fresh(), [$fileField => ['תעודה.pdf']]);

    $created = collect(Http::recorded())
        ->map(fn ($pair) => $pair[0])
        ->filter(fn (Request $request) => $request->method() === 'POST' && str_starts_with($request->url(), 'https://www.googleapis.com/drive/v3/files'))
        ->map(fn (Request $request) => $request->data()['name'])
        ->first();

    // Through the same folder-name policy as every other level: a form title
    // was never written with a folder in mind, and a trailing dot is silently
    // stripped by Windows, which merges two titles into one folder.
    expect($created)->toBe(App\Integrations\Google\Drive\FolderPath::clean($form->title));
    expect($created)->not->toEndWith('.');
});

it('escapes a folder name before putting it in a Drive query', function () {
    [$form, $integration, $fileField, $textField] = driveIntegration($this, 'basic');

    $integration->data = [
        'root_folder_name' => 'קבצים',
        'folder_path' => '<span mention="true" mention-field-id="' . $textField . '">מוסד</span>',
    ];
    $integration->save();

    storeFile($form, 'תעודה.pdf');

    runDrive($form, $integration->fresh(), [
        $fileField => ['תעודה.pdf'],
        // Drive's query language quotes a literal in single quotes. Unescaped,
        // this closes the string early — turning a lookup into a malformed
        // query, or one that matches a folder nobody asked for. A backslash
        // cannot get this far: the folder-name policy strips it, along with the
        // rest of what a synced folder cannot hold.
        $textField => "Ali's files",
    ]);

    $lookups = collect(Http::recorded())
        ->map(fn ($pair) => $pair[0])
        ->filter(fn (Request $request) => $request->method() === 'GET')
        ->map(fn (Request $request) => urldecode($request->url()))
        ->values();

    expect($lookups->contains(fn (string $url) => str_contains($url, "name = 'Ali\\'s files'")))->toBeTrue();
    expect($lookups->contains(fn (string $url) => str_contains($url, "name = 'Ali's files'")))->toBeFalse();
});

it('never adopts a folder the owner has thrown away', function () {
    [$form, $integration, $fileField] = driveIntegration($this, 'lite');
    storeFile($form, 'תעודה.pdf');

    runDrive($form, $integration, [$fileField => ['תעודה.pdf']]);

    $lookup = collect(Http::recorded())
        ->map(fn ($pair) => $pair[0])
        ->first(fn (Request $request) => $request->method() === 'GET');

    // A folder in the bin still answers a name search. Filing into it would put
    // the files somewhere the owner has already decided to delete.
    expect(urldecode($lookup->url()))->toContain('trashed = false');
});

it('uploads only what the form collected as a file', function () {
    [$form, $integration, $fileField, $textField] = driveIntegration($this, 'lite');

    // A text answer that happens to name something in storage must not be
    // treated as an upload.
    storeFile($form, 'תעודה.pdf');

    runDrive($form, $integration, [
        $fileField => ['תעודה.pdf'],
        $textField => 'תעודה.pdf',
    ]);

    $uploads = collect(Http::recorded())
        ->map(fn ($pair) => $pair[0])
        ->filter(fn (Request $request) => str_starts_with($request->url(), 'https://www.googleapis.com/upload/drive/v3/files'))
        ->count();

    expect($uploads)->toBe(1);
});

it('is hidden from the builder while the switch is off', function () {
    config(['google_drive.enabled' => false]);
    Cache::flush();

    $flags = $this->getJson(route('content.feature-flags'))->assertSuccessful();

    // A permanently dead card is worse than no card: it advertises something
    // the install cannot deliver and invites a support ticket per curious
    // owner. Stopping the side effect is only half a kill switch.
    expect($flags->json('integrations.google_drive'))->toBeFalse();
});

it('is offered once the switch is on', function () {
    config(['google_drive.enabled' => true]);
    Cache::flush();

    expect($this->getJson(route('content.feature-flags'))->json('integrations.google_drive'))->toBeTrue();
});

/**
 * Google's upload endpoint requires `uploadType` as a *query* parameter. Once
 * `attach()` puts the request into multipart mode, anything passed as the
 * second argument to `post()` becomes another body part instead — so the
 * parameter silently vanished and no upload could ever succeed. The suite could
 * not see it, because every assertion here matched on the URL prefix only.
 */
it('sends the upload type where Google reads it', function () {
    [$form, $integration, $fileField] = driveIntegration($this, 'lite');
    storeFile($form, 'תעודה.pdf');
    runDrive($form, $integration, [$fileField => ['תעודה.pdf']]);

    $upload = collect(Http::recorded())
        ->map(fn ($pair) => $pair[0])
        ->first(fn (Request $request) => str_starts_with($request->url(), 'https://www.googleapis.com/upload/drive/v3/files'));

    expect($upload)->not->toBeNull()
        ->and($upload->url())->toContain('uploadType=multipart');
});

it('asks for the fields it later reads off the response', function () {
    [$form, $integration, $fileField] = driveIntegration($this, 'lite');
    storeFile($form, 'תעודה.pdf');
    runDrive($form, $integration, [$fileField => ['תעודה.pdf']]);

    $upload = collect(Http::recorded())
        ->map(fn ($pair) => $pair[0])
        ->first(fn (Request $request) => str_starts_with($request->url(), 'https://www.googleapis.com/upload/drive/v3/files'));

    // Drive omits `webViewLink` unless it is asked for, and the handler stores
    // that link as the author's way back to the file.
    expect(urldecode($upload->url()))->toContain('fields=id,webViewLink');
});

/**
 * A mention is stored as an HTML span carrying an id, a name, a fallback and
 * sometimes a date part — around 220 characters for a word or two on screen. A
 * limit counted on the stored string therefore measures our serialisation, not
 * the author's input: three fields is a path of about forty readable
 * characters and roughly 640 stored ones, so `max:500` refused the third
 * mention and told the author they had written too much.
 */
function mentionSpan(string $fieldId, string $name, ?string $datePart = null): string
{
    return '<span mention="true" mention-field-id="' . $fieldId
        . '" mention-field-name="' . $name . '" mention-fallback=""'
        . ($datePart !== null ? ' mention-date-part="' . $datePart . '"' : '')
        . ' contenteditable="false" class="mention-item">' . $name . '</span>';
}

it('accepts a path built from three fields', function () {
    config(['google_drive.enabled' => true]);
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $date = collect($form->properties)->firstWhere('type', 'date')['id'] ?? $form->properties[0]['id'];
    $text = collect($form->properties)->firstWhere('type', 'text')['id'];

    // The customer's own template: month, year, then how they paid.
    $path = mentionSpan($date, 'תאריך החשבונית', 'month')
        . '.' . mentionSpan($date, 'תאריך החשבונית', 'year')
        . '/' . mentionSpan($text, 'אופן התשלום');

    expect(strlen($path))->toBeGreaterThan(500);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'google_drive',
        'logic' => null,
        'oauth_id' => OAuthProvider::factory()->for($user)->create()->id,
        'data' => ['root_folder_name' => 'קבצים', 'folder_path' => $path],
    ])->assertSuccessful();
});

it('names the field in the message, in the language the author is reading', function () {
    // The whole point of the limit is that an author can act on it. A message
    // reading "the length of data.folder_path" — which is what pre-translating
    // `:attribute` produces — is a machine key in front of a bookkeeper.
    config(['google_drive.enabled' => true]);
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    foreach (['he' => 'נתיב התיקיות', 'en' => 'Folder path'] as $locale => $label) {
        app()->setLocale($locale);

        $message = $this->postJson(route('open.forms.integrations.create', $form), [
            'status' => 'active',
            'integration_id' => 'google_drive',
            'logic' => null,
            'oauth_id' => OAuthProvider::factory()->for($user)->create()->id,
            'data' => ['root_folder_name' => 'קבצים', 'folder_path' => str_repeat('א', 256)],
        ])->assertStatus(422)->json('errors')['data.folder_path'][0];

        expect($message)->toContain($label)
            ->and($message)->not->toContain('folder_path')
            ->and($message)->not->toContain('validation.');
    }
});

it('still refuses a path nobody could read back', function () {
    config(['google_drive.enabled' => true]);
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'google_drive',
        'logic' => null,
        'oauth_id' => OAuthProvider::factory()->for($user)->create()->id,
        'data' => ['root_folder_name' => 'קבצים', 'folder_path' => str_repeat('א', 256)],
    ])->assertStatus(422)->assertJsonValidationErrors('data.folder_path');
});

it('does not claim a delivery when every file was already gone', function () {
    // The folders are created before any file is known to be readable, so a run
    // that uploads nothing still leaves a tree behind. Reporting that as "files
    // were saved to Drive, in: …" sent an owner hunting through empty folders
    // for something that had never been sent.
    config(['google_drive.enabled' => true]);
    [$form, $integration, $fileField] = driveIntegration($this, 'lite');

    $handler = runDrive($form, $integration, [$fileField => ['נעלם.pdf']]);

    $event = reflectCall($handler, 'successEvent');

    expect($event['status'])->toBe(FormIntegrationsEvent::STATUS_SKIPPED)
        ->and($event['data']['reason'])->toBe('drive_files_missing');
});

it('names a partial delivery rather than rounding it up to success', function () {
    config(['google_drive.enabled' => true]);
    [$form, $integration, $fileField] = driveIntegration($this, 'lite');
    storeFile($form, 'הגיע.pdf');

    $handler = runDrive($form, $integration, [$fileField => ['הגיע.pdf', 'נעלם.pdf']]);

    $event = reflectCall($handler, 'successEvent');

    expect($event['data']['reason'])->toBe('drive_partially_delivered')
        ->and($event['data']['delivered'])->toBe(1)
        ->and($event['data']['attempted'])->toBe(2);
});

it('still reports a clean run as a plain success', function () {
    config(['google_drive.enabled' => true]);
    [$form, $integration, $fileField] = driveIntegration($this, 'lite');
    storeFile($form, 'חשבונית.pdf');

    $handler = runDrive($form, $integration, [$fileField => ['חשבונית.pdf']]);

    $event = reflectCall($handler, 'successEvent');

    expect($event['status'])->toBe(FormIntegrationsEvent::STATUS_SUCCESS)
        ->and($event['data']['reason'])->toBe('drive_uploaded');
});

/*
|--------------------------------------------------------------------------
| The root folder, by id
|--------------------------------------------------------------------------
|
| Every other folder here is found by name, which is right for the ones Formy
| generates — nobody renames `2026`. The root is the one the owner named, so it
| is the one they rename, move, or tidy into a parent, and by name each of those
| quietly starts a second tree on the next submission with the files split
| between them.
|
*/

it('records the root folder it used, so a later rename cannot split the files', function () {
    [$form, $integration, $fileField] = driveIntegration($this, 'lite');
    storeFile($form, 'תעודה.pdf');

    runDrive($form, $integration, [$fileField => ['תעודה.pdf']]);

    expect($integration->fresh()->data->root_folder_id)->toBe('folder-1');
});

it('files into the folder it remembered even after the owner renamed it', function () {
    [$form, $integration, $fileField] = driveIntegration($this, 'lite', [
        'root_folder_id' => 'folder-remembered',
        'root_folder_resolved_name' => 'קבצים',
    ]);
    storeFile($form, 'תעודה.pdf');

    // The owner renamed it in Drive, so a search by the stored name finds
    // nothing — which is exactly how the second tree used to get made.
    driveFolder('folder-remembered', [
        'id' => 'folder-remembered',
        'mimeType' => 'application/vnd.google-apps.folder',
        'trashed' => false,
    ]);

    runDrive($form, $integration, [$fileField => ['תעודה.pdf']]);

    expect(uploadedInto())->toBe('folder-remembered');
    Http::assertNotSent(fn (Request $request) => $request->method() === 'POST'
        && str_starts_with($request->url(), 'https://www.googleapis.com/drive/v3/files'));
});

it('makes a new one when the folder it remembered went to the bin', function () {
    [$form, $integration, $fileField] = driveIntegration($this, 'lite', [
        'root_folder_id' => 'folder-binned',
        'root_folder_resolved_name' => 'קבצים',
    ]);
    storeFile($form, 'תעודה.pdf');

    // Only the lookup by id is arranged here; the shared fake still answers the
    // search and the create, so the replacement folder is `folder-1`.
    driveFolder('folder-binned', [
        'id' => 'folder-binned',
        'mimeType' => 'application/vnd.google-apps.folder',
        'trashed' => true,
    ]);

    runDrive($form, $integration, [$fileField => ['תעודה.pdf']]);

    // Trusting the id would have filed every later upload into the bin.
    expect(uploadedInto())->toBe('folder-1')
        ->and($integration->fresh()->data->root_folder_id)->toBe('folder-1');
});

it('treats a folder that is really gone as gone', function () {
    [$form, $integration, $fileField] = driveIntegration($this, 'lite', [
        'root_folder_id' => 'folder-gone',
        'root_folder_resolved_name' => 'קבצים',
    ]);
    storeFile($form, 'תעודה.pdf');

    driveFolder('folder-gone', null);

    runDrive($form, $integration, [$fileField => ['תעודה.pdf']]);

    // A 404 is the answer, not a failure: the run carries on into a new folder
    // rather than throwing and losing the file.
    expect(uploadedInto())->toBe('folder-1');
});

it('refuses to call a throttled minute a missing folder', function () {
    [$form, $integration, $fileField] = driveIntegration($this, 'lite', [
        'root_folder_id' => 'folder-known',
        'root_folder_resolved_name' => 'קבצים',
    ]);
    storeFile($form, 'תעודה.pdf');

    // Drive answers 403 for rate limiting as readily as for lost permission.
    // Reading that as "the folder is gone" would build the second tree this
    // whole mechanism exists to prevent — so the run fails and retries instead.
    driveFolder('folder-known', null, 403);

    expect(fn () => runDrive($form, $integration, [$fileField => ['תעודה.pdf']]))
        ->toThrow(Illuminate\Http\Client\RequestException::class);

    Http::assertNotSent(fn (Request $request) => $request->method() === 'POST'
        && str_starts_with($request->url(), 'https://www.googleapis.com/drive/v3/files'));
});

it('records the name it resolved against, not just the folder', function () {
    [$form, $integration, $fileField] = driveIntegration($this, 'lite');
    storeFile($form, 'תעודה.pdf');

    runDrive($form, $integration, [$fileField => ['תעודה.pdf']]);

    expect($integration->fresh()->data->root_folder_resolved_name)->toBe('קבצים');
});

it('follows a rename made in Formy rather than the folder it already knew', function () {
    // The two renames mean opposite things. Renamed in Drive, the id is how the
    // files keep arriving where the owner moved them; renamed *here*, the owner
    // is asking for a differently-named folder — and an id that always won
    // would turn this settings field into a control that does nothing.
    [$form, $integration, $fileField] = driveIntegration($this, 'lite', [
        'root_folder_name' => 'קבצים חדשים',
        'root_folder_id' => 'folder-old',
        'root_folder_resolved_name' => 'קבצים',
    ]);
    storeFile($form, 'תעודה.pdf');

    runDrive($form, $integration, [$fileField => ['תעודה.pdf']]);

    $created = collect(Http::recorded())
        ->map(fn ($pair) => $pair[0])
        ->filter(fn (Request $request) => $request->method() === 'POST'
            && str_starts_with($request->url(), 'https://www.googleapis.com/drive/v3/files'))
        ->map(fn (Request $request) => $request->data()['name'])
        ->values()
        ->all();

    expect($created)->toBe(['קבצים חדשים'])
        ->and(uploadedInto())->toBe('folder-1')
        ->and($integration->fresh()->data->root_folder_resolved_name)->toBe('קבצים חדשים');
});

/**
 * Drive answers 404 for anything living in a shared drive unless the call says
 * it understands them. Without the parameter, the most ordinary housekeeping
 * there is — moving the folder into the team's drive — reads here as "deleted",
 * and the run builds the second tree the stored id exists to prevent, on an
 * action the settings screen tells the owner is safe.
 */
it('tells Drive it understands shared drives, on every call it makes', function () {
    [$form, $integration, $fileField] = driveIntegration($this, 'basic', [
        'folder_path' => 'מרכז החינוך',
    ]);
    storeFile($form, 'תעודה.pdf');

    runDrive($form, $integration, [$fileField => ['תעודה.pdf']]);

    $calls = collect(Http::recorded())->map(fn ($pair) => $pair[0]);

    expect($calls)->not->toBeEmpty();

    $without = $calls
        ->reject(fn (Request $request) => str_contains($request->url(), 'supportsAllDrives=true'))
        ->map(fn (Request $request) => $request->method() . ' ' . strtok($request->url(), '?'))
        ->values()
        ->all();

    expect($without)->toBe([]);

    // The search needs its own flag as well, or a folder already sitting in a
    // shared drive is invisible and gets made a second time.
    $search = $calls->first(fn (Request $request) => $request->method() === 'GET'
        && str_contains($request->url(), 'q='));

    expect($search?->url())->toContain('includeItemsFromAllDrives=true');
});
