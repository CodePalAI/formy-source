<?php

namespace App\Service\Employees\Files;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeContractType;
use App\Models\Employees\EmployeeDocumentType;
use App\Models\Employees\EmployeeEvent;
use App\Models\Employees\EmployeeFile;
use App\Models\Employees\EmployeeFilePage;
use App\Models\Employees\EmployeePortalLink;
use App\Models\Employees\EmployeeSettings;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Employees\CaseStatus;
use App\Service\Employees\CaseItems;
use App\Service\Employees\CatalogSeeder;
use App\Service\Employees\EmployeeAudit;
use App\Service\Employees\EmployeeStorage;
use App\Service\Employees\PortalLinks;
use App\Service\Employees\SubFormFields;
use Carbon\CarbonImmutable;
use GdImage;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use RuntimeException;
use Throwable;

/**
 * The "דוגמה" sample set (§7): six sample contract types and ten sample
 * hires spread over every status, with answers, signatures, synthetic
 * document images and one bundle waiting for its proposed filing to be
 * confirmed. Everything is `is_sample` and goes in one click.
 *
 * The assets (contract PDF and page images, document images, the name/ID
 * sprite and the signature) are committed under `resources/employees/samples`
 * and rebuilt with `php artisan employees:build-samples`. Each hire's name and
 * ID number are laid into the document images here, so every document agrees
 * with its case (except the one meant to show `id_mismatch`).
 *
 * The data is plainly synthetic: check-digit-valid IDs of the 0000000xx kind,
 * phones +9725000000xx, and `example.test` addresses.
 */
class SampleSetLoader
{
    public const ASSETS = 'employees/samples';

    public const AFTERSCHOOL_CONTRACT = 'חונכות צמודות צהרונים';

    public const SAMPLE_BANK = 'בנק הדוגמה';

    public const SAMPLE_FUND = 'קרן הדוגמה לפנסיה';

    public const REJECTION_REASON = 'הצילום חתוך, חסר מספר החשבון';

    private const CONTRACT_TYPES = [
        ['name' => 'גננת', 'role' => 'גננת', 'rate' => 40],
        ['name' => 'סייעת גן', 'role' => 'סייעת', 'rate' => 30],
        ['name' => 'מדריכת צהרון', 'role' => 'מדריכה', 'rate' => 35],
        ['name' => self::AFTERSCHOOL_CONTRACT, 'role' => 'חונכת', 'rate' => 38],
        ['name' => 'מורה מחליפה', 'role' => 'מורה', 'rate' => 45],
        ['name' => 'רכזת חוגים', 'role' => 'רכזת', 'rate' => 42],
    ];

    /** How tall the typed name or number sits in its slot, by document. */
    private const INK = ['id_front' => 0.82, 'id_appendix' => 0.8];

    /** The photographed cards' tilt (the templates' CSS rotate), in GD's counter-clockwise degrees. */
    private const TILT = ['id_front' => 1.6, 'id_appendix' => -1.2];

    private const UPLOADS = [
        'id_front' => ['name' => 'תעודת זהות.jpg', 'part' => 'front'],
        'id_appendix' => ['name' => 'ספח.jpg', 'part' => 'appendix'],
        'bank' => ['name' => 'אישור ניהול חשבון.jpg', 'part' => null],
        'police' => ['name' => 'אישור משטרה.jpg', 'part' => 'certificate'],
        'pension' => ['name' => 'טופס הצטרפות לפנסיה.jpg', 'part' => null],
        'form_101' => ['name' => 'טופס 101.jpg', 'part' => null],
    ];

    private static ?array $manifest = null;

    private ?GdImage $labels = null;

    private ?string $signature = null;

    public function __construct(
        private CatalogSeeder $catalog,
        private CaseItems $caseItems,
        private FileIngestor $ingestor,
        private SmartFiler $filer,
        private ContractFiles $contractFiles,
        private PortalLinks $links,
        private EmployeeStorage $storage,
        private EmployeeAudit $audit,
    ) {
    }

    /**
     * The sample hires. `story` sets the state each one is left in; `card_id`
     * is the number printed on an ID card that does not match the case.
     *
     * @return array<int, array{name: string, id: string, type: string, site: string, start: int, story: string, card_id?: string}>
     */
    public static function hires(): array
    {
        return [
            1 => ['name' => 'נועה לוי', 'id' => '000000018', 'type' => 'גננת', 'site' => 'גן חרצית', 'start' => 21, 'story' => 'draft'],
            2 => ['name' => 'יעל כהן', 'id' => '000000026', 'type' => 'סייעת גן', 'site' => 'גן רקפת', 'start' => 14, 'story' => 'sent'],
            3 => ['name' => 'מיכל אברהם', 'id' => '000000034', 'type' => 'מדריכת צהרון', 'site' => 'צהרון האלונים', 'start' => 10, 'story' => 'opened'],
            4 => ['name' => 'רונית מזרחי', 'id' => '000000042', 'type' => self::AFTERSCHOOL_CONTRACT, 'site' => 'צהרון הדקל', 'start' => 12, 'story' => 'drafting'],
            5 => ['name' => 'שירה פרץ', 'id' => '000000059', 'type' => 'גננת', 'site' => 'גן כלנית', 'start' => 5, 'story' => 'bundle'],
            6 => ['name' => 'דנה ביטון', 'id' => '000000067', 'type' => 'מורה מחליפה', 'site' => 'בית ספר הגפן', 'start' => -6, 'story' => 'overdue'],
            7 => ['name' => 'תמר אזולאי', 'id' => '000000075', 'type' => 'רכזת חוגים', 'site' => 'מרכז הקהילה', 'start' => 3, 'story' => 'review'],
            8 => ['name' => 'אורית דהן', 'id' => '000000083', 'type' => 'סייעת גן', 'site' => 'גן נרקיס', 'start' => 4, 'story' => 'mismatch', 'card_id' => '000000125'],
            9 => ['name' => 'הדס פרידמן', 'id' => '000000091', 'type' => self::AFTERSCHOOL_CONTRACT, 'site' => 'צהרון הזית', 'start' => 2, 'story' => 'returned'],
            10 => ['name' => 'אביטל שפירא', 'id' => '000000109', 'type' => 'גננת', 'site' => 'גן סביון', 'start' => -9, 'story' => 'completed'],
        ];
    }

    /** The rows of the name/ID sprite the build command renders: key ⇒ text. */
    public static function labelRows(): array
    {
        $rows = [];
        foreach (self::hires() as $n => $hire) {
            $rows['name:' . $n] = $hire['name'];
        }
        foreach (self::hires() as $hire) {
            foreach (array_filter([$hire['id'], $hire['card_id'] ?? null]) as $id) {
                $rows['id:' . $id] = $id;
            }
        }

        return $rows;
    }

    public static function assetPath(string $name): string
    {
        return resource_path(self::ASSETS . '/' . basename($name));
    }

    /** The build command's record of the assets, or null when they are missing. */
    public static function manifest(): ?array
    {
        if (self::$manifest !== null) {
            return self::$manifest;
        }
        $path = self::assetPath('manifest.json');
        $data = is_file($path) ? json_decode((string) file_get_contents($path), true) : null;

        return self::$manifest = is_array($data) && isset($data['contract'], $data['documents'], $data['labels']) ? $data : null;
    }

    /** @return array{contract_types: int, cases: int} */
    public static function counts(int $workspaceId): array
    {
        return [
            'contract_types' => EmployeeContractType::query()->where('workspace_id', $workspaceId)->where('is_sample', true)->whereNull('archived_at')->count(),
            'cases' => EmployeeCase::query()->where('workspace_id', $workspaceId)->where('is_sample', true)->count(),
        ];
    }

    /**
     * Loads the set once; a second call answers with what is there.
     *
     * @return array{loaded: true, contract_types: int, cases: int}
     */
    public function load(Workspace $workspace, User $user): array
    {
        $settings = $this->catalog->ensure($workspace);
        if ($settings->sample_loaded_at !== null) {
            return ['loaded' => true] + self::counts((int) $workspace->id);
        }

        $manifest = self::manifest();
        if ($manifest === null) {
            throw new RuntimeException('The employee sample assets are missing; run employees:build-samples.');
        }

        $written = [];
        try {
            DB::transaction(function () use ($workspace, $user, $settings, $manifest, &$written) {
                $locked = EmployeeSettings::query()->whereKey($settings->id)->lockForUpdate()->first();
                if ($locked === null || $locked->sample_loaded_at !== null) {
                    return;
                }

                $types = $this->contractTypes($workspace, $manifest, $written);
                $this->linkAfterschool((int) $workspace->id, $types[self::AFTERSCHOOL_CONTRACT]);

                foreach (self::hires() as $n => $hire) {
                    $this->hire($workspace, $user, $n, $hire, $types[$hire['type']], $written);
                }

                $locked->forceFill(['sample_loaded_at' => now()])->save();

                $this->audit->record((int) $workspace->id, null, 'sample.loaded', [
                    'contract_types' => count($types),
                    'cases' => count(self::hires()),
                ], $user, EmployeeEvent::ACTOR_USER, 'workspace', $workspace->id);
            });
        } catch (Throwable $exception) {
            foreach ($written as $prefix) {
                try {
                    $this->storage->deleteDirectory($prefix);
                } catch (Throwable) {
                    // Orphans under the workspace prefix are swept with it.
                }
            }
            Log::warning('Employee sample set could not be loaded', ['exception' => $exception::class, 'workspace_id' => $workspace->id]);

            throw $exception;
        } finally {
            $this->labels = null;
        }

        return ['loaded' => true] + self::counts((int) $workspace->id);
    }

    /**
     * Deletes every sample row and its files, unlinks the sample contract
     * types from document types, and forgets that the set was loaded. A
     * sample contract type a real hire already uses is archived instead, so
     * that hire keeps their contract.
     *
     * @return array{removed: true, contract_types: int, cases: int}
     */
    public function remove(Workspace $workspace, ?User $user): array
    {
        $workspaceId = (int) $workspace->id;
        $cases = EmployeeCase::query()->where('workspace_id', $workspaceId)->where('is_sample', true)->get();
        $types = EmployeeContractType::query()->where('workspace_id', $workspaceId)->where('is_sample', true)->get();
        $typeIds = $types->pluck('id')->map(fn ($id) => (int) $id)->all();
        $prefixes = $cases->map(fn (EmployeeCase $case) => $this->storage->casePrefix($case))->all();
        $deletedTypes = 0;

        DB::transaction(function () use ($workspaceId, $cases, $types, $typeIds, &$prefixes, &$deletedTypes, $user, $workspace) {
            if ($typeIds !== []) {
                EmployeeDocumentType::query()->where('workspace_id', $workspaceId)->whereNotNull('required_contract_type_ids')->get()
                    ->each(function (EmployeeDocumentType $type) use ($typeIds) {
                        $ids = array_map('intval', (array) $type->required_contract_type_ids);
                        $kept = array_values(array_diff($ids, $typeIds));
                        if ($kept !== $ids) {
                            $type->forceFill(['required_contract_type_ids' => $kept])->save();
                        }
                    });
            }

            // The foreign keys cascade too; deleting the children by hand keeps
            // this right on a connection that does not enforce them.
            $caseIds = $cases->pluck('id')->all();
            EmployeeFilePage::query()->whereIn('case_id', $caseIds)->delete();
            EmployeeFile::query()->whereIn('case_id', $caseIds)->delete();
            EmployeePortalLink::query()->whereIn('case_id', $caseIds)->delete();
            EmployeeEvent::query()->whereIn('case_id', $caseIds)->delete();
            EmployeeCaseItem::query()->whereIn('case_id', $caseIds)->delete();
            EmployeeCase::query()->whereIn('id', $caseIds)->delete();

            foreach ($types as $type) {
                if (EmployeeCase::query()->where('contract_type_id', $type->id)->exists()) {
                    $type->forceFill(['archived_at' => $type->archived_at ?? now()])->save();

                    continue;
                }
                $prefixes[] = $this->contractFiles->prefix($type);
                $type->delete();
                $deletedTypes++;
            }

            EmployeeDocumentType::query()->where('workspace_id', $workspaceId)->where('is_sample', true)
                ->whereDoesntHave('items')->delete();

            EmployeeSettings::forWorkspace($workspaceId)->forceFill(['sample_loaded_at' => null])->save();

            $this->audit->record($workspaceId, null, 'sample.removed', [
                'contract_types' => $deletedTypes,
                'cases' => $cases->count(),
            ], $user, EmployeeEvent::ACTOR_USER, 'workspace', $workspace->id);
        });

        foreach ($prefixes as $prefix) {
            try {
                $this->storage->deleteDirectory($prefix);
            } catch (Throwable $exception) {
                Log::warning('Employee sample files could not be deleted', ['exception' => $exception::class, 'workspace_id' => $workspaceId]);
            }
        }

        return ['removed' => true, 'contract_types' => $deletedTypes, 'cases' => $cases->count()];
    }

    /** @return array<string, EmployeeContractType> by name */
    private function contractTypes(Workspace $workspace, array $manifest, array &$written): array
    {
        $contract = $manifest['contract'];
        $pdf = $this->asset($contract['file']);
        $pages = array_map(fn (array $page) => $this->asset($page['image']), $contract['pages']);
        $spots = array_values(array_filter(array_map([ContractValues::class, 'spot'], (array) ($contract['spots'] ?? []))));
        $position = (int) EmployeeContractType::query()->where('workspace_id', $workspace->id)->max('position');

        $out = [];
        foreach (self::CONTRACT_TYPES as $index => $definition) {
            $type = EmployeeContractType::query()->create([
                'workspace_id' => $workspace->id,
                'name' => $definition['name'],
                'role' => $definition['role'],
                'hourly_rate' => $definition['rate'],
                'status' => EmployeeContractType::STATUS_PROCESSING,
                'position' => $position + ($index + 1) * 10,
                'is_sample' => true,
            ]);
            $written[] = $this->contractFiles->prefix($type);

            $this->contractFiles->store($type, $pdf, 'הסכם העסקה לדוגמה - ' . $definition['name'] . '.pdf', (string) ($contract['text'] ?? ''), $pages, [], propose: false);
            $type->forceFill(['fields' => $spots, 'status' => EmployeeContractType::STATUS_READY])->save();

            $out[$definition['name']] = $type;
        }

        return $out;
    }

    private function linkAfterschool(int $workspaceId, EmployeeContractType $type): void
    {
        $afterschool = EmployeeDocumentType::query()->where('workspace_id', $workspaceId)->where('key', 'afterschool')->whereNull('archived_at')->first();
        if ($afterschool === null || $afterschool->required_for !== EmployeeDocumentType::REQUIRED_CONTRACT_TYPES) {
            return;
        }
        $ids = array_map('intval', (array) $afterschool->required_contract_type_ids);
        if (! in_array((int) $type->id, $ids, true)) {
            $ids[] = (int) $type->id;
            $afterschool->forceFill(['required_contract_type_ids' => $ids])->save();
        }
    }

    private function hire(Workspace $workspace, User $user, int $n, array $hire, EmployeeContractType $type, array &$written): void
    {
        $now = CarbonImmutable::now();
        $story = self::story($hire['story']);
        $created = $now->subDays($story['created'])->setTime(9, 10 + $n);

        $case = new EmployeeCase();
        $case->forceFill([
            'workspace_id' => $workspace->id,
            'created_by' => $user->id,
            'owner_user_id' => $user->id,
            'contract_type_id' => $type->id,
            'full_name' => $hire['name'],
            'id_number' => $hire['id'],
            'phone' => sprintf('+9725000000%02d', $n),
            'email' => 'sample' . $n . '@example.test',
            'role' => $type->role,
            'hourly_rate' => $type->hourly_rate,
            'start_date' => $now->addDays($hire['start'])->toDateString(),
            'site' => $hire['site'],
            'status' => EmployeeCase::STATUS_DRAFT,
            'is_sample' => true,
            'created_at' => $created,
            'updated_at' => $created,
        ])->save();
        $written[] = $this->storage->casePrefix($case);

        $this->caseItems->sync($case);
        $this->event($case, 'case.created', ['contract_type_id' => $type->id, 'source' => 'sample'], $created, $user);

        $items = $case->items()->with('documentType')->get()
            ->each(fn (EmployeeCaseItem $item) => $item->setRelation('case', $case))
            ->keyBy(fn (EmployeeCaseItem $item) => (string) ($item->documentType->key ?? $item->document_type_id));

        $last = $created;
        if ($story['sent'] !== null) {
            $sent = $now->subDays($story['sent'])->setTime(9, 40 + $n);
            $this->links->issue($case, $user, 'sms');
            $case->forceFill(['sent_at' => $sent])->save();
            $this->event($case, 'case.sent', ['channel' => 'sms', 'delivery' => 'sent'], $sent, $user, 'link');
            $last = $sent;
        }
        if ($story['opened'] !== null) {
            $opened = $now->subDays($story['opened'])->setTime(18, 5 + $n);
            $case->forceFill(['first_opened_at' => $opened, 'last_hire_activity_at' => $opened])->save();
            $this->event($case, 'portal.opened', ['scope' => 'case', 'channel' => 'sms'], $opened, null, 'link');
            $last = $opened;
        }

        foreach ($story['drafts'] as $key => $draft) {
            $item = $items->get($key);
            if ($item !== null) {
                $item->forceFill(['draft' => $draft === 'site' ? ['program' => $hire['site']] : $draft])->save();
            }
        }

        foreach ($story['items'] as $key => $plan) {
            $item = $items->get($key);
            if ($item === null) {
                continue;
            }
            $last = max($last, $this->fillItem($case, $item, $n, $hire, $plan, $user, $now));
        }

        foreach ($story['due'] as $key => $days) {
            $items->get($key)?->forceFill(['due_date' => $now->addDays($days)->toDateString()])->save();
        }

        if ($story['bundle'] !== null) {
            $last = max($last, $this->bundle($case, $n, $hire, $now->subDays($story['bundle'])->setTime(21, 30)));
        }

        $case->refresh();
        $status = CaseStatus::derive($case, $case->items()->get());
        $case->forceFill([
            'status' => $status,
            'status_changed_at' => $last,
            'completed_at' => $status === EmployeeCase::STATUS_COMPLETED ? $last : null,
            'updated_at' => $last,
        ]);
        $case->timestamps = false;
        $case->save();
    }

    /**
     * Hands one item in (and decides it) as the plan says. Returns the time of
     * its last step.
     *
     * @param  array{0: string, 1: int, 2?: int, 3?: array}  $plan  [S|A|R, submitted days ago, reviewed days ago, options]
     */
    private function fillItem(EmployeeCase $case, EmployeeCaseItem $item, int $n, array $hire, array $plan, User $user, CarbonImmutable $now): CarbonImmutable
    {
        [$decision, $submittedDays] = $plan;
        $reviewedDays = $plan[2] ?? null;
        $options = $plan[3] ?? [];
        $type = $item->documentType;
        $submitted = $now->subDays($submittedDays)->setTime(19, 0)->addMinutes(7 * $n + (int) $type->index_number % 50);
        $attributes = ['submitted_at' => $submitted, 'draft' => null];

        switch ($type->kind) {
            case EmployeeDocumentType::KIND_CONTRACT:
                $attributes['confirmed_at'] = $submitted;
                break;
            case EmployeeDocumentType::KIND_FILL:
                $attributes['data'] = SubFormFields::clean(SubFormFields::normalize($type->fields), self::answers((string) $type->key, $hire, $options));
                break;
            case EmployeeDocumentType::KIND_PENSION:
                if (($options['mode'] ?? 'existing') === 'choose') {
                    $funds = array_values(array_filter(array_map(fn ($f) => $f['name'] ?? null, (array) config('employees.pension.funds', []))));
                    $attributes['data'] = ['mode' => 'choose', 'fund_name' => $funds[$n % max(1, count($funds))] ?? 'הראל פנסיה'];
                } else {
                    $attributes['data'] = ['mode' => 'existing', 'fund_name' => null];
                    $this->upload($case, $item, 'pension', $n, $hire, $submitted);
                }
                break;
            case EmployeeDocumentType::KIND_UPLOAD:
                if (self::uploadsFor((string) $type->key) === []) {
                    return $now->subDays($submittedDays);
                }
                foreach (self::uploadsFor((string) $type->key) as $doc) {
                    $this->upload($case, $item, $doc, $n, $hire, $submitted, $options['cropped'] ?? false);
                }
                break;
        }

        if ($type->signature_mode === EmployeeDocumentType::SIGNATURE_DRAW) {
            $path = $this->storage->casePrefix($case) . '/signatures/' . $item->id . '.png';
            $this->storage->put($path, $this->signature());
            $attributes += ['signature_path' => $path, 'signed_at' => $submitted, 'confirmed_at' => $type->consent_text ? $submitted : null];
        } elseif ($type->signature_mode === EmployeeDocumentType::SIGNATURE_CONFIRM) {
            $attributes['confirmed_at'] = $submitted;
        }

        $attributes['state'] = $type->requires_review ? EmployeeCaseItem::STATE_REVIEW : EmployeeCaseItem::STATE_SUBMITTED;
        $meta = ['document' => $type->name, 'index_number' => $type->index_number];
        $this->event($case, 'item.submitted', $meta + ['signed' => isset($attributes['signed_at']), 'confirmed' => isset($attributes['confirmed_at'])], $submitted, null, 'item', $item->id);
        $last = $submitted;

        if ($reviewedDays !== null && $type->requires_review && in_array($decision, ['A', 'R'], true)) {
            $reviewed = max($submitted->addHours(2), $now->subDays($reviewedDays)->setTime(10, 15)->addMinutes(3 * $n));
            $attributes += ['reviewed_at' => $reviewed, 'reviewed_by' => $user->id];
            if ($decision === 'A') {
                $attributes['state'] = EmployeeCaseItem::STATE_APPROVED;
                $this->event($case, 'item.approved', $meta, $reviewed, $user, 'item', $item->id);
            } else {
                $attributes['state'] = EmployeeCaseItem::STATE_REJECTED;
                $attributes['rejection_reason'] = self::REJECTION_REASON;
                $attributes['rejection_count'] = 1;
                $this->event($case, 'item.rejected', $meta, $reviewed, $user, 'item', $item->id);
            }
            $last = $reviewed;
        }

        $item->forceFill($attributes + ['updated_at' => $last]);
        $item->timestamps = false;
        $item->save();

        return $last;
    }

    /** One synthetic document, typed with the hire's details, uploaded into the item. */
    private function upload(EmployeeCase $case, EmployeeCaseItem $item, string $doc, int $n, array $hire, CarbonImmutable $at, bool $cropped = false): void
    {
        [$jpeg, $text] = $this->document($doc, $n, $hire, $cropped);
        $file = $this->ingestor->ingest($case, $jpeg, self::UPLOADS[$doc]['name'], [
            'intent' => FileIngestor::INTENT_ITEM,
            'item' => $item,
            'part_key' => self::UPLOADS[$doc]['part'],
            'source' => EmployeeFile::SOURCE_HIRE,
            'pages' => [['image' => $jpeg, 'text' => $text]],
            'dispatch' => false,
            'audit' => false,
        ]);

        $extracted = $this->facts($doc, $hire, $cropped);
        EmployeeFilePage::query()->where('file_id', $file->id)->get()->each(function (EmployeeFilePage $page) use ($case, $extracted, $at) {
            $page->forceFill([
                'extracted' => $extracted,
                'warnings' => SmartFiler::warnings($case, $extracted),
                'confirmed_at' => $at,
                'created_at' => $at,
                'updated_at' => $at,
            ]);
            $page->timestamps = false;
            $page->save();
        });
        $this->backdate($file, $at);
        $this->event($case, 'file.uploaded', [
            'intent' => FileIngestor::INTENT_ITEM, 'pages' => 1, 'kind' => 'image', 'source' => EmployeeFile::SOURCE_HIRE,
            'document' => $item->documentType->name, 'index_number' => $item->documentType->index_number,
        ], $at, null, 'file', $file->id);
    }

    /** "Everything in one file": four pages the text classifier proposes into stations, unconfirmed. */
    private function bundle(EmployeeCase $case, int $n, array $hire, CarbonImmutable $at): CarbonImmutable
    {
        $pages = [];
        foreach (['id_front', 'id_appendix', 'bank', 'pension'] as $doc) {
            [$jpeg, $text] = $this->document($doc, $n, $hire);
            $pages[] = ['image' => $jpeg, 'text' => $text];
        }
        $pdf = JpegPdfWriter::write(array_column($pages, 'image'));

        $file = $this->ingestor->ingest($case, $pdf, 'מסמכים לקליטה.pdf', [
            'intent' => FileIngestor::INTENT_BUNDLE,
            'source' => EmployeeFile::SOURCE_HIRE,
            'pages' => $pages,
            'dispatch' => false,
            'audit' => false,
        ]);
        $this->event($case, 'file.uploaded', [
            'intent' => FileIngestor::INTENT_BUNDLE, 'pages' => count($pages), 'kind' => 'pdf', 'source' => EmployeeFile::SOURCE_HIRE,
        ], $at, null, 'file', $file->id);

        $this->filer->fileBundle($file, useAi: false);

        $filedAt = $at->addMinutes(1);
        EmployeeEvent::query()->where('case_id', $case->id)->where('action', 'file.filed')->where('subject_id', $file->id)
            ->update(['created_at' => $filedAt]);
        EmployeeFilePage::query()->where('file_id', $file->id)->update(['created_at' => $at, 'updated_at' => $filedAt]);
        $this->backdate($file, $at, $filedAt);
        $case->forceFill(['last_hire_activity_at' => $at])->save();

        return $filedAt;
    }

    private function backdate(EmployeeFile $file, CarbonImmutable $at, ?CarbonImmutable $filedAt = null): void
    {
        EmployeeFile::query()->whereKey($file->id)->update([
            'created_at' => $at,
            'updated_at' => $filedAt ?? $at,
            'filed_at' => $file->status === EmployeeFile::STATUS_FILED || $filedAt !== null ? ($filedAt ?? $at) : null,
        ]);
    }

    /**
     * A document image with the hire's name and ID number laid into its
     * slots, and the page text the classifier reads.
     *
     * @return array{0: string, 1: string}
     */
    private function document(string $doc, int $n, array $hire, bool $cropped = false): array
    {
        $manifest = self::manifest();
        $spec = $manifest['documents'][$doc] ?? null;
        if (! is_array($spec)) {
            throw new RuntimeException('The employee sample assets are incomplete.');
        }

        $image = imagecreatefromstring($this->asset($spec['image']));
        if (! $image instanceof GdImage) {
            throw new RuntimeException('A sample document image could not be read.');
        }
        $width = imagesx($image);
        $height = imagesy($image);
        $idOnCard = in_array($doc, ['id_front', 'id_appendix'], true) ? ($hire['card_id'] ?? $hire['id']) : $hire['id'];
        $cropAt = null;

        foreach ((array) ($spec['slots'] ?? []) as $slot) {
            $key = $slot['key'] === 'name' ? 'name:' . $n : 'id:' . $idOnCard;
            $this->stamp($image, $key, $slot, $width, $height, self::INK[$doc] ?? 0.68, self::TILT[$doc] ?? 0.0);
            if ($slot['key'] === 'id') {
                $cropAt = (int) round(($slot['y'] + $slot['h']) * $height) + 18;
            }
        }

        if ($cropped && $cropAt !== null && $cropAt < $height) {
            $part = imagecrop($image, ['x' => 0, 'y' => 0, 'width' => $width, 'height' => $cropAt]);
            if ($part instanceof GdImage) {
                $image = $part;
            }
        }

        ob_start();
        imagejpeg($image, null, 82);
        $jpeg = (string) ob_get_clean();
        unset($image);

        $text = trim((string) ($spec['text'] ?? '')) . "\nשם: " . $hire['name'] . "\nמספר זהות: " . $idOnCard;
        if ($cropped && $doc === 'bank') {
            $text = trim(preg_replace('/(מספר סניף|מספר חשבון|סוג החשבון)[^\n]*\n?[^\n]*/u', '', (string) ($spec['text'] ?? '')) ?? '')
                . "\nשם: " . $hire['name'] . "\nמספר זהות: " . $hire['id'];
        }

        return [$jpeg, $text];
    }

    /** Lays one sprite row (a name or a number) into a slot, right-aligned and centred vertically. */
    private function stamp(GdImage $image, string $rowKey, array $slot, int $width, int $height, float $ink, float $tilt = 0.0): void
    {
        $labels = $this->labels();
        $row = self::manifest()['labels']['rows'][$rowKey] ?? null;
        if ($labels === null || ! is_array($row) || count($row) < 4) {
            return;
        }
        [$rx, $ry, $rw, $rh] = array_map('floatval', $row);
        $bx = $slot['x'] * $width;
        $by = $slot['y'] * $height;
        $bw = $slot['w'] * $width;
        $bh = $slot['h'] * $height;
        if ($rw <= 0 || $rh <= 0 || $bw <= 0 || $bh <= 0) {
            return;
        }

        $scale = min(($bh * $ink) / $rh, $bw / $rw);
        $dw = (int) round($rw * $scale);
        $dh = (int) round($rh * $scale);
        $dx = (int) round($bx + $bw - $dw);
        $dy = (int) round($by + ($bh - $dh) / 2);

        imagealphablending($image, true);
        if ($tilt == 0.0) {
            imagecopyresampled($image, $labels, $dx, $dy, (int) round($rx), (int) round($ry), $dw, $dh, (int) round($rw), (int) round($rh));

            return;
        }

        $ink = imagecreatetruecolor(max(1, $dw), max(1, $dh));
        imagealphablending($ink, false);
        imagesavealpha($ink, true);
        imagefill($ink, 0, 0, imagecolorallocatealpha($ink, 0, 0, 0, 127));
        imagecopyresampled($ink, $labels, 0, 0, (int) round($rx), (int) round($ry), $dw, $dh, (int) round($rw), (int) round($rh));
        $turned = imagerotate($ink, $tilt, imagecolorallocatealpha($ink, 0, 0, 0, 127));
        if (! $turned instanceof GdImage) {
            imagecopy($image, $ink, $dx, $dy, 0, 0, $dw, $dh);

            return;
        }
        imagesavealpha($turned, true);
        $tw = imagesx($turned);
        $th = imagesy($turned);
        imagecopy($image, $turned, (int) round($dx + $dw / 2 - $tw / 2), (int) round($dy + $dh / 2 - $th / 2), 0, 0, $tw, $th);
    }

    private function labels(): ?GdImage
    {
        if ($this->labels === null) {
            $image = @imagecreatefromstring($this->asset(self::manifest()['labels']['image']));
            if ($image instanceof GdImage) {
                imagealphablending($image, false);
                imagesavealpha($image, true);
                $this->labels = $image;
            }
        }

        return $this->labels;
    }

    private function signature(): string
    {
        return $this->signature ??= $this->asset(self::manifest()['signature'] ?? 'signature.png');
    }

    private function asset(string $name): string
    {
        $path = self::assetPath($name);
        $bytes = is_file($path) ? file_get_contents($path) : false;
        if ($bytes === false || $bytes === '') {
            throw new RuntimeException('The employee sample assets are incomplete.');
        }

        return $bytes;
    }

    /** What a reading of the document would find: the details it shows. */
    private function facts(string $doc, array $hire, bool $cropped): array
    {
        $id = in_array($doc, ['id_front', 'id_appendix'], true) ? ($hire['card_id'] ?? $hire['id']) : $hire['id'];
        $facts = ['full_name' => $hire['name'], 'id_number' => $id];

        return match ($doc) {
            'bank' => $facts + ['bank_name' => self::SAMPLE_BANK, 'branch' => '123'] + ($cropped ? [] : ['account' => '456789']),
            'pension' => $facts + ['fund_name' => self::SAMPLE_FUND],
            'id_front' => $facts + ['issue_date' => '2020-01-01'],
            default => $facts,
        };
    }

    /** @return list<string> the documents an upload item gets */
    private static function uploadsFor(string $key): array
    {
        return match ($key) {
            'id_card' => ['id_front', 'id_appendix'],
            'bank' => ['bank'],
            'police' => ['police'],
            'form_101' => ['form_101'],
            default => [],
        };
    }

    private static function answers(string $key, array $hire, array $options): array
    {
        return match ($key) {
            'relatives' => ($options['relatives'] ?? false)
                ? ['has_relatives' => 'כן', 'relatives' => [['name' => 'אבי ' . (explode(' ', $hire['name'])[1] ?? 'כהן'), 'relation' => 'אח/ות', 'unit' => 'אחזקה, ' . $hire['site']]], 'declare' => true]
                : ['has_relatives' => 'לא', 'declare' => true],
            'confidentiality' => ['agree' => true],
            'conflict' => ($options['other_work'] ?? false)
                ? ['has_conflict' => 'לא', 'other_work' => 'כן', 'other_employer' => 'סייעת בגן פרטי, יומיים בשבוע', 'declare' => true]
                : ['has_conflict' => 'לא', 'other_work' => 'לא', 'declare' => true],
            'afterschool' => ['program' => $hire['site'], 'days' => ['א׳', 'ב׳', 'ג׳', 'ד׳'], 'hours' => '13:00–17:00', 'procedure' => true],
            default => [],
        };
    }

    /**
     * Each story: when the case was created, sent and opened (days ago),
     * drafts, the items handed in ([S|A|R, submitted, reviewed, options]),
     * due dates (days from today) and the bundle (days ago).
     *
     * @return array{created: int, sent: ?int, opened: ?int, drafts: array, items: array, due: array, bundle: ?int}
     */
    private static function story(string $story): array
    {
        $base = ['created' => 1, 'sent' => null, 'opened' => null, 'drafts' => [], 'items' => [], 'due' => [], 'bundle' => null];
        $all = fn (string $decision, int $submitted, ?int $reviewed) => [
            'contract' => ['S', $submitted + 1],
            'relatives' => [$decision, $submitted, $reviewed],
            'confidentiality' => [$decision, $submitted, $reviewed],
            'conflict' => [$decision, $submitted, $reviewed],
            'afterschool' => [$decision, $submitted, $reviewed],
            'form_101' => [$decision, $submitted, $reviewed],
            'police' => [$decision, $submitted, $reviewed],
            'id_card' => [$decision, $submitted, $reviewed],
            'bank' => [$decision, $submitted, $reviewed],
            'pension' => [$decision, $submitted, $reviewed],
        ];

        return match ($story) {
            'draft' => $base,
            'sent' => ['created' => 3, 'sent' => 3] + $base,
            'opened' => ['created' => 6, 'sent' => 6, 'opened' => 5] + $base,
            'drafting' => ['created' => 4, 'sent' => 4, 'opened' => 2,
                'drafts' => ['relatives' => ['has_relatives' => 'לא'], 'afterschool' => 'site']] + $base,
            'bundle' => ['created' => 9, 'sent' => 9, 'opened' => 8, 'bundle' => 1, 'due' => ['pension' => 3],
                'items' => [
                    'contract' => ['S', 8],
                    'relatives' => ['S', 8], 'confidentiality' => ['A', 8, 6], 'conflict' => ['S', 8],
                    'form_101' => ['S', 7], 'police' => ['S', 7],
                ]] + $base,
            'overdue' => ['created' => 16, 'sent' => 16, 'opened' => 15, 'due' => ['pension' => -2],
                'items' => array_diff_key($all('A', 14, 12), ['pension' => true])] + $base,
            'review' => ['created' => 12, 'sent' => 12, 'opened' => 11,
                'items' => array_replace($all('S', 6, null), [
                    'contract' => ['S', 10],
                    'confidentiality' => ['A', 9, 7],
                    'form_101' => ['A', 8, 7],
                    'relatives' => ['S', 9, null, ['relatives' => true]],
                    'pension' => ['S', 5, null, ['mode' => 'choose']],
                ])] + $base,
            'mismatch' => ['created' => 7, 'sent' => 7, 'opened' => 6,
                'items' => array_replace($all('S', 2, null), [
                    'contract' => ['S', 5],
                    'conflict' => ['S', 3, null, ['other_work' => true]],
                    'police' => ['A', 4, 2],
                ])] + $base,
            'returned' => ['created' => 11, 'sent' => 11, 'opened' => 10,
                'items' => array_replace($all('A', 8, 4), [
                    'bank' => ['R', 6, 2, ['cropped' => true]],
                    'pension' => ['S', 6],
                ])] + $base,
            'completed' => ['created' => 20, 'sent' => 20, 'opened' => 19, 'items' => $all('A', 17, 14)] + $base,
            default => $base,
        };
    }

    private function event(EmployeeCase $case, string $action, array $meta, CarbonImmutable $at, ?User $actor, ?string $subjectType = 'case', string|int|null $subjectId = null): void
    {
        EmployeeEvent::query()->create([
            'workspace_id' => $case->workspace_id,
            'case_id' => $case->id,
            'actor_type' => $actor !== null ? EmployeeEvent::ACTOR_USER : EmployeeEvent::ACTOR_HIRE,
            'actor_user_id' => $actor?->id,
            'action' => $action,
            'subject_type' => $subjectType,
            'subject_id' => $subjectId === null ? ($subjectType === 'case' ? (string) $case->id : null) : (string) $subjectId,
            'meta' => $meta === [] ? null : $meta,
            'created_at' => $at,
        ]);
    }
}
