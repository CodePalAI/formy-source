<?php

namespace Tests\Helpers;

use App\Events\Models\FormSubmissionDeleting;
use App\Events\Models\FormSubmissionSaved;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;

abstract class NativeSubmissionPostgresTestCase extends McpOperationsPostgresTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        self::nativeEvents();
        config(['app.self_hosted' => true, 'formy.pricing_enabled' => false]);
    }

    public static function nativeEvents(): void
    {
        NativeEntitlementPostgresTestCase::nativeEvents();
        Event::except([FormSubmissionDeleting::class, FormSubmissionSaved::class]);
    }

    protected function workerScript(): string
    {
        return 'tests/Postgres/native-submission-worker.php';
    }

    protected function additionalWorkerConfiguration(): array
    {
        return [
            'app.self_hosted' => config('app.self_hosted'),
            'formy.pricing_enabled' => config('formy.pricing_enabled'),
        ];
    }

    protected function responseFixture(array $settings = []): array
    {
        $actor = User::factory()->create();
        $workspace = Workspace::create(['name' => 'Native response revision fixture']);
        $workspace->users()->attach($actor, ['role' => 'admin']);
        $form = Form::factory()->forWorkspace($workspace)->createdBy($actor)->create(array_replace([
            'slug' => 'native-response-'.Str::uuid(), 'title' => 'Native response revision fixture',
            'visibility' => 'public', 'editable_submissions' => true, 'enable_partial_submissions' => true,
            'properties' => [
                ['id' => 'answer', 'name' => 'Answer', 'type' => 'text', 'required' => false],
                ['id' => 'email', 'name' => 'Email', 'type' => 'email', 'required' => false],
            ],
        ], $settings));
        $row = $form->submissions()->create([
            'data' => ['answer' => 'Original', 'email' => 'response@example.test'],
            'status' => 'completed', 'public_id' => (string) Str::uuid(),
        ])->refresh();

        return [$actor, $workspace, $form, $row];
    }

    protected function responsePayload(User $actor, Form $form, \App\Models\Forms\FormSubmission $row): array
    {
        return [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'row_id' => $row->id,
            'form_revision' => $form->definition_revision, 'row_revision' => $row->submission_revision,
            'public_id' => $row->public_id, 'answer' => 'Winner',
        ];
    }
}
