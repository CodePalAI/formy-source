<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeContractType;
use App\Models\Employees\EmployeeDocumentType;
use App\Models\Employees\EmployeeFile;
use App\Models\Employees\EmployeeFilePage;
use App\Models\Employees\EmployeePortalLink;
use App\Models\Employees\EmployeeSettings;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Employees\Files\PagePresenter;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use stdClass;

/**
 * The JSON of an employee file (contract §2): the register row, the file
 * itself, each item with its station, the hire's portal, and the catalog and
 * contract-type entries of settings. Pages and files come from
 * PagePresenter. Shared with the file and download controllers.
 *
 * Contact details are left out of rows for a member who may not open
 * documents (the viewer role), and so are answers, files and pages.
 */
class CasePresenter
{
    /** What a register row needs, loaded once for a page of rows. */
    public const ROW_RELATIONS = ['contractType:id,name', 'owner:id,name', 'items.documentType'];

    public function __construct(
        private PagePresenter $pages,
        private EmployeeStorage $storage,
        private Attention $attention,
    ) {
    }

    /** Adds the row relations and the "has a working link" flag to a cases query. */
    public static function withRowRelations(Builder $query): Builder
    {
        return $query->with(self::ROW_RELATIONS)->withExists(['links as has_usable_link' => Attention::usableLink()]);
    }

    /** Stations order: by catalog position, then index number, so the contract (100) comes first. */
    public static function sortItems(Collection $items): Collection
    {
        return $items->sortBy(fn (EmployeeCaseItem $i) => [
            (int) ($i->documentType?->position ?? 0),
            (int) ($i->documentType?->index_number ?? 0),
            (int) $i->id,
        ])->values();
    }

    public function station(EmployeeCaseItem $item): array
    {
        $type = $item->documentType;

        return [
            'id' => $item->id,
            'document_type_id' => $item->document_type_id,
            'key' => $type?->key,
            'index' => (string) $type?->index_number,
            'name' => $type?->name,
            'kind' => $type?->kind,
            'signature_mode' => $type?->signature_mode,
            'state' => $item->state,
            'required' => (bool) $item->required,
            'due_date' => $item->due_date?->toDateString(),
        ];
    }

    /** @return list<array<string, mixed>> */
    public function stations(Collection $items): array
    {
        return self::sortItems($items)->map(fn (EmployeeCaseItem $i) => $this->station($i))->all();
    }

    /** @return array{done: int, total: int} */
    public static function progress(Collection $items): array
    {
        $required = $items->filter(fn (EmployeeCaseItem $i) => $i->required);

        return [
            'done' => $required->filter(fn (EmployeeCaseItem $i) => $i->isDone())->count(),
            'total' => $required->count(),
        ];
    }

    /** What the hire has handed in (sent, in review or approved): the portal's count, which does not wait on HR. */
    public static function handedIn(Collection $items): array
    {
        $required = $items->filter(fn (EmployeeCaseItem $i) => $i->required);

        return [
            'done' => $required->filter(fn (EmployeeCaseItem $i) => in_array($i->state, [EmployeeCaseItem::STATE_SUBMITTED, EmployeeCaseItem::STATE_REVIEW, EmployeeCaseItem::STATE_APPROVED], true))->count(),
            'total' => $required->count(),
        ];
    }

    /** The pension item's deadline, for a row (`null` when the file has no pension item). */
    public static function pension(Collection $items, ?CarbonInterface $today = null): ?array
    {
        $item = $items->first(fn (EmployeeCaseItem $i) => $i->documentType?->kind === EmployeeDocumentType::KIND_PENSION);
        if ($item === null) {
            return null;
        }
        $due = $item->due_date ?? PensionDeadline::for($item->case?->start_date, $today);

        return [
            'due_date' => $due->toDateString(),
            'days_left' => PensionDeadline::daysLeft($due, $today),
            'done' => $item->isDone(),
        ];
    }

    /**
     * A register row (§2.4). Without `$contact`, no phone and no email.
     */
    public function row(EmployeeCase $case, bool $contact = true, ?int $stallDays = null): array
    {
        $items = $case->relationLoaded('items') ? $case->items : $case->items()->with('documentType')->get();
        $items->each(fn (EmployeeCaseItem $i) => $i->setRelation('case', $case));
        $hasLink = $case->getAttribute('has_usable_link') ?? $case->links()->where(Attention::usableLink())->exists();
        $stallDays ??= Attention::stallDays(EmployeeSettings::forWorkspace($case->workspace_id));
        $contractType = $case->contractType;

        $row = [
            'id' => $case->id,
            'full_name' => $case->full_name,
            'id_number' => $case->id_number,
        ];
        if ($contact) {
            $row['phone'] = $case->phone;
            $row['email'] = $case->email;
        }

        return $row + [
            'role' => $case->role,
            'hourly_rate' => self::money($case->hourly_rate),
            'start_date' => $case->start_date?->toDateString(),
            'site' => $case->site,
            'contract_type' => $contractType ? ['id' => $contractType->id, 'name' => $contractType->name] : null,
            'status' => $case->status,
            'status_changed_at' => self::iso($case->status_changed_at),
            'sent_at' => self::iso($case->sent_at),
            'first_opened_at' => self::iso($case->first_opened_at),
            'last_hire_activity_at' => self::iso($case->last_hire_activity_at),
            'completed_at' => self::iso($case->completed_at),
            'owner' => self::userRef($case->owner),
            'is_sample' => (bool) $case->is_sample,
            'batch' => $case->batch,
            'progress' => self::progress($items),
            'stations' => $this->stations($items),
            'attention' => $this->attention->forRow($case, $items, (bool) $hasLink, $stallDays),
            'pension' => self::pension($items),
        ];
    }

    /** @param iterable<EmployeeCase> $cases */
    public function rows(iterable $cases, bool $contact, int $workspaceId): array
    {
        $stallDays = Attention::stallDays(EmployeeSettings::forWorkspace($workspaceId));
        $out = [];
        foreach ($cases as $case) {
            $out[] = $this->row($case, $contact, $stallDays);
        }

        return $out;
    }

    /**
     * The employee file (§2.5), for a member with these abilities. Without
     * `files`: no answers, files, pages, unfiled pages or bundles.
     */
    public function detail(EmployeeCase $case, User $user, ?array $abilities = null): array
    {
        $workspace = $case->workspace ?? Workspace::query()->findOrFail($case->workspace_id);
        $abilities ??= app(EmployeesAccess::class)->abilities($user, $workspace);
        $withFiles = (bool) ($abilities['files'] ?? false);

        $case->loadMissing(['contractType:id,name', 'owner:id,name', 'creator:id,name', 'items.documentType', 'items.reviewer:id,name']);
        $items = self::sortItems($case->items);
        $items->each(fn (EmployeeCaseItem $i) => $i->setRelation('case', $case));

        $pages = $withFiles ? $case->pages()->orderBy('id')->get() : collect();
        $files = $withFiles ? $case->files()->orderBy('created_at')->orderBy('id')->get() : collect();

        $link = $case->links()->where('scope', EmployeePortalLink::SCOPE_CASE)->orderByDesc('id')->first();

        $out = [
            'case' => $this->row($case, $withFiles) + [
                'notes' => $case->notes,
                'extra' => self::object($case->extra),
                'created_at' => self::iso($case->created_at),
                'created_by' => self::userRef($case->creator),
                'last_reminded_at' => self::iso($case->last_reminded_at),
                'portal' => [
                    'active' => $link !== null && $link->isUsable(),
                    'expires_at' => self::iso($link?->expires_at),
                    'last_used_at' => self::iso($link?->last_used_at),
                    'channel' => $link?->channel,
                ],
            ],
            'items' => $items->map(fn (EmployeeCaseItem $i) => $this->item($i, $withFiles, $pages, $files))->all(),
        ];

        if ($withFiles) {
            $out['unfiled_pages'] = $this->pages->pages($pages->filter(fn (EmployeeFilePage $p) => $p->item_id === null && ! $p->ignored)->values());
            $out['bundles'] = $files->filter(fn (EmployeeFile $f) => $f->item_id === null)
                ->map(fn (EmployeeFile $f) => $this->pages->bundle($f))->values()->all();
        }

        $out['abilities'] = $abilities;

        return $out;
    }

    /**
     * One item as HR sees it (§2.5). `$casePages`/`$caseFiles` are the
     * case's pages and files when the caller already has them (no query per item).
     */
    public function item(EmployeeCaseItem $item, bool $withFiles = true, ?Collection $casePages = null, ?Collection $caseFiles = null): array
    {
        $item->loadMissing(['documentType', 'reviewer:id,name']);
        $type = $item->documentType;

        $out = [
            'id' => $item->id,
            'station' => $this->station($item),
            'document_type' => [
                'id' => $type?->id,
                'key' => $type?->key,
                'index' => (string) $type?->index_number,
                'name' => $type?->name,
                'kind' => $type?->kind,
                'signature_mode' => $type?->signature_mode,
                'requires_review' => (bool) $type?->requires_review,
                'parts' => self::parts($type, false),
                'instructions' => $type?->instructions,
            ],
            'state' => $item->state,
            'required' => (bool) $item->required,
            'due_date' => $item->due_date?->toDateString(),
            'submitted_at' => self::iso($item->submitted_at),
            'reviewed_at' => self::iso($item->reviewed_at),
            'reviewed_by' => self::userRef($item->reviewer),
            'rejection_reason' => $item->rejection_reason,
            'rejection_count' => (int) $item->rejection_count,
            'signed' => $item->signature_path !== null,
            'confirmed_at' => self::iso($item->confirmed_at),
        ];

        if ($withFiles) {
            [$pages, $files] = $this->itemPagesAndFiles($item, $casePages, $caseFiles);
            $out['data'] = self::object($item->data);
            $out['signature_url'] = $this->signatureUrl($item);
            $out['files'] = $files->map(fn (EmployeeFile $f) => $this->pages->file($f))->values()->all();
            $out['pages'] = $this->pages->pages($pages);
        }

        $out['pension'] = $type?->kind === EmployeeDocumentType::KIND_PENSION ? $this->itemPension($item) : null;

        return $out;
    }

    /**
     * The hire's portal (§2.16): their own file, or only the one item a fix
     * link names.
     */
    public function portal(EmployeePortalLink $link): array
    {
        $case = $link->case;
        $case->loadMissing(['workspace', 'contractType', 'items.documentType']);
        $settings = EmployeeSettings::forWorkspace($case->workspace_id);
        $items = self::sortItems($case->items);
        $items->each(fn (EmployeeCaseItem $i) => $i->setRelation('case', $case));
        $files = $case->files()->with('pages')->orderBy('created_at')->orderBy('id')->get();
        $pages = $files->flatMap(fn (EmployeeFile $f) => $f->pages);

        $visible = $link->scope === EmployeePortalLink::SCOPE_ITEM
            ? $items->filter(fn (EmployeeCaseItem $i) => (int) $i->id === (int) $link->item_id)->values()
            : $items;
        $contractType = $case->contractType;
        $id = (string) $case->id_number;

        return [
            'org' => ['name' => self::orgName($case->workspace, $settings), 'logo_url' => $this->logoUrl($settings)],
            'hire' => [
                'first_name' => $case->firstName(),
                'full_name' => $case->full_name,
                'id_last4' => $id !== '' ? substr($id, -4) : null,
            ],
            'scope' => $link->scope,
            'scoped_item_id' => $link->scope === EmployeePortalLink::SCOPE_ITEM ? (int) $link->item_id : null,
            'expires_at' => self::iso($link->expires_at),
            'contract' => [
                'type_name' => $contractType?->name,
                'role' => $case->role,
                'hourly_rate' => self::money($case->hourly_rate),
                'start_date' => $case->start_date?->toDateString(),
                'site' => $case->site,
                'has_document' => $contractType !== null && ($contractType->pdf_path !== null || $contractType->file_path !== null),
            ],
            'progress' => self::handedIn($items),
            'completed' => $case->status === EmployeeCase::STATUS_COMPLETED,
            'items' => $visible->map(fn (EmployeeCaseItem $i) => $this->portalItem($i, $files, $pages))->all(),
            // Only the bundles still waiting for the hire: once its filing is confirmed, a bundle is done.
            'bundles' => $link->scope === EmployeePortalLink::SCOPE_ITEM ? [] : $files
                ->filter(fn (EmployeeFile $f) => $f->item_id === null && $f->source === EmployeeFile::SOURCE_HIRE && ! self::bundleConfirmed($f))
                ->map(fn (EmployeeFile $f) => ['id' => $f->id, 'status' => $f->status, 'page_count' => (int) $f->page_count, 'confirmed' => false])
                ->values()->all(),
        ];
    }

    /** A filed bundle whose every page has been confirmed (by the hire, or placed by HR). */
    public static function bundleConfirmed(EmployeeFile $file): bool
    {
        $pages = $file->relationLoaded('pages') ? $file->pages : $file->pages()->get(['id', 'confirmed_at']);

        return $file->status === EmployeeFile::STATUS_FILED
            && $pages->isNotEmpty()
            && $pages->every(fn (EmployeeFilePage $p) => $p->confirmed_at !== null);
    }

    /** One item as the hire sees it (§2.16). */
    public function portalItem(EmployeeCaseItem $item, ?Collection $caseFiles = null, ?Collection $casePages = null): array
    {
        $item->loadMissing('documentType');
        $type = $item->documentType;
        [, $files] = $this->itemPagesAndFiles($item, $casePages, $caseFiles);
        // A returned document starts again: what HR sent back is not shown as attached.
        $since = PortalSubmission::returnedAt($item);
        if ($since !== null) {
            $files = $files->filter(fn (EmployeeFile $f) => $f->created_at?->greaterThanOrEqualTo($since))->values();
        }
        $due = $item->due_date;

        return [
            'id' => $item->id,
            'station' => $this->station($item),
            'kind' => $type?->kind,
            'signature_mode' => $type?->signature_mode,
            'state' => $item->state,
            'required' => (bool) $item->required,
            'due_date' => $due?->toDateString(),
            'days_left' => $due !== null ? PensionDeadline::daysLeft($due) : null,
            'instructions' => $type?->instructions,
            'example' => $type?->example,
            'consent_text' => $type?->consent_text,
            'parts' => self::parts($type, true),
            'fields' => SubFormFields::normalize($type?->fields ?? []),
            'draft' => self::object($item->draft),
            'data' => self::object($item->data),
            'rejection_reason' => $item->state === EmployeeCaseItem::STATE_REJECTED ? $item->rejection_reason : null,
            'files' => $files->map(fn (EmployeeFile $f) => $this->pages->portalFile($f))->values()->all(),
            'pension' => $type?->kind === EmployeeDocumentType::KIND_PENSION
                ? ['funds' => self::pensionFunds()] + $this->itemPension($item)
                : null,
        ];
    }

    /** A catalog entry (§2.11). */
    public function documentType(EmployeeDocumentType $type, ?int $usage = null): array
    {
        return [
            'id' => $type->id,
            'key' => $type->key,
            'index_number' => (string) $type->index_number,
            'name' => $type->name,
            'kind' => $type->kind,
            'signature_mode' => $type->signature_mode,
            'requires_review' => (bool) $type->requires_review,
            'required_for' => $type->required_for,
            'required_contract_type_ids' => array_values(array_map('intval', $type->required_contract_type_ids ?? [])),
            'due_rule' => $type->due_rule,
            'instructions' => $type->instructions,
            'example' => $type->example,
            'consent_text' => $type->consent_text,
            'parts' => self::parts($type, true),
            'fields' => SubFormFields::normalize($type->fields ?? []),
            'source_file_name' => $type->source_file_name,
            'import_status' => $type->import_status,
            'position' => (int) $type->position,
            'is_sample' => (bool) $type->is_sample,
            'archived_at' => self::iso($type->archived_at),
            'usage_count' => (int) ($usage ?? $type->getAttribute('items_count') ?? $type->items()->count()),
        ];
    }

    /** A contract type (§2.12). */
    public function contractType(EmployeeContractType $type, ?int $casesCount = null): array
    {
        return [
            'id' => $type->id,
            'name' => $type->name,
            'role' => $type->role,
            'hourly_rate' => self::money($type->hourly_rate),
            'status' => $type->status,
            'file' => $type->file_path !== null || $type->pdf_path !== null ? [
                'name' => $type->file_name,
                'mime' => $type->file_mime,
                'size' => $type->file_size !== null ? (int) $type->file_size : null,
                'page_count' => $type->page_count !== null ? (int) $type->page_count : null,
            ] : null,
            'has_pages' => self::contractHasPages($type),
            'fields' => array_values($type->fields ?? []),
            'summary_fields' => array_values($type->summary_fields ?? []),
            'extra_document_type_ids' => array_values(array_map('intval', $type->extra_document_type_ids ?? [])),
            'proposed' => $type->proposed,
            'position' => (int) $type->position,
            'is_sample' => (bool) $type->is_sample,
            'archived_at' => self::iso($type->archived_at),
            'cases_count' => (int) ($casesCount ?? $type->getAttribute('cases_count') ?? $type->cases()->whereNull('archived_at')->count()),
        ];
    }

    public static function orgName(?Workspace $workspace, ?EmployeeSettings $settings = null): string
    {
        $name = trim((string) ($settings?->org_name ?? ''));

        return $name !== '' ? $name : trim((string) ($workspace?->name ?? ''));
    }

    /** A short-lived link to the drawn signature, for whoever may see the file's papers. */
    public function signatureUrl(EmployeeCaseItem $item): ?string
    {
        $path = $item->signature_path;

        return is_string($path) && $path !== '' && EmployeeStorage::isKey($path) ? $this->storage->temporaryUrl($path) : null;
    }

    public function logoUrl(?EmployeeSettings $settings): ?string
    {
        $path = $settings?->logo_path;

        return is_string($path) && $path !== '' && EmployeeStorage::isKey($path) ? $this->storage->temporaryUrl($path) : null;
    }

    /** @return list<string> */
    public static function pensionFunds(): array
    {
        return array_values(array_filter(array_map(
            fn ($fund) => is_array($fund) ? (string) ($fund['name'] ?? '') : (string) $fund,
            (array) config('employees.pension.funds', []),
        ), fn (string $name) => $name !== ''));
    }

    public static function userRef(?User $user): ?array
    {
        return $user === null ? null : ['id' => $user->id, 'name' => $user->name];
    }

    public static function iso(?CarbonInterface $at): ?string
    {
        return $at?->toIso8601String();
    }

    public static function money(mixed $value): int|float|null
    {
        if ($value === null || $value === '') {
            return null;
        }
        $number = (float) $value;

        return floor($number) === $number ? (int) $number : $number;
    }

    /** An associative array as a JSON object (`{}` when empty). */
    public static function object(mixed $value): array|stdClass
    {
        return is_array($value) && $value !== [] ? $value : new stdClass();
    }

    /**
     * The contract type's page images, as BE-docs stores them in its `pages`
     * column: `[{number, path, width, height}]`.
     *
     * @return list<array{number: int, path: string, width: ?int, height: ?int}>
     */
    public static function contractPageRows(EmployeeContractType $type): array
    {
        $pages = $type->getAttribute('pages');
        if (is_string($pages)) {
            $pages = json_decode($pages, true);
        }
        $out = [];
        foreach (is_array($pages) ? $pages : [] as $page) {
            if (! is_array($page) || ! is_string($page['path'] ?? null) || ! EmployeeStorage::isKey($page['path'])) {
                continue;
            }
            $out[] = [
                'number' => (int) ($page['number'] ?? count($out) + 1),
                'path' => $page['path'],
                'width' => isset($page['width']) ? (int) $page['width'] : null,
                'height' => isset($page['height']) ? (int) $page['height'] : null,
            ];
        }
        usort($out, fn (array $a, array $b) => $a['number'] <=> $b['number']);

        return $out;
    }

    /** Whether the hire can read the contract as page images. */
    public static function contractHasPages(EmployeeContractType $type): bool
    {
        return self::contractPageRows($type) !== [];
    }

    /** @return list<array{number: int, image_url: string, width: ?int, height: ?int}> */
    public function contractPages(EmployeeContractType $type): array
    {
        return array_map(fn (array $p) => [
            'number' => $p['number'],
            'image_url' => $this->storage->temporaryUrl($p['path']),
            'width' => $p['width'],
            'height' => $p['height'],
        ], self::contractPageRows($type));
    }

    private function itemPension(EmployeeCaseItem $item): array
    {
        $due = $item->due_date ?? PensionDeadline::for($item->case?->start_date);

        return ['due_date' => $due->toDateString(), 'days_left' => PensionDeadline::daysLeft($due)];
    }

    /**
     * An item's pages (filed under it, not ignored) and files (uploaded for
     * it, or holding one of its pages).
     *
     * @return array{0: Collection<int, EmployeeFilePage>, 1: Collection<int, EmployeeFile>}
     */
    private function itemPagesAndFiles(EmployeeCaseItem $item, ?Collection $casePages, ?Collection $caseFiles): array
    {
        $casePages ??= EmployeeFilePage::query()->where('case_id', $item->case_id)->where('item_id', $item->id)->orderBy('id')->get();
        $pages = $casePages->filter(fn (EmployeeFilePage $p) => (int) $p->item_id === (int) $item->id && ! $p->ignored)->values();
        $fileIds = $pages->pluck('file_id')->unique()->all();

        $caseFiles ??= EmployeeFile::query()->where('case_id', $item->case_id)
            ->where(fn ($q) => $q->where('item_id', $item->id)->orWhereIn('id', $fileIds))
            ->orderBy('created_at')->orderBy('id')->get();
        $files = $caseFiles->filter(fn (EmployeeFile $f) => (int) $f->item_id === (int) $item->id || in_array($f->id, $fileIds, true))->values();

        return [$pages, $files];
    }

    /** @return list<array<string, string>> */
    private static function parts(?EmployeeDocumentType $type, bool $withCapture): array
    {
        $out = [];
        foreach ((array) ($type?->parts ?? []) as $part) {
            if (! is_array($part) || ! is_string($part['key'] ?? null)) {
                continue;
            }
            $entry = ['key' => $part['key'], 'label' => (string) ($part['label'] ?? $part['key'])];
            if ($withCapture) {
                $entry['capture'] = in_array($part['capture'] ?? null, ['camera', 'file', 'any'], true) ? $part['capture'] : 'any';
            }
            $out[] = $entry;
        }

        return $out;
    }
}
