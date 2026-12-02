<?php

use App\Jobs\Template\GenerateTemplateJob;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\AI\Prompts\Prompt;
use App\Service\OpenAi\GptCompleter;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;

uses(\Tests\TestCase::class);

beforeEach(function () {
    Config::set('services.unsplash.access_key', 'test-unsplash-key');
});

it('returns null when unsplash response has no results', function () {
    Http::fake([
        'api.unsplash.com/*' => Http::response(['results' => []]),
    ]);

    $job = new GenerateTemplateJob('prompt');
    $method = new ReflectionMethod(GenerateTemplateJob::class, 'getImageCoverUrl');
    $method->setAccessible(true);

    expect($method->invoke($job, 'office workspace'))->toBeNull();
});

it('returns null when unsplash response is not an array', function () {
    Http::fake([
        'api.unsplash.com/*' => Http::response('not-json', 500),
    ]);

    $job = new GenerateTemplateJob('prompt');
    $method = new ReflectionMethod(GenerateTemplateJob::class, 'getImageCoverUrl');
    $method->setAccessible(true);

    expect($method->invoke($job, 'office workspace'))->toBeNull();
});

it('returns a resized image url from unsplash results', function () {
    Http::fake([
        'api.unsplash.com/*' => Http::response([
            'results' => [
                ['urls' => ['regular' => 'https://images.unsplash.com/photo-1?w=1080&h=720']],
                ['urls' => ['regular' => 'https://images.unsplash.com/photo-2?w=1080&h=720']],
            ],
        ]),
    ]);

    $job = new GenerateTemplateJob('prompt');
    $method = new ReflectionMethod(GenerateTemplateJob::class, 'getImageCoverUrl');
    $method->setAccessible(true);

    $url = $method->invoke($job, 'office workspace');

    expect($url)->toBeString();
    expect($url)->toContain('w=600');
    expect($url)->not->toContain('w=1080');
});

it('builds the template form on the internal model, at its default effort and the request-sized wait', function () {
    Config::set('services.openai.api_key', 'test-key');

    $method = new ReflectionMethod(GenerateTemplateJob::class, 'formPrompt');
    $method->setAccessible(true);
    $prompt = $method->invoke(new GenerateTemplateJob('טופס הרשמה לחוג'));

    $completer = $prompt->getCompleter();
    $completerModel = new ReflectionProperty(GptCompleter::class, 'model');
    $completerModel->setAccessible(true);
    $minimumTimeout = new ReflectionProperty(GptCompleter::class, 'minimumRequestTimeout');
    $minimumTimeout->setAccessible(true);

    expect($prompt)->toBeInstanceOf(GenerateFormPrompt::class)
        ->and($completerModel->getValue($completer))->toBe(Prompt::INTERNAL_MODEL)
        ->and((new ReflectionProperty(Prompt::class, 'model'))->getValue($prompt))->toBe(Prompt::INTERNAL_MODEL)
        ->and((new ReflectionProperty(Prompt::class, 'reasoningEffort'))->getValue($prompt))->toBeNull()
        ->and((new ReflectionProperty(Prompt::class, 'maxTokens'))->getValue($prompt))->toBe(12_000)
        ->and($minimumTimeout->getValue($completer))->toBe(90)
        // It runs inside the admin's HTTP request: a cut-off answer is never
        // retried or written on past the load balancer's two minutes.
        ->and((new ReflectionProperty(GenerateFormPrompt::class, 'readingBudgetSeconds'))->getValue($prompt))->toBe(120);
});
