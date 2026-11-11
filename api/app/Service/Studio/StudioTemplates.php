<?php

namespace App\Service\Studio;

use App\Jobs\Studio\AnalyzeStudioTemplate;
use App\Jobs\Studio\RenderStudioTemplateThumbnail;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioTemplate;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Studio\Engine\DocsEngineClient;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Throwable;

/**
 * A workspace's templates: Word files read by the engine, quick templates
 * built from a few fields, Formy's neutral one, and their management. There
 * is always exactly one default: the neutral template is made for a
 * workspace with none, the last template cannot be deleted, and deleting the
 * default makes the newest one left the default.
 */
class StudioTemplates
{
    /** Templates a workspace keeps. */
    public const MAX_TEMPLATES = 50;

    /** Lines under the organisation's name in a quick template's header. */
    public const MAX_LINES = 4;

    /** A logo's size, in kilobytes. */
    public const MAX_LOGO_KILOBYTES = 2048;

    public function __construct(
        private StudioStorage $storage,
        private StudioTemplateRenderer $renderer,
        private DocsEngineClient $engine,
    ) {
    }

    /**
     * The workspace's templates, the default first. A workspace with none
     * gets the neutral one: no organisation's name, form number, notes or
     * emblem but its own.
     *
     * @return Collection<int, StudioTemplate>
     */
    public function list(Workspace $workspace): Collection
    {
        if (! StudioTemplate::forWorkspace($workspace)->exists()) {
            StudioTemplate::query()->firstOrCreate(
                ['workspace_id' => $workspace->id, 'is_default' => true],
                ['name' => trans('studio.template.generic_name', [], 'he'), 'settings' => [], 'kind' => StudioTemplate::KIND_FORMY, 'status' => StudioTemplate::STATUS_READY],
            );
        }

        $templates = StudioTemplate::forWorkspace($workspace)->orderByDesc('is_default')->orderBy('created_at')->orderBy('id')->get();

        // A template with no picture yet (the neutral one, a seeded one): drawn once, in the background.
        foreach ($templates as $template) {
            if ($template->thumbnail_path === null && ! $template->isWord() && $this->engine->isConfigured()
                && Cache::add('studio:template-thumbnail:' . $template->id, true, now()->addMinutes(10))) {
                RenderStudioTemplateThumbnail::dispatch($template->id);
            }
        }

        return $templates;
    }

    public function find(Workspace $workspace, string $id): StudioTemplate
    {
        $template = Str::isUuid($id) ? StudioTemplate::forWorkspace($workspace)->find($id) : null;
        abort_if($template === null, 404, trans('studio.template.not_found'));

        return $template;
    }

    /**
     * A Word file as a new template, read in the background.
     */
    public function createWord(Workspace $workspace, User $user, UploadedFile $file, ?string $name): StudioTemplate
    {
        $this->assertWordTemplates();
        $this->assertRoom($workspace);
        $format = $this->wordFormat($file);

        $template = new StudioTemplate([
            'workspace_id' => $workspace->id,
            'name' => self::name($name) ?? self::name(pathinfo((string) $file->getClientOriginalName(), PATHINFO_FILENAME)) ?? trans('studio.template.word_name', [], 'he'),
            'settings' => [],
            'is_default' => false,
            'kind' => StudioTemplate::KIND_WORD,
            'created_by' => $user->id,
        ]);
        $template->id = $template->newUniqueId();
        $this->storeSource($template, $file, $format);
        $template->save();

        AnalyzeStudioTemplate::dispatch($template->id, (string) $template->source_path);

        return $template;
    }

    /**
     * A new Word file for a Word template: read again, and the region chosen
     * in the old one forgotten.
     */
    public function replaceFile(StudioTemplate $template, UploadedFile $file): StudioTemplate
    {
        abort_unless($template->isWord(), 422, trans('studio.template.not_word'));
        $this->assertWordTemplates();
        $format = $this->wordFormat($file);

        $this->storeSource($template, $file, $format);
        $template->save();

        AnalyzeStudioTemplate::dispatch($template->id, (string) $template->source_path);

        return $template;
    }

    /**
     * A quick template from the builder's fields.
     *
     * @param  array<string, mixed>  $fields
     */
    public function createQuick(Workspace $workspace, User $user, array $fields): StudioTemplate
    {
        $this->assertRoom($workspace);
        $name = self::name($fields['name_he'] ?? null);
        if ($name === null) {
            throw ValidationException::withMessages(['name_he' => trans('studio.template.name_required')]);
        }

        $template = new StudioTemplate([
            'workspace_id' => $workspace->id,
            'name' => $name,
            'settings' => $this->settingsFromFields($workspace, $fields),
            'is_default' => false,
            'kind' => StudioTemplate::KIND_QUICK,
            'status' => StudioTemplate::STATUS_READY,
            'created_by' => $user->id,
        ]);
        $template->save();
        $this->refreshThumbnail($template);

        return $template;
    }

    /**
     * A template as the builder's fields describe it, not saved: for the
     * live preview. Based on a saved one when the builder edits it.
     *
     * @param  array<string, mixed>  $fields
     */
    public function draft(Workspace $workspace, array $fields, ?StudioTemplate $base = null): StudioTemplate
    {
        $draft = new StudioTemplate([
            'workspace_id' => $workspace->id,
            'name' => self::name($fields['name_he'] ?? null) ?? $base?->name ?? '',
            'settings' => $this->settingsFromFields($workspace, $fields, (array) ($base?->settings ?? [])),
            'kind' => $base?->kind ?? StudioTemplate::KIND_QUICK,
            'status' => StudioTemplate::STATUS_READY,
        ]);
        $draft->id = $base?->id ?? (string) Str::uuid();

        return $draft;
    }

    /**
     * @param  array<string, mixed>  $data  {@see \App\Http\Requests\Studio\UpdateStudioTemplateRequest}
     */
    public function update(StudioTemplate $template, array $data): StudioTemplate
    {
        if (array_key_exists('name_he', $data)) {
            $name = self::name($data['name_he']);
            if ($name === null) {
                throw ValidationException::withMessages(['name_he' => trans('studio.template.name_required')]);
            }
            $template->name = $name;
        }

        if (array_key_exists('content_region', $data)) {
            $template->content_region = $this->region($template, $data['content_region']);
        }
        // The parts as the person marks them: kept with the analysis they were marked on.
        if (array_key_exists('parts', $data)) {
            abort_unless($template->isWord(), 422, trans('studio.template.region_word_only'));
            abort_unless($template->isReady() && is_array($template->analysis), 409, trans('studio.template.analyzing'));
            $template->analysis = StudioTemplateReading::withPartKinds($template, array_values((array) $data['parts']));
        }

        $quick = array_intersect_key($data, array_flip(StudioTemplate::quickFieldNames()));
        $redraw = false;
        if ($quick !== [] && ! $template->isWord()) {
            $template->settings = $this->settingsFromFields(Workspace::findOrFail($template->workspace_id), $quick, (array) ($template->settings ?? []));
            $redraw = $template->isDirty('settings');
        }

        DB::transaction(function () use ($template, $data) {
            if (($data['is_default'] ?? null) === true && ! $template->is_default) {
                StudioTemplate::forWorkspace($template->workspace_id)->whereKeyNot($template->id)->update(['is_default' => false]);
                $template->is_default = true;
            }
            $template->save();
        });

        if ($redraw) {
            $this->refreshThumbnail($template);
        }

        return $template;
    }

    public function duplicate(StudioTemplate $template, User $user): StudioTemplate
    {
        $this->assertRoom(Workspace::findOrFail($template->workspace_id));

        $copy = $template->replicate(['is_default']);
        $copy->forceFill([
            'name' => Str::limit(trans('studio.template.copy_name', ['name' => $template->name], 'he'), 120, ''),
            'is_default' => false,
            'created_by' => $user->id,
        ]);
        $copy->save();

        // A copy made while the original is still being read is read on its own.
        if ($copy->isWord() && $copy->statusName() === StudioTemplate::STATUS_ANALYZING && $copy->source_path !== null) {
            AnalyzeStudioTemplate::dispatch($copy->id, (string) $copy->source_path);
        }

        return $copy;
    }

    /**
     * The last template stays; the default's place goes to the newest one
     * left. Its files stay where they are: a copy may still print on them.
     */
    public function delete(StudioTemplate $template): void
    {
        DB::transaction(function () use ($template) {
            $others = StudioTemplate::forWorkspace($template->workspace_id)->whereKeyNot($template->id)->lockForUpdate()->get();
            if ($others->isEmpty()) {
                throw new HttpException(409, trans('studio.template.only_template'));
            }

            $template->delete();

            if ($template->is_default) {
                $newest = $others->sortByDesc(fn (StudioTemplate $other) => [$other->created_at?->getTimestamp() ?? 0, $other->id])->first();
                $newest?->forceFill(['is_default' => true])->save();
            }
        });
    }

    /**
     * A logo for a quick template, kept until a template uses it.
     *
     * @return array{asset_id: string, url: string}
     */
    public function storeAsset(Workspace $workspace, UploadedFile $file): array
    {
        $head = (string) file_get_contents((string) $file->getRealPath(), false, null, 0, 8);
        $extension = match (true) {
            str_starts_with($head, "\x89PNG\r\n\x1A\n") => 'png',
            str_starts_with($head, "\xFF\xD8\xFF") => 'jpg',
            default => null,
        };
        if ($extension === null) {
            throw ValidationException::withMessages(['file' => trans('studio.template.logo_only_image')]);
        }

        $id = (string) Str::uuid();
        $path = $this->assetPath($workspace->id, $id, $extension);
        $this->storage->put($path, (string) file_get_contents((string) $file->getRealPath()));

        return ['asset_id' => $id, 'url' => $this->storage->temporaryUrl($path, null, 60)['url']];
    }

    /**
     * The template's sample drawn again and its first page kept as its
     * picture. Best effort: without the engine, the template keeps none.
     */
    public function refreshThumbnail(StudioTemplate $template): void
    {
        try {
            $pages = $this->renderer->samplePages($template, 30);
        } catch (Throwable $exception) {
            Log::info('Studio template thumbnail not drawn', ['template_id' => $template->id, 'error' => $exception->getMessage()]);

            return;
        }

        $png = base64_decode(Str::after($pages[0]['url'], 'base64,'), true);
        if (! is_string($png) || $png === '') {
            return;
        }

        $path = $this->storage->templatePath($template->workspace_id, $template->id, 'thumbnail-' . substr(hash('sha256', $png), 0, 12) . '.png');
        $this->storage->put($path, $png);
        $template->forceFill(['thumbnail_path' => $path])->save();
    }

    /**
     * The builder's fields as template settings, over the settings there
     * are. A field sent empty clears it; `logo_asset_id: null` takes the
     * logo off.
     *
     * @param  array<string, mixed>  $fields
     * @param  array<string, mixed>  $settings
     * @return array<string, mixed>
     */
    public function settingsFromFields(Workspace $workspace, array $fields, array $settings = []): array
    {
        foreach (StudioTemplate::QUICK_FIELDS as $field => $key) {
            if (! array_key_exists($field, $fields)) {
                continue;
            }
            $value = $fields[$field];
            if ($field === 'lines') {
                $lines = array_values(array_filter(array_map(
                    static fn ($line) => is_string($line) ? Str::limit(trim((string) preg_replace('/\s+/u', ' ', $line)), 120, '') : '',
                    (array) ($value ?? []),
                ), static fn (string $line) => $line !== ''));
                $settings[$key] = array_slice($lines, 0, self::MAX_LINES);

                continue;
            }
            $limit = $field === 'declaration_he' ? 2000 : 200;
            $text = is_string($value) ? Str::limit(trim($value), $limit, '') : '';
            if ($text === '') {
                unset($settings[$key]);
            } else {
                $settings[$key] = $text;
            }
        }

        foreach (StudioTemplate::QUICK_CHOICES as $key) {
            if (array_key_exists($key, $fields)) {
                $choice = is_string($fields[$key]) ? trim($fields[$key]) : '';
                if ($choice === '') {
                    unset($settings[$key]);
                } else {
                    $settings[$key] = $key === 'accent' ? self::accent($choice) : $choice;
                }
            }
        }

        foreach (StudioTemplate::QUICK_SWITCHES as $key) {
            if (! array_key_exists($key, $fields) || $fields[$key] === null) {
                continue;
            }
            $on = filter_var($fields[$key], FILTER_VALIDATE_BOOLEAN);
            if ($key === 'gender_note') {
                // The note as the engine prints it; off, none.
                if ($on) {
                    $settings['gender_note'] = trans('studio.template.gender_note_text', [], 'he');
                } else {
                    unset($settings['gender_note']);
                }

                continue;
            }
            $settings[$key] = $on;
        }

        // The logo, and a header or footer taken from a file: a picture kept
        // as an asset, by its id; null takes it off.
        foreach (StudioTemplate::QUICK_IMAGES as $field => $key) {
            if (! array_key_exists($field, $fields)) {
                continue;
            }
            $asset = $fields[$field];
            if ($asset === null || $asset === '') {
                unset($settings[$key]);

                continue;
            }
            $path = is_string($asset) && Str::isUuid($asset) ? $this->existingAsset($workspace->id, $asset) : null;
            if ($path === null) {
                throw ValidationException::withMessages([$field => trans($field === 'logo_asset_id' ? 'studio.template.logo_not_found' : 'studio.template.import.image_not_found')]);
            }
            $settings[$key] = $path;
        }

        return array_intersect_key($settings, array_flip(StudioTemplate::SETTINGS_KEYS));
    }

    /** An accent as it is kept now: one the builder offered before, as the one it became. */
    public static function accent(string $accent): string
    {
        $accent = strtolower(trim($accent));

        return (string) (((array) config('studio.templates.quick.accent_aliases'))[$accent] ?? $accent);
    }

    /** The asset id of a logo kept as an asset, for the builder to show it. */
    public static function assetId(?string $path): ?string
    {
        return is_string($path) && preg_match('#/templates/assets/([0-9a-f-]{36})\.(?:png|jpg)$#', $path, $match) === 1 ? $match[1] : null;
    }

    private function assetPath(int $workspaceId, string $id, string $extension): string
    {
        return self::assetFile($workspaceId, $id, $extension);
    }

    /** Where a template's picture is kept: a logo, or a header or footer cut out of a file. */
    public static function assetFile(int $workspaceId, string $id, string $extension): string
    {
        return sprintf('studio/%d/templates/assets/%s.%s', $workspaceId, $id, $extension);
    }

    private function existingAsset(int $workspaceId, string $id): ?string
    {
        foreach (['png', 'jpg'] as $extension) {
            $path = $this->assetPath($workspaceId, $id, $extension);
            if ($this->storage->exists($path)) {
                return $path;
            }
        }

        return null;
    }

    /**
     * Where a form's content goes, as the editor sends it: a part the
     * analysis found (`part_id`), or a box drawn on a page. Null goes back
     * to the region the analysis suggested.
     *
     * @return array<string, mixed>|null
     */
    private function region(StudioTemplate $template, mixed $region): ?array
    {
        abort_unless($template->isWord(), 422, trans('studio.template.region_word_only'));
        abort_if($template->statusName() === StudioTemplate::STATUS_FAILED, 422, trans('studio.template.failed'));
        abort_unless($template->isReady() && is_array($template->analysis), 409, trans('studio.template.analyzing'));

        if ($region === null) {
            return null;
        }

        $analysis = (array) $template->analysis;
        if (is_string($region['part_id'] ?? null)) {
            foreach ((array) ($analysis['parts'] ?? []) as $part) {
                if (($part['id'] ?? null) === $region['part_id']) {
                    return ['part_id' => $part['id'], 'page' => (int) $part['page'], 'box' => $part['box']];
                }
            }

            throw ValidationException::withMessages(['content_region' => trans('studio.template.region_not_found')]);
        }

        $page = (int) ($region['page'] ?? 0);
        $size = collect((array) ($analysis['pages'] ?? []))->firstWhere('page', $page);
        $box = is_array($size) ? StudioTemplateAnalyzer::box($region['box'] ?? null, (float) $size['width'], (float) $size['height']) : null;
        $raw = (array) ($region['box'] ?? []);
        $inside = isset($raw['x'], $raw['y'], $raw['w'], $raw['h'])
            && (float) $raw['x'] >= 0 && (float) $raw['y'] >= 0
            && (float) $raw['x'] + (float) $raw['w'] <= 1.0001 && (float) $raw['y'] + (float) $raw['h'] <= 1.0001;
        if ($box === null || ! $inside) {
            throw ValidationException::withMessages(['content_region' => trans('studio.template.region_invalid')]);
        }
        // Room for a form's content, never a line drawn by accident.
        if ($box['h'] < StudioTemplateReading::MIN_REGION) {
            throw ValidationException::withMessages(['content_region' => trans('studio.template.region_too_small')]);
        }

        return ['page' => $page, 'box' => $box];
    }

    private function storeSource(StudioTemplate $template, UploadedFile $file, string $format): void
    {
        // Each upload in a folder of its own: the analysis of the one before never lands on it.
        $folder = 'a' . now()->format('YmdHis') . '-' . Str::lower(Str::random(6));
        $path = $this->storage->templatePath($template->workspace_id, $template->id, $folder . '/source.' . $format);
        $this->storage->put($path, (string) file_get_contents((string) $file->getRealPath()));

        $template->forceFill([
            'source_path' => $path,
            'source_format' => $format,
            'status' => StudioTemplate::STATUS_ANALYZING,
            'analysis' => null,
            'content_region' => null,
            'error' => null,
            'thumbnail_path' => null,
            'base_docx_path' => $format === StudioDocument::FORMAT_DOCX ? $path : null,
        ]);
    }

    /** DOC or DOCX, read from the file's bytes rather than its name. */
    private function wordFormat(UploadedFile $file): string
    {
        $format = StudioUploader::detectFormat((string) $file->getRealPath());
        if (! in_array($format, [StudioDocument::FORMAT_DOC, StudioDocument::FORMAT_DOCX], true)) {
            throw ValidationException::withMessages(['file' => trans('studio.template.word_only')]);
        }

        return $format;
    }

    /**
     * A Word file is offered as a template only by an engine that reads it as
     * one: on an older engine (a deploy that kept the one before), said, and
     * nothing stored.
     */
    public function assertWordTemplates(): void
    {
        if (! $this->engine->hasWordTemplates()) {
            throw new HttpException(503, trans('studio.template.word_soon'));
        }
    }

    /**
     * A full form of its own is generated in only where the person marked
     * the new form to go (a region, a part, or the body between the header
     * and the footer): never in a place chosen for them, which in BTL's
     * clerk sheet put the form inside its checklist (R4 #6). 422 in Hebrew,
     * with the next step.
     */
    public function assertPlaceMarked(StudioTemplate $template): void
    {
        if ($template->isWord() && ! is_array($template->content_region) && StudioTemplateReading::layout($template) === 'full_form') {
            throw new HttpResponseException(response()->json([
                'message' => StudioTemplateReading::regionNeeded($template),
                'code' => 'region_needed',
                'action' => 'mark_region',
            ], 422));
        }
    }

    public function assertRoom(Workspace $workspace): void
    {
        if (StudioTemplate::forWorkspace($workspace)->count() >= self::MAX_TEMPLATES) {
            throw ValidationException::withMessages(['template' => trans('studio.template.too_many', ['count' => self::MAX_TEMPLATES])]);
        }
    }

    private static function name(mixed $name): ?string
    {
        $name = is_string($name) ? trim((string) preg_replace('/\s+/u', ' ', $name)) : '';

        return $name === '' ? null : Str::limit($name, 120, '');
    }
}
