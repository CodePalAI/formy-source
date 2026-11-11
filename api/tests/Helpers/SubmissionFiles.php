<?php

namespace Tests\Helpers;

use App\Events\Models\FormSubmissionDeleting;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Forms\Submissions\Files\SubmissionFileAdoption;
use App\Service\Forms\Submissions\Files\SubmissionFileStaging;
use App\Service\Forms\Submissions\Files\SubmissionFileTarget;
use App\Service\Plans\NativeEntitlementManifest;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Illuminate\Http\UploadedFile;
use App\Service\Forms\Submissions\Files\SubmissionFileSource;

final class SubmissionFiles
{
    public static function configure(): void
    {
        NativeEntitlementPostgresTestCase::nativeEvents();
        Event::except([FormSubmissionDeleting::class]);
        Http::preventStrayRequests();
        Queue::fake();
        config([
            'app.self_hosted' => false, 'formy.pricing_enabled' => true,
            'opnform.extra_pro_users_emails' => [], 'native-entitlements.authority_generation' => 1,
            'submission-files.enabled' => true,
            'submission-files.backend' => 'local_posix_single_host_v1',
            'submission-files.host_id' => 'fde69723-91e9-4f08-ac08-562073ff5916',
            'submission-files.root' => storage_path('framework/testing/native-files-'.Str::uuid()),
            'submission-files.limits' => [
                'objects_per_write' => 4, 'workspace_pending_objects' => 4,
                'global_pending_objects' => 8, 'global_pending_bytes' => 8192,
                'object_bytes' => 1024, 'adoption_seconds' => 60, 'cleanup_seconds' => 120,
            ],
        ]);
        self::adoptConfiguration();
    }

    public static function adoptConfiguration(): void
    {
        DB::table('native_entitlement_policy_state')->where('id', 1)->update([
            'config_fingerprint' => app(NativeEntitlementManifest::class)->fingerprint(),
        ]);
    }

    public static function fixture(): array
    {
        $actor = User::factory()->create();
        $workspace = Workspace::create(['name' => 'Native file component']);
        $workspace->users()->attach($actor, ['role' => 'admin']);
        $subscription = $actor->subscriptions()->create([
            'type' => 'default', 'paddle_id' => 'files-'.Str::uuid(), 'status' => 'active',
        ]);
        $subscription->items()->create([
            'product_id' => 'manual_pro', 'price_id' => 'files-'.Str::uuid(), 'status' => 'active', 'quantity' => 1,
        ]);
        $form = Form::factory()->forWorkspace($workspace)->createdBy($actor)->create([
            'slug' => 'files-'.Str::uuid(), 'title' => 'Files', 'visibility' => 'public',
            'editable_submissions' => true, 'enable_partial_submissions' => true,
            'properties' => [
                ['id' => 'upload', 'name' => 'Upload', 'type' => 'files', 'required' => false],
                ['id' => 'answer', 'name' => 'Answer', 'type' => 'text', 'required' => false],
            ],
        ])->fresh();
        $row = $form->submissions()->create([
            'data' => ['answer' => 'Original'], 'status' => 'completed', 'public_id' => (string) Str::uuid(),
        ])->fresh();

        return [$actor, $workspace, $form, $row];
    }

    public static function target(User $actor, Form $form, ?FormSubmission $row = null, array $answers = []): SubmissionFileTarget
    {
        return $row === null
            ? SubmissionFileTarget::ownerCreate($actor, $form->workspace_id, $form->id, $form->definition_revision, $answers)
            : SubmissionFileTarget::ownerUpdate(
                $actor,
                $form->workspace_id,
                $form->id,
                $row->id,
                $form->definition_revision,
                $row->submission_revision,
                $answers,
            );
    }

    /** @return array{User, Workspace, Form, FormSubmission, \App\Service\Forms\Submissions\Files\PreparedSubmissionFile} */
    public static function collected(string $contents = 'hello', string $name = 'proof.txt'): array
    {
        [$actor, $workspace, $form, $row] = self::fixture();
        $staging = app(SubmissionFileStaging::class);
        $target = self::target($actor, $form, $row);
        $prepared = $staging->prepare($target->field('upload'), SubmissionFileSource::upload(
            UploadedFile::fake()->createWithContent($name, $contents),
        ));
        $saved = self::adopt($staging, $target, [$prepared]);

        return [$actor, $workspace, $form, $saved, $prepared];
    }

    public static function adopt(SubmissionFileStaging $staging, SubmissionFileTarget $target, array $prepared): FormSubmission
    {
        return $staging->withPrepared($target, $prepared, function ($scope, $form, $row, SubmissionFileAdoption $adoption) use ($target, $prepared): FormSubmission {
            $references = array_map(fn ($file) => $file->reference(), $prepared);
            if ($row === null) {
                $row = $form->submissions()->create([
                    'data' => ['upload' => $references], 'status' => 'completed',
                ]);
            }
            foreach ($prepared as $file) {
                $adoption->attach($scope, $row, $target->field($file->fieldId), $file);
            }
            if ($target->submissionId !== null) {
                $row->update(['data' => [...$row->data, 'upload' => $references]]);
            }

            return $row->fresh();
        });
    }
}
