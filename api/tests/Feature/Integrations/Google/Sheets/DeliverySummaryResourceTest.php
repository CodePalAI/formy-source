<?php

use App\Http\Resources\FormIntegrationResource;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsSubmissionDelivery;
use Illuminate\Support\Facades\Queue;

it('keeps an in-flight Sheets delivery visible until the sender has a terminal result', function () {
    Queue::fake();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $integration = FormIntegration::factory()->for($form)->create([
        'integration_id' => 'google_sheets',
        'data' => ['spreadsheet_id' => 'synthetic-file', 'sheet_id' => 0, 'columns' => [], 'setup_status' => 'ready'],
    ]);
    $submission = $form->submissions()->create(['status' => FormSubmission::STATUS_COMPLETED, 'data' => []]);
    $delivery = SheetsSubmissionDelivery::create([
        'form_integration_id' => $integration->id,
        'form_submission_id' => $submission->id,
        'workspace_id' => $workspace->id,
        'response_ref' => SheetsSubmissionDelivery::referenceFor($submission->id),
        'expected_rows' => 1,
        'state' => 'processing',
    ]);
    $other = FormIntegration::factory()->for($form)->create(['integration_id' => 'google_sheets']);

    expect((new FormIntegrationResource($integration))->resolve()['sheets_delivery_summary'])->toBe(['processing' => 1])
        ->and((new FormIntegrationResource($other))->resolve()['sheets_delivery_summary'])->toBe([]);

    $delivery->update(['state' => 'succeeded']);
    expect((new FormIntegrationResource($integration))->resolve()['sheets_delivery_summary'])->toBe([]);
});
