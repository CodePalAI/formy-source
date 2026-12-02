<?php

namespace App\Service\Employees\Files;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Service\Employees\CasePresenter;
use App\Service\Employees\EmployeeStorage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Validation\ValidationException;

/**
 * What the file, download and portal-file controllers answer with: the item
 * and register row after a change, short-lived links, and the honest errors
 * (a refused upload, no PDF typesetting here).
 */
class FileResponses
{
    public const URL_MINUTES = 10;

    public function __construct(
        private CasePresenter $presenter,
        private EmployeeStorage $storage,
    ) {
    }

    /** `{url, filename}`: a signed link that downloads under the given name. */
    public function download(string $path, string $filename): array
    {
        return ['url' => $this->storage->temporaryUrl($path, $filename, self::URL_MINUTES), 'filename' => $filename];
    }

    /** A signed link that opens in the browser (no attachment header). */
    public function inline(string $path): string
    {
        return $this->storage->temporaryUrl($path, null, self::URL_MINUTES);
    }

    /** The case freshly loaded the way the register and the file show it. */
    public function freshCase(EmployeeCase $case): EmployeeCase
    {
        return CasePresenter::withRowRelations(EmployeeCase::query()->whereKey($case->id))->firstOrFail();
    }

    /** One item as in the employee file (§2.5), from a fresh case. */
    public function item(EmployeeCase $fresh, EmployeeCaseItem $item): array
    {
        $model = $fresh->items->firstWhere('id', $item->id) ?? $item->refresh();
        $model->loadMissing(['documentType', 'reviewer:id,name']);
        $model->setRelation('case', $fresh);

        return $this->presenter->item($model, true);
    }

    public function row(EmployeeCase $fresh): array
    {
        return $this->presenter->row($fresh, true);
    }

    public static function rejected(FileRejected $rejected, string $field = 'file'): JsonResponse
    {
        $message = $rejected->userMessage();

        return response()->json(['message' => $message, 'reason' => $rejected->reason, 'errors' => [$field => [$message]]], 422);
    }

    public static function pdfUnavailable(): JsonResponse
    {
        return response()->json(['message' => 'pdf_unavailable', 'error' => trans('employees.pdf_unavailable')], 503);
    }

    /** A 422 in the shape every form shows, with a message from `employees.docs.*`. */
    public static function invalid(string $key, string $field = 'item', array $replace = []): ValidationException
    {
        return ValidationException::withMessages([$field => trans('employees.docs.' . $key, $replace)]);
    }

    /**
     * Page images and text a browser prepared, as FileIngestor takes them.
     *
     * @return list<array{image: ?string, text: ?string}>
     */
    public static function clientPages(Request $request): array
    {
        return FileIngestor::clientPages($request->file('pages') !== null
            ? array_replace_recursive((array) $request->input('pages', []), (array) $request->file('pages'))
            : $request->input('pages', []));
    }

    /** Laravel rules for an upload and the browser's page images. */
    public static function uploadRules(): array
    {
        $maxKb = max(1, (int) config('employees.uploads.max_file_mb', 25)) * 1024;
        $maxPages = max(1, (int) config('employees.uploads.max_pages', 40));

        return [
            'file' => ['required', 'file', 'max:' . $maxKb],
            'pages' => ['sometimes', 'array', 'max:' . $maxPages],
            'pages.*' => ['array'],
            'pages.*.image' => ['sometimes', 'nullable', 'file', 'max:' . (int) (FileIngestor::PAGE_IMAGE_MAX_BYTES / 1024)],
            'pages.*.text' => ['sometimes', 'nullable', 'string', 'max:200000'],
            'pages.*.width' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:20000'],
            'pages.*.height' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:20000'],
        ];
    }

    public static function uploaded(Request $request): UploadedFile
    {
        $file = $request->file('file');
        if (! $file instanceof UploadedFile) {
            throw ValidationException::withMessages(['file' => trans('employees.docs.upload.empty')]);
        }

        return $file;
    }
}
