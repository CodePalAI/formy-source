<?php

use App\Console\Kernel as ConsoleKernel;
use App\Providers\McpServiceProvider;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;

it('skips operation assembly only for the frequent scheduled commands that never reach MCP', function () {
    foreach (McpServiceProvider::CONSOLE_COMMANDS_WITHOUT_OPERATIONS as $command) {
        expect(McpServiceProvider::installsOperations(true, Request::create('/'), $command))->toBeFalse();
    }

    foreach ([null, 'queue:work', 'mcp:operations:maintain', 'mcp:artifacts:maintain', 'optimize', 'route:cache', 'tinker', 'schedule:work'] as $command) {
        expect(McpServiceProvider::installsOperations(true, Request::create('/'), $command))->toBeTrue();
    }

    // The command only matters in the console; a web request is scoped by its path.
    expect(McpServiceProvider::installsOperations(false, Request::create('/api/templates'), 'studio:power'))->toBeFalse()
        ->and(McpServiceProvider::installsOperations(false, Request::create('/mcp/connections'), 'studio:power'))->toBeTrue();
});

it('names only commands the scheduler really runs', function () {
    $registered = array_keys(Artisan::all());
    // Production is self-hosted, which also schedules app:scheduler-status.
    config(['app.self_hosted' => true]);
    $schedule = new Schedule();
    (fn () => $this->schedule($schedule))->call(app(ConsoleKernel::class));

    $scheduled = collect($schedule->events())
        ->map(fn ($event) => preg_match("/artisan'?\\s+([\\w:-]+)/", (string) $event->command, $match) ? $match[1] : null)
        ->filter()
        ->all();

    // Every command started at least hourly is either an MCP command or skips the assembly, so a
    // new frequent command is a deliberate choice rather than a silent return of the boot cost.
    $frequent = collect($schedule->events())
        ->filter(fn ($event) => preg_match('/^(\*|\*\/\d+|\d+) \* \* \* \*$/', $event->expression) === 1)
        ->map(fn ($event) => preg_match("/artisan'?\\s+([\\w:-]+)/", (string) $event->command, $match) ? $match[1] : null)
        ->filter(fn ($command) => $command !== null && ! str_starts_with($command, 'mcp:'))
        ->unique()
        ->values()
        ->all();
    expect(array_diff($frequent, McpServiceProvider::CONSOLE_COMMANDS_WITHOUT_OPERATIONS))->toBe([]);

    foreach (array_diff(McpServiceProvider::CONSOLE_COMMANDS_WITHOUT_OPERATIONS, ['schedule:run']) as $command) {
        expect($registered)->toContain($command)
            ->and($scheduled)->toContain($command);
        expect($command)->not->toStartWith('mcp:');
    }
});
