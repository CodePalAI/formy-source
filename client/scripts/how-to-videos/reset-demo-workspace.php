<?php

// Local-only reset for the how-to video demo account, run through
// `php artisan tinker --env=codex` before each scene (see README.md). It
// force-deletes the demo workspace's forms, so each video starts from a clean
// "My forms" list and the Free plan's monthly signed-document allowance is not
// used up by earlier recordings. Refuses to run outside a local environment.
//
// With HOW_TO_NEW_USER=1 (record.mjs sets it for a scene marked `newUser`) the
// account is also made brand new again: the one-time creation welcome shows
// on its next visit, and this month's AI allowance is unused, so retakes of
// an AI scene neither run into the monthly limit nor show a used account.

use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Plans\PlanPolicy;
use App\Service\Plans\PlanUsageCounter;
use Illuminate\Support\Facades\DB;

if (app()->environment('production') || !in_array(parse_url((string) config('app.url'), PHP_URL_HOST), ['127.0.0.1', 'localhost'], true)) {
    throw new RuntimeException('reset-demo-workspace.php only runs against a local stack');
}

$email = getenv('HOW_TO_EMAIL') ?: 'noa@example.com';
$user = User::where('email', $email)->firstOrFail();
$workspace = $user->workspaces()->firstOrFail();

$deleted = 0;
foreach (Form::withTrashed()->where('workspace_id', $workspace->id)->get() as $form) {
    $form->forceDelete();
    $deleted++;
}

if (getenv('HOW_TO_NEW_USER')) {
    $user->forceFill(['creation_welcome_seen_at' => null])->save();
    DB::table('plan_usage_counters')
        ->where('scope_type', PlanUsageCounter::SCOPE_USER)
        ->where('scope_id', $user->id)
        ->where('metric', PlanUsageCounter::METRIC_AI_GENERATIONS)
        ->delete();
    // Nothing an earlier take generated can resume or count.
    DB::table('ai_form_completions')->where('user_id', $user->id)->delete();
    $user->flushCache();
    $user = $user->fresh();
    $used = PlanPolicy::aiGenerationsUsed($user);
    $allowance = PlanPolicy::aiGenerationsAllowance($user);
    echo "reset {$email} as a new user: deleted {$deleted} forms, AI used {$used} of {$allowance}\n";

    return;
}

echo "reset {$email}: deleted {$deleted} forms\n";
