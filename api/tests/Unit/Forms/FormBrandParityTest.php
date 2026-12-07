<?php

use App\Service\Forms\FormBrand;

/**
 * The editor previews a form through `client/lib/forms/workspace-brand.js`,
 * and this class resolves the same brand for respondents and for the PDF.
 * Both suites read one fixture, so what an author sees while editing is what
 * is served and printed.
 *
 * @see client/test/fixtures/workspace-brand-vectors.json
 * @see client/test/unit/workspace-brand.test.ts
 */
function formBrandVectors(string $section): array
{
    // Resolved relative to this file: Pest unit tests do not boot the
    // Laravel application, so base_path() is not available.
    $path = __DIR__ . '/../../../../client/test/fixtures/workspace-brand-vectors.json';

    if (! is_file($path)) {
        throw new RuntimeException("Workspace brand fixture not found at {$path}.");
    }

    $vectors = json_decode((string) file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);

    return collect($vectors[$section])
        ->mapWithKeys(fn (array $case) => [$case['name'] => [$case]])
        ->all();
}

describe('FormBrand normalizers match the client', function () {
    it('normalizes a page background', function (array $case) {
        expect(FormBrand::normalizePageBackground($case['input']))->toEqual($case['expected']);
    })->with(formBrandVectors('normalize_page_background'));

    it('normalizes a letterhead', function (array $case) {
        expect(FormBrand::normalizeLetterhead($case['input']))->toEqual($case['expected']);
    })->with(formBrandVectors('normalize_letterhead'));

    it('normalizes a workspace brand', function (array $case) {
        expect(FormBrand::normalizeBrand($case['input']))->toEqual($case['expected']);
    })->with(formBrandVectors('normalize_brand'));
});

describe('FormBrand::applyToFormArray matches the client', function () {
    it('resolves the brand', function (array $case) {
        $out = FormBrand::applyToFormArray($case['form'], $case['brand'], $case['letterhead_allowed']);
        $settings = (array) ($out['settings'] ?? []);
        $pdfSettings = (array) ($out['pdf_settings'] ?? []);

        expect([
            'color' => $out['color'] ?? null,
            'font_family' => $out['font_family'] ?? null,
            'logo_picture' => $out['logo_picture'] ?? null,
            'page_background' => $settings['page_background'] ?? null,
            'letterhead' => $pdfSettings['letterhead'] ?? null,
        ])->toEqual($case['expected']);
    })->with(formBrandVectors('apply'));

    it('keeps an empty settings object an object', function () {
        $out = FormBrand::applyToFormArray(
            ['color' => '#3B82F6', 'pdf_settings' => ['letterhead' => ['mode' => 'composed', 'name' => 'x']]],
            null,
            false,
        );

        expect($out['pdf_settings'])->toBeInstanceOf(stdClass::class);
    });
});
