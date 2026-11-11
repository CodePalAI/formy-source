<?php

use App\Http\Controllers\HealthCheckController;
use App\Service\Templates\TemplateContentFiles;
use Illuminate\Contracts\Redis\Factory as RedisFactory;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;

/*
 * Production serves owned templates from the copy of client/data/templates the
 * API image bundles. Without it every owned slug reads as unowned, and the API
 * would serve stale `templates` rows in their place. So the image's copy is held
 * to the path the reader looks in, production logs reading anything else, and
 * the health check (which the deploy prints) names the copy the API reads.
 */

function bundleNormalizedPath(string $path): string
{
    $parts = [];
    foreach (explode('/', $path) as $part) {
        if ($part === '..') {
            array_pop($parts);
        } elseif ($part !== '' && $part !== '.') {
            $parts[] = $part;
        }
    }

    return '/' . implode('/', $parts);
}

/**
 * Each stage's WORKDIR and COPY steps, keyed by its "AS" name (else its
 * position), with every path absolute: a COPY source against the build
 * context or the --from stage, a destination against the stage's WORKDIR.
 *
 * @return array<int|string, list<array{0: string, 1: list<string|null>}>>
 */
function bundleDockerStages(string $dockerfile): array
{
    $stages = [];
    $stage = null;
    $workdir = '/';
    foreach (preg_split('/\r?\n/', preg_replace('/\\\\\r?\n/', ' ', $dockerfile)) as $line) {
        $words = preg_split('/\s+/', trim($line));
        $instruction = strtoupper($words[0]);
        if ($instruction === 'FROM') {
            $as = array_search('AS', array_map('strtoupper', $words), true);
            $stage = $as === false ? count($stages) : $words[$as + 1];
            $stages[$stage] = [];
            $workdir = '/';
        } elseif ($stage !== null && $instruction === 'WORKDIR') {
            $workdir = bundleNormalizedPath(str_starts_with($words[1], '/') ? $words[1] : "{$workdir}/{$words[1]}");
            $stages[$stage][] = ['WORKDIR', [$workdir]];
        } elseif ($stage !== null && $instruction === 'COPY') {
            $args = array_values(array_filter(array_slice($words, 1), fn ($word) => !str_starts_with($word, '--')));
            $from = preg_match('/--from=(\S+)/', $line, $match) ? $match[1] : null;
            $destination = array_pop($args);
            $stages[$stage][] = ['COPY', [
                $from,
                ...array_map('bundleNormalizedPath', $args),
                bundleNormalizedPath(str_starts_with($destination, '/') ? $destination : "{$workdir}/{$destination}"),
            ]];
        }
    }

    return $stages;
}

it('bundles the template files where the reader looks for them in the image', function () {
    $stages = bundleDockerStages(File::get(base_path('../docker/Dockerfile.api')));
    $copies = fn (array $stage) => array_column(array_filter($stage, fn ($step) => $step[0] === 'COPY'), 1);
    $checkout = bundleNormalizedPath('api/' . TemplateContentFiles::CHECKOUT_PATH);

    // The builder copies the API, the image's base_path(), then the client's
    // template files: from where the reader finds them in a checkout, to where
    // it finds them under the bundled base_path().
    $builder = $copies($stages['builder'] ?? []);
    $apiRoot = collect($builder)->first(fn ($copy) => $copy[0] === null && $copy[1] === '/api')[2] ?? null;
    $bundle = collect($builder)->first(fn ($copy) => $copy[0] === null && $copy[1] === $checkout)[2] ?? null;
    expect($apiRoot)->not->toBeNull('The builder stage no longer copies api/ into the image.')
        ->and($bundle)->toBe(bundleNormalizedPath("{$apiRoot}/resources/" . TemplateContentFiles::BUNDLED_PATH));

    // The runtime stage takes the builder's whole API, bundle included, as its app.
    $runtime = $copies($stages[array_key_last($stages)]);
    expect(collect($runtime)->contains(fn ($copy) => $copy[0] === 'builder' && $copy[1] === $apiRoot))
        ->toBeTrue("The runtime stage no longer copies the builder's {$apiRoot}.");
});

it('reads the bundled copy when the image has one, else the checkout beside the API', function () {
    $tmp = sys_get_temp_dir() . '/formy-template-locate-' . bin2hex(random_bytes(6));
    File::ensureDirectoryExists("{$tmp}/bundled/content");
    File::ensureDirectoryExists("{$tmp}/checkout/content");

    try {
        expect(TemplateContentFiles::locate("{$tmp}/bundled", "{$tmp}/checkout"))->toBe(["{$tmp}/bundled", 'bundled']);
        File::deleteDirectory("{$tmp}/bundled/content");
        expect(TemplateContentFiles::locate("{$tmp}/bundled", "{$tmp}/checkout"))->toBe(["{$tmp}/checkout", 'checkout']);
        File::deleteDirectory("{$tmp}/checkout");
        expect(TemplateContentFiles::locate("{$tmp}/bundled", "{$tmp}/checkout"))->toBe(["{$tmp}/checkout", 'missing']);
    } finally {
        File::deleteDirectory($tmp);
    }

    expect((new TemplateContentFiles('/fixture'))->source())->toBe('explicit')
        ->and((new TemplateContentFiles())->source())->toBeIn(['bundled', 'checkout']);
});

it('logs once per process when production reads anything but the bundle', function () {
    $reported = new ReflectionProperty(TemplateContentFiles::class, 'fallbackReported');
    $reported->setValue(null, false);
    Log::spy();

    (new TemplateContentFiles())->root();
    Log::shouldNotHaveReceived('error');

    app()->detectEnvironment(fn () => 'production');
    try {
        (new TemplateContentFiles())->root();
        (new TemplateContentFiles())->root();
        (new TemplateContentFiles('/fixture'))->root();
    } finally {
        app()->detectEnvironment(fn () => 'testing');
        $reported->setValue(null, false);
    }

    Log::shouldHaveReceived('error')->once()->withArgs(
        fn (string $message, array $context) => str_contains($message, 'not bundled') && $context === ['source' => 'checkout'],
    );
});

it('names the template files the API reads in its health check, whatever its status', function () {
    $source = (new TemplateContentFiles())->source();
    $redis = Mockery::mock(RedisFactory::class);
    $redis->shouldReceive('connection')->andReturn(new class () {
        public function ping(): string
        {
            return 'PONG';
        }
    });
    app()->instance(RedisFactory::class, $redis);

    $ok = app(HealthCheckController::class)->apiCheck();
    expect($ok->getStatusCode())->toBe(200)
        ->and($ok->getData(true))->toBe([
            'status' => 'ok',
            'dependencies' => ['database' => true, 'redis' => true],
            'template_content' => $source,
        ]);

    $down = Mockery::mock(RedisFactory::class);
    $down->shouldReceive('connection')->andThrow(new RuntimeException('Redis is down'));
    app()->instance(RedisFactory::class, $down);

    $error = app(HealthCheckController::class)->apiCheck();
    expect($error->getStatusCode())->toBe(503)
        ->and($error->getData(true))->toMatchArray(['status' => 'error', 'template_content' => $source]);
});
