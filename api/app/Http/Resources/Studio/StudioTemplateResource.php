<?php

namespace App\Http\Resources\Studio;

use App\Models\Studio\StudioTemplate;
use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\StudioStorage;
use App\Service\Studio\StudioTemplateAnalyzer;
use App\Service\Studio\StudioTemplateDescriber;
use App\Service\Studio\StudioTemplateReading;
use App\Service\Studio\StudioTemplates;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * A template as the template list shows it; `detail()` adds what the
 * template editor needs: the pages, the parts found on them, the content
 * region chosen and suggested, why reading the file failed, and a quick
 * template's fields. Boxes are fractions of the page from its top-left
 * corner; pages are numbered from 1.
 *
 * @mixin StudioTemplate
 */
class StudioTemplateResource extends JsonResource
{
    private bool $detailed = false;

    public static function detail(StudioTemplate $template): self
    {
        $resource = new self($template);
        $resource->detailed = true;

        return $resource;
    }

    public function toArray(Request $request): array
    {
        /** @var StudioTemplate $template */
        $template = $this->resource;
        $settings = (array) ($template->settings ?? []);
        $storage = app(StudioStorage::class);
        $status = $template->statusName();

        $summary = [
            'id' => $template->id,
            'name_he' => $template->name,
            'name' => $template->name,
            'kind' => $template->kindName(),
            // A seeded organisation template, made before kinds: its card names no kind.
            'legacy' => $template->isLegacy(),
            'is_default' => (bool) $template->is_default,
            'status' => $status,
            'thumbnail_url' => $storage->urlOrNull($template->thumbnail_path ?? $template->ownFile('logo_path'), 60),
            'description' => $settings['description'] ?? ($settings['org_name'] ?? null),
            'has_base_docx' => $template->base_docx_path !== null,
            'settings' => array_diff_key($settings, array_flip(StudioTemplate::QUICK_IMAGES)),
            'created_at' => optional($template->created_at)->toIso8601String(),
            'updated_at' => optional($template->updated_at)->toIso8601String(),
        ];

        if (! $this->detailed) {
            return $summary;
        }

        $analysis = (array) ($template->analysis ?? []);
        $pages = array_values(array_map(static fn (array $page) => [
            'page' => (int) $page['page'],
            'url' => $storage->temporaryUrl((string) $page['path'], null, 60)['url'],
            'width' => (float) $page['width'],
            'height' => (float) $page['height'],
        ], array_filter((array) ($analysis['pages'] ?? []), static fn ($page) => is_array($page) && isset($page['page'], $page['path']))));

        // A template that is not a Word file is shown by its picture.
        if ($pages === [] && ! $template->isWord() && $template->thumbnail_path !== null) {
            $pages = [['page' => 1, 'url' => $storage->temporaryUrl($template->thumbnail_path, null, 60)['url'], 'width' => 595.0, 'height' => 842.0]];
        }

        $word = $template->isWord() && ($analysis['mode'] ?? null) === 'analyzed';

        return $summary + [
            'pages' => $pages,
            // As the person last marked them: each with the engine's kind, which it is, and
            // whether the engine acts on it yet.
            'parts' => array_values(array_map(static fn (array $part) => [
                'id' => (string) $part['id'],
                'kind' => (string) $part['kind'],
                'engine_kind' => (string) $part['engine_kind'],
                'kind_source' => $part['kind_source'],
                'applied' => $part['applied'],
                // The kinds a person may give it, each of which changes the forms ([] for the Word
                // file's own header and footer, which stay as they are).
                'roles' => $part['roles'],
                'page' => (int) $part['page'],
                'box' => $part['box'],
                'label_he' => trans('studio.template.parts.' . $part['kind'], [], 'he'),
                // What the block is (paragraph, table…), and the whole list or checklist it is a
                // line of (`list` | `checklist`): null where the engine does not say.
                'block_kind' => $part['block_kind'],
                // An emblem, a logo or the organisation's lines at the top of the body (0.5.3.9):
                // the letterhead's, kept out of a form's place; false where the engine does not say.
                'letterhead' => $part['letterhead'],
                'group' => $part['group'],
                'group_kind' => $part['group_kind'],
            ], StudioTemplateReading::parts($template))),
            // Whether the engine leaves out a block marked `ignore` (from `part_kinds_from`). Moving
            // one into the header or the footer is offered in each part's `roles` only from
            // `frame_moves_from`; the other kinds are the API's, always.
            'part_kinds_applied' => $word && StudioTemplateReading::engineActsOnFrame(),
            'content_region' => is_array($template->content_region) ? $template->content_region : null,
            // Where a form's content would go, with room for it; null where the person marks it
            // (a page with no room), never a zero-height strip. `new_page: true`: the next page's
            // body, the first being full - a page the template does not show yet.
            'suggested_region' => $word ? StudioTemplateReading::suggestedRegion($template) : (is_array($analysis['suggested_region'] ?? null) ? $analysis['suggested_region'] : null),
            // The first page between its header and its footer, as the engine drew it; null before 0.5.3.6.
            'body_area' => $word && is_array($analysis['body_area'] ?? null) ? $analysis['body_area'] : null,
            // A letterhead to write a form into, or a full form of its own; null for a template that is not a Word file read.
            'layout' => $word ? StudioTemplateReading::layout($template) : null,
            // What is worth saying, each with its next step (`mark_region`, `pick_part`, `none`).
            'warnings' => $template->isWord() ? StudioTemplateReading::warnings($template) : [],
            'error_he' => $status === StudioTemplate::STATUS_FAILED ? ($template->error ?: trans('studio.template.failed', [], 'he')) : null,
            // What the card says about the file ("עמוד 1 מתוך 4" typed as text, and the like).
            'notes_he' => StudioTemplateAnalyzer::notes((array) ($analysis['warnings'] ?? [])),
            'source_format' => $template->source_format,
            // The quick builder's fields, to open it as the template is: only
            // a template the builder made. A Word file, Formy's neutral one and
            // a seeded organisation template are shown by their sample instead.
            'quick' => $template->kind !== StudioTemplate::KIND_QUICK ? null : [
                // Text fields are strings, empty when not set.
                'org_name_he' => (string) ($settings['org_name'] ?? ''),
                'lines' => array_values((array) ($settings['administration_lines'] ?? [])),
                'footer_he' => (string) ($settings['footer_note'] ?? ''),
                'declaration_he' => (string) ($settings['declaration'] ?? ''),
                'logo_asset_id' => StudioTemplates::assetId($template->ownFile('logo_path')),
                'logo_url' => $storage->urlOrNull($template->ownFile('logo_path'), 60),
                'logo_alt_he' => (string) ($settings['logo_alt_he'] ?? ''),
                'page_size' => $settings['page_size'] ?? null,
                // A header and footer taken from a file, and the file each came from.
                'header_image_asset_id' => StudioTemplates::assetId($template->ownFile('header_image_path')),
                'header_image_url' => $storage->urlOrNull($template->ownFile('header_image_path'), 60),
                'header_image_name' => (string) ($settings['header_image_name'] ?? ''),
                'footer_image_asset_id' => StudioTemplates::assetId($template->ownFile('footer_image_path')),
                'footer_image_url' => $storage->urlOrNull($template->ownFile('footer_image_path'), 60),
                'footer_image_name' => (string) ($settings['footer_image_name'] ?? ''),
                'images_available' => app(DocsEngineClient::class)->drawsTemplateImages(),
                'describe_available' => StudioTemplateDescriber::available(),
            ] + self::quickStyle($settings),
        ];
    }

    /**
     * A quick template's choices, each as it prints: the template's own, or
     * the default, which prints as quick templates always have. `accent`
     * null is that default (black, none of the builder's swatches);
     * `styles_available` false says the engine does not draw them yet.
     *
     * @param  array<string, mixed>  $settings
     * @return array<string, mixed>
     */
    public static function quickStyle(array $settings): array
    {
        $defaults = (array) config('studio.templates.quick.defaults');
        $style = [];
        foreach ([...StudioTemplate::QUICK_CHOICES, ...StudioTemplate::QUICK_SWITCHES] as $key) {
            $value = $settings[$key] ?? null;
            $style[$key] = match (true) {
                $key === 'gender_note' => is_string($value) && trim($value) !== '',
                in_array($key, StudioTemplate::QUICK_SWITCHES, true) => is_bool($value) ? $value : (bool) ($defaults[$key] ?? false),
                $key === 'accent' => is_string($value) && $value !== '' ? StudioTemplates::accent($value) : null,
                default => is_string($value) && $value !== '' ? $value : ($defaults[$key] ?? null),
            };
        }

        return $style + [
            'form_code_prefix' => (string) ($settings['form_code_prefix'] ?? ''),
            'styles_available' => app(DocsEngineClient::class)->drawsTemplateStyles(),
        ];
    }
}
