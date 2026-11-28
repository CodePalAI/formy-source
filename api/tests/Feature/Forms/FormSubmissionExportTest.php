<?php

use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Forms\FormExportService;
use App\Service\Forms\SubmissionExportWorkDirectory;
use App\Service\Storage\FileUploadPathService;
use Carbon\Carbon;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

beforeEach(function () {
    $root = Storage::fake('export-work-tests')->path('generation');
    app()->instance(SubmissionExportWorkDirectory::class, new SubmissionExportWorkDirectory($root));
});

function parseCsvRows(string $content): array
{
    $handle = fopen('php://temp', 'r+');
    fwrite($handle, $content);
    rewind($handle);

    $rows = [];
    while (($row = fgetcsv($handle)) !== false) {
        $rows[] = $row;
    }

    fclose($handle);

    return $rows;
}

it('can export form submissions with selected columns', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'name_field',
                'name' => 'Name',
                'type' => 'text',
                'required' => true,
            ],
            [
                'id' => 'email_field',
                'name' => 'Email',
                'type' => 'email',
                'required' => true,
            ]
        ]
    ]);

    // Create some submissions
    $submissions = [
        ['name_field' => 'John Doe', 'email_field' => 'john@example.com'],
        ['name_field' => 'Jane Smith', 'email_field' => 'jane@example.com']
    ];

    foreach ($submissions as $submission) {
        $formData = $this->generateFormSubmissionData($form, $submission);
        $this->postJson(route('forms.answer', $form->slug), $formData)
            ->assertSuccessful();
    }

    // Test export with selected columns
    $response = $this->postJson(route('open.forms.submissions.export', [
        'form' => $form,
        'columns' => [
            'name_field' => true,
            'email_field' => true,
            'created_at' => true
        ]
    ]));

    $response->assertSuccessful()
        ->assertHeader('content-disposition', 'attachment; filename=' . $form->slug . '-submission-data.csv');
});

it('exports only the selected submission ids', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $textField = collect($form->properties)->firstWhere('type', 'text');

    $firstSubmissionData = $this->generateFormSubmissionData($form, [
        $textField['id'] => 'John Selected',
    ]);
    $this->postJson(route('forms.answer', $form->slug), $firstSubmissionData)
        ->assertSuccessful();

    $firstSubmissionId = $form->refresh()->submissions()->orderByDesc('id')->first()->id;

    $secondSubmissionData = $this->generateFormSubmissionData($form, [
        $textField['id'] => 'Jane Not Selected',
    ]);
    $this->postJson(route('forms.answer', $form->slug), $secondSubmissionData)
        ->assertSuccessful();

    $secondSubmissionId = $form->refresh()->submissions()->orderByDesc('id')->first()->id;

    $response = $this->postJson(route('open.forms.submissions.export', [
        'form' => $form,
    ]), [
        'columns' => [
            $textField['id'] => true,
        ],
        'submissionIds' => [$firstSubmissionId],
    ]);

    $response->assertSuccessful();

    ob_start();
    $response->sendContent();
    $content = ob_get_clean();

    expect(str_contains($content, 'John Selected'))->toBeTrue();
    expect(str_contains($content, 'Jane Not Selected'))->toBeFalse();
    expect(str_contains($content, (string) $secondSubmissionId))->toBeFalse();
});

it('rejects submission ids that do not belong to the form', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $otherForm = $this->createForm($user, $workspace);

    $textField = collect($otherForm->properties)->firstWhere('type', 'text');
    $submissionData = $this->generateFormSubmissionData($otherForm, [
        $textField['id'] => 'Other Form Submission',
    ]);
    $this->postJson(route('forms.answer', $otherForm->slug), $submissionData)
        ->assertSuccessful();

    $otherSubmissionId = $otherForm->refresh()->submissions()->orderByDesc('id')->first()->id;

    $response = $this->postJson(route('open.forms.submissions.export', [
        'form' => $form,
    ]), [
        'columns' => [
            $textField['id'] => true,
        ],
        'submissionIds' => [$otherSubmissionId],
    ]);

    $response->assertStatus(422)
        ->assertJsonValidationErrors(['submissionIds.0']);
});

it('accepts status as an export column only when partial submissions are enabled', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['enable_partial_submissions' => true]);
    $textField = collect($form->properties)->firstWhere('type', 'text');

    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form))
        ->assertSuccessful();

    $this->postJson(route('open.forms.submissions.export', ['form' => $form]), [
        'columns' => [
            $textField['id'] => true,
            'status' => true,
        ],
    ])->assertSuccessful();

    $form->update(['enable_partial_submissions' => false]);

    $this->postJson(route('open.forms.submissions.export', ['form' => $form->fresh()]), [
        'columns' => [
            $textField['id'] => true,
            'status' => true,
        ],
    ])->assertUnprocessable()->assertJsonValidationErrors('columns');
});

it('cannot export form submissions with invalid columns', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'name_field',
                'name' => 'Name',
                'type' => 'text',
                'required' => true,
            ]
        ]
    ]);

    $response = $this->postJson(route('open.forms.submissions.export', [
        'form' => $form,
        'columns' => [
            'invalid_field' => true,
            'name_field' => true
        ]
    ]));

    $response->assertStatus(422)
        ->assertJsonValidationErrors(['columns']);
});

it('cannot export form submissions from another user form', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);

    $form = createForm($user, $workspace);
    $textField = collect($form->properties)->firstWhere('type', 'text');

    $this->actingAsProUser();

    $response = $this->postJson(route('open.forms.submissions.export', [
        'form' => $form,
    ]), [
        'columns' => [
            $textField['id'] => true,
        ],
    ]);

    $response->assertJson([
        'message' => 'This action is unauthorized.'
    ]);
});

it('includes status column when partial submissions are enabled', function () {
    $this->app->setLocale('he');
    $this->app->setFallbackLocale('he');

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true,
    ]);

    // Create a partial submission (In Progress)
    $textField = collect($form->properties)->firstWhere('type', 'text');
    $partialSubmissionData = $this->generateFormSubmissionData($form, [
        $textField['id'] => 'John Partial',
    ]);
    $partialSubmissionData['is_partial'] = true;
    $partialResponse = $this->postJson(route('forms.answer', $form->slug), $partialSubmissionData);
    $partialResponse->assertSuccessful();

    // Create a completed submission
    $emailField = collect($form->properties)->firstWhere('type', 'email');
    $completedSubmissionData = $this->generateFormSubmissionData($form, [
        $textField['id'] => 'Jane Complete',
        $emailField['id'] => 'jane@example.com'
    ]);
    $completedResponse = $this->postJson(route('forms.answer', $form->slug), $completedSubmissionData);
    $completedResponse->assertSuccessful();

    // Verify counts before export
    $form->refresh();
    $total = $form->submissions()->count();
    $partialCount = $form->submissions()->where('status', \App\Models\Forms\FormSubmission::STATUS_PARTIAL)->count();

    // Export with selected columns (use real field ids)
    $response = $this->postJson(route('open.forms.submissions.export', [
        'form' => $form,
        'columns' => [
            $textField['id'] => true,
            $emailField['id'] => true,
        ]
    ]));

    $response->assertSuccessful();
    expect($response->headers->get('content-disposition'))
        ->toContain("filename*=utf-8''" . $form->slug . '-%D7%AA%D7%92%D7%95%D7%91%D7%95%D7%AA.csv');

    // Verify the exported CSV contains status column and correct values
    ob_start();
    $response->sendContent();
    $content = ob_get_clean();

    expect(str_contains($content, 'סטטוס'))->toBeTrue();
    expect(str_contains($content, 'status'))->toBeFalse();
    expect(str_contains($content, trans('messages.form_submission.status_in_progress')))->toBeTrue();
    expect(str_contains($content, trans('messages.form_submission.status_completed')))->toBeTrue();
    expect(str_contains($content, 'In Progress'))->toBeFalse();
    expect(str_contains($content, 'Completed'))->toBeFalse();
});

it('preserves multiline values without corrupting CSV rows', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $textFieldId = collect($form->properties)->firstWhere('type', 'text')['id'];
    $emailFieldId = collect($form->properties)->firstWhere('type', 'email')['id'];

    $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [
            $textFieldId => 'Single line content',
            $emailFieldId => 'first@example.com',
        ],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    $multilineValue = "First paragraph.\nSecond paragraph, with comma and \"quoted\" text.";
    $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [
            $textFieldId => $multilineValue,
            $emailFieldId => 'second@example.com',
        ],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    $response = $this->postJson(route('open.forms.submissions.export', [
        'form' => $form,
    ]), [
        'columns' => [
            $textFieldId => true,
            $emailFieldId => true,
        ],
    ]);

    $response->assertSuccessful();

    ob_start();
    $response->sendContent();
    $content = ob_get_clean();
    $rows = parseCsvRows($content);

    expect(count($rows))->toBe(3); // Header + 2 data rows

    $headerColumnCount = count($rows[0]);
    foreach ($rows as $row) {
        expect(count($row))->toBe($headerColumnCount);
    }

    expect($content)->toContain('First paragraph.');
    expect($content)->toContain('Second paragraph, with comma and ""quoted"" text.');
    expect($content)->toMatch('/First paragraph\.(\r\n|\n)Second paragraph, with comma and ""quoted"" text\./');
});

it('does not include status column when partial submissions are disabled', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => false,
    ]);

    // Create a submission
    $textField = collect($form->properties)->firstWhere('type', 'text');
    $submissionData = $this->generateFormSubmissionData($form, [
        $textField['id'] => 'John Doe',
    ]);
    $this->postJson(route('forms.answer', $form->slug), $submissionData);

    // Export with selected columns (use a real field id)
    $response = $this->postJson(route('open.forms.submissions.export', [
        'form' => $form,
        'columns' => [
            $textField['id'] => true,
        ]
    ]));

    $response->assertSuccessful();

    // Verify the exported CSV does not contain status column
    ob_start();
    $response->sendContent();
    $content = ob_get_clean();
    expect(str_contains($content, 'status'))->toBeFalse();
});

it('exports file urls with the workspace policy expiration and a valid signature', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $workspace->update([
        'settings' => [
            'external_file_links' => [
                'expires_in_hours' => 168,
            ],
        ],
    ]);
    $form = $this->createForm($user, $workspace, [
        'properties' => [[
            'id' => 'file_field',
            'name' => 'Upload',
            'type' => 'files',
            'required' => false,
        ]],
    ]);

    Storage::fake();
    $fileName = 'test-signature.png';
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, $fileName), 'signed file content');
    $form->submissions()->create([
        'data' => ['file_field' => [$fileName]],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    $response = $this->postJson(route('open.forms.submissions.export', ['form' => $form]), [
        'columns' => ['file_field' => true],
    ])->assertSuccessful();

    ob_start();
    $response->sendContent();
    $rows = parseCsvRows(ob_get_clean());
    $fileColumnIndex = array_search('Upload', $rows[0], true);
    $exportedFileUrl = $rows[1][$fileColumnIndex];
    parse_str((string) parse_url($exportedFileUrl, PHP_URL_QUERY), $queryParameters);

    expect($queryParameters)->toHaveKeys(['expires', 'signature'])
        ->and((int) $queryParameters['expires'])->toBeGreaterThan(now()->addHours(168)->subMinute()->timestamp);

    $this->get($exportedFileUrl)->assertOk();
});

it('uses the workspace policy for asynchronous CSV download links', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $workspace->update([
        'settings' => [
            'external_file_links' => [
                'expires_in_hours' => 72,
            ],
        ],
    ]);
    $form = $this->createForm($user, $workspace);
    $form->load('workspace');

    Storage::fake();
    $now = Carbon::parse('2026-07-17 17:00:00');
    Carbon::setTestNow($now);

    try {
        $exportService = app(FormExportService::class);
        $expiresAt = $exportService->fileLinkExpiresAt($form);
        $fileUrl = $exportService->generateAndUploadCsvFile([
            ['id' => 'submission-1'],
        ], 'weekend-submissions.csv', $expiresAt);
    } finally {
        Carbon::setTestNow();
    }

    parse_str((string) parse_url($fileUrl, PHP_URL_QUERY), $queryParameters);

    expect((int) ($queryParameters['expiration'] ?? 0))->toBe($now->copy()->addHours(72)->timestamp);
    Storage::assertExists(FormExportService::EXPORT_FILE_PATH.'weekend-submissions.csv');
});

it('allows export status polling when the general api rate limit is exhausted', function () {
    $this->withMiddleware(ThrottleRequests::class);
    config(['formy.throttle.api_authenticated_per_minute' => 3]);

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $jobId = (string) Str::uuid();

    Cache::put('form_export_job:'.$jobId, [
        'status' => 'processing',
        'progress' => 50,
        'form_id' => $form->id,
        'user_id' => $user->id,
        'created_at' => now()->toISOString(),
        'updated_at' => now()->toISOString(),
    ], now()->addHour());

    for ($attempt = 0; $attempt < 3; $attempt++) {
        $this->getJson(route('open.forms.submissions.index', ['form' => $form]))
            ->assertSuccessful();
    }

    $this->getJson(route('open.forms.submissions.index', ['form' => $form]))
        ->assertStatus(429);

    $this->getJson(route('open.forms.submissions.export.status', [
        'form' => $form,
        'jobId' => $jobId,
    ]))->assertSuccessful()->assertJsonPath('status', 'processing');
});

it('starts the asynchronous CSV with a UTF-8 BOM so Excel reads Hebrew correctly', function () {
    // Excel falls back to the system codepage when a CSV carries no byte order mark,
    // which turns every Hebrew label and answer into mojibake.
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $form->load('workspace');

    Storage::fake();

    $exportService = app(FormExportService::class);
    $exportService->generateAndUploadCsvFile([
        ['שם מלא' => 'ישראל ישראלי', 'עיר' => 'תל אביב'],
    ], 'hebrew-submissions.csv');

    $contents = Storage::get(FormExportService::EXPORT_FILE_PATH.'hebrew-submissions.csv');

    expect(substr($contents, 0, 3))->toBe("\xEF\xBB\xBF")
        ->and($contents)->toContain('ישראל ישראלי')
        ->and(substr_count($contents, "\xEF\xBB\xBF"))->toBe(1);
});

it('starts the synchronous CSV with a UTF-8 BOM too', function () {
    // The synchronous path goes through Laravel Excel, so the guarantee lives in
    // config/excel.php. Both paths have to agree or Hebrew renders differently
    // depending on how many submissions a workspace happens to have.
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $textFieldId = collect($form->properties)->firstWhere('type', 'text')['id'];

    $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [$textFieldId => 'ישראל ישראלי'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    $response = $this->postJson(route('open.forms.submissions.export', ['form' => $form]), [
        'columns' => [$textFieldId => true],
    ])->assertSuccessful();

    ob_start();
    $response->sendContent();
    $content = ob_get_clean();

    expect(substr($content, 0, 3))->toBe("\xEF\xBB\xBF")
        ->and($content)->toContain('ישראל ישראלי');
});

/**
 * Export rows cross a trust boundary: an anonymous respondent types the value,
 * the form owner opens the file in Excel/LibreOffice. A leading `=`, `+`, `@`,
 * tab or CR is interpreted as a formula there, so `=cmd|'/c calc.exe'!A1`
 * executes on the owner's workstation and `=HYPERLINK`/`=WEBSERVICE` exfiltrate
 * other respondents' answers.
 */
describe('spreadsheet formula injection', function () {
    it('neutralizes formula payloads submitted by respondents', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);

        $textField = collect($form->properties)->firstWhere('type', 'text');
        $payload = "=cmd|'/c calc.exe'!A1";

        $this->postJson(
            route('forms.answer', $form->slug),
            $this->generateFormSubmissionData($form, [$textField['id'] => $payload])
        )->assertSuccessful();

        $response = $this->postJson(route('open.forms.submissions.export', ['form' => $form]), [
            'columns' => [$textField['id'] => true, 'created_at' => true],
        ]);
        $response->assertSuccessful();

        ob_start();
        $response->sendContent();
        $content = ob_get_clean();

        // The payload survives as data, but quoted so it is read as text.
        expect($content)->toContain("'" . $payload);

        // No cell may begin with a formula trigger. `-` is deliberately absent:
        // genuine negative numbers are left alone and are not a formula risk.
        foreach (collect(parseCsvRows($content))->flatten() as $cell) {
            $cell = ltrim((string) $cell, "\u{FEFF}");
            expect($cell === '' || !str_contains("=+@\t\r", $cell[0]))->toBeTrue(
                "cell started with a formula trigger: {$cell}"
            );
        }
    });

    it('leaves numeric values untouched', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);

        $textField = collect($form->properties)->firstWhere('type', 'text');

        $this->postJson(
            route('forms.answer', $form->slug),
            $this->generateFormSubmissionData($form, [$textField['id'] => '+972501234567'])
        )->assertSuccessful();

        $response = $this->postJson(route('open.forms.submissions.export', ['form' => $form]), [
            'columns' => [$textField['id'] => true],
        ]);
        $response->assertSuccessful();

        ob_start();
        $response->sendContent();
        $content = ob_get_clean();

        // Numbers must not pick up a quote prefix. (The `+` itself is dropped
        // earlier by the submission formatter, which is unrelated to escaping.)
        expect($content)->toContain('972501234567');
        expect($content)->not->toContain("'972501234567");
        expect($content)->not->toContain("'+972501234567");
    });
});
