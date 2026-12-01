<?php

namespace App\Console\Commands\Studio;

use App\Console\Commands\Concerns\WakesStudioEngine;
use App\Models\Studio\StudioRun;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Studio\StudioPlan;
use App\Service\Studio\StudioPlanCompiler;
use App\Service\Studio\StudioScope;
use Illuminate\Console\Command;

/**
 * Compile a request against a workspace's library from the console and print
 * the plan — the rehearsal check that the model, the concordance and the
 * engine answer before anyone opens the screen.
 *
 *   php artisan studio:compile 42 "שנו את המוסד לביטוח לאומי להביטוח הלאומי"
 *
 * The run it creates is an ordinary draft in the workspace's history; it
 * changes no document.
 */
class StudioCompileCommand extends Command
{
    use WakesStudioEngine;

    protected $signature = 'studio:compile
                            {workspace : Workspace id}
                            {instruction : The request, in free Hebrew}
                            {--user= : Email of the member the run is recorded for (default: the first admin)}
                            {--json : Print the whole plan as JSON}';

    protected $description = 'Compile a Document Studio request against a workspace\'s library and print the plan.';

    public function handle(StudioScope $scope, StudioPlanCompiler $compiler): int
    {
        if (! $this->wakeStudioEngine()) {
            return self::FAILURE;
        }

        $workspace = Workspace::find((int) $this->argument('workspace'));

        if ($workspace === null) {
            $this->error('No workspace with id ' . $this->argument('workspace') . '.');

            return self::FAILURE;
        }

        $user = $this->option('user')
            ? User::query()->where('email', strtolower(trim((string) $this->option('user'))))->first()
            : $workspace->owners()->first();

        if ($user === null) {
            $this->error('No user to record the run for.');

            return self::FAILURE;
        }

        $resolved = $scope->resolve($workspace, null, null);
        if ($resolved['total'] === 0) {
            $this->error('The library is empty.');

            return self::FAILURE;
        }

        $run = StudioRun::create([
            'workspace_id' => $workspace->id,
            'instruction' => (string) $this->argument('instruction'),
            'scope' => $resolved,
            'options' => ['notify_email' => false, 'auto_approve_green' => false],
            'status' => StudioRun::STATUS_PLANNING,
            'plan_status' => StudioRun::PLAN_COMPILING,
            'counts' => ['total' => $resolved['total']],
            'created_by' => $user->id,
        ]);

        $started = microtime(true);
        $run = $compiler->compile($run);
        $seconds = round(microtime(true) - $started, 1);

        if ($run->plan_status !== StudioRun::PLAN_READY) {
            $this->error("Compile failed after {$seconds}s: {$run->plan_error}");
            $cause = ($run->llm_trace ?? [])['compile_error'] ?? null;
            if (is_array($cause)) {
                $this->line("Cause: {$cause['class']}: {$cause['message']}");
            }

            return self::FAILURE;
        }

        $plan = (array) $run->plan;

        if ($this->option('json')) {
            $this->line(json_encode($plan, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));

            return self::SUCCESS;
        }

        $this->info("Run {$run->id}: plan in {$seconds}s over {$resolved['total']} documents (concordance: {$plan['profile']['source']}, model: {$run->model}).");
        $this->line($plan['summary_he']);

        foreach ($plan['rules'] as $rule) {
            $this->line(sprintf('- %s %s [%s] %s', $rule['id'], $rule['type'], ($rule['enabled'] ?? false) ? 'on' : 'off', $rule['summary_he'] ?? ''));

            foreach (array_slice((array) ($rule['variants'] ?? []), 0, 8) as $variant) {
                $this->line(sprintf('    %s → %s  ×%d in %d', $variant['text'], $variant['replace'], $variant['count'], $variant['documents']));
            }
            foreach ((array) ($rule['ambiguous'] ?? []) as $pattern) {
                $this->line(sprintf('    ? %s  ×%d in %d', $pattern['pattern'], $pattern['count'] ?? 0, $pattern['documents'] ?? 0));
            }
        }

        foreach ((array) ($plan['questions'] ?? []) as $question) {
            $this->line(sprintf('Q %s%s: %s', $question['id'], $question['blocking'] ? ' (blocking)' : '', $question['text_he']));
        }

        $this->line('Plan hash: ' . StudioPlan::hash($plan));

        return self::SUCCESS;
    }
}
