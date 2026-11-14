<?php

use App\Jobs\Form\ExportFormsPdfArchiveJob;
use App\Jobs\Form\GenerateAiForm;
use App\Jobs\Form\GenerateAiFormChat;
use App\Jobs\Form\GenerateAiFormFields;
use App\Jobs\Form\GenerateAiFormula;
use App\Jobs\Form\PurgeExpiredFormSubmissions;
use App\Jobs\Form\ReadAiFormDocument;
use Dotenv\Repository\Adapter\ArrayAdapter;
use Dotenv\Repository\RepositoryBuilder;
use Illuminate\Support\Env;

function isolatedQueueConfig(?string $retryAfter = null): array
{
    $original = Env::getRepository();
    $property = new ReflectionProperty(Env::class, 'repository');
    $environment = RepositoryBuilder::createWithNoAdapters()
        ->addAdapter(ArrayAdapter::class)
        ->make();
    $property->setValue(null, $environment);

    try {
        if ($retryAfter !== null) {
            $environment->set('QUEUE_RETRY_AFTER', $retryAfter);
        }

        return require dirname(__DIR__, 3) . '/config/queue.php';
    } finally {
        $property->setValue(null, $original);
    }
}

it('keeps every reserving connection above the long-running job timeouts', function () {
    $config = isolatedQueueConfig();

    foreach (['database', 'beanstalkd', 'redis'] as $connection) {
        $retryAfter = $config['connections'][$connection]['retry_after'];
        expect($retryAfter)->toBe(3660);

        foreach ([GenerateAiForm::class, GenerateAiFormChat::class, GenerateAiFormFields::class, GenerateAiFormula::class, ReadAiFormDocument::class, ExportFormsPdfArchiveJob::class, PurgeExpiredFormSubmissions::class] as $job) {
            $timeout = (new ReflectionClass($job))->getDefaultProperties()['timeout'];
            expect($retryAfter)->toBeGreaterThan($timeout);
        }
    }
});

it('preserves a safe explicit retry interval', function (string $value) {
    $config = isolatedQueueConfig($value);

    foreach (['database', 'beanstalkd', 'redis'] as $connection) {
        expect($config['connections'][$connection]['retry_after'])->toBe((int) $value);
    }
})->with(['3660', '5400']);

it('refuses unsafe or invalid retry intervals', function (string $value) {
    expect(fn () => isolatedQueueConfig($value))
        ->toThrow(InvalidArgumentException::class, 'QUEUE_RETRY_AFTER must be an integer of at least 3660 seconds');
})->with(['90', '900', '960', '3600', '3659', '0', '-1', '', 'abc', '3660seconds', '3660.5']);

it('pins production queue timing and attachment retention in the shared task environment', function () {
    $common = file_get_contents(dirname(__DIR__, 4) . '/infra/terraform/service_common.tf');

    expect($common)->toContain('{ name = "QUEUE_RETRY_AFTER", value = "3660" }')
        ->toContain('{ name = "AI_ATTACHMENT_RETENTION_DAYS", value = "30" }');
});

// A Spot worker gets SIGTERM two minutes before its capacity goes. The worker
// then stops taking jobs and exits after the one it is running, unless ECS
// SIGKILLs it first. With the 30 second default, a `$tries = 1` AI job killed
// that way is never retried and fails only when `retry_after` expires an hour
// later.
it('gives a stopping queue worker the whole Spot warning to finish its job', function () {
    $queue = file_get_contents(dirname(__DIR__, 4) . '/infra/terraform/service_queue.tf');

    expect($queue)->toMatch('/name\s*=\s*"queue".*?stopTimeout\s*=\s*120\b/s')
        ->toContain('capacity_provider = "FARGATE_SPOT"');
});

it('limits the storage expiry backstop to retained AI attachments', function () {
    $storage = file_get_contents(dirname(__DIR__, 4) . '/infra/terraform/s3.tf');
    preg_match('/rule \{\s*id\s*=\s*"expire-ai-support-attachments"(.*?)\n  \}/s', $storage, $rule);

    expect($rule)->toHaveKey(1)
        ->and($rule[1])->toContain('status = "Enabled"')
        ->toContain('prefix = "ai-attachments/"')
        ->toContain('days = 30');
});
