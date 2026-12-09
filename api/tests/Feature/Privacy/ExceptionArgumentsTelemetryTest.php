<?php

use App\Service\Observability\SentryUrlScrubber;
use Sentry\ClientBuilder;
use Sentry\Event;
use Sentry\Options;
use Sentry\SentrySdk;
use Sentry\Serializer\PayloadSerializer;
use Sentry\State\Hub;
use Sentry\State\HubInterface;
use Sentry\State\Scope;
use Sentry\Transport\Result;
use Sentry\Transport\ResultStatus;
use Sentry\Transport\TransportInterface;
use Symfony\Component\Process\Process;

/*
 * The values passed to each function on the stack are a respondent's answers,
 * an ID number, a signature data URL, an email or a password. With
 * `zend.exception_ignore_args` Off, PHP records them in every exception trace;
 * the Sentry SDK then copies them into each frame's `vars` and the stderr log
 * prints them in its stack traces. Every process turns that recording off, and
 * the Sentry hook empties `vars` wherever something records them anyway.
 */

/**
 * A fake respondent: name, ID number and email. Built at run time because
 * Sentry also sends the source lines around each frame, and a literal here
 * would reach the event that way.
 *
 * @return array{answer: string, name: string, id: string, email: string}
 */
function frameArgumentsPii(): array
{
    $name = implode(' ', ['Fake', 'Respondent']);
    $id = str_pad('18', 9, '0', STR_PAD_LEFT);
    $email = implode('@', ['fake.respondent', 'example.test']);

    return ['answer' => "{$name} {$id} {$email}", 'name' => $name, 'id' => $id, 'email' => $email];
}

function frameArgumentsFailWith(string $answer): never
{
    throw new RuntimeException('submission failed');
}

function frameArgumentsReportWith(HubInterface $hub, string $answer): void
{
    $hub->captureMessage('submission failed');
}

/** Every frame of every stack trace the event carries. */
function frameArgumentsEventFrames(Event $event): array
{
    $frames = $event->getStacktrace()?->getFrames() ?? [];
    foreach ($event->getExceptions() as $exception) {
        array_push($frames, ...($exception->getStacktrace()?->getFrames() ?? []));
    }

    return $frames;
}

function frameArgumentsSerialized(Event $event): string
{
    return (new PayloadSerializer(new Options(['dsn' => 'https://public@example.test/1'])))->serialize($event);
}

/**
 * Runs the entrypoint's apply_php_configuration for $role with its two output
 * files redirected into $dir, and returns the ini file it wrote.
 */
function entrypointPhpIni(string $role, string $dir): string
{
    $entrypoint = file_get_contents(base_path('../docker/php-fpm-entrypoint'));
    $definitions = preg_replace('/\nmain "\$@"\s*$/', '', $entrypoint);
    $ini = $dir.'/99-custom.ini';
    $definitions = str_replace(
        ['/usr/local/etc/php/conf.d/99-custom.ini', '/usr/local/etc/php-fpm.d/zzz-formy-pool.conf'],
        [$ini, $dir.'/zzz-formy-pool.conf'],
        $definitions,
        $replaced,
    );
    expect($replaced)->toBe(2);

    (new Process(['bash', '-c', $definitions."\napply_php_configuration ".escapeshellarg($role)."\n"], env: [
        'APP_ENV' => 'production',
        'PHP_OPCACHE_CLI_FILE_CACHE_DIR' => $dir.'/opcache',
    ]))->mustRun();

    return $ini;
}

/**
 * Throws from a function that received the fake answer in a PHP process
 * whose only configuration is $ini.
 *
 * @return array{setting: string|false, recorded: bool, leaked: bool}
 */
function phpTraceUnder(string $ini, array $overrides = []): array
{
    $code = 'function probe(string $answer): never { throw new RuntimeException("probe"); }'
        .' try { probe('.var_export(frameArgumentsPii()['answer'], true).'); } catch (RuntimeException $e) {'
        .' echo json_encode(["setting" => ini_get("zend.exception_ignore_args"),'
        .' "recorded" => array_key_exists("args", $e->getTrace()[0]),'
        // The text trace cuts each string argument to 15 characters.
        .' "leaked" => str_contains($e->getTraceAsString(), '.var_export(substr(frameArgumentsPii()['answer'], 0, 15), true).')]); }';
    $command = [PHP_BINARY, '-c', $ini];
    foreach ($overrides as $setting) {
        array_push($command, '-d', $setting);
    }

    // An empty scan dir loads $ini alone, not the test host's conf.d.
    $process = new Process([...$command, '-r', $code], env: ['PHP_INI_SCAN_DIR' => '']);
    $process->mustRun();

    return json_decode($process->getOutput(), true, flags: JSON_THROW_ON_ERROR);
}

it('configures every role before it branches', function () {
    $entrypoint = file_get_contents(base_path('../docker/php-fpm-entrypoint'));

    expect(strpos($entrypoint, 'apply_php_configuration "$ROLE"'))->toBeInt()
        ->toBeLessThan(strpos($entrypoint, 'if [ "$ROLE" = "api" ]; then'));
});

it('turns off argument recording in exception traces for every role', function (string $role) {
    $dir = sys_get_temp_dir().'/formy-ini-test-'.bin2hex(random_bytes(4));
    mkdir($dir);

    try {
        $ini = entrypointPhpIni($role, $dir);
        $written = file_get_contents($ini);

        expect($written)->toContain("zend.exception_ignore_args = On\n")
            ->not->toMatch('/zend\.exception_ignore_args\s*=\s*(Off|0|false|no)/i')
            ->and(parse_ini_file($ini)['zend.exception_ignore_args'])->toBe('1')
            ->and(phpTraceUnder($ini))->toBe(['setting' => '1', 'recorded' => false, 'leaked' => false])
            // The probe does see arguments when PHP records them.
            ->and(phpTraceUnder($ini, ['zend.exception_ignore_args=0']))
            ->toBe(['setting' => '0', 'recorded' => true, 'leaked' => true]);
    } finally {
        (new Process(['rm', '-rf', $dir]))->run();
    }
})->with(['api', 'worker', 'scheduler']);

describe('Sentry frame variables', function () {
    beforeEach(function () {
        $this->originalHub = SentrySdk::getCurrentHub();
        $this->globalProcessors = new ReflectionProperty(Scope::class, 'globalEventProcessors');
        $this->originalProcessors = $this->globalProcessors->getValue();
        $this->originalTraceSetting = ini_get('zend.exception_ignore_args');

        $this->transport = new class () implements TransportInterface {
            /** @var list<Event> */
            public array $events = [];

            public function send(Event $event): Result
            {
                $this->events[] = $event;

                return new Result(ResultStatus::success());
            }

            public function close(?int $timeout = null): Result
            {
                return new Result(ResultStatus::success());
            }
        };

        config(['sentry.dsn' => 'https://public@example.test/1']);
    });

    afterEach(function () {
        ini_set('zend.exception_ignore_args', $this->originalTraceSetting);
        SentrySdk::setCurrentHub($this->originalHub);
        $this->globalProcessors->setValue(null, $this->originalProcessors);
    });

    it('sends no argument values from any frame, even when PHP records them', function () {
        // The production client, built from config/sentry.php by sentry-laravel.
        $builder = app(ClientBuilder::class)->setTransport($this->transport);
        $builder->getOptions()->setAttachStacktrace(true);
        SentrySdk::setCurrentHub($hub = new Hub($builder->getClient()));

        $pii = frameArgumentsPii();

        try {
            ini_set('zend.exception_ignore_args', '0');
            try {
                frameArgumentsFailWith($pii['answer']);
            } catch (RuntimeException $exception) {
                expect($exception->getTrace()[0]['args'] ?? null)->toBe([$pii['answer']]);
                $hub->captureException(new LogicException('outer', previous: $exception));
            }
            frameArgumentsReportWith($hub, $pii['answer']);
        } finally {
            ini_set('zend.exception_ignore_args', $this->originalTraceSetting);
        }

        [$error, $message] = $this->transport->events;
        expect($error->getExceptions())->toHaveCount(2)
            ->and($message->getStacktrace())->not->toBeNull();

        foreach ([$error, $message] as $event) {
            $frames = frameArgumentsEventFrames($event);
            expect($frames)->not->toBeEmpty()
                ->and(collect($frames)->map->getVars()->filter()->all())->toBe([])
                ->and(collect($frames)->map->getFunctionName()->filter()->implode(' '))->toContain('frameArguments')
                ->and(frameArgumentsSerialized($event))->not->toContain($pii['name'])
                ->not->toContain($pii['id'])
                ->not->toContain($pii['email']);
        }
    });

    it('would otherwise carry the arguments, so the hook is what removes them', function () {
        $hub = new Hub((new ClientBuilder(new Options(['dsn' => 'https://public@example.test/1'])))
            ->setTransport($this->transport)->getClient());

        $pii = frameArgumentsPii();

        ini_set('zend.exception_ignore_args', '0');
        try {
            frameArgumentsFailWith($pii['answer']);
        } catch (RuntimeException $exception) {
            $hub->captureException($exception);
        } finally {
            ini_set('zend.exception_ignore_args', $this->originalTraceSetting);
        }

        $event = $this->transport->events[0];
        expect(frameArgumentsSerialized($event))->toContain($pii['answer']);

        $scrubbed = SentryUrlScrubber::scrubEvent($event);
        expect($scrubbed)->toBe($event)
            ->and(collect(frameArgumentsEventFrames($event))->map->getVars()->filter()->all())->toBe([])
            ->and(frameArgumentsSerialized($event))->not->toContain($pii['name'])
            ->not->toContain($pii['id'])
            ->not->toContain($pii['email']);
    });

    it('leaves an event without stack traces alone', function () {
        $event = Event::createEvent();
        $event->setMessage('no trace');

        expect(SentryUrlScrubber::scrubEvent($event))->toBe($event)
            ->and($event->getStacktrace())->toBeNull();
    });
});
