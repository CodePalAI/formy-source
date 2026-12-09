<?php

use Monolog\Handler\NullHandler;
use Monolog\Handler\StreamHandler;
use Monolog\Handler\SyslogUdpHandler;

$config = [

    /*
    |--------------------------------------------------------------------------
    | Default Log Channel
    |--------------------------------------------------------------------------
    |
    | This option defines the default log channel that gets used when writing
    | messages to the logs. The name specified in this option should match
    | one of the channels defined in the "channels" configuration array.
    |
    */

    'default' => env('LOG_CHANNEL', 'stack'),

    /*
    |--------------------------------------------------------------------------
    | Log Channels
    |--------------------------------------------------------------------------
    |
    | Here you may configure the log channels for your application. Out of
    | the box, Laravel uses the Monolog PHP logging library. This gives
    | you a variety of powerful log handlers / formatters to utilize.
    |
    | Available Drivers: "single", "daily", "syslog",
    |                    "errorlog", "monolog",
    |                    "custom", "stack"
    |
    */

    /*
    |--------------------------------------------------------------------------
    | Slack Configuration
    |--------------------------------------------------------------------------
    |
    | Configuration for Slack logging integration.
    |
    */

    'slack' => [
        'token' => env('SLACK_BOT_TOKEN'),
    ],

    'channels' => [
        'stack' => [
            'driver' => 'stack',
            // `sentry` is part of the default stack so operational errors that
            // the app *handles* (and therefore never bubble up to the exception
            // handler) still reach Sentry. Without it, a caught-and-reported
            // failure — a blocked checkout, a misconfigured plan — is only ever
            // visible in a log file nobody watches.
            //
            // The base channel is configurable because the containers log to
            // stderr, not to a file. Pointing LOG_CHANNEL straight at `stderr`
            // would bypass this stack and silently drop the Sentry leg, so
            // production sets LOG_CHANNEL=stack with LOG_STACK=stderr.
            'channels' => [env('LOG_STACK', 'single'), 'sentry'],
            'ignore_exceptions' => false,
        ],

        'combined' => [
            'driver' => 'stack',
            'channels' => [env('LOG_CHANNEL') === 'combined' ? 'stack' : env('LOG_CHANNEL', 'stack'), 'slack_errors'],
            'ignore_exceptions' => false,
        ],

        'single' => [
            'driver' => 'single',
            'path' => storage_path('logs/laravel.log'),
            'level' => env('LOG_LEVEL', 'debug'),
        ],

        'daily' => [
            'driver' => 'daily',
            'path' => storage_path('logs/laravel.log'),
            'level' => env('LOG_LEVEL', 'debug'),
            'days' => 14,
        ],

        // Declare the inherited channel so it receives the same privacy tap.
        'slack' => [
            'driver' => 'slack',
            'url' => env('LOG_SLACK_WEBHOOK_URL'),
            'username' => env('LOG_SLACK_USERNAME', 'Laravel Log'),
            'emoji' => env('LOG_SLACK_EMOJI', ':boom:'),
            'level' => env('LOG_LEVEL', 'critical'),
            'replace_placeholders' => true,
        ],

        'sentry' => [
            'driver' => 'sentry',
            // Only errors and worse become Sentry issues; lower levels stay in
            // the file log. `report_exceptions` makes Monolog context carrying
            // an `exception` key arrive as a real stack-traced Sentry issue.
            'level' => env('SENTRY_LOG_LEVEL', 'error'),
            'bubble' => true,
            'report_exceptions' => true,
        ],

        'sentry_logs' => [
            'driver' => 'sentry_logs',
            'level' => 'debug',
        ],

        // Where App\Exceptions\Handler writes its own log record for an
        // exception. Identical to `stack` except that `sentry` is absent.
        //
        // The handler already captures exceptions to Sentry itself, attaching
        // the authenticated user and honouring $sentryDontReport. Letting that
        // same exception also travel the `stack` channel sent a second,
        // near-identical issue for every error — same fingerprint, same 91
        // frames, differing only in that the manual copy carried `user` and the
        // logged copy carried Monolog's context. Every reportable exception was
        // billed to quota twice and every issue's event count was inflated 2x.
        //
        // Removing `sentry` from `stack` instead would have been wrong: it is
        // there so that *handled* operational errors, which never reach the
        // exception handler at all, still get reported.
        'exceptions' => [
            'driver' => 'stack',
            'channels' => [env('LOG_STACK', 'single')],
            'ignore_exceptions' => false,
        ],

        'slack_errors' => [            'driver' => 'custom',
            'via' => \App\Logging\SlackLoggerFactory::class,
            'channel' => env('SLACK_ERRORS_CHANNEL', '#errors-formy'),
        ],

        'slack_alerts' => [
            'driver' => 'custom',
            'via' => \App\Logging\SlackLoggerFactory::class,
            'channel' => env('SLACK_ALERTS_CHANNEL', '#alerts-formy'),
        ],

        'slack_admin' => [
            'driver' => 'custom',
            'via' => \App\Logging\SlackLoggerFactory::class,
            'channel' => env('SLACK_ADMIN_CHANNEL', '#admin-formy'),
        ],

        'papertrail' => [
            'driver' => 'monolog',
            'level' => env('LOG_LEVEL', 'debug'),
            'handler' => SyslogUdpHandler::class,
            'handler_with' => [
                'host' => env('PAPERTRAIL_URL'),
                'port' => env('PAPERTRAIL_PORT'),
            ],
        ],

        'stderr' => [
            'driver' => 'monolog',
            'handler' => StreamHandler::class,
            'formatter' => env('LOG_STDERR_FORMATTER'),
            'level' => env('LOG_LEVEL'),
            'with' => [
                'stream' => 'php://stderr',
                'level' => env('LOG_LEVEL'),
            ],
        ],

        'syslog' => [
            'driver' => 'syslog',
            'level' => env('LOG_LEVEL', 'debug'),
        ],

        'errorlog' => [
            'driver' => 'errorlog',
            'level' => env('LOG_LEVEL', 'debug'),
        ],

        'null' => [
            'driver' => 'monolog',
            'handler' => NullHandler::class,
        ],

        'emergency' => [
            'path' => storage_path('logs/laravel.log'),
        ],
    ],

];

foreach (array_keys($config['channels']) as $channel) {
    if ($channel !== 'emergency') {
        $config['channels'][$channel]['tap'][] = \App\Logging\RedactMcpLogs::class;
        // One bounded line per record, so no logged value can write a line of
        // its own into CloudWatch (App\Logging\BoundedLineFormatter).
        $config['channels'][$channel]['tap'][] = \App\Logging\BoundLogLines::class;
    }
}

return $config;
