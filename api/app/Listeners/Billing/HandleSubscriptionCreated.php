<?php

namespace App\Listeners\Billing;

use App\Events\Billing\SubscriptionCreated;
use App\Jobs\Billing\WorkspaceUsersUpdated;
use App\Jobs\Middleware\DeferWhileEntitlementWritesFrozen;
use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Support\Facades\Log;

class HandleSubscriptionCreated implements ShouldQueue
{
    public $afterCommit = true;

    /** A re-seal's entitlement write freeze puts the callback back on the queue. */
    public function middleware(SubscriptionCreated $event): array
    {
        return [new DeferWhileEntitlementWritesFrozen()];
    }

    /**
     * Handle the event.
     *
     * @param  object  $event
     * @return void
     */

    public function handle(SubscriptionCreated $event)
    {
        $subscription = $event->subscription->fresh();

        // A staff gift or the signature-form trial is temporary and billed
        // nowhere: rewriting every form bumps each form's revision, which
        // turns away a respondent who is mid-fill, and there are no Paddle
        // seats to sync. Branding follows the plan at read time anyway.
        if ($subscription !== null
            && str_starts_with((string) $subscription->paddle_id, \App\Service\Admin\AdminSubscriptionService::MANUAL_PREFIX)) {
            return;
        }

        $user = $subscription?->user;
        if ($user === null) {
            Log::notice('billing.subscription_subject_removed', ['subscription_id' => $event->subscription->id]);

            return;
        }

        // A gift or trial the customer has now paid past ends here, before
        // the branding pass reads the plan. Not a listener of its own: a paid
        // subscription queues exactly one callback.
        app(\App\Service\Admin\AdminSubscriptionService::class)->endGrantsSupersededBy($subscription);

        foreach ($user->workspaces()->lazyById(50, 'workspaces.id', 'id') as $workspace) {
            $workspace->forms()->select(['id', 'workspace_id'])->chunkById(50, function ($forms) use ($workspace): void {
                $mapping = $forms->pluck('workspace_id', 'id')->all();
                app(NativeEntitlementRoots::class)->run(
                    new EntitlementReadSet(EntitlementProfile::WorkspaceRead, [$workspace->id], $mapping),
                    [],
                    function () use ($workspace, $mapping): void {
                        $current = Workspace::whereKey($workspace->id)->firstOrFail();
                        if (! $current->hasFeature('remove_branding')) {
                            return;
                        }
                        foreach (Form::whereKey(array_keys($mapping))->orderBy('id')->get() as $form) {
                            $form->no_branding = true;
                            if (! $form->saveQuietly()) {
                                throw new \RuntimeException('Billing-derived definition update was cancelled.');
                            }
                        }
                    },
                );
            });
        }

        // Update pricing (number of users)
        if ($workspace = $user->workspaces()->first()) {
            WorkspaceUsersUpdated::dispatch($workspace);
        }
    }
}
