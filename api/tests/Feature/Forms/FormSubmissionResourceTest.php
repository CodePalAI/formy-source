<?php

use App\Http\Resources\FormSubmissionResource;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\ExternalSubmissionFileLinkPolicy;
use App\Service\Storage\FileUploadPathService;
use Carbon\Carbon;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

it('serializes owner creation timestamps as UTC instants without changing date answers', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $dateAnswer = ['start' => '2026-09-01', 'end' => null];
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'appointment-date', 'name' => 'Appointment date', 'type' => 'date'],
        ],
    ]);
    $submission = $form->submissions()->make([
        'data' => ['appointment-date' => $dateAnswer],
        'status' => FormSubmission::STATUS_COMPLETED,
        'is_signed' => true,
    ]);
    $submission->created_at = Carbon::parse('2026-09-01 22:30:00', 'UTC');
    $submission->save();

    $this->getJson(route('open.forms.submissions.index', [$form->id]))
        ->assertOk()
        ->assertJsonPath('data.0.is_signed', true)
        ->assertJsonPath('data.0.data.created_at', '2026-09-01T22:30:00.000000Z')
        ->assertJsonPath('data.0.data.appointment-date', $dateAnswer);

    $publicData = (new FormSubmissionResource($submission->fresh()))
        ->publiclyAccessed()
        ->resolve();
    expect($publicData['data'])
        ->toBe(['appointment-date' => $dateAnswer])
        ->not->toHaveKey('created_at');
    expect($publicData)->not->toHaveKey('is_signed');
});

it('sanitizes rich_text and maps files in FormSubmissionResource', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    // Add fields: rich_text, files, and a plain text field
    $richId = 'rt_' . Str::uuid()->toString();
    $filesId = 'fl_' . Str::uuid()->toString();
    $textId  = 'tx_' . Str::uuid()->toString();

    $extra = [
        ['id' => $richId, 'name' => 'Rich', 'type' => 'rich_text'],
        ['id' => $filesId, 'name' => 'Files', 'type' => 'files'],
        ['id' => $textId,  'name' => 'Text', 'type' => 'text'],
    ];
    $form->properties = array_merge($form->properties, $extra);
    $form->save();

    $rtPayload = "<p onclick=alert(1)><script>alert(1)</script><a href=javascript:alert(1)>bad</a><strong>ok</strong></p>";
    $files = ['example_1.png', 'doc_2.pdf'];
    $textPayload = "<b>do not execute</b>";

    // Create submission directly
    /** @var FormSubmission $submission */
    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [
            $richId => $rtPayload,
            $filesId => $files,
            $textId => $textPayload,
        ],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    // GET submissions (resource collection)
    $response = $this->getJson(route('open.forms.submissions.index', [$form->id]))
        ->assertOk();

    $first = $response->json('data.0');
    expect($first)->not->toBeNull();

    $data = $first['data'];
    // Rich text is cleaned but preserves allowed formatting
    expect($data[$richId])->not->toContain('<script');
    expect($data[$richId])->not->toContain('onclick');
    expect($data[$richId])->not->toContain('javascript:');
    expect($data[$richId])->toContain('<strong>ok</strong>');

    // Files are mapped to signed URLs with file_name
    expect($data[$filesId])->toBeArray();
    expect($data[$filesId])->toHaveCount(2);
    expect($data[$filesId][0]['file_name'])->toBe($files[0]);
    expect($data[$filesId][0]['file_url'])->toBeString();

    // Plain text remains raw (escaping is at render time)
    expect($data[$textId])->toBe($textPayload);
});

it('signs dashboard submission file links for the workspace file-link window', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $filesId = 'fl_' . Str::uuid()->toString();
    $form->properties = array_merge($form->properties, [
        ['id' => $filesId, 'name' => 'Files', 'type' => 'files'],
    ]);
    $form->save();

    $fileName = 'file2_' . Str::uuid()->toString() . '.png';
    Storage::fake();
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, $fileName), 'image bytes');

    $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [$filesId => [$fileName]],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    $fileUrl = $this->getJson(route('open.forms.submissions.index', [$form->id]))
        ->assertOk()
        ->json("data.0.data.{$filesId}.0.file_url");

    parse_str(parse_url($fileUrl, PHP_URL_QUERY) ?? '', $query);

    // Regression: the link used to expire 10 minutes after the table was
    // loaded, so downloads returned a 403 JSON body from a table left open.
    expect((int) $query['expires'])
        ->toBe(now()->addHours(ExternalSubmissionFileLinkPolicy::DEFAULT_EXPIRATION_HOURS)->getTimestamp());

    $this->get($fileUrl)->assertOk();

    // Still valid well after the old 10-minute window.
    $this->travel(2)->hours();
    $this->get($fileUrl)->assertOk();
});

it('honours the workspace external file link expiration for dashboard links', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $workspace->settings = array_merge($workspace->settings ?? [], [
        'external_file_links' => ['expires_in_hours' => 168],
    ]);
    $workspace->save();

    $form = $this->createForm($user, $workspace);
    $filesId = 'fl_' . Str::uuid()->toString();
    $form->properties = array_merge($form->properties, [
        ['id' => $filesId, 'name' => 'Files', 'type' => 'files'],
    ]);
    $form->save();

    $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [$filesId => ['report_' . Str::uuid()->toString() . '.pdf']],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    $fileUrl = $this->getJson(route('open.forms.submissions.index', [$form->id]))
        ->assertOk()
        ->json("data.0.data.{$filesId}.0.file_url");

    parse_str(parse_url($fileUrl, PHP_URL_QUERY) ?? '', $query);

    expect((int) $query['expires'])->toBe(now()->addHours(168)->getTimestamp());
});
