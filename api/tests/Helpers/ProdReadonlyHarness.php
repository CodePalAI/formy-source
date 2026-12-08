<?php

namespace Tests\Helpers;

use RuntimeException;
use Symfony\Component\Process\Process;

/**
 * Runs infra/prod-readonly's run.sh against the fake `aws`
 * (tests/fixtures/fake-aws-prod-readonly.py) and decode.py on a given log,
 * for tests/Unit/ProdReadonlyRunnerTest.php.
 */
final class ProdReadonlyHarness
{
    public string $dir;

    public static function repo(string $path): string
    {
        return dirname(__DIR__, 2).'/../'.$path;
    }

    public function __construct(array $state)
    {
        $this->dir = sys_get_temp_dir().'/formy-readonly-test-'.bin2hex(random_bytes(6));
        mkdir($this->dir.'/bin', 0700, true);
        mkdir($this->dir.'/tripwire', 0700);
        mkdir($this->dir.'/out', 0700);
        if (! copy(self::repo('api/tests/fixtures/fake-aws-prod-readonly.py'), $this->dir.'/bin/aws')
            || ! chmod($this->dir.'/bin/aws', 0700)) {
            throw new RuntimeException('could not install the fake aws');
        }
        // Second on PATH, ahead of any real aws: records the call and fails.
        file_put_contents($this->dir.'/tripwire/aws', "#!/bin/sh\n"
            .'printf \'%s|%s|%s|%s|%s|%s\\n\' "$1 $2" "$AWS_CONFIG_FILE" "$AWS_SHARED_CREDENTIALS_FILE" "$AWS_ENDPOINT_URL" "$AWS_EC2_METADATA_DISABLED" "${AWS_PROFILE-unset}" >> "$FAKE_AWS_TRIPWIRE"'
            ."\nexit 97\n");
        chmod($this->dir.'/tripwire/aws', 0700);
        file_put_contents($this->dir.'/log', '');
        file_put_contents($this->dir.'/snippet.php', "<?php\nemit('x', 1);\n");
        file_put_contents($this->dir.'/state.json', json_encode($state));
    }

    public function state(): array
    {
        return json_decode(file_get_contents($this->dir.'/state.json'), true);
    }

    /** @return list<string> */
    public function ops(): array
    {
        return array_map(fn ($line) => implode(' ', array_slice(json_decode($line, true), 0, 2)), array_values(array_filter(explode("\n", file_get_contents($this->dir.'/log')))));
    }

    /** Refuses to start run.sh unless the fake aws is in place. */
    public function run(array $env = []): Process
    {
        if (! is_executable($this->dir.'/bin/aws')) {
            throw new RuntimeException('the fake aws is missing; refusing to run run.sh');
        }

        return $this->start($env);
    }

    /** Only for proving that a run without the fake reaches the tripwire, never a real aws. */
    public function runWithoutFakeCheck(): Process
    {
        if (! is_executable($this->dir.'/tripwire/aws')) {
            throw new RuntimeException('the tripwire aws is missing; refusing to run run.sh');
        }

        return $this->start([]);
    }

    private function start(array $env): Process
    {
        // run.sh needs these; GitHub's and Ubicloud's ubuntu-24.04 images ship them.
        foreach (['bash', 'jq', 'python3'] as $tool) {
            if ((new Process(['sh', '-c', 'command -v "$0"', $tool]))->run() !== 0) {
                throw new RuntimeException("run.sh needs {$tool} on PATH; install it on this runner");
            }
        }
        // Any call that still reached a real aws has no credentials, no
        // profile and no reachable endpoint, so it fails closed.
        $process = new Process(['bash', self::repo('infra/prod-readonly/run.sh'), $this->dir.'/snippet.php', $this->dir.'/out'], $this->dir, [
            'FORMY_READONLY_POLL_SECONDS' => '0',
            ...$env,
            'PATH' => $this->dir.'/bin:'.$this->dir.'/tripwire:'.getenv('PATH'),
            'FAKE_AWS_STATE' => $this->dir.'/state.json',
            'FAKE_AWS_LOG' => $this->dir.'/log',
            'FAKE_AWS_TRIPWIRE' => $this->dir.'/tripwire.log',
            'AWS_CONFIG_FILE' => '/dev/null',
            'AWS_SHARED_CREDENTIALS_FILE' => '/dev/null',
            'AWS_ACCESS_KEY_ID' => 'FAKEACCESSKEYID00000',
            'AWS_SECRET_ACCESS_KEY' => 'fake-secret-fake-secret-fake-secret-fake',
            'AWS_SESSION_TOKEN' => false,
            'AWS_PROFILE' => false,
            'AWS_DEFAULT_PROFILE' => false,
            'AWS_ROLE_ARN' => false,
            'AWS_WEB_IDENTITY_TOKEN_FILE' => false,
            'AWS_CONTAINER_CREDENTIALS_FULL_URI' => false,
            'AWS_CONTAINER_CREDENTIALS_RELATIVE_URI' => false,
            'AWS_EC2_METADATA_DISABLED' => 'true',
            'AWS_ENDPOINT_URL' => 'http://127.0.0.1:9',
        ], timeout: 60);
        $process->run();

        return $process;
    }

    public function tripwire(): string
    {
        return is_file($this->dir.'/tripwire.log') ? file_get_contents($this->dir.'/tripwire.log') : '';
    }

    public function decode(array $lines, string ...$args): Process
    {
        file_put_contents($this->dir.'/out/run.log', implode("\n", $lines)."\n");
        $process = new Process(['python3', self::repo('infra/prod-readonly/decode.py'), ...($args ?: [$this->dir.'/out/run.log', $this->dir.'/out/result.json'])], $this->dir, timeout: 30);
        $process->run();

        return $process;
    }

    public function __destruct()
    {
        (new Process(['rm', '-rf', $this->dir]))->run();
    }
}
