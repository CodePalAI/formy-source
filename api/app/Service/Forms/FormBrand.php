<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Service\Plans\PlanPolicy;

/**
 * The workspace brand and the two form-level design settings it can supply:
 * the page background (`settings.page_background`) and the PDF letterhead
 * (`pdf_settings.letterhead`).
 *
 * A workspace brand is stored as `workspaces.settings.brand`. It takes effect
 * only while the workspace's plan includes `remove_branding` ("your brand
 * instead of ours"); a per-form letterhead follows the same key. Outside that
 * plan the saved values are kept, just not shown, so an upgrade brings them
 * straight back.
 *
 * Inheritance is live: a form left on Formy's default for a property (no logo,
 * the default accent, the default font, no background, no letterhead) shows
 * the brand's value, unless the property is listed in the form's
 * `settings.brand_opt_out`. The brand is resolved for respondents
 * (PublicFormController::show) and for the PDF (SubmissionPdfRenderer), never
 * written into the form. A signature freezes it: the signing snapshot records
 * the brand the signer saw, and a PDF rendered from that snapshot keeps it
 * (`freeze`).
 *
 * Mirrors `client/lib/forms/workspace-brand.js`, `page-background.js` and
 * `letterhead.js`; `client/test/fixtures/workspace-brand-vectors.json` is run
 * against both.
 */
final class FormBrand
{
    public const PROPERTIES = ['logo', 'color', 'font_family', 'page_background', 'letterhead'];

    public const FEATURE = 'remove_branding';

    public const DEFAULT_COLOR = '#3B82F6';

    public const URL_MAX = 2048;

    public const LETTERHEAD_NAME_MAX = 120;

    public const LETTERHEAD_CONTACT_MAX = 240;

    public const MARGIN_MIN = 10;

    public const MARGIN_MAX = 90;

    public const SIDE_MIN = 10;

    public const SIDE_MAX = 60;

    public const ARTWORK_MARGINS = ['top' => 40, 'bottom' => 30, 'side' => 18];

    public const OVERLAY_MAX = 80;

    public const DEFAULT_ANGLE = 160;

    /** Where a signing snapshot keeps the page background its PDF paper was tinted from. */
    public const PAPER_SNAPSHOT_KEY = 'paper_background';

    /** @var \WeakMap<Form, true>|null forms rebuilt from a signing snapshot */
    private static ?\WeakMap $frozen = null;

    // JavaScript's `\s`, spelled out: PCRE's own `\s` is ASCII-only without
    // the UCP flag, and the two normalizers must agree on every input.
    private const WHITESPACE = '[\x{0009}-\x{000D}\x{0020}\x{00A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}]';

    private const CONTROL = '[\x{0000}-\x{001F}\x{007F}]';

    // The plain decimal spellings the client's `toFiniteNumber` accepts.
    private const NUMERIC = '/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i';

    public static function normalizeHex(mixed $value): ?string
    {
        if (! is_string($value)) {
            return null;
        }
        $hex = self::jsTrim($value);
        if (preg_match('/^#[0-9a-f]{6}$/i', $hex)) {
            return strtolower($hex);
        }
        if (preg_match('/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i', $hex, $m)) {
            return strtolower('#' . $m[1] . $m[1] . $m[2] . $m[2] . $m[3] . $m[3]);
        }

        return null;
    }

    /** An absolute http(s) URL with no control characters, or null. */
    public static function normalizeImageUrl(mixed $value): ?string
    {
        if (! is_string($value)) {
            return null;
        }
        $url = self::jsTrim($value);
        if ($url === '' || mb_strlen($url, 'UTF-8') > self::URL_MAX) {
            return null;
        }
        if (preg_match('/' . self::CONTROL . '/u', $url)) {
            return null;
        }

        return preg_match('/^https?:\/\/(?!' . self::WHITESPACE . '|\/)./iu', $url) ? $url : null;
    }

    public static function normalizePageBackground(mixed $value): ?array
    {
        if (! is_array($value) || array_is_list($value) && $value !== []) {
            return null;
        }

        switch ($value['type'] ?? null) {
            case 'color':
                $color = self::normalizeHex($value['color'] ?? null);

                return $color === null ? null : ['type' => 'color', 'color' => $color];

            case 'gradient':
                $from = self::normalizeHex($value['from'] ?? null);
                $to = self::normalizeHex($value['to'] ?? null);
                if ($from === null || $to === null) {
                    return null;
                }

                return [
                    'type' => 'gradient',
                    'from' => $from,
                    'to' => $to,
                    'angle' => self::jsRound(self::clamp(self::number($value['angle'] ?? null, self::DEFAULT_ANGLE), 0, 360)),
                ];

            case 'image':
                $image = self::normalizeImageUrl($value['image'] ?? null);
                if ($image === null) {
                    return null;
                }
                $small = self::normalizeImageUrl($value['image_small'] ?? null);
                $focal = is_array($value['focal_point'] ?? null) ? $value['focal_point'] : [];

                return array_merge(
                    ['type' => 'image', 'image' => $image],
                    $small === null ? [] : ['image_small' => $small],
                    [
                        'color' => self::normalizeHex($value['color'] ?? null) ?? '#d4d4d4',
                        'focal_point' => [
                            'x' => self::clamp(self::number($focal['x'] ?? null, 50), 0, 100),
                            'y' => self::clamp(self::number($focal['y'] ?? null, 50), 0, 100),
                        ],
                        'brightness' => self::jsRound(self::clamp(self::number($value['brightness'] ?? null, 0), -100, 100)),
                        'overlay' => self::jsRound(self::clamp(self::number($value['overlay'] ?? null, 0), 0, self::OVERLAY_MAX)),
                    ],
                );
        }

        return null;
    }

    public static function normalizeLetterhead(mixed $value): ?array
    {
        if (! is_array($value) || array_is_list($value) && $value !== []) {
            return null;
        }

        $mode = $value['mode'] ?? null;
        if ($mode === 'artwork') {
            $image = self::normalizeImageUrl($value['image'] ?? null);
            if ($image === null) {
                return null;
            }

            return [
                'mode' => 'artwork',
                'image' => $image,
                'source' => in_array($value['source'] ?? null, ['image', 'pdf'], true) ? $value['source'] : 'image',
                'margin_top' => self::margin($value['margin_top'] ?? null, self::ARTWORK_MARGINS['top']),
                'margin_bottom' => self::margin($value['margin_bottom'] ?? null, self::ARTWORK_MARGINS['bottom']),
                'margin_side' => self::margin($value['margin_side'] ?? null, self::ARTWORK_MARGINS['side'], self::SIDE_MIN, self::SIDE_MAX),
            ];
        }

        if ($mode === 'composed') {
            return [
                'mode' => 'composed',
                'logo' => ($value['logo'] ?? true) !== false,
                'name' => self::line($value['name'] ?? null, self::LETTERHEAD_NAME_MAX),
                'contact' => self::line($value['contact'] ?? null, self::LETTERHEAD_CONTACT_MAX),
                'rule' => ($value['rule'] ?? true) !== false,
                'align' => in_array($value['align'] ?? null, ['start', 'center', 'end'], true) ? $value['align'] : 'start',
            ];
        }

        return null;
    }

    /**
     * @return array{logo_picture:?string,color:?string,font_family:?string,page_background:?array,letterhead:?array}|null
     */
    public static function normalizeBrand(mixed $raw): ?array
    {
        if (! is_array($raw) || array_is_list($raw) && $raw !== []) {
            return null;
        }

        $brand = [
            'logo_picture' => self::normalizeImageUrl($raw['logo_picture'] ?? null),
            'color' => self::normalizeHex($raw['color'] ?? null),
            'font_family' => self::brandFont($raw['font_family'] ?? null),
            'page_background' => self::normalizePageBackground($raw['page_background'] ?? null),
            'letterhead' => self::normalizeLetterhead($raw['letterhead'] ?? null),
        ];

        foreach ($brand as $value) {
            if ($value !== null) {
                return $brand;
            }
        }

        return null;
    }

    /** @return list<string> */
    public static function normalizeOptOut(mixed $value): array
    {
        if (! is_array($value)) {
            return [];
        }

        return array_values(array_filter(
            self::PROPERTIES,
            fn (string $property) => in_array($property, $value, true),
        ));
    }

    public static function letterheadAllowed(?Workspace $workspace): bool
    {
        return $workspace !== null && PlanPolicy::workspaceHasFeature($workspace, self::FEATURE);
    }

    /** The brand as stored, cleaned, whatever the plan. */
    public static function storedBrand(?Workspace $workspace): ?array
    {
        return self::normalizeBrand(($workspace?->settings ?? [])['brand'] ?? null);
    }

    /** The brand forms inherit right now: null unless the plan includes it. */
    public static function effectiveBrand(?Workspace $workspace): ?array
    {
        return self::letterheadAllowed($workspace) ? self::storedBrand($workspace) : null;
    }

    /**
     * True when the form holds Formy's default for `$property`.
     *
     * @param  array<string, mixed>  $form
     */
    public static function formUsesDefault(array $form, string $property): bool
    {
        return match ($property) {
            'color' => ($color = is_string($form['color'] ?? null) ? self::jsTrim($form['color']) : '') === ''
                || strtolower($color) === strtolower(self::DEFAULT_COLOR),
            'font_family' => ($font = is_string($form['font_family'] ?? null) ? self::jsTrim($form['font_family']) : '') === ''
                || strtolower($font) === 'rubik',
            'logo' => self::normalizeImageUrl($form['logo_picture'] ?? null) === null,
            'page_background' => self::normalizePageBackground(self::arrayOf($form['settings'] ?? null)['page_background'] ?? null) === null,
            'letterhead' => self::normalizeLetterhead(self::arrayOf($form['pdf_settings'] ?? null)['letterhead'] ?? null) === null,
            default => false,
        };
    }

    /** @param  array<string, mixed>  $form */
    public static function inheritsBrand(array $form, string $property): bool
    {
        return self::formUsesDefault($form, $property)
            && ! in_array($property, self::normalizeOptOut(self::arrayOf($form['settings'] ?? null)['brand_opt_out'] ?? null), true);
    }

    /**
     * The form as respondents and the PDF see it. Mirrors `applyWorkspaceBrand`.
     *
     * `settings` and `pdf_settings` may arrive as `stdClass` (an empty JSON
     * object kept as one for the wire) and leave in the same shape when
     * nothing was added to them.
     *
     * @param  array<string, mixed>  $form
     * @return array<string, mixed>
     */
    public static function applyToFormArray(array $form, ?array $brand, bool $letterheadAllowed): array
    {
        $brand = self::normalizeBrand($brand);
        $out = $form;

        if ($brand !== null) {
            if ($brand['color'] !== null && self::inheritsBrand($form, 'color')) {
                $out['color'] = $brand['color'];
            }
            if ($brand['font_family'] !== null && self::inheritsBrand($form, 'font_family')) {
                $out['font_family'] = $brand['font_family'];
            }
            if ($brand['logo_picture'] !== null && self::inheritsBrand($form, 'logo')) {
                $out['logo_picture'] = $brand['logo_picture'];
            }
            if ($brand['page_background'] !== null && self::inheritsBrand($form, 'page_background')) {
                $out['settings'] = array_merge(self::arrayOf($form['settings'] ?? null), ['page_background' => $brand['page_background']]);
            }
            if ($brand['letterhead'] !== null && $letterheadAllowed && self::inheritsBrand($form, 'letterhead')) {
                $out['pdf_settings'] = array_merge(self::arrayOf($form['pdf_settings'] ?? null), ['letterhead' => $brand['letterhead']]);
            }
        }

        if (! $letterheadAllowed && array_key_exists('letterhead', self::arrayOf($out['pdf_settings'] ?? null))) {
            $pdfSettings = self::arrayOf($out['pdf_settings']);
            unset($pdfSettings['letterhead']);
            $out['pdf_settings'] = $pdfSettings === [] ? new \stdClass() : $pdfSettings;
        }

        return $out;
    }

    /** The form's workspace brand applied to the model, in memory only. Never save the model afterwards. */
    public static function applyToForm(Form $form): void
    {
        $workspace = $form->workspace;
        $allowed = self::letterheadAllowed($workspace);
        $brand = $allowed ? self::storedBrand($workspace) : null;

        $before = [
            'color' => $form->color,
            'font_family' => $form->font_family,
            'logo_picture' => $form->logo_picture,
            'settings' => $form->settings ?? [],
            'pdf_settings' => $form->pdf_settings ?? [],
        ];
        $after = self::applyToFormArray($before, $brand, $allowed);

        foreach ($after as $key => $value) {
            if ($value !== $before[$key]) {
                // An emptied settings object goes back to null, which the
                // resource sends as `{}` (an empty array would go out as `[]`).
                $form->{$key} = $value instanceof \stdClass ? null : $value;
            }
        }
    }

    /** A copy of the form wearing its workspace brand. The form itself is untouched. */
    public static function branded(Form $form): Form
    {
        $copy = clone $form;
        self::applyToForm($copy);

        return $copy;
    }

    /**
     * Marks a form rebuilt from a signing snapshot. The snapshot already wears
     * the brand the signer saw (SignatureEvidenceIntegrity::snapshot), so the
     * PDF and any later snapshot keep that brand rather than today's.
     */
    public static function freeze(Form $form): Form
    {
        self::$frozen ??= new \WeakMap();
        self::$frozen[$form] = true;

        return $form;
    }

    public static function isFrozen(Form $form): bool
    {
        return self::$frozen !== null && isset(self::$frozen[$form]);
    }

    /**
     * The PDF can tint its paper from the page background, which lives in
     * `settings`, outside a signing snapshot. So the snapshot keeps the one
     * its PDF used, under `pdf_settings.paper_background`. A form never
     * stores that key: the API accepts only the known PDF settings.
     */
    public static function snapshotPaperBackground(mixed $pdfSettings, mixed $settings): mixed
    {
        $pdf = self::arrayOf($pdfSettings);
        if (($pdf['paper_from_background'] ?? false) !== true || array_key_exists(self::PAPER_SNAPSHOT_KEY, $pdf)) {
            return $pdfSettings;
        }
        $pdf[self::PAPER_SNAPSHOT_KEY] = self::normalizePageBackground(self::arrayOf($settings)['page_background'] ?? null);

        return $pdf;
    }

    /**
     * A snapshot's form array as the PDF reads it: the page background it was
     * signed with goes back where the PDF looks for it.
     *
     * @param  array<string, mixed>  $form
     * @return array<string, mixed>
     */
    public static function restorePaperBackground(array $form): array
    {
        $pdf = self::arrayOf($form['pdf_settings'] ?? null);
        if (! array_key_exists(self::PAPER_SNAPSHOT_KEY, $pdf)) {
            return $form;
        }
        $background = self::normalizePageBackground($pdf[self::PAPER_SNAPSHOT_KEY]);
        unset($pdf[self::PAPER_SNAPSHOT_KEY]);
        $settings = self::arrayOf($form['settings'] ?? null);
        unset($settings['page_background']);
        if ($background !== null) {
            $settings['page_background'] = $background;
        }
        $form['pdf_settings'] = $pdf === [] ? new \stdClass() : $pdf;
        $form['settings'] = $settings === [] ? new \stdClass() : $settings;

        return $form;
    }

    /**
     * Clean the brand-related parts of a form payload before validation, so a
     * malformed background or letterhead never reaches storage: the editor,
     * the API, an import and the AI assistant all write here.
     *
     * @param  array<string, mixed>  $data
     */
    public static function normalizeFormPayload(array &$data): void
    {
        if (isset($data['settings']) && is_array($data['settings'])) {
            if (array_key_exists('page_background', $data['settings'])) {
                $background = self::normalizePageBackground($data['settings']['page_background']);
                if ($background === null) {
                    unset($data['settings']['page_background']);
                } else {
                    $data['settings']['page_background'] = $background;
                }
            }
            if (array_key_exists('brand_opt_out', $data['settings'])) {
                $optOut = self::normalizeOptOut($data['settings']['brand_opt_out']);
                if ($optOut === []) {
                    unset($data['settings']['brand_opt_out']);
                } else {
                    $data['settings']['brand_opt_out'] = $optOut;
                }
            }
        }

        if (isset($data['pdf_settings']) && is_array($data['pdf_settings']) && array_key_exists('letterhead', $data['pdf_settings'])) {
            $letterhead = self::normalizeLetterhead($data['pdf_settings']['letterhead']);
            if ($letterhead === null) {
                unset($data['pdf_settings']['letterhead']);
            } else {
                $data['pdf_settings']['letterhead'] = $letterhead;
            }
        }
    }

    /**
     * Write-time gate for a per-form letterhead. Without the plan, a new or
     * changed letterhead is not saved: the stored one (if any) is kept as it
     * was, dormant, and a warning tells the editor why. Removing one is always
     * allowed.
     *
     * @param  array<string, mixed>  $data  normalized payload
     * @return list<array{code:string, feature:string}>
     */
    public static function gateLetterheadWrite(array &$data, ?Form $form, Workspace $workspace): array
    {
        if (self::letterheadAllowed($workspace)
            || ! isset($data['pdf_settings'])
            || ! is_array($data['pdf_settings'])
            || ! array_key_exists('letterhead', $data['pdf_settings'])) {
            return [];
        }

        $incoming = self::normalizeLetterhead($data['pdf_settings']['letterhead']);
        $stored = self::normalizeLetterhead(($form?->pdf_settings ?? [])['letterhead'] ?? null);
        if ($incoming === null || $incoming == $stored) {
            return [];
        }

        if ($stored === null) {
            unset($data['pdf_settings']['letterhead']);
        } else {
            $data['pdf_settings']['letterhead'] = $stored;
        }

        return [['code' => self::FEATURE, 'feature' => self::FEATURE]];
    }

    private static function brandFont(mixed $value): ?string
    {
        if (! is_string($value) || self::jsTrim($value) === '') {
            return null;
        }
        $needle = strtolower(self::jsTrim($value));
        foreach (Form::FONT_FAMILIES as $family) {
            if (strtolower($family) === $needle) {
                return $family === 'Rubik' ? null : $family;
            }
        }

        return null;
    }

    private static function line(mixed $value, int $max): string
    {
        if (! is_string($value)) {
            return '';
        }
        $text = preg_replace('/' . self::CONTROL . '+/u', ' ', $value) ?? '';
        $text = trim(preg_replace('/' . self::WHITESPACE . '+/u', ' ', $text) ?? '', ' ');

        return trim(mb_substr($text, 0, $max), ' ');
    }

    private static function jsTrim(string $value): string
    {
        return preg_replace('/^' . self::WHITESPACE . '+|' . self::WHITESPACE . '+$/u', '', $value) ?? '';
    }

    private static function margin(mixed $value, int $fallback, int $min = self::MARGIN_MIN, int $max = self::MARGIN_MAX): int
    {
        return self::jsRound(self::clamp(self::number($value, $fallback), $min, $max));
    }

    /** Mirrors the client's `toFiniteNumber`: a number, or a plain decimal string. */
    private static function number(mixed $value, int|float $fallback): int|float
    {
        if (is_int($value)) {
            return $value;
        }
        if (is_float($value)) {
            return is_finite($value) ? $value : $fallback;
        }
        if (is_string($value) && preg_match(self::NUMERIC, self::jsTrim($value))) {
            $number = (float) self::jsTrim($value);

            return is_finite($number) ? $number : $fallback;
        }

        return $fallback;
    }

    /** JavaScript's `Math.round`: halves go up, also below zero (PHP's `round` goes away from zero). */
    private static function jsRound(int|float $value): int
    {
        return (int) floor($value + 0.5);
    }

    private static function clamp(int|float $value, int|float $min, int|float $max): int|float
    {
        return max($min, min($max, $value));
    }

    /** @return array<string, mixed> */
    private static function arrayOf(mixed $value): array
    {
        if ($value instanceof \stdClass) {
            return (array) $value;
        }

        return is_array($value) ? $value : [];
    }
}
