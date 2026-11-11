<?php

namespace App\Integrations\Handlers;

use App\Integrations\Google\Drive\DriveClient;
use App\Integrations\Google\Drive\FolderPath;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Rules\MaxMentionTextLength;
use App\Service\Forms\SubmissionFilePathService;
use App\Service\Integrations\Drive\DriveDeliveryRegistrar;
use App\Models\Integration\FormIntegrationsEvent;
use App\Service\Plans\PlanPolicy;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;

/**
 * Files a submission's uploads into Google Drive, in a folder named after the
 * answers that came with them.
 *
 * The integration's own value is the routing. Delivering every file into one
 * folder is what a customer can already get for free elsewhere; putting the
 * files for "מרכז החינוך / 2026" into that folder, automatically, is the part
 * that replaces someone's afternoon. So the two are gated apart: delivery
 * follows the `file_upload` feature, because a plan that can collect files must
 * be able to deliver them, and the path template follows
 * `drive_folder_routing`.
 *
 * The gate is enforced here as well as in the editor. A stored template is just
 * a string in a JSON column, and a workspace can be downgraded long after it
 * was written — so the handler asks the plan on every run rather than trusting
 * that the integration could not have been configured.
 *
 * Scope is `drive.file`, which Formy already holds. It reaches only files this
 * app created, which is why the destination is a folder Formy makes rather than
 * one the owner points at: with this scope their own folders are invisible to
 * us, exactly as with the spreadsheet picker.
 */
class GoogleDriveIntegration extends AbstractIntegrationHandler
{
    /**
     * How long a verified root id is taken on trust.
     *
     * Sized like the folder cache next door: long enough that a burst of
     * submissions costs one check between them, short enough that a folder
     * moved to the bin stops receiving uploads within a couple of minutes
     * rather than for the rest of the hour.
     */
    private const ROOT_VERIFY_CACHE_SECONDS = 120;

    /**
     * Where the files went, for the event to report.
     *
     * @var list<string>
     */
    protected array $folderTrail = [];

    protected bool $routingWithheld = false;

    /** Files that actually reached Drive, and files this run tried to send. */
    protected int $delivered = 0;

    protected int $attempted = 0;

    public static function getValidationRules(?Form $form): array
    {
        return [
            'root_folder_name' => ['nullable', 'string', 'max:100'],
            // Measured on the text, not on the mention markup it is stored as:
            // five levels of folder, each of them a field name, is a path the
            // author can read back — and the same five levels came to about
            // 1,100 characters of stored HTML.
            'folder_path' => ['nullable', 'string', new MaxMentionTextLength(255)],
        ];
    }

    public static function isOAuthRequired(): bool
    {
        return true;
    }

    public static function getValidationAttributes(): array
    {
        // Keyed as the validator sees them. Un-prefixed keys never matched, so
        // both fields fell through to the generic "integration setting" label
        // and an author was told which setting was wrong only in the vaguest
        // terms. Matches the Sheets handler.
        return [
            'data.root_folder_name' => trans('validation.attributes.drive_root_folder'),
            'data.folder_path' => trans('validation.attributes.drive_folder_path'),
        ];
    }

    public function handle(): void
    {
        if (app(DriveDeliveryRegistrar::class)->ownsEvent($this->event, $this->formIntegration)) {
            $this->skip('drive_delivery_owned');

            return;
        }

        if (!$this->shouldRun()) {
            $this->skip($this->logicConditionsMet() ? 'integration_incomplete' : 'conditions_not_met');

            return;
        }

        $files = $this->submittedFiles();

        if ($files === []) {
            // A submission with no upload is not a failure, and reporting it as
            // a success would leave an owner hunting a Drive folder for a file
            // that was never sent.
            $this->skip('no_files_submitted');

            return;
        }

        $provider = $this->formIntegration->provider;

        if ($provider === null) {
            $this->skip('integration_incomplete');

            return;
        }

        $client = new DriveClient($provider);

        $root = $this->rootFolder($client);
        $segments = $this->folderSegments();
        $target = $client->resolveFolderPath($root, $segments);

        foreach ($files as $name) {
            if ($this->uploadOne($client, $target, $name)) {
                $this->delivered++;
            }
        }

        $this->attempted = count($files);
        $this->folderTrail = array_merge([$this->rootFolderName()], $segments);
    }

    /** Resolve a pinned delivery with the same routing and plan policy as legacy uploads. */
    public function deliveryRouting(): array
    {
        $segments = $this->folderSegments();

        return [
            'root_name' => $this->rootFolderName(),
            'segments' => $segments,
            'routing_withheld' => $this->routingWithheld,
        ];
    }

    public function resolveDeliveryRoot(DriveClient $client): string
    {
        return $this->rootFolder($client);
    }

    /**
     * The folder everything is filed under, by id once we have one.
     *
     * Every other folder here is found by name, which is right for the ones
     * Formy generates — an owner has no reason to rename `2026` — but wrong for
     * this one. It is the folder they chose the name of, so it is the folder
     * they rename, move into a shared drive, or tidy into a parent. By name,
     * each of those quietly starts a second tree on the next submission, and
     * the files split between them with nothing said.
     *
     * Held against the name it was resolved for, because the two renames mean
     * opposite things. Renamed in *Drive*, the id is how the files keep
     * arriving where the owner moved them. Renamed in *Formy*, the owner is
     * asking for a differently-named folder, and an id that always won would
     * turn that settings field into a control that does nothing.
     *
     * The id is verified rather than trusted: a folder deleted or emptied into
     * the bin would otherwise take every later upload with it.
     */
    protected function rootFolder(DriveClient $client): string
    {
        $name = $this->rootFolderName();
        $data = $this->formIntegration->data;

        $stored = trim((string) ($data->root_folder_id ?? ''));
        $resolvedFor = (string) ($data->root_folder_resolved_name ?? '');

        // Keyed on the account as well as the folder name. `drive.file` reaches
        // only what an account created, so a connected account swapped
        // underneath a live integration makes the remembered id unreachable —
        // and a cache hit returns it without asking Drive, which is the one
        // path here that skips the check.
        $cacheKey = 'google-drive-root-'
            . $this->formIntegration->id
            . '-' . (int) $this->formIntegration->oauth_id
            . '-' . md5($name);

        if ($stored !== '' && $resolvedFor === $name) {
            if (Cache::get($cacheKey) === $stored) {
                return $stored;
            }

            if ($client->folderIsUsable($stored)) {
                Cache::put($cacheKey, $stored, self::ROOT_VERIFY_CACHE_SECONDS);

                return $stored;
            }
        }

        $id = $client->folderIn('root', $name);

        $this->rememberRootFolder($id, $name);
        Cache::put($cacheKey, $id, self::ROOT_VERIFY_CACHE_SECONDS);

        return $id;
    }

    /**
     * Written straight onto the integration rather than through the settings
     * payload: this is Formy recording where it put something, and the client
     * is kept out of it for the same reason it is kept out of the Sheets
     * destination — a request that could set it could repoint a live
     * integration at any folder the account can reach.
     */
    private function rememberRootFolder(string $id, string $name): void
    {
        $expected = (array) ($this->formIntegration->data ?? []);
        DB::transaction(function () use ($id, $name, $expected): void {
            $current = FormIntegration::query()->whereKey($this->formIntegration->id)->lockForUpdate()->first();
            if (!$current || (int) $current->oauth_id !== (int) $this->formIntegration->oauth_id) {
                return;
            }
            $data = (array) ($current->data ?? []);
            foreach (['root_folder_name', 'folder_path'] as $key) {
                if (($data[$key] ?? '') !== ($expected[$key] ?? '')) {
                    return;
                }
            }
            $currentName = trim((string) ($data['root_folder_name'] ?? ''));
            $currentName = FolderPath::clean($currentName !== '' ? $currentName : (string) $current->form?->title);
            if ($currentName !== $name
                || (($data['root_folder_id'] ?? null) !== ($expected['root_folder_id'] ?? null)
                    && ($data['root_folder_id'] ?? null) !== $id)) {
                return;
            }

            // Merge only runtime metadata into the locked, current settings.
            // A pinned worker must not restore settings the owner just edited.
            $data['root_folder_id'] = $id;
            $data['root_folder_resolved_name'] = $name;
            $current->data = $data;
            $current->saveQuietly();
            $this->formIntegration->data = $data;
        });
    }

    /**
     * The path the files are filed under, or nothing when the plan does not
     * carry routing.
     *
     * @return list<string>
     */
    protected function folderSegments(): array
    {
        $template = $this->formIntegration->data->folder_path ?? null;

        if ($template === null || trim((string) $template) === '') {
            return [];
        }

        $workspace = $this->form->workspace;

        if ($workspace === null || !PlanPolicy::workspaceHasFeature($workspace, 'drive_folder_routing')) {
            // Not a failure: every file still arrives, in the root folder. A
            // downgraded workspace keeps delivery and loses the sorting, which
            // is the honest reading of what they stopped paying for.
            $this->routingWithheld = true;

            return [];
        }

        return FolderPath::resolve((string) $template, $this->form, $this->submissionData);
    }

    protected function rootFolderName(): string
    {
        $name = trim((string) ($this->formIntegration->data->root_folder_name ?? ''));

        // Through the same policy as every other level. An author is as capable
        // of typing a slash as a respondent is, and a form title — which is the
        // fallback — was never written with a folder in mind.
        return FolderPath::clean($name !== '' ? $name : (string) $this->form->title);
    }

    /**
     * Names of the files this submission uploaded, as stored.
     *
     * @return list<string>
     */
    protected function submittedFiles(): array
    {
        $names = [];

        foreach ($this->form->properties as $property) {
            // Asked of the one service that owns this question, so a `url`
            // field with `file_upload` — a file field in every other part of
            // the product — cannot be silently skipped here.
            if (!SubmissionFilePathService::carriesUploads($property)) {
                continue;
            }

            $answer = $this->submissionData[$property['id']] ?? null;

            foreach (is_array($answer) ? $answer : [$answer] as $file) {
                if (is_string($file) && $file !== '') {
                    $names[] = $file;
                }
            }
        }

        return $names;
    }

    /**
     * @return bool whether the file actually reached Drive. The caller counts
     *              these, because a run that uploaded nothing used to report
     *              "files were saved to Drive, in: …" beside a set of folders
     *              it had just created empty.
     */
    protected function uploadOne(DriveClient $client, string $folderId, string $name): bool
    {
        $path = FileUploadPathService::getFileUploadPath($this->form->id, $name);

        if (!Storage::exists($path)) {
            // The answer names a file that is not in storage — a retention
            // sweep, or a submission edited after the fact. Failing the whole
            // run over one missing file would keep retrying it forever.
            Log::warning('Google Drive integration skipped a file that is no longer stored', [
                'form_id' => $this->form->id,
                'file' => $name,
            ]);

            return false;
        }

        $stream = Storage::readStream($path);

        // A driver that cannot read answers with null rather than throwing, and
        // handing that to the uploader wrote a nought-byte file that every
        // report downstream then called a success.
        if (!is_resource($stream)) {
            Log::warning('Google Drive integration could not read a stored file', [
                'form_id' => $this->form->id,
                'file' => $name,
            ]);

            return false;
        }

        try {
            $client->upload($folderId, $name, $stream, Storage::mimeType($path) ?: null);

            return true;
        } finally {
            if (is_resource($stream)) {
                fclose($stream);
            }
        }
    }

    /**
     * A run that delivered files but not where the author asked says so, rather
     * than showing a green success that hides a downgrade.
     *
     * @return array<string, mixed>
     */
    protected function successEvent(): array
    {
        $event = parent::successEvent();

        if (($event['status'] ?? null) !== FormIntegrationsEvent::STATUS_SUCCESS) {
            return $event;
        }

        // Nothing arrived. Saying "saved to Drive" here sent an owner looking
        // for files in folders we had just created empty — the one report this
        // integration must never make falsely.
        if ($this->attempted > 0 && $this->delivered === 0) {
            return [
                'status' => FormIntegrationsEvent::STATUS_SKIPPED,
                'data' => ['reason' => 'drive_files_missing'],
            ];
        }

        // A run can be short on files *and* short on routing at once. Reporting
        // only the routing means asserting "the files were saved, just in the
        // root" about files that were never saved at all, so the count leads —
        // and a second reason carries the routing rather than dropping it,
        // because a flag on the payload had no reader and said nothing.
        if ($this->delivered < $this->attempted) {
            return [
                'status' => FormIntegrationsEvent::STATUS_SUCCESS,
                'data' => [
                    'reason' => $this->routingWithheld
                        ? 'drive_partially_delivered_no_routing'
                        : 'drive_partially_delivered',
                    'folder' => implode(' / ', $this->folderTrail),
                    'delivered' => $this->delivered,
                    'attempted' => $this->attempted,
                ],
            ];
        }

        if ($this->routingWithheld) {
            return [
                'status' => FormIntegrationsEvent::STATUS_SUCCESS,
                'data' => ['reason' => 'drive_folder_routing_unavailable'],
            ];
        }

        return [
            'status' => FormIntegrationsEvent::STATUS_SUCCESS,
            'data' => ['reason' => 'drive_uploaded', 'folder' => implode(' / ', $this->folderTrail)],
        ];
    }
}
