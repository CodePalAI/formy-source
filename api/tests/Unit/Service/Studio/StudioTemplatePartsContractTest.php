<?php

use App\Service\Studio\StudioFormGenerator;
use App\Service\Studio\StudioTemplateReading;
use App\Service\Studio\StudioTemplateRenderer;
use Illuminate\Support\Facades\Log;

uses(Tests\TestCase::class);

/*
 * What the docs engine gives for a customer's Word template - `parts` (the
 * form's own body, and its declaration and signatures when it draws them)
 * and `sections` - in real renders, shared with the engine: its container
 * gate must reproduce services/docs-engine/tests/fixtures/
 * generate-template-parts.json. The API reads every one of them whole, so a
 * kind or a field the engine adds that the API would drop fails here, on the
 * composed tree, before a release.
 */
function templatePartsFixture(): array
{
    return json_decode((string) file_get_contents(base_path('../services/docs-engine/tests/fixtures/generate-template-parts.json')), true, flags: JSON_THROW_ON_ERROR);
}

it('reads every part the engine draws in a Word template whole', function () {
    $fixture = templatePartsFixture();
    $parts = new ReflectionMethod(StudioTemplateRenderer::class, 'parts');

    expect(count($fixture['cases']))->toBeGreaterThanOrEqual(5);
    foreach ($fixture['cases'] as $name => $case) {
        // Same kinds, same pages, boxes unchanged at 4 decimals, nothing dropped.
        expect($case['parts'])->not->toBeEmpty($name)
            ->and($parts->invoke(null, $case['parts']))->toEqual($case['parts'], $name);
    }
    // In a template, only what the form draws: never a header or footer of the template's.
    expect(collect($fixture['cases'])->flatMap(fn (array $case) => array_column($case['parts'], 'kind'))->unique()->sort()->values()->all())
        ->toBe(['body', 'declaration', 'signatures']);
});

it('reads every section the engine draws in a Word template whole, with the pages it drew', function () {
    $sections = new ReflectionMethod(StudioFormGenerator::class, 'drawnSections');

    foreach (templatePartsFixture()['cases'] as $name => $case) {
        expect($case['sections'])->not->toBeEmpty($name)
            ->and($sections->invoke(null, $case['sections'], $case['page_count']))->toEqual($case['sections'], $name);
    }
});

it('says nothing of the form\'s frames it could not read in a template, logs it, and explains every warning the renders gave', function () {
    Log::spy();
    $detail = "KeyError: 'bbox' " . str_repeat('x', 300);

    expect(StudioTemplateReading::engineWarnings(["parts_unavailable: {$detail}"]))->toBe([]);
    Log::shouldHaveReceived('warning')->with('Studio engine warning not said', Mockery::on(
        fn (array $context) => $context['code'] === 'parts_unavailable' && str_starts_with($context['detail'], "KeyError: 'bbox'") && mb_strlen($context['detail']) <= 200,
    ))->once();

    // None of the warnings these renders gave falls to the plain line for one the API does not explain.
    foreach (templatePartsFixture()['cases'] as $name => $case) {
        $said = StudioTemplateReading::engineWarnings(array_map(fn (string $code) => "{$code}: b1", $case['warning_codes']));
        expect(array_column($said, 'code'))->not->toContain('engine', $name);
    }
});
