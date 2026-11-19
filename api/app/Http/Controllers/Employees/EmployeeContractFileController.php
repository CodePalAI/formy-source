<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Models\Employees\EmployeeContractType;
use App\Models\Workspace;
use App\Service\Employees\CasePresenter;
use App\Service\Employees\EmployeeAudit;
use App\Service\Employees\EmployeeScope;
use App\Service\Employees\Files\ContractFiles;
use App\Service\Employees\Files\FileRejected;
use App\Service\Employees\Files\FileResponses;
use App\Service\Employees\Files\FileIngestor;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Contract files (contract §2.12): many contracts dropped at once, each
 * becoming a contract type with Formy's reading of its name, role, rate and
 * blanks for HR to check (`needs_review`); one type's file and page images;
 * and replacing a type's file.
 */
class EmployeeContractFileController extends Controller
{
    private const MAX_FILES = 30;

    public function __construct(
        private EmployeeScope $scope,
        private ContractFiles $files,
        private CasePresenter $presenter,
        private EmployeeAudit $audit,
    ) {
    }

    public function bulk(Request $request, Workspace $workspace): JsonResponse
    {
        $user = EmployeeScope::user($request);
        $request->validate([
            'files' => ['required', 'array', 'min:1', 'max:' . self::MAX_FILES],
            'files.*' => ['required', 'file', 'mimes:' . implode(',', ContractFiles::EXTENSIONS), 'max:' . ContractFiles::MAX_MB * 1024],
        ] + self::partRules());

        $created = [];
        $failed = [];
        $position = (int) EmployeeContractType::query()->where('workspace_id', $workspace->id)->max('position');

        foreach (array_values((array) $request->file('files')) as $i => $upload) {
            if (! $upload instanceof UploadedFile) {
                continue;
            }
            $stem = self::stem((string) $upload->getClientOriginalName());
            $position += 10;
            $type = EmployeeContractType::query()->create([
                'workspace_id' => $workspace->id,
                'name' => $stem,
                'status' => EmployeeContractType::STATUS_PROCESSING,
                'position' => $position,
            ]);

            try {
                [$text, $pages, $spots] = $this->parts($request, $i);
                $this->files->attach($type, $upload, $text, $pages, $spots);
            } catch (FileRejected $rejected) {
                $this->files->forget($type);
                $type->delete();
                $failed[] = ['index' => $i, 'name' => FileIngestor::cleanName((string) $upload->getClientOriginalName()), 'message' => $rejected->userMessage()];

                continue;
            } catch (Throwable $exception) {
                Log::warning('A contract file could not be stored', ['exception' => $exception::class]);
                $this->files->forget($type);
                $type->delete();
                $failed[] = ['index' => $i, 'name' => FileIngestor::cleanName((string) $upload->getClientOriginalName()), 'message' => trans('employees.docs.contract_failed')];

                continue;
            }

            $this->applyProposal($type, true);
            $this->audit->record((int) $workspace->id, null, 'contract_type.created', [
                'name' => $type->name,
                'source' => 'file',
            ], $user, subjectType: 'contract_type', subjectId: $type->id);
            $created[] = $type->refresh();
        }

        if ($created === [] && $failed !== []) {
            return response()->json([
                'message' => $failed[0]['message'],
                'errors' => ['files' => array_column($failed, 'message')],
                'failed' => $failed,
            ], 422);
        }

        return response()->json([
            'data' => array_map(fn (EmployeeContractType $type) => $this->presenter->contractType($type, 0), $created),
            'failed' => $failed,
        ], 201);
    }

    /** `{name, mime, url, page_count, pages: [{number, image_url, width, height}]}`. */
    public function show(Request $request, Workspace $workspace, string $contractType): JsonResponse
    {
        $type = $this->scope->contractType($workspace, $contractType);
        if ($type->file_path === null) {
            return response()->json(['message' => trans('employees.docs.contract_no_file')], 404);
        }

        return response()->json($this->files->present($type));
    }

    /** Replaces the type's file; its blanks are proposed again and the type goes back to review. */
    public function store(Request $request, Workspace $workspace, string $contractType): JsonResponse
    {
        $user = EmployeeScope::user($request);
        $type = $this->scope->contractType($workspace, $contractType);
        $request->validate([
            'file' => ['required_without:files', 'nullable', 'file', 'mimes:' . implode(',', ContractFiles::EXTENSIONS), 'max:' . ContractFiles::MAX_MB * 1024],
            'files' => ['sometimes', 'array', 'max:1'],
            'files.*' => ['file', 'mimes:' . implode(',', ContractFiles::EXTENSIONS), 'max:' . ContractFiles::MAX_MB * 1024],
        ] + self::partRules());

        // The bulk shape (`files[0]`, `pages[0][j]`) and a plain `file` are both accepted.
        $upload = $request->file('file') ?? (array_values((array) $request->file('files'))[0] ?? null);
        if (! $upload instanceof UploadedFile) {
            throw FileResponses::invalid('upload.empty', 'file');
        }

        try {
            [$text, $pages, $spots] = $this->parts($request, 0);
            DB::transaction(function () use ($type, $upload, $text, $pages, $spots) {
                $this->files->attach($type, $upload, $text, $pages, $spots);
                $this->applyProposal($type, false);
            });
        } catch (FileRejected $rejected) {
            return FileResponses::rejected($rejected);
        }

        $this->audit->record((int) $workspace->id, null, 'contract_type.updated', [
            'name' => $type->name,
            'fields' => ['file'],
        ], $user, subjectType: 'contract_type', subjectId: $type->id);

        return response()->json(['data' => $this->presenter->contractType($type->refresh())]);
    }

    /**
     * A new type takes Formy's whole reading (name, role, rate, blanks); a
     * replaced file keeps HR's name, role and rate and takes the new blanks.
     */
    private function applyProposal(EmployeeContractType $type, bool $isNew): void
    {
        $proposed = is_array($type->proposed) ? $type->proposed : (json_decode((string) $type->proposed, true) ?: []);
        $spots = array_values(array_filter((array) ($proposed['spots'] ?? []), 'is_array'));
        $fill = [
            'status' => EmployeeContractType::STATUS_NEEDS_REVIEW,
            'fields' => $type->hasCast('fields') ? $spots : json_encode($spots, JSON_UNESCAPED_UNICODE),
        ];
        if ($isNew) {
            $name = trim((string) ($proposed['name'] ?? ''));
            $fill += array_filter([
                'name' => $name !== '' ? mb_substr($name, 0, 200) : null,
                'role' => isset($proposed['role']) && $proposed['role'] !== '' ? mb_substr((string) $proposed['role'], 0, 200) : null,
                'hourly_rate' => is_numeric($proposed['hourly_rate'] ?? null) ? (float) $proposed['hourly_rate'] : null,
            ], fn ($v) => $v !== null);
        }
        $type->forceFill($fill)->save();
    }

    /**
     * The browser's reading of file `i`: its text, its page images (JPEG) and
     * its proposed blanks.
     *
     * @return array{0: ?string, 1: list<string>, 2: list<array<string, mixed>>}
     */
    private function parts(Request $request, int $i): array
    {
        $text = $request->input('texts.' . $i);
        $pages = [];
        foreach (array_values((array) ($request->file('pages.' . $i) ?? [])) as $image) {
            if ($image instanceof UploadedFile && $image->isValid()) {
                $pages[] = (string) file_get_contents($image->getRealPath());
            }
        }
        $spots = $request->input('spots.' . $i);
        $spots = is_string($spots) ? json_decode($spots, true) : $spots;

        return [
            is_string($text) ? $text : null,
            $pages,
            is_array($spots) ? array_values(array_filter($spots, 'is_array')) : [],
        ];
    }

    private static function partRules(): array
    {
        return [
            'texts' => ['sometimes', 'array'],
            'texts.*' => ['nullable', 'string', 'max:400000'],
            'pages' => ['sometimes', 'array'],
            'pages.*' => ['array', 'max:' . ContractFiles::MAX_PAGES],
            'pages.*.*' => ['file', 'max:' . (int) (FileIngestor::PAGE_IMAGE_MAX_BYTES / 1024)],
            'spots' => ['sometimes', 'array'],
            'spots.*' => ['nullable', 'string', 'max:200000'],
        ];
    }

    private static function stem(string $name): string
    {
        $clean = FileIngestor::cleanName($name);
        $stem = preg_replace('/\.[A-Za-z0-9]{1,5}$/', '', $clean) ?? $clean;
        $stem = trim(preg_replace('/[_\s]+/u', ' ', $stem) ?? $stem);

        return mb_substr($stem !== '' ? $stem : 'חוזה', 0, 200);
    }
}
