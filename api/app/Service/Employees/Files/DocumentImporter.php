<?php

namespace App\Service\Employees\Files;

use App\Models\Employees\EmployeeDocumentType;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\User;
use App\Models\Workspace;
use App\Service\AI\AiCompletionAcceptance;
use App\Service\AI\AiFailure;
use App\Service\AI\DocumentText\DocumentTextExtractors;
use App\Service\Employees\SubFormFields;
use App\Service\Forms\FormDocumentConverter;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Throwable;

/**
 * The organisation's own form (PDF, Word or a photo) as a station's
 * sub-form (§6). The file goes through the same reader as Formy's
 * "ייבוא מסמכים" (one TYPE_FORM_DOCUMENT completion, metered and charged
 * like any other read), and the transcription becomes fields with
 * FormDocumentConverter, cut down to the §5 subset. No Formy form is created.
 */
class DocumentImporter
{
    public const STATUS_PROCESSING = 'processing';

    public const STATUS_READY = 'ready';

    public const STATUS_FAILED = 'failed';

    public const EXTENSIONS = ['pdf', 'doc', 'docx', 'jpg', 'jpeg', 'png'];

    public const MAX_KB = 20480;

    /** Names a type has before anyone names it; an import may replace these. */
    private const DEFAULT_NAMES = ['', 'מסמך חדש', 'טופס חדש', 'מסמך ללא שם', 'טופס ללא שם'];

    public function __construct(
        private AiCompletionAcceptance $acceptance,
        private FormDocumentConverter $converter,
    ) {
    }

    public function available(): bool
    {
        return trim((string) config('services.openai.api_key')) !== '' && ! AiFailure::providerUnavailable();
    }

    /**
     * Hands the file to the reader and marks the type as importing.
     *
     * @throws ImportUnavailable when AI is off, the plan's allowance is spent or the read cannot start
     */
    public function start(EmployeeDocumentType $type, UploadedFile $upload, User $user, Workspace $workspace, ?string $ip): array
    {
        if (! $this->available()) {
            throw new ImportUnavailable();
        }

        $name = FileIngestor::cleanName((string) $upload->getClientOriginalName());
        $mime = DocumentTextExtractors::canonicalMimeForFile($upload->getPathname(), $name)
            ?? match (true) {
                str_starts_with((string) @file_get_contents($upload->getPathname(), false, null, 0, 5), '%PDF') => 'application/pdf',
                default => (string) ($upload->getMimeType() ?: 'application/octet-stream'),
            };
        $path = $upload->store(FileUploadPathService::getTmpFileUploadPath());
        if (! is_string($path) || $path === '') {
            throw new ImportUnavailable();
        }

        try {
            $completion = $this->acceptance->accept($user, [
                'type' => AiFormCompletion::TYPE_FORM_DOCUMENT,
                'form_prompt' => $name,
                'context' => [
                    'file_path' => $path,
                    'file_name' => $name,
                    'mime_type' => $mime,
                    'employee_document_type_id' => $type->id,
                ],
                'ip' => $ip,
                'user_id' => $user->id,
            ], $workspace);
        } catch (Throwable $exception) {
            Storage::delete($path);
            Log::info('Employee document import could not start', ['exception' => $exception::class, 'document_type_id' => $type->id]);

            throw new ImportUnavailable(previous: $exception);
        }

        $type->forceFill([
            'import_status' => self::STATUS_PROCESSING,
            'source_file_name' => mb_substr($name, 0, 500),
            'import_completion_id' => $completion->id,
        ])->save();

        return $this->status($type);
    }

    /**
     * Where the import stands; once the reader has finished, its fields are
     * written onto the type (exactly once).
     *
     * @return array{import_status: ?string, fields?: list<array<string, mixed>>, name?: string, message?: string}
     */
    public function status(EmployeeDocumentType $type): array
    {
        if ($type->import_status === self::STATUS_PROCESSING) {
            $this->settle($type);
        }

        $out = ['import_status' => $type->import_status];
        if ($type->import_status === self::STATUS_READY) {
            $out['fields'] = SubFormFields::normalize($type->fields ?? []);
            $out['name'] = $type->name;
        }
        if ($type->import_status === self::STATUS_FAILED) {
            $out['message'] = trans('employees.docs.import_failed');
        }

        return $out;
    }

    private function settle(EmployeeDocumentType $type): void
    {
        $id = $type->getAttribute('import_completion_id');
        $completion = $id ? AiFormCompletion::query()->find($id) : null;
        if ($completion === null || $completion->status === AiFormCompletion::STATUS_FAILED) {
            $type->forceFill(['import_status' => self::STATUS_FAILED])->save();

            return;
        }
        if ($completion->status !== AiFormCompletion::STATUS_COMPLETED) {
            return;
        }

        $result = is_string($completion->result) ? json_decode($completion->result, true) : $completion->result;
        $document = is_array($result) ? ($result['document'] ?? null) : null;
        $fields = [];
        $title = null;
        if (is_array($document)) {
            try {
                $converted = $this->converter->convert($document, (string) $type->source_file_name);
                $fields = SubFormFields::normalize($converted['properties'] ?? []);
                $title = trim((string) ($converted['title'] ?? '')) ?: null;
            } catch (Throwable $exception) {
                Log::warning('Employee document import could not be converted', ['exception' => $exception::class, 'document_type_id' => $type->id]);
            }
        }

        $answerable = array_filter($fields, fn (array $f) => ($f['type'] ?? null) !== 'nf-text');
        if ($answerable === []) {
            $type->forceFill(['import_status' => self::STATUS_FAILED])->save();

            return;
        }

        $fill = ['fields' => $fields, 'import_status' => self::STATUS_READY];
        if ($title !== null && $title !== FormDocumentConverter::UNTITLED && in_array(trim((string) $type->name), self::DEFAULT_NAMES, true)) {
            $fill['name'] = mb_substr($title, 0, 200);
        }
        $type->forceFill($fill)->save();
    }
}
