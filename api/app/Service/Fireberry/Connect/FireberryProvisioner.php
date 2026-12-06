<?php

namespace App\Service\Fireberry\Connect;

use App\Models\Fireberry\FireberryTemplate;
use App\Models\Partners\PartnerConnection;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Fireberry\Templates\StarterTemplates;
use App\Service\Plans\NativeEntitlementChanges;
use App\Service\Plans\PlanTrialService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * Accounts, workspaces and starter forms for a Fireberry connection.
 *
 * A person who starts from Fireberry never fills a sign-up form: their name
 * and email come from the CRM, the email is proven by the code they just
 * typed, and the account is created passwordless (a random hash nobody
 * knows; they reach formy.co.il through a one-time handoff, or set a
 * password with "forgot password" whenever they like).
 */
final class FireberryProvisioner
{
    public static function make(): self
    {
        return new self();
    }

    /** A new verified account with a fresh workspace it administers. */
    public function createAccount(string $name, string $email): User
    {
        return app(NativeEntitlementChanges::class)->run([], [], function () use ($name, $email): User {
            $user = User::create([
                'name' => mb_substr(trim($name) !== '' ? trim($name) : strtok($email, '@'), 0, 255),
                'email' => strtolower(trim($email)),
                'password' => bcrypt(Str::random(48)),
                'meta' => [
                    'registration_ip' => request()->ip(),
                    'registration_user_agent' => mb_substr((string) request()->userAgent(), 0, 500),
                    'registration_source' => 'fireberry',
                ],
            ]);
            $user->forceFill(['email_verified_at' => now()])->save();

            $workspace = $this->createWorkspace($user);
            $user->setRelation('workspaces', collect([$workspace]));

            return $user;
        });
    }

    public function createWorkspace(User $user): Workspace
    {
        $workspace = Workspace::create([
            'name' => trans('fireberry.workspace.default_name'),
            'icon' => trans('fireberry.workspace.default_icon'),
        ]);

        $user->workspaces()->sync([$workspace->id => ['role' => User::ROLE_ADMIN]], false);

        return $workspace;
    }

    /** Workspaces this user administers, most recently created first. */
    public function adminWorkspaces(User $user)
    {
        return $user->workspaces()->wherePivot('role', User::ROLE_ADMIN)->orderByDesc('workspaces.id')->get();
    }

    /**
     * Creates the starter forms and their bindings once per connection.
     * Safe to call again: a starter already bound is left alone, so an owner
     * who edited or removed one never gets it back by reconnecting.
     */
    public function ensureStarterTemplates(PartnerConnection $connection, User $owner, Workspace $workspace): void
    {
        $existing = FireberryTemplate::query()
            ->where('partner_connection_id', $connection->id)
            ->pluck('starter_key')
            ->all();

        $created = (array) ($connection->meta['starters_created'] ?? []);

        foreach (StarterTemplates::all() as $starter) {
            if (in_array($starter['key'], $existing, true) || in_array($starter['key'], $created, true)) {
                continue;
            }

            try {
                // The starters are public signature forms made for the account,
                // not published by it: they must not start the signature trial,
                // which withholds SMS and would keep the account off the
                // Fireberry partner trial (PartnerTrialService needs Free).
                PlanTrialService::withoutPublishStart(fn () => DB::transaction(function () use ($starter, $connection, $owner, $workspace) {
                    $result = app(FormDefinitionOperations::class)->create($owner, $workspace, $starter['form']);

                    FireberryTemplate::query()->create([
                        'partner_connection_id' => $connection->id,
                        'form_id' => $result['form']->id,
                        'object_type' => $starter['object_type'],
                        'starter_key' => $starter['key'],
                        'enabled' => true,
                        'position' => $starter['position'],
                        'mapping' => $starter['mapping'],
                        'recommend' => $starter['recommend'],
                        'mapping_health' => FireberryTemplate::HEALTH_UNKNOWN,
                    ]);
                }));
                $created[] = $starter['key'];
            } catch (Throwable $exception) {
                // One starter failing must not cost the person their account
                // or the other two forms; the global page offers a retry.
                report($exception);
                Log::warning('fireberry.starter.create_failed', [
                    'connection_id' => $connection->id,
                    'starter' => $starter['key'],
                ]);
            }
        }

        $meta = (array) ($connection->meta ?? []);
        $meta['starters_created'] = array_values(array_unique($created));
        PartnerConnection::query()->whereKey($connection->id)->update(['meta' => json_encode($meta)]);
        $connection->meta = $meta;
    }
}
