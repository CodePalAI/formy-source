<?php

use Symfony\Component\Process\Process;

/*
 * Regression cases for the svg-sanitize advisories closed by 1.1.1
 * (GHSA-v383-3rw5-q8rf, GHSA-m9xh-6747-9r6f, GHSA-9rjx-3jch-6vjf), run through
 * Formy's own upload path. Each case sanitizes in a child PHP process, so a
 * native crash (the SIGABRT of GHSA-v383) fails one test instead of killing
 * the whole Pest run.
 */
function inspectSvgInChildProcess(string $svg): array
{
    $code = <<<'PHP'
        require 'vendor/autoload.php';
        $svg = stream_get_contents(STDIN);
        try {
            $inspection = (new App\Service\Storage\UploadSecurityService())->inspectContents($svg, 'upload.svg');
            echo json_encode(['accepted' => true, 'svg' => $inspection->isSvg, 'contents' => $inspection->sanitizedContents]);
        } catch (App\Exceptions\UploadSecurityException $e) {
            echo json_encode(['accepted' => false, 'reason' => $e->getMessage()]);
        }
        PHP;

    $process = new Process([PHP_BINARY, '-d', 'memory_limit=128M', '-r', $code], dirname(__DIR__, 4), timeout: 30);
    $process->setInput($svg);
    $process->run();

    expect($process->getExitCode())->toBe(0, 'the sanitizer process died: ' . $process->getErrorOutput())
        ->and($process->getErrorOutput())->toBe('');

    return json_decode($process->getOutput(), true, 8, JSON_THROW_ON_ERROR);
}

function expectNoActiveSvgContent(string $contents): void
{
    expect($contents)
        ->not->toContain('<script')
        ->not->toContain('javascript:')
        ->and(preg_match('/\son[a-z]+\s*=/i', $contents))->toBe(0);
}

it('survives the DTD #FIXED default that crashed the sanitizer (GHSA-v383-3rw5-q8rf)', function () {
    $svg = <<<'SVG'
        <?xml version="1.0" encoding="UTF-8"?>
        <!DOCTYPE svg [
          <!ATTLIST svg badhref CDATA #FIXED "javascript:alert(1)">
          <!ATTLIST rect xlink:HrEf CDATA #FIXED "javascript:alert(2)">
        ]>
        <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" badhref="javascript:alert(1)" viewBox="0 0 100 100">
          <rect width="100" height="100" fill="red" xlink:HrEf="javascript:alert(2)" onclick="alert(3)"/>
          <script>alert(4)</script>
        </svg>
        SVG;

    $result = inspectSvgInChildProcess($svg);

    expect($result['accepted'])->toBeTrue()
        ->and($result['svg'])->toBeTrue()
        ->and($result['contents'])->toContain('<svg')->toContain('<rect')
        ->not->toContain('<!DOCTYPE')->not->toContain('badhref');
    expectNoActiveSvgContent($result['contents']);
});

it('defuses a use nesting bomb written with a mixed-case xlink:HrEf (GHSA-m9xh-6747-9r6f)', function () {
    $levels = ['<rect id="l0" width="1" height="1"/>'];
    for ($level = 1; $level <= 20; $level++) {
        $previous = 'l' . ($level - 1);
        $levels[] = sprintf(
            '<g id="l%d"><use xlink:HrEf="#%s"/><use xlink:HrEf="#%s"/></g>',
            $level,
            $previous,
            $previous,
        );
    }
    $svg = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><defs>'
        . implode('', $levels)
        . '</defs><use xlink:HrEf="#l20"/><a xlink:HrEf="JavaScript:alert(1)" onmouseover="alert(2)"><rect width="1" height="1"/></a></svg>';

    $result = inspectSvgInChildProcess($svg);

    expect($result['accepted'])->toBeTrue()
        ->and($result['contents'])->toContain('<svg')
        ->and(substr_count(strtolower($result['contents']), '<use'))->toBe(0);
    expectNoActiveSvgContent(strtolower($result['contents']));
});

it('refuses an entity that collides with an HTML named character reference (GHSA-9rjx-3jch-6vjf)', function () {
    $svg = <<<'SVG'
        <!DOCTYPE svg [<!ENTITY Tab "#">]>
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 120">
          <a href="&Tab;javascript:alert(document.domain)">
            <rect width="400" height="120" fill="#c00" rx="12"/>
          </a>
        </svg>
        SVG;

    // The DTD is stripped before parsing, so &Tab; is left undefined and the
    // document never parses: nothing reaches storage.
    expect(inspectSvgInChildProcess($svg))->toBe(['accepted' => false, 'reason' => 'Invalid SVG file.']);
});
