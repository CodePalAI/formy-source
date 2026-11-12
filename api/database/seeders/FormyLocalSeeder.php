<?php

namespace Database\Seeders;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

/**
 * Formy local-actor bootstrap seeder.
 *
 * Creates a single deterministic user + a single workspace the user owns,
 * and zero forms. Idempotent: re-running leaves data in the same state.
 *
 * This seeder exists so Phase 0 Formy dev environments can:
 *   1. Bypass OpnForm's "setup_required" gate (the feature flag becomes false
 *      as soon as any user exists: see
 *      api/app/Http/Controllers/Content/FeatureFlagsController.php).
 *   2. Give the future `LocalActorProvider` (Phase 1) a deterministic user +
 *      workspace to return without any login flow.
 *
 * Runs only when env `FORMY_LOCAL_SEED=true`. Production builds must leave the
 * env unset so this is a no-op.
 */
class FormyLocalSeeder extends Seeder
{
    public const LOCAL_USER_EMAIL = 'local@formy.test';
    public const LOCAL_USER_PASSWORD = 'Abcd@1234';
    public const LOCAL_USER_NAME = 'Formy Local';
    public const LOCAL_WORKSPACE_NAME = 'Formy Workspace';

    public function run(): void
    {
        if (! filter_var(env('FORMY_LOCAL_SEED', false), FILTER_VALIDATE_BOOLEAN)) {
            $this->command?->info('FormyLocalSeeder: FORMY_LOCAL_SEED is not true; skipping.');
            return;
        }

        $user = User::updateOrCreate(
            ['email' => self::LOCAL_USER_EMAIL],
            [
                'name' => self::LOCAL_USER_NAME,
                // Auth-default dev mode needs deterministic credentials while
                // still supporting local-actor opt-in. Keep this stable.
                'password' => Hash::make(self::LOCAL_USER_PASSWORD),
                'email_verified_at' => now(),
            ]
        );

        // `workspaces.user_id` was dropped in 2021_10_13_142022_create_users_workspaces_table.php,
        // so ownership is represented in the `user_workspace` pivot only.
        $workspace = Workspace::updateOrCreate(
            ['name' => self::LOCAL_WORKSPACE_NAME],
            [
                'icon' => '🧪',
                'settings' => [],
            ]
        );

        // Pivot ownership is now represented by role ('admin') on user_workspace.
        $user->workspaces()->syncWithoutDetaching([
            $workspace->id => ['role' => 'admin'],
        ]);

        $this->command?->info(sprintf(
            'FormyLocalSeeder: user#%d (%s) owns workspace#%d (%s).',
            $user->id,
            $user->email,
            $workspace->id,
            $workspace->name,
        ));
    }
}
