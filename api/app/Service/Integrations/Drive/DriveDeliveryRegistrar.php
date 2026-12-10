<?php

namespace App\Service\Integrations\Drive;

use App\Events\Forms\FormSubmitted;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\DriveSubmissionDelivery;
use App\Models\Integration\FormIntegration;
use App\Service\Forms\FormLogicConditionChecker;
use App\Service\Forms\SubmissionFilePathService;
use App\Service\Integrations\Sheets\SheetsProtocol;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use InvalidArgumentException;

class DriveDeliveryRegistrar
{
    public const INTEGRATION_ID = 'google_drive';

    /**
     * Runs inside submission acceptance, without storage or Google requests.
     * The map includes settled rows: they still own (and suppress) legacy work.
     *
     * @return array<int, int> Integration id => delivery id, to dispatch after commit.
     */
    public function register(
        Form $form,
        array $answers,
        ?int $submissionId,
        bool $wasAlreadyCompleted,
        bool $isPartial,
        ?array $meta = null,
    ): array {
        if ($isPartial || !$submissionId) {
            return [];
        }

        return DB::transaction(function () use ($form, $answers, $submissionId, $meta): array {
            $referencedIds = DriveDeliveryGuard::enabled() ? null : $this->referencedDriveIntegrationIds($form);
            if ($referencedIds === []) {
                return [];
            }

            if (!$form->submissions()->whereKey($submissionId)
                ->where('status', FormSubmission::STATUS_COMPLETED)->lockForUpdate()->first(['id'])) {
                throw new InvalidArgumentException('Drive delivery requires a completed submission of this form.');
            }

            $ids = [];
            $integrations = $form->integrations()->where('integration_id', self::INTEGRATION_ID)
                ->when($referencedIds !== null, fn ($query) => $query->whereKey($referencedIds))
                ->where('status', FormIntegration::STATUS_ACTIVE)->lockForUpdate()->get();

            // Completed edits intentionally get another snapshot, unlike Sheets.
            // Replaying the same source never sends a second copy.
            foreach ($integrations as $integration) {
                $delivery = $this->record($form, $integration, $answers, $submissionId, $meta);
                $ids[(int) $integration->id] = (int) $delivery->id;
            }

            return $ids;
        });
    }

    /** A persisted adoption retains ownership even while its consumer or deployment is paused. */
    private function referencedDriveIntegrationIds(Form $form): array
    {
        $ids = [];
        $sheets = $form->integrations()->whereIn('integration_id', SheetsProtocol::INTEGRATION_IDS)->get(['data']);
        foreach ($sheets as $integration) {
            $data = (array) ($integration->data ?? []);
            if (!in_array($data['attachment_link_mode'] ?? null, ['drive_file', 'drive_folder'], true)) {
                continue;
            }
            $id = $data['drive_integration_id'] ?? null;
            if (!is_int($id) && !is_string($id)) {
                continue;
            }
            $id = filter_var($id, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
            if ($id !== false) {
                $ids[$id] = $id;
            }
        }

        return array_values($ids);
    }

    public static function sourceHash(array $answers): string
    {
        unset($answers['submission_id']);

        return FormSubmission::computeDocumentHash($answers);
    }

    public function findForSnapshot(
        Form $form,
        array $answers,
        int $submissionId,
        int $integrationId,
    ): ?DriveSubmissionDelivery {
        return DriveSubmissionDelivery::query()->where('form_id', $form->id)
            ->where('workspace_id', $form->workspace_id)
            ->where('form_submission_id', $submissionId)
            ->where('form_integration_id', $integrationId)
            ->where('source_hash', self::sourceHash($answers))->first();
    }

    public function ownsEvent(FormSubmitted $event, FormIntegration $integration): bool
    {
        if ($integration->integration_id !== self::INTEGRATION_ID) {
            return false;
        }
        if (isset($event->deliveryContext['drive_delivery_ids'][$integration->id])) {
            return true;
        }

        $submissionId = $event->data['submission_id'] ?? null;
        if (!is_numeric($submissionId)
            || (!DriveDeliveryGuard::enabled() && !Schema::hasTable('drive_submission_deliveries'))) {
            return false;
        }

        // Also protects a legacy queued event for a snapshot already owned by
        // the durable path, including while the rollout flag is off.
        return $this->findForSnapshot($event->form, $event->data, (int) $submissionId, (int) $integration->id) !== null;
    }

    private function record(
        Form $form,
        FormIntegration $integration,
        array $answers,
        int $submissionId,
        ?array $meta,
    ): DriveSubmissionDelivery {
        $existing = $this->findForSnapshot($form, $answers, $submissionId, (int) $integration->id);
        if ($existing) {
            return $existing;
        }

        [$manifest, $files] = $this->manifest($form, $answers);
        $settings = (array) ($integration->data ?? []);
        $error = app(DriveDeliveryGuard::class)->integrationError($form, $integration);
        $logic = json_decode(json_encode($integration->logic), true);
        $passes = !$logic || FormLogicConditionChecker::conditionsMet($logic, $answers);
        $state = match (true) {
            !$passes => DriveSubmissionDelivery::STATE_SKIPPED,
            $files === [] => DriveSubmissionDelivery::STATE_NO_FILES,
            $error !== null => DriveSubmissionDelivery::STATE_BLOCKED,
            default => DriveSubmissionDelivery::STATE_PENDING,
        };
        $answers['submission_id'] = $submissionId;

        $delivery = DriveSubmissionDelivery::firstOrCreate([
            'form_integration_id' => $integration->id,
            'form_submission_id' => $submissionId,
            'source_hash' => self::sourceHash($answers),
        ], [
            'form_id' => $form->id,
            'workspace_id' => $form->workspace_id,
            'oauth_id' => $integration->oauth_id,
            'account_hash' => $integration->provider ? DriveDeliveryGuard::accountHash($integration->provider) : null,
            'payload_version' => DriveSubmissionDelivery::PAYLOAD_VERSION,
            'payload' => [
                'answers' => $answers,
                'meta' => $meta ?? [],
                'schema' => [
                    'properties' => $form->properties,
                    'removed_properties' => $form->removed_properties ?? [],
                    'title' => $form->title,
                    'language' => $form->language,
                ],
                'logic' => $logic,
            ],
            'settings' => array_intersect_key($settings, array_flip([
                'root_folder_name', 'folder_path', 'root_folder_id', 'root_folder_resolved_name',
            ])),
            'manifest' => $manifest,
            'state' => $state,
            'error_code' => match ($state) {
                DriveSubmissionDelivery::STATE_SKIPPED => 'conditions_not_met',
                DriveSubmissionDelivery::STATE_NO_FILES => 'no_files_submitted',
                DriveSubmissionDelivery::STATE_BLOCKED => $error,
                default => null,
            },
        ]);

        if ($delivery->wasRecentlyCreated) {
            $delivery->files()->createMany($files);
        }

        return $delivery;
    }

    /** Preserve field and attachment order; identity is the stored object, not its contents. */
    private function manifest(Form $form, array $answers): array
    {
        $paths = app(SubmissionFilePathService::class);
        $manifest = [];
        $files = [];

        foreach ($form->properties as $property) {
            if (!SubmissionFilePathService::carriesUploads($property)) {
                continue;
            }
            $fieldId = (string) $property['id'];
            $value = $answers[$fieldId] ?? [];
            $keys = [];
            $indexes = [];
            foreach (is_array($value) ? array_values($value) : [$value] as $index => $reference) {
                if (!is_string($reference)) {
                    continue;
                }
                foreach ($paths->descriptorsFromData($form, [$fieldId => $reference]) as $descriptor) {
                    $key = hash('sha256', $descriptor['disk'] . "\0" . $descriptor['path']);
                    $keys[] = $key;
                    $indexes[] = $index;
                    if (!isset($files[$key])) {
                        $files[$key] = [
                            'file_key' => $key,
                            'position' => count($files),
                            'storage_disk' => $descriptor['disk'],
                            'storage_path' => $descriptor['path'],
                            'name' => basename($descriptor['path']),
                            'identity_marker' => (string) Str::uuid(),
                        ];
                    }
                }
            }
            $manifest[] = ['field_id' => $fieldId, 'file_keys' => $keys, 'source_indexes' => $indexes];
        }

        return [$manifest, array_values($files)];
    }
}
