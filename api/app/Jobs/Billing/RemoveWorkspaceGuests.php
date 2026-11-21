<?php

namespace App\Jobs\Billing;

use App\Models\User;
use App\Models\Workspace;
use App\Service\WorkspaceMemberships;
use App\Traits\EnsureUserHasWorkspace;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;

class RemoveWorkspaceGuests implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;
    use EnsureUserHasWorkspace;

    /**
     * Create a new job instance.
     */
    public function __construct(public User $user)
    {
        //
    }

    /**
     * Execute the job.
     */
    public function handle(): void
    {
        // If pricing not enabled
        if (!pricing_enabled()) {
            return;
        }

        if ($this->user->is_subscribed) {
            return;
        }

        // User is not subscribed anymore - remove guests
        $this->user->workspaces->each(function (Workspace $workspace) {
            // Flush workspace cache to be sure we have the latest data
            $workspace->flush();
            if ($workspace->hasFeature('team_invites')) {
                // Another owner still provides a tier that includes teamwork.
                return;
            }

            // Detach all users from the workspace (except the owner)
            foreach ($workspace->users()->where('users.id', '!=', $this->user->id)->get() as $user) {
                // The job is named for guests, and an admin is not one. Where
                // the lapsed subscriber is themselves a guest this loop would
                // otherwise evict the workspace's only admin, leaving it
                // undeletable and unmanageable for everyone left behind.
                app(WorkspaceMemberships::class)->locked($user, $workspace, function (User $member, Workspace $current): void {
                    $current->flush();
                    if ($current->hasFeature('team_invites') || !$current->users()->whereKey($member->id)->exists()) {
                        return;
                    }
                    if ($current->isLastAdmin($member)) {
                        Log::info('Keeping the last workspace admin attached', [
                            'workspace_id' => $current->id,
                            'user_id' => $member->id,
                        ]);

                        return;
                    }
                    Log::info('Detaching user from workspace', [
                        'workspace_id' => $current->id,
                        'workspace_name' => $current->name,
                        'user_id' => $member->id,
                        'user_email' => $member->email,
                    ]);
                    $current->users()->detach($member->id);
                    $this->ensureUserHasWorkspace($member);
                });
            }
        });
    }
}
