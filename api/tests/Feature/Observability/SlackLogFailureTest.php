<?php

use App\Logging\SlackLogHandler;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Exception\RequestException;
use GuzzleHttp\Psr7\Request;
use GuzzleHttp\Psr7\Response;
use JoliCode\Slack\Api\Client;
use JoliCode\Slack\Exception\SlackErrorResponse;
use Monolog\Level;
use Monolog\LogRecord;

/**
 * A failed Slack post is reported through error_log, which bypasses the log
 * formatter. An HTTP client's message names the URL it called, and a Slack
 * webhook URL is the credential, so only the failure's kind is written.
 */
function slackFailureLogged(Throwable $failure): string
{
    $handler = new SlackLogHandler('xoxb-not-a-real-token', '#alerts');
    $client = Mockery::mock(Client::class);
    $client->shouldReceive('chatPostMessage')->once()->andThrow($failure);
    (fn () => $this->client = $client)->call($handler);

    $file = tempnam(sys_get_temp_dir(), 'slack-failure');
    $previous = ini_set('error_log', $file);
    try {
        $handler->handle(new LogRecord(new DateTimeImmutable(), 'slack', Level::Critical, 'Something broke'));
    } finally {
        ini_set('error_log', (string) $previous);
    }
    $logged = (string) file_get_contents($file);
    unlink($file);

    return $logged;
}

const SLACK_FAKE_HOOK = 'https://hooks.example.test/services/not-a-real-hook';

it('logs only the class and status of a refused post', function () {
    $request = new Request('POST', SLACK_FAKE_HOOK);
    $logged = slackFailureLogged(new RequestException(
        'Client error: `POST ' . SLACK_FAKE_HOOK . "` resulted in a `404 Not Found` response:\nno_service\n1 production.INFO: StudioPowerHeartbeat 1",
        $request,
        new Response(404),
    ));

    expect($logged)->toContain('Failed to send Slack message: GuzzleHttp\Exception\RequestException (HTTP 404)')
        ->not->toContain('hooks.example.test')
        ->not->toContain('not-a-real-hook')
        ->not->toContain('production.INFO')
        ->and(substr_count(trim($logged), "\n"))->toBe(0);
});

it('logs only the class of a post that never reached Slack', function () {
    $logged = slackFailureLogged(new ConnectException('cURL error 6: Could not resolve host for ' . SLACK_FAKE_HOOK, new Request('POST', SLACK_FAKE_HOOK)));

    expect($logged)->toContain('Failed to send Slack message: GuzzleHttp\Exception\ConnectException')
        ->not->toContain('(')
        ->not->toContain('example.test');
});

it('keeps Slack\'s own error code, and only when it is one', function () {
    expect(slackFailureLogged(new SlackErrorResponse('channel_not_found', null)))
        ->toContain('Failed to send Slack message: JoliCode\Slack\Exception\SlackErrorResponse (error channel_not_found)');

    expect(slackFailureLogged(new SlackErrorResponse("x\n" . SLACK_FAKE_HOOK, null)))
        ->toContain('Failed to send Slack message: JoliCode\Slack\Exception\SlackErrorResponse' . PHP_EOL)
        ->not->toContain('example.test');
});

it('logs only the class of any other failure', function () {
    expect(slackFailureLogged(new RuntimeException('POST ' . SLACK_FAKE_HOOK . ' failed')))
        ->toContain('Failed to send Slack message: RuntimeException')
        ->not->toContain('example.test');
});
