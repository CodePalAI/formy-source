<?php

namespace App\Providers;

use App\Listeners\Audit\AuthAuditSubscriber;
use App\Listeners\Audit\BillingAuditSubscriber;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\User;
use App\Models\Workspace;
use App\Observers\Audit\FormAuditObserver;
use App\Observers\Audit\FormIntegrationAuditObserver;
use App\Observers\Audit\FormSubmissionAuditObserver;
use App\Observers\Audit\UserAuditObserver;
use App\Observers\Audit\WorkspaceAuditObserver;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\ServiceProvider;

/**
 * Wires every automatic source of audit events.
 *
 * Observers rather than explicit calls in each controller, deliberately: the
 * point of an audit trail is that it cannot be forgotten. A new endpoint that
 * deletes a form gets a `form.deleted` row without its author knowing this
 * subsystem exists, and the one code path someone forgets to instrument is
 * exactly the one an investigation later needs.
 *
 * The cost is that model events fire in seeders, factories and migrations too.
 * `config('audit.enabled')` is the switch for that.
 *
 * Note that phpunit.xml sets every per-category flag except `admin` to false,
 * so by default the observers below write nothing under test. That keeps the
 * suite fast, but it also means a test asserting on audit behaviour has to
 * turn its category back on explicitly — otherwise it passes vacuously against
 * a table that was never written to. See
 * tests/Feature/Privacy/AuditTrailRespondentIdentityTest.php, which exists
 * because a respondent-privacy bug lived in this subsystem unnoticed.
 */
class AuditServiceProvider extends ServiceProvider
{
    public function boot(): void
    {
        if (!config('audit.enabled', true)) {
            return;
        }

        Form::observe(FormAuditObserver::class);
        FormIntegration::observe(FormIntegrationAuditObserver::class);
        FormSubmission::observe(FormSubmissionAuditObserver::class);
        Workspace::observe(WorkspaceAuditObserver::class);
        User::observe(UserAuditObserver::class);

        Event::subscribe(AuthAuditSubscriber::class);
        Event::subscribe(BillingAuditSubscriber::class);
    }
}
