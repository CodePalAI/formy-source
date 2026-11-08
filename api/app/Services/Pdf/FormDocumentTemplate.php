<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use App\Models\Forms\Form;
use App\Models\Forms\FormDocumentSource;
use App\Models\Forms\FormSubmission;
use App\Models\Workspace;
use App\Exceptions\UploadSecurityException;
use App\Rules\StorageFile;
use App\Service\Plans\PlanPolicy;
use App\Service\Storage\FileUploadPathService;
use App\Service\Storage\FilenameUrlEncoder;
use App\Service\Storage\StorageFileNameParser;
use App\Service\Storage\UploadSecurityService;
use App\Service\Storage\WorkspaceStorageService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use RuntimeException;

final class FormDocumentTemplate
{
    public const FIELD_TYPES = [
        'text', 'email', 'phone_number', 'number', 'date', 'url',
        'select', 'multi_select', 'checkbox', 'signature',
    ];

    public static function available(): bool
    {
        return (bool) config('pdf.enabled', false) && app(PdfDriver::class)->producesRealPdfs();
    }

    public static function assertAvailable(): void
    {
        abort_unless(self::available(), 503, trans('document_signing.unavailable'));
    }

    public static function definitionHash(Form $form): string
    {
        return FormSubmission::computeDocumentHash([
            'document_template' => $form->document_template,
            'properties' => $form->properties,
            'title' => $form->title,
            'description' => $form->description,
        ]);
    }

    public static function assertCurrentHash(Form $form, mixed $hash): void
    {
        if (! is_string($hash) || ! hash_equals(self::definitionHash($form), $hash)) {
            throw ValidationException::withMessages([
                'document_template_hash' => trans('document_signing.changed'),
            ]);
        }
    }

    public static function descriptor(Form $form, ?string $revisionHash = null): ?array
    {
        $template = $form->document_template;
        if ($template === null) {
            return null;
        }
        self::assertSourceDescriptor($template);

        $public = $template;
        unset($public['disk']);
        // Root the link at the public app URL, not the current request host:
        // Nuxt SSR reaches the API on an internal hostname, and a link rooted
        // there is unreachable from the respondent's browser. The signature
        // is relative (see ValidatePublicSignature), so the host is free.
        $public['source_url'] = rtrim((string) config('app.url'), '/').URL::signedRoute(
            'open.forms.document-template.source',
            [
                'form' => $template['source_form_id'],
                'source' => $template['source_id'],
                'digest' => $template['sha256'],
                'disk' => $template['disk'],
                'filename' => $template['file_name'],
            ],
            now()->addMinutes(15),
            false,
        );
        $public['revision_hash'] = $revisionHash ?? self::definitionHash($form);

        return $public;
    }

    public static function assertConfiguration(Form $form): void
    {
        if ($form->document_template === null) {
            return;
        }
        self::assertSourceDescriptor($form->document_template);
        if ($form->document_template['source_form_id'] !== (int) $form->id) {
            throw ValidationException::withMessages(['document_template' => trans('document_signing.integrity_failed')]);
        }
        if ($form->presentation_style !== 'classic') {
            throw ValidationException::withMessages(['presentation_style' => trans('document_signing.classic_required')]);
        }
        try {
            self::validateZones(
                $form->document_template['zones'],
                $form->properties ?? [],
                $form->document_template['pages'],
            );
        } catch (ValidationException) {
            throw ValidationException::withMessages(['properties' => trans('document_signing.mapping_invalid')]);
        }
    }

    public static function assertSubmission(Form $form, array $data, bool $partial = false): void
    {
        if ($form->document_template === null || $partial) {
            return;
        }
        self::assertAvailable();
        self::assertCurrentHash($form, $data['document_template_hash'] ?? null);
        self::readSource($form->document_template);
        if (! FormSubmission::dataContainsSignature($form, $data)) {
            return;
        }
        $consent = $data['signature_consent']['accepted'] ?? null;
        if (! filter_var($consent, FILTER_VALIDATE_BOOLEAN)) {
            throw ValidationException::withMessages(['signature_consent' => trans('document_signing.consent_required')]);
        }
        foreach ($form->properties ?? [] as $field) {
            $value = $data[$field['id'] ?? ''] ?? null;
            if (($field['type'] ?? null) !== 'signature' || ! is_string($value) || $value === '') {
                continue;
            }
            self::assertSignatureImage($form, $field, $value);
        }
    }

    private static function assertSignatureImage(Form $form, array $field, string $value): void
    {
        $invalid = fn () => ValidationException::withMessages([
            $field['id'] => trans('document_signing.image_signature_required'),
        ]);
        $maxBytes = StorageFile::maxSizeForField($form, $field);
        if (str_starts_with($value, 'data:')) {
            if (! preg_match('/\Adata:image\/(?:png|jpeg);base64,/', $value)
                || strlen($value) > (int) ceil($maxBytes * 4 / 3) + 100) {
                throw $invalid();
            }
            $bytes = base64_decode(substr($value, strpos($value, ',') + 1), true);
        } else {
            $filename = $value;
            if (filter_var($value, FILTER_VALIDATE_URL)) {
                if (parse_url($value, PHP_URL_HOST) !== parse_url((string) config('app.url'), PHP_URL_HOST)) {
                    throw $invalid();
                }
                $filename = basename((string) parse_url($value, PHP_URL_PATH));
                if (FilenameUrlEncoder::isEncoded($filename)) {
                    $filename = FilenameUrlEncoder::decode($filename);
                }
            }
            $parser = StorageFileNameParser::parse($filename);
            $name = $parser->getMovedFileName();
            if (! $parser->uuid || ! $name) {
                throw $invalid();
            }
            $path = FileUploadPathService::getFileUploadPath($form->id, $name);
            if (! Storage::exists($path)) {
                $path = FileUploadPathService::resolveTmpFileUploadPath($parser->uuid, $form, $field['id']);
            }
            if (! Storage::exists($path) || Storage::size($path) > $maxBytes) {
                throw $invalid();
            }
            $bytes = Storage::get($path);
        }
        if (! is_string($bytes) || $bytes === '' || strlen($bytes) > $maxBytes) {
            throw $invalid();
        }
        try {
            $mime = app(UploadSecurityService::class)->inspectContents($bytes)->mimeType;
        } catch (UploadSecurityException) {
            throw $invalid();
        }
        $dimensions = @getimagesizefromstring($bytes);
        if (! in_array($mime, ['image/png', 'image/jpeg'], true) || $dimensions === false
            || $dimensions[0] * $dimensions[1] > (int) config('pdf.image_optimization.max_source_pixels', 40_000_000)) {
            throw $invalid();
        }
    }

    public static function store(Form $form, string $bytes, string $filename, array $pages): array
    {
        $workspace = $form->workspace()->lockForUpdate()->firstOrFail();
        PlanPolicy::assertCanStoreFile($workspace, strlen($bytes));

        $id = (string) Str::uuid();
        $disk = (string) config('pdf.disk', config('filesystems.default'));
        $path = self::path((int) $form->id, $id);
        DB::afterRollBack(function () use ($path, $disk) {
            app(\App\Service\Forms\StageFormSubmissionFileDeletions::class)->stage([
                ['path' => $path, 'disk' => $disk, 'workspace_id' => null],
            ]);
        });
        if (! Storage::disk($disk)->put($path, $bytes, ['visibility' => 'private'])) {
            throw new RuntimeException('The source PDF could not be stored.');
        }

        WorkspaceStorageService::add((int) $workspace->id, strlen($bytes));
        FormDocumentSource::create([
            'id' => $id, 'form_id' => $form->id, 'disk' => $disk, 'byte_length' => strlen($bytes),
        ]);

        return [
            'version' => 1,
            'source_id' => $id,
            'source_form_id' => (int) $form->id,
            'disk' => $disk,
            'sha256' => hash('sha256', $bytes),
            'file_name' => Str::limit(str_replace(["\r", "\n", "\0", '/', '\\'], '_', $filename), 180, ''),
            'byte_length' => strlen($bytes),
            'pages' => $pages,
            'zones' => [],
        ];
    }

    public static function copyTo(Form $source, Form $copy): void
    {
        if ($source->document_template === null) {
            return;
        }
        $bytes = self::readSource($source->document_template);
        $template = self::store($copy, $bytes, $source->document_template['file_name'], $source->document_template['pages']);
        $template['zones'] = $source->document_template['zones'];
        $copy->forceFill(['document_template' => $template])->save();
    }

    public static function stageDeletion(Form $form): void
    {
        $descriptors = FormDocumentSource::where('form_id', $form->id)->get()
            ->map(fn (FormDocumentSource $source) => [
                'path' => self::path($source->form_id, $source->id),
                'disk' => $source->disk,
                'workspace_id' => $form->workspace_id,
            ])->all();
        app(\App\Service\Forms\StageFormSubmissionFileDeletions::class)->stage($descriptors);
        FormDocumentSource::where('form_id', $form->id)->delete();
    }

    public static function transferStorage(Form $form, Workspace $destination): void
    {
        if ((int) $form->workspace_id === (int) $destination->id) {
            return;
        }
        $bytes = (int) FormDocumentSource::where('form_id', $form->id)->sum('byte_length');
        if ($bytes === 0) {
            return;
        }
        $workspaces = Workspace::whereIn('id', [$form->workspace_id, $destination->id])
            ->orderBy('id')->lockForUpdate()->get()->keyBy('id');
        $target = $workspaces->get($destination->id);
        abort_unless($target instanceof Workspace, 404);
        PlanPolicy::assertCanStoreFile($target, $bytes);
        WorkspaceStorageService::remove((int) $form->workspace_id, $bytes);
        WorkspaceStorageService::add((int) $destination->id, $bytes);
    }

    public static function readSource(array $template): string
    {
        self::assertSourceDescriptor($template);
        $storage = Storage::disk($template['disk']);
        $path = self::path($template['source_form_id'], $template['source_id']);
        if (! $storage->exists($path)) {
            throw new RuntimeException('The original PDF is missing; restore the original bytes.');
        }
        $bytes = $storage->get($path);
        if (! is_string($bytes) || ! hash_equals($template['sha256'], hash('sha256', $bytes))
            || strlen($bytes) !== $template['byte_length']) {
            throw new RuntimeException('The original PDF failed its integrity check.');
        }

        return $bytes;
    }

    public static function path(int $formId, string $sourceId): string
    {
        if ($formId < 1 || ! Str::isUuid($sourceId)) {
            throw new RuntimeException('Invalid original PDF reference.');
        }

        return 'forms/'.$formId.'/document-sources/'.$sourceId.'.pdf';
    }

    public static function validateZones(array $zones, array $properties, array $pages): array
    {
        $fields = collect($properties)->filter(fn ($field) => is_array($field)
            && in_array($field['type'] ?? null, self::FIELD_TYPES, true)
            && ! ($field['hidden'] ?? false)
            && ! ($field['web_only'] ?? false))->keyBy('id');

        $validated = Validator::make(['zones' => $zones], [
            'zones' => ['array', 'max:200'],
            'zones.*' => ['required', 'array:id,field_id,page,x,y,width,height,font_size'],
            'zones.*.id' => ['required', 'uuid', 'distinct'],
            'zones.*.field_id' => ['required', 'string', Rule::in($fields->keys()->all())],
            'zones.*.page' => ['required', 'integer', 'min:1', 'max:'.count($pages)],
            'zones.*.x' => ['required', 'numeric', 'min:0', 'max:1'],
            'zones.*.y' => ['required', 'numeric', 'min:0', 'max:1'],
            'zones.*.width' => ['required', 'numeric', 'gt:0', 'max:1'],
            'zones.*.height' => ['required', 'numeric', 'gt:0', 'max:1'],
            'zones.*.font_size' => ['required', 'numeric', 'min:6', 'max:36'],
        ])->validate();

        foreach ($validated['zones'] as $index => $zone) {
            if ($zone['x'] + $zone['width'] > 1.000001 || $zone['y'] + $zone['height'] > 1.000001) {
                throw ValidationException::withMessages([
                    "zones.{$index}" => trans('document_signing.outside_page'),
                ]);
            }
        }

        return array_values(array_map(function (array $zone): array {
            $zone['page'] = (int) $zone['page'];
            foreach (['x', 'y', 'width', 'height', 'font_size'] as $dimension) {
                $zone[$dimension] = (float) $zone[$dimension];
            }

            return $zone;
        }, $validated['zones']));
    }

    private static function assertSourceDescriptor(array $template): void
    {
        if (($template['version'] ?? null) !== 1 || ! is_string($template['source_id'] ?? null)
            || ! Str::isUuid($template['source_id']) || ! is_int($template['source_form_id'] ?? null)
            || $template['source_form_id'] < 1 || ! is_string($template['disk'] ?? null)
            || ! array_key_exists($template['disk'], config('filesystems.disks', []))
            || ! is_string($template['sha256'] ?? null) || ! preg_match('/\A[a-f0-9]{64}\z/', $template['sha256'])
            || ! is_int($template['byte_length'] ?? null) || $template['byte_length'] < 1
            || $template['byte_length'] > DocumentPdfGateway::STORED_MAX_SOURCE_BYTES
            || ! is_array($template['pages'] ?? null) || count($template['pages']) < 1
            || count($template['pages']) > DocumentPdfGateway::STORED_MAX_PAGES) {
            throw new RuntimeException('Invalid original PDF metadata.');
        }
        if (! is_string($template['file_name'] ?? null) || ! is_array($template['zones'] ?? null)) {
            throw new RuntimeException('Invalid original PDF layout metadata.');
        }
    }
}
