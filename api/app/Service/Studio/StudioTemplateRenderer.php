<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioTemplate;
use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Engine\DocsEngineException;
use App\Service\Studio\Engine\EngineFile;
use Illuminate\Support\Facades\Cache;

/**
 * A form in a template, as the engine renders it: the one way a generated
 * form, a template's sample and the quick builder's live preview are drawn,
 * so what the preview shows is what generating gives.
 *
 * The engine is sent every template setting it reads, so it never falls back
 * to a default of its own (another organisation's name, form-number prefix,
 * notes, boxes or emblem). A Word template travels as the base DOCX, with the
 * region its content goes into (`insert_at`).
 */
class StudioTemplateRenderer
{
    /** Seconds a live preview or a template's sample waits for the engine. */
    public const PREVIEW_TIMEOUT_SECONDS = 45;

    /** Resolution of a preview page, as the engine draws generated forms. */
    private const PREVIEW_DPI = 80;

    /** Bump to drop every cached sample when the sample form changes. */
    private const SAMPLE_VERSION = 3;

    public function __construct(
        private DocsEngineClient $engine,
        private StudioStorage $storage,
        private StudioAssets $assets,
    ) {
    }

    /**
     * The engine's answer for a spec in a template: DOCX, PDF and page images.
     *
     * @param  array<string, mixed>  $spec  {@see StudioFormGenerator::normalize()}
     * @return array<string, mixed>
     */
    public function generate(StudioTemplate $template, array $spec, ?int $timeout = null): array
    {
        $assets = $this->assetsFor($template);
        $settings = $this->engineSettings($template, $assets);
        $base = $this->baseFile($template);
        $insertAt = $base === null ? null : self::insertAt($template);
        // An engine that does not close a section with its own signer's row
        // draws every signer at the end, as forms were drawn before.
        if (! $this->engine->drawsSectionSigners()) {
            $spec = StudioFormSpec::withSignersAtTheEnd($spec);
        }
        // A template whose applicant does not sign at the end: no closing
        // row in the spec, and the engine told so (`applicant_signature`,
        // from engineSettings), else a declaration still brings one; a
        // section's own signer still signs it.
        if (! self::applicantSigns($template)) {
            $spec['signatures'] = [];
        }
        // A Word template with a declaration or a signature block of its own
        // keeps it: the form brings neither (a section's own signer still signs it).
        // As the person marked its parts, when they did.
        if ($base !== null) {
            if (StudioTemplateReading::hasDeclaration($template)) {
                $spec['declaration'] = null;
            }
            if (StudioTemplateReading::hasSignatures($template)) {
                $spec['signatures'] = [];
            }
        }

        $answer = $this->engine->generate(
            $base,
            self::withOwnCode($spec, $settings) + ['template' => $settings],
            $assets,
            $timeout,
            ($insertAt === null ? [] : ['insert_at' => $insertAt]) + ($base === null ? [] : StudioTemplateReading::engineOptions($template)),
        );

        // The engine checks that a Word template came back untouched around
        // the form; a check that failed is a failed rendering, never a form.
        if ($base !== null && is_array($answer['template']['check'] ?? null) && ($answer['template']['check']['ok'] ?? true) === false) {
            throw new DocsEngineException('template_check_failed', 'Docs engine generate changed the template outside the form: ' . json_encode($answer['template']['check']['problems'] ?? [], JSON_UNESCAPED_UNICODE), null, trans('studio.template.check_failed', [], 'he'));
        }

        return $answer;
    }

    /**
     * A sample form in the template, page by page, as images a browser shows
     * directly. The same template, logo and month draw the same pages, so a
     * preview asked for again (live typing, a second look) is not drawn
     * twice.
     *
     * @return list<array{page: int, url: string, width: int, height: int}>
     */
    public function samplePages(StudioTemplate $template, ?int $timeout = null): array
    {
        return $this->sample($template, $timeout)['pages'];
    }

    /**
     * The sample form's pages, and where the engine drew each group on them
     * when it says so (`parts`: header, body, declaration, signatures,
     * footer; boxes as fractions from the page's top-left). Kept by
     * everything that draws it - the settings sent, the logo, the base file
     * and its place, the sample form itself and the engine's version - so
     * any change in the builder draws it again, and nothing else does.
     *
     * @param  (\Closure(): void)|null  $beforeDrawing  called before the engine is asked, never for an answer from the cache
     * @return array{pages: list<array{page: int, url: string, width: int, height: int}>, parts: list<array{kind: string, page: int, box: array{x: float, y: float, w: float, h: float}}>, warnings: list<string>}
     */
    public function sample(StudioTemplate $template, ?int $timeout = null, ?\Closure $beforeDrawing = null): array
    {
        $assets = $this->assetsFor($template);
        $settings = $this->engineSettings($template, $assets);
        $base = $template->isWord() ? $template->base_docx_path : null;
        $spec = $this->sampleSpec($settings, self::applicantSigns($template));
        $key = 'studio:template-sample:' . hash('sha256', (string) json_encode([
            self::SAMPLE_VERSION,
            $settings,
            // Every picture it is drawn with: the logo, a header and a footer from a file.
            array_map(static fn (array $asset) => hash('sha256', (string) $asset['b64']), $assets),
            $base,
            $base === null ? null : self::insertAt($template),
            // The parts as the person marked them: what the form brings, what the engine leaves out.
            $base === null ? null : StudioTemplateReading::signature($template),
            $spec,
            $this->engine->version(),
        ], JSON_UNESCAPED_UNICODE));

        $cached = Cache::get($key);
        if (is_array($cached) && isset($cached['pages'])) {
            return $cached;
        }

        // Only a drawing is counted against a person's previews, never an answer from the cache.
        if ($beforeDrawing !== null) {
            $beforeDrawing();
        }
        $answer = $this->generate($template, $spec, $timeout ?? self::PREVIEW_TIMEOUT_SECONDS);
        $pages = [];
        foreach ((array) ($answer['previews'] ?? []) as $index => $preview) {
            $b64 = is_array($preview) ? ($preview['png_b64'] ?? null) : null;
            if (! is_string($b64) || $b64 === '' || base64_decode($b64, true) === false) {
                continue;
            }
            $pages[] = [
                'page' => (int) ($preview['page'] ?? $index + 1),
                'url' => 'data:image/png;base64,' . $b64,
                'width' => self::points($preview['width'] ?? null, 595),
                'height' => self::points($preview['height'] ?? null, 842),
            ];
        }

        if ($pages === []) {
            throw DocsEngineException::invalidResponse('generate', 'no page images in the answer');
        }

        $sample = [
            'pages' => $pages,
            'parts' => self::parts($answer['regions'] ?? $answer['parts'] ?? null),
            // What the engine could not draw as asked ("form_code_not_placed: …"), never swallowed.
            'warnings' => array_values(array_slice(array_filter((array) ($answer['warnings'] ?? []), 'is_string'), 0, 20)),
        ];
        Cache::put($key, $sample, now()->addMinutes(30));

        return $sample;
    }

    /**
     * Where the engine drew each group of a page, as the builder lights it:
     * a box as fractions from the page's top-left, from its `[x0, y0, x1, y1]`
     * or `{x, y, w, h}`.
     *
     * @return list<array{kind: string, page: int, box: array{x: float, y: float, w: float, h: float}}>
     */
    private static function parts(mixed $regions): array
    {
        $parts = [];
        foreach (is_array($regions) ? $regions : [] as $region) {
            $kind = is_array($region) ? ($region['kind'] ?? null) : null;
            if (! in_array($kind, ['header', 'body', 'declaration', 'signatures', 'footer'], true) || ! is_numeric($region['page'] ?? null)) {
                continue;
            }
            $box = $region['box'] ?? null;
            if (is_array($box) && array_is_list($box) && count($box) === 4) {
                $box = ['x' => $box[0], 'y' => $box[1], 'w' => $box[2] - $box[0], 'h' => $box[3] - $box[1]];
            }
            if (! is_array($box) || ! isset($box['x'], $box['y'], $box['w'], $box['h'])) {
                continue;
            }
            $parts[] = ['kind' => $kind, 'page' => (int) $region['page'], 'box' => array_map(
                static fn ($value) => round(max(0.0, min(1.0, (float) $value)), 4),
                ['x' => $box['x'], 'y' => $box['y'], 'w' => $box['w'], 'h' => $box['h']],
            )];
        }

        return $parts;
    }

    /** Whether a form in the template closes with the applicant's signature: off only when a quick template says so. */
    public static function applicantSigns(StudioTemplate $template): bool
    {
        return ($template->settings['applicant_signature'] ?? true) !== false;
    }

    /**
     * The template as the engine is sent it: every key it reads. A
     * workspace's template sets what it sets; the rest is neutral: no name,
     * no prefix, no notes, no receipt stamp or scanning box, and the
     * template's own logo or none.
     *
     * @param  array<string, mixed>  $assets  {@see StudioAssets::forTemplate()}
     * @return array<string, mixed>
     */
    public function engineSettings(StudioTemplate $template, array $assets): array
    {
        $settings = [
            'org_name' => '',
            'administration_lines' => [],
            'footer_note' => '',
            'gender_note' => '',
            'form_code_prefix' => '',
            'scan_box' => false,
            'receipt_stamp' => false,
        ];
        // A quick template's style, only to an engine that draws it: before,
        // it prints as it always did.
        $styles = $this->engine->drawsTemplateStyles();
        foreach (array_intersect_key((array) ($template->settings ?? []), array_flip(StudioTemplate::SETTINGS_KEYS)) as $key => $value) {
            if ($value === null || in_array($key, ['logo_path', 'logo_alt_he', 'description', 'preset', 'header_image_path', 'footer_image_path', 'header_image_name', 'footer_image_name'], true)) {
                continue;
            }
            if ($key === 'accent' && is_string($value)) {
                $value = StudioTemplates::accent($value);
            }
            if (in_array($key, StudioTemplate::ENGINE_FROM_STYLE_KEYS, true) && (! $styles || ! self::styleValue($key, $value))) {
                continue;
            }
            $settings[$key] = $value;
        }
        $settings['scan_box'] = (bool) $settings['scan_box'];
        $settings['receipt_stamp'] = (bool) $settings['receipt_stamp'];
        $settings['administration_lines'] = array_values(array_filter(
            array_map(static fn ($line) => is_string($line) ? trim($line) : '', (array) $settings['administration_lines']),
            static fn (string $line) => $line !== '',
        ));

        $logo = $assets[StudioAssets::NEW_LOGO] ?? null;
        $settings['logo'] = $logo === null ? false : StudioAssets::NEW_LOGO;
        if ($logo !== null) {
            $settings['logo_alt'] = (string) $logo['alt_he'];
        }
        // A header or footer taken from a file prints in place of the built
        // one; only an engine that prints them is sent them (assetsFor).
        foreach ([StudioAssets::HEADER_IMAGE => 'header_image', StudioAssets::FOOTER_IMAGE => 'footer_image'] as $asset => $key) {
            if (isset($assets[$asset])) {
                $settings[$key] = $asset;
            }
        }

        return $settings;
    }

    /**
     * The pictures a template is drawn with: its logo and, to an engine that
     * prints them, a quick template's header and footer taken from a file.
     *
     * @return array<string, array<string, mixed>>
     */
    private function assetsFor(StudioTemplate $template): array
    {
        $assets = $this->assets->forTemplate($template);
        if (! $template->isWord() && $this->engine->drawsTemplateImages()) {
            $assets += $this->assets->imagesForTemplate($template);
        }

        return $assets;
    }

    /** A style value the engine knows: one of its list, or on/off. */
    private static function styleValue(string $key, mixed $value): bool
    {
        $lists = ['header_layout' => 'header_layouts', 'logo_size' => 'logo_sizes', 'accent' => 'accents', 'font' => 'fonts', 'numbering' => 'numbering'];

        return isset($lists[$key])
            ? is_string($value) && in_array($value, (array) config('studio.templates.quick.' . $lists[$key]), true)
            : is_bool($value);
    }

    /**
     * Where in a Word template a form's content goes, as the engine names
     * the places it can put it (`insert_points`, "b3:before", "end"): for a
     * part chosen in the editor, in place of it or before it; for a region
     * drawn, the first place at or after its top in reading order - on its
     * page, then the pages after it, `end` last - so the form starts where
     * the frame does, never above a line the frame shows above it (what is
     * between the frame's top and that place is under the frame). Null -
     * nothing chosen, or an analysis without places - leaves it to the
     * engine's suggestion.
     */
    public static function insertAt(StudioTemplate $template): ?string
    {
        $region = is_array($template->content_region) ? $template->content_region : null;
        $points = array_values(array_filter((array) ($template->analysis['insert_points'] ?? []), static fn ($point) => is_array($point) && is_string($point['id'] ?? null)));
        if ($region === null || $points === []) {
            return null;
        }

        $ids = array_column($points, 'id');
        if (is_string($region['part_id'] ?? null)) {
            foreach ([':replace', ':before'] as $place) {
                if (in_array($region['part_id'] . $place, $ids, true)) {
                    return $region['part_id'] . $place;
                }
            }
        }

        $page = (int) ($region['page'] ?? 1);
        $top = (float) ($region['box']['y'] ?? 0.0);
        $placed = array_values(array_filter($points, static fn (array $point) => $point['id'] !== 'end' && is_numeric($point['page'] ?? null) && is_array($point['box'] ?? null)));
        usort($placed, static fn (array $a, array $b) => [(int) $a['page'], (float) $a['box']['y']] <=> [(int) $b['page'], (float) $b['box']['y']]);
        foreach ($placed as $point) {
            // A place's marker sits just above its block's top: one at the frame's top is in it.
            if ((int) $point['page'] > $page || ((int) $point['page'] === $page && (float) $point['box']['y'] >= $top - self::AT_TOP)) {
                return $point['id'];
            }
        }

        return in_array('end', $ids, true) ? 'end' : null;
    }

    /** How far above a frame's top the place its form starts at may be (a place's marker is 0.006 high). */
    private const AT_TOP = 0.004;

    /**
     * A form number as the form prints it: with no prefix of the workspace's
     * own, a bare number is "טופס 1234", so the engine adds none of its own;
     * with one and no number yet, the prefix and a line to fill in
     * ("בל/ ______"), so the footer never shows a version date alone.
     *
     * @param  array<string, mixed>  $spec
     * @param  array<string, mixed>  $settings  {@see engineSettings()}
     * @return array<string, mixed>
     */
    public static function withOwnCode(array $spec, array $settings): array
    {
        $code = trim((string) ($spec['form_code'] ?? ''));
        $prefix = trim((string) ($settings['form_code_prefix'] ?? ''));
        if ($code === '' && $prefix !== '') {
            $spec['form_code'] = $prefix . ' ______';
        } elseif ($code !== '' && $prefix === '' && preg_match('/^\d{2,5}[א-ת]?$/u', $code) === 1) {
            $spec['form_code'] = trans('studio.generate.form_number', ['code' => $code], 'he');
        }

        return $spec;
    }

    /** The Word file a template prints on, when it has one. */
    private function baseFile(StudioTemplate $template): ?EngineFile
    {
        $path = $template->base_docx_path;

        return is_string($path) && $path !== '' && $this->storage->exists($path) ? EngineFile::fromPath($path, 'template.docx') : null;
    }

    /**
     * A short, ordinary form to show a template with: the person's details,
     * the request, the template's declaration (else the engine's standard
     * one) and a signature.
     *
     * @param  array<string, mixed>  $settings
     * @return array<string, mixed>
     */
    private function sampleSpec(array $settings, bool $applicantSigns = true): array
    {
        $field = static fn (string $type, string $key, array $options = []) => StudioFormGenerator::field([
            'type' => $type,
            'label' => trans('studio.template.sample.' . $key, [], 'he'),
            'options' => array_map(static fn (string $option) => trans('studio.template.sample.' . $option, [], 'he'), $options),
        ]);
        $declaration = trim((string) ($settings['declaration'] ?? ''));

        return StudioFormSpec::withIds([
            'title' => trans('studio.template.sample.title', [], 'he'),
            'to' => null,
            'from' => null,
            'intro' => null,
            'sections' => [
                ['n' => 1, 'title' => trans('studio.template.sample.applicant', [], 'he'), 'rows' => [
                    [$field('text', 'first_name'), $field('text', 'last_name')],
                    [$field('id_number', 'id_number'), $field('phone', 'phone')],
                    [$field('text', 'address'), $field('email', 'email')],
                ]],
                ['n' => 2, 'title' => trans('studio.template.sample.request', [], 'he'), 'rows' => [
                    [$field('date', 'request_date'), $field('amount', 'amount')],
                    [$field('choice', 'reply_by', ['by_post', 'by_email', 'by_sms'])],
                    [$field('textarea', 'details')],
                ]],
                // Enough of a form to show the template on most of a page, still one page.
                ['n' => 3, 'title' => trans('studio.template.sample.attachments', [], 'he'), 'rows' => [
                    [$field('checkboxes', 'attached', ['id_copy', 'bank_confirmation', 'medical', 'other'])],
                    [$field('text', 'other_details')],
                ]],
            ],
            'declaration' => $declaration !== '' ? $declaration : 'default',
            'signatures' => $applicantSigns ? [['role' => trans('studio.template.sample.signer', [], 'he')]] : [],
            'form_code' => null,
            'version_label' => now()->format('m.Y'),
        ]);
    }

    /** Pixels drawn at the preview resolution, in PDF points. */
    private static function points(mixed $pixels, int $fallback): int
    {
        return is_numeric($pixels) && (float) $pixels > 0 ? (int) round((float) $pixels * 72 / self::PREVIEW_DPI) : $fallback;
    }
}
