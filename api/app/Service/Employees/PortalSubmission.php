<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeDocumentType;
use App\Models\Employees\EmployeeFile;
use App\Models\Employees\EmployeeFilePage;
use App\Models\Employees\EmployeePortalLink;
use App\Models\Employees\EmployeeSettings;
use App\Service\Employees\Files\ContractValues;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * What the hire does in the portal: autosave an item, hand it in, and read
 * their contract with their own details filled in.
 *
 * Handing in checks the item's kind (contract §2.16): a sub-form's answers
 * with the same rules the portal applies, the files of an upload (each part,
 * unless one photo shows them all), the pension choice, and the signature or
 * confirmation the item's signature mode asks for. The signature is a PNG of
 * at most 300KB, kept privately under the case.
 */
class PortalSubmission
{
    public const SIGNATURE_MAX_BYTES = 307200;

    public function __construct(
        private CaseItems $items,
        private EmployeeStorage $storage,
        private CasePresenter $presenter,
    ) {
    }

    public function draft(EmployeeCaseItem $item, ?array $draft): CarbonInterface
    {
        if ($item->state === EmployeeCaseItem::STATE_APPROVED) {
            throw ValidationException::withMessages(['draft' => trans('employees.portal.approved')]);
        }
        $now = now();
        $item->forceFill(['draft' => $draft === [] ? null : $draft])->save();

        return $now;
    }

    public function submit(EmployeeCaseItem $item, array $input): EmployeeCaseItem
    {
        $item->loadMissing(['documentType', 'case']);
        $type = $item->documentType;
        if ($item->state === EmployeeCaseItem::STATE_APPROVED) {
            throw ValidationException::withMessages(['item' => trans('employees.portal.approved')]);
        }

        $errors = [];
        $data = null;
        $combined = (bool) ($input['combined'] ?? false);

        switch ($type->kind) {
            case EmployeeDocumentType::KIND_FILL:
                $fields = SubFormFields::normalize($type->fields ?? []);
                $answers = is_array($input['answers'] ?? null) ? $input['answers'] : [];
                foreach (SubFormFields::validate($fields, $answers) as $id => $messages) {
                    $errors['answers.' . $id] = $messages;
                }
                $data = SubFormFields::clean($fields, $answers);
                break;

            case EmployeeDocumentType::KIND_UPLOAD:
                $errors += $this->fileErrors($item, $type, $combined);
                $data = $combined ? ['combined' => true] : null;
                break;

            case EmployeeDocumentType::KIND_PENSION:
                $mode = $input['mode'] ?? null;
                if ($mode === 'existing') {
                    $errors += $this->fileErrors($item, null, true);
                    $data = ['mode' => 'existing'];
                } elseif ($mode === 'choose') {
                    $fund = trim(preg_replace('/\s+/u', ' ', (string) ($input['fund_name'] ?? '')) ?? '');
                    if (mb_strlen($fund) < 2 || mb_strlen($fund) > 120) {
                        $errors['fund_name'] = [trans('employees.portal.fund_required')];
                    }
                    $data = ['mode' => 'choose', 'fund_name' => $fund];
                } else {
                    $errors['mode'] = [trans('employees.portal.mode_required')];
                }
                break;
        }

        $signature = null;
        $rawSignature = $input['signature'] ?? null;
        if (is_string($rawSignature) && $rawSignature !== '') {
            $signature = self::decodeSignature($rawSignature, $errors);
        } elseif ($type->signature_mode === EmployeeDocumentType::SIGNATURE_DRAW) {
            $errors['signature'] = [trans('employees.portal.signature_required')];
        }
        $confirmed = filter_var($input['confirmed'] ?? false, FILTER_VALIDATE_BOOLEAN);
        if ($type->signature_mode === EmployeeDocumentType::SIGNATURE_CONFIRM && ! $confirmed) {
            $errors['confirmed'] = [trans('employees.portal.confirm_required')];
        }

        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        $since = in_array($type->kind, [EmployeeDocumentType::KIND_UPLOAD, EmployeeDocumentType::KIND_PENSION], true) ? self::returnedAt($item) : null;

        DB::transaction(function () use ($item, $data, $signature, $confirmed, $since) {
            if ($since !== null) {
                // The pages HR sent back step aside for the new ones; they stay in storage, out of the document.
                EmployeeFilePage::query()
                    ->where('case_id', $item->case_id)
                    ->where('item_id', $item->id)
                    ->whereIn('file_id', EmployeeFile::query()->where('case_id', $item->case_id)->where('created_at', '<', $since)->select('id'))
                    ->update(['ignored' => true, 'updated_at' => now()]);
            }
            $fill = ['data' => $data];
            if ($signature !== null) {
                $path = $this->storage->casePrefix($item->case) . '/signatures/' . $item->id . '.png';
                $this->storage->put($path, $signature);
                $fill += ['signature_path' => $path, 'signed_at' => now()];
            }
            if ($confirmed) {
                $fill['confirmed_at'] = now();
            }
            $item->forceFill($fill)->save();

            $this->items->submit($item, null, ['signed' => $signature !== null, 'confirmed' => $confirmed]);
        });

        return $item->refresh();
    }

    /**
     * The contract as the hire reads it: the pages with HR's spots and the
     * values that go in them, or (no page images, e.g. a DOCX) the text with
     * the labelled blanks filled in.
     */
    public function contract(EmployeePortalLink $link): array
    {
        $case = $link->case;
        $case->loadMissing(['workspace', 'contractType', 'items.documentType']);
        $type = $case->contractType;
        $item = $case->items->first(fn (EmployeeCaseItem $i) => $i->documentType?->kind === EmployeeDocumentType::KIND_CONTRACT);

        if ($link->scope === EmployeePortalLink::SCOPE_ITEM && ($item === null || (int) $link->item_id !== (int) $item->id)) {
            abort(response()->json(['message' => trans('employees.portal.out_of_scope')], 403));
        }
        if ($type === null) {
            abort(response()->json(['message' => trans('employees.portal.no_contract')], 404));
        }

        $settings = EmployeeSettings::forWorkspace($case->workspace_id);
        // One source for the values, shared with the contract PDF in the employee file.
        $values = ContractValues::for($case, $type, CasePresenter::orgName($case->workspace, $settings));
        $pages = $this->presenter->contractPages($type);

        return [
            'name' => $type->name,
            'pages' => $pages,
            'fields' => ContractValues::spots($type, $values),
            'text' => $pages === [] ? ContractValues::text($type->text_excerpt, $values) : null,
            'signature_mode' => $item?->documentType?->signature_mode ?? EmployeeDocumentType::SIGNATURE_CONFIRM,
            'confirm_text' => trim((string) ($item?->documentType?->consent_text ?? '')) ?: trans('employees.portal.contract_confirm'),
        ];
    }

    /**
     * Problems with the item's files: none at all, or (with parts and not
     * one combined photo) a part without one.
     *
     * @return array<string, list<string>>
     */
    private function fileErrors(EmployeeCaseItem $item, ?EmployeeDocumentType $type, bool $combined): array
    {
        $pages = EmployeeFilePage::query()
            ->where('case_id', $item->case_id)
            ->where('item_id', $item->id)
            ->where('ignored', false)
            ->with('file:id,item_id,part_key,status,created_at')
            ->get(['id', 'file_id', 'item_id', 'part_key', 'confirmed_at']);
        $pages = $pages->filter(fn (EmployeeFilePage $p) => $p->confirmed_at !== null || (int) $p->file?->item_id === (int) $item->id);

        // A file still being processed has no pages yet; once filed, only its pages count.
        $files = EmployeeFile::query()
            ->where('case_id', $item->case_id)
            ->where('item_id', $item->id)
            ->where('status', EmployeeFile::STATUS_PROCESSING)
            ->get(['id', 'part_key', 'created_at']);

        // A returned document is handed in again with something new: what HR sent back does not count.
        $since = self::returnedAt($item);
        if ($since !== null) {
            $pages = $pages->filter(fn (EmployeeFilePage $p) => $p->file?->created_at?->greaterThanOrEqualTo($since));
            $files = $files->filter(fn (EmployeeFile $f) => $f->created_at?->greaterThanOrEqualTo($since));
        }

        if ($pages->isEmpty() && $files->isEmpty()) {
            return ['files' => [trans('employees.portal.files_required')]];
        }

        $parts = (array) ($type?->parts ?? []);
        if ($combined || $parts === []) {
            return [];
        }

        $covered = $pages->map(fn (EmployeeFilePage $p) => $p->part_key ?? $p->file?->part_key)
            ->merge($files->pluck('part_key'))
            ->filter()->unique()->all();
        $missing = [];
        foreach ($parts as $part) {
            if (is_array($part) && is_string($part['key'] ?? null) && ! in_array($part['key'], $covered, true)) {
                $missing[] = trans('employees.portal.part_required', ['part' => (string) ($part['label'] ?? $part['key'])]);
            }
        }

        return $missing === [] ? [] : ['files' => $missing];
    }

    /** When HR sent this item back, while it is still returned; null otherwise. */
    public static function returnedAt(EmployeeCaseItem $item): ?CarbonInterface
    {
        return $item->state === EmployeeCaseItem::STATE_REJECTED ? $item->reviewed_at : null;
    }

    /** The PNG bytes of a `data:image/png;base64,` signature, or null with an error. */
    private static function decodeSignature(string $dataUrl, array &$errors): ?string
    {
        if (! str_starts_with($dataUrl, 'data:image/png;base64,')) {
            $errors['signature'] = [trans('employees.portal.signature_invalid')];

            return null;
        }
        $bytes = base64_decode(substr($dataUrl, 22), true);
        if ($bytes === false || $bytes === '') {
            $errors['signature'] = [trans('employees.portal.signature_invalid')];

            return null;
        }
        if (strlen($bytes) > self::SIGNATURE_MAX_BYTES) {
            $errors['signature'] = [trans('employees.portal.signature_too_large')];

            return null;
        }
        $info = @getimagesizefromstring($bytes);
        if (! str_starts_with($bytes, "\x89PNG\r\n\x1a\n") || ! is_array($info) || ($info[2] ?? null) !== IMAGETYPE_PNG
            || $info[0] < 10 || $info[1] < 10 || $info[0] > 4000 || $info[1] > 4000) {
            $errors['signature'] = [trans('employees.portal.signature_invalid')];

            return null;
        }

        return $bytes;
    }
}
