<?php

use App\Events\Forms\FormSubmitted;
use App\Integrations\Handlers\AbstractIntegrationHandler;
use App\Integrations\Handlers\SlackIntegration;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Service\Forms\PastAnswerSuggestions;
use App\Service\Privacy\FormPrivacyPolicy;
use Illuminate\Support\Facades\Queue;

/**
 * The protected-questionnaire preset, tested per leak channel.
 *
 * A single "privacy works" test would be worse than none: the failure mode of
 * this feature is one channel leaking while every other one holds, and a test
 * that asserts the aggregate reports green for a form that is quietly emailing
 * answers to a mailbox the respondent never heard of.
 *
 * So each channel gets its own case, and each names the specific promise made
 * in docs/security/respondent-data-privacy.md rather than asserting that a
 * boolean is false. When one of these fails, the message says which promise
 * broke.
 *
 * Two properties are checked throughout:
 *  - the preset masks; it does not overwrite. The owner's stored settings are
 *    still on the row, so turning the preset off restores them. A preset that
 *    silently erased configuration is one owners would be right not to trust.
 *  - the mask is server-side. Every assertion reads what the server resolved,
 *    never what a client chose to send.
 */
beforeEach(function () {
    Queue::fake();
});

function protectedForm($test, array $overrides = [])
{
    $user = $test->createUser();
    $workspace = $test->createUserWorkspace($user);

    return $test->createForm($user, $workspace, array_merge([
        'privacy_preset' => FormPrivacyPolicy::PRESET_PROTECTED,
    ], $overrides));
}

/** The resolved settings a handler will actually read. */
function resolvedIntegrationData(AbstractIntegrationHandler $handler): mixed
{
    $property = new ReflectionProperty(AbstractIntegrationHandler::class, 'integrationData');
    $property->setAccessible(true);

    return $property->getValue($handler);
}

it('turns off IP collection even when the owner had switched it on', function () {
    $form = protectedForm($this, ['enable_ip_tracking' => true]);

    expect($form->enable_ip_tracking)->toBeFalse(
        'A protected questionnaire tells respondents their IP is not stored.'
    );

    // The owner's choice survives underneath, so turning the preset off gives
    // them back what they had rather than a silently reset form.
    expect($form->privacyMaskedOriginals()['enable_ip_tracking'])->toBeTrue();

    $form->privacy_preset = null;
    expect($form->enable_ip_tracking)->toBeTrue(
        'Removing the preset must restore the owner original setting.'
    );
});

it('turns off local draft saving on the respondent device', function () {
    $form = protectedForm($this, ['auto_save' => true]);

    expect($form->auto_save)->toBeFalse(
        'Drafts persist answers on the respondent device after they walk away.'
    );
});

it('turns off partial submissions saved before the respondent presses send', function () {
    $form = protectedForm($this, ['enable_partial_submissions' => true]);

    expect($form->enable_partial_submissions)->toBeFalse(
        'A partial submission stores answers the respondent never chose to send.'
    );
});

it('removes the analytics provider so no tracker script is injected', function () {
    $form = protectedForm($this, [
        'analytics' => ['provider' => 'google_analytics', 'tracking_id' => 'G-CANARY'],
    ]);

    expect($form->analytics)->toBeNull(
        'The public form injects a tracker only when provider and tracking_id are both present.'
    );

    // Pinned as a string too: the client reads `form.analytics?.tracking_id`,
    // so a leak here would ship the id to the browser even if nothing ran it.
    expect(json_encode($form->analytics))->not->toContain('G-CANARY');
});

it('does not offer one respondent the answers a previous respondent typed', function () {
    $form = protectedForm($this);

    expect(PastAnswerSuggestions::for($form))->toBe(
        [],
        'Suggestions show one stranger what another stranger wrote.'
    );
});

it('discards the campaign parameters the respondent arrived with', function () {
    $form = protectedForm($this);

    // The job is invoked directly rather than through the answer route: the
    // route only runs it inline when `shouldProcessSynchronously()` is true,
    // which depends on `editable_submissions` — and that is entangled with
    // `link_edit_submission`, one of the settings this preset masks. Driving
    // the job is the faithful test of the suppression site without importing
    // that confounder.
    $job = new StoreFormSubmissionJob($form, $this->generateFormSubmissionData($form, [
        'tracking_parameters' => ['utm_source' => 'canary-source', 'gclid' => 'canary-gclid'],
    ]));
    $job->handle();

    $submission = FormSubmission::find($job->getSubmissionId());

    // Attribution is the one identifier the privacy document volunteers as
    // surviving the IP toggle on an ordinary form, because it rides in on the
    // link rather than being read off the respondent. A protected form says it
    // is discarded, so this asserts absence from the whole meta blob rather
    // than from the `attribution` key alone.
    expect(json_encode($submission->meta))->not->toContain('canary-source');
    expect(json_encode($submission->meta))->not->toContain('canary-gclid');
});

it('still records campaign parameters for an ordinary form', function () {
    $user = $this->createUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));

    $job = new StoreFormSubmissionJob($form, $this->generateFormSubmissionData($form, [
        'tracking_parameters' => ['utm_source' => 'canary-source'],
    ]));
    $job->handle();

    $submission = FormSubmission::find($job->getSubmissionId());

    // Control for the case above. Without this, deleting attribution capture
    // outright would leave the protected-form assertion passing while the
    // channel it guards no longer exists.
    expect($submission->meta['attribution'] ?? null)->toBe(['utm_source' => 'canary-source']);
});

it('keeps answer content out of every outbound integration', function () {
    $form = protectedForm($this);

    // The handlers read these with a `true` default, so an integration created
    // before the preset existed carries no explicit `false` anywhere. The mask
    // has to win over the default, not merely over a stored value.
    $integration = FormIntegration::factory()->create([
        'form_id' => $form->id,
        'integration_id' => 'slack',
        'data' => (object) [
            'slack_webhook_url' => 'https://hooks.slack.test/services/CANARY',
            'include_submission_data' => true,
            'include_hidden_fields_submission_data' => true,
            'link_edit_submission' => true,
        ],
    ]);

    $handler = new SlackIntegration(
        new FormSubmitted($form, ['answer' => 'private-canary'], []),
        $integration,
        []
    );

    $data = resolvedIntegrationData($handler);

    expect($data->include_submission_data)->toBeFalse(
        'A protected questionnaire announces that a response arrived; it does not carry the answers.'
    );
    expect($data->include_hidden_fields_submission_data)->toBeFalse();
    expect($data->link_edit_submission)->toBeFalse(
        'An edit link is an unauthenticated door into the response.'
    );

    // The destination itself must survive: the announcement still has to be
    // delivered. Masking content is the goal; breaking the integration is not.
    expect($data->slack_webhook_url)->toBe('https://hooks.slack.test/services/CANARY');
});

it('pins every notification-content setting the policy names', function () {
    $form = protectedForm($this);

    // The expected keys are written out here rather than read from
    // MASKED_INTEGRATION_SETTINGS on purpose. Iterating the constant only
    // proves the constant agrees with itself: deleting an entry deletes the
    // assertion along with it, so quietly narrowing what a protected form
    // promises would stay green. This list is the independent statement of the
    // promise, and it fails if the implementation drops any part of it.
    $expected = [
        'include_submission_data' => false,
        'include_hidden_fields_submission_data' => false,
        'attach_pdf' => false,
        'embed_uploaded_images' => false,
        'link_edit_submission' => false,
    ];

    $masked = FormPrivacyPolicy::maskIntegrationData($form, (object) []);

    foreach ($expected as $key => $value) {
        expect($masked->{$key})->toBe(
            $value,
            "A protected questionnaire must pin {$key}; an outbound message can carry answers without it."
        );
    }

    // Anything added to the policy later must be added above too, so the
    // promise and its test cannot drift apart in either direction.
    expect(array_keys(FormPrivacyPolicy::MASKED_INTEGRATION_SETTINGS))
        ->toBe(
            array_keys($expected),
            'MASKED_INTEGRATION_SETTINGS changed. Update the explicit list in this test and confirm the new set is what respondents are promised.'
        );
});

it('leaves an ordinary form completely untouched', function () {
    // The preset is opt-in and every existing form predates it. If this fails,
    // the change altered live forms rather than adding a capability.
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_ip_tracking' => true,
        'auto_save' => true,
        'enable_partial_submissions' => true,
        'analytics' => ['provider' => 'google_analytics', 'tracking_id' => 'G-ORDINARY'],
    ]);

    expect($form->privacy_preset)->toBeNull();
    expect($form->enable_ip_tracking)->toBeTrue();
    expect($form->auto_save)->toBeTrue();
    expect($form->enable_partial_submissions)->toBeTrue();
    expect($form->analytics['tracking_id'])->toBe('G-ORDINARY');

    $integration = FormIntegration::factory()->create([
        'form_id' => $form->id,
        'integration_id' => 'slack',
        'data' => (object) ['include_submission_data' => true],
    ]);

    $masked = FormPrivacyPolicy::maskIntegrationData($form, $integration->data);
    expect($masked->include_submission_data)->toBeTrue(
        'An ordinary form must keep sending what its owner configured.'
    );
});

it('requires a retention decision before the preset is honest', function () {
    $form = protectedForm($this, [
        'submission_retention_value' => null,
        'submission_retention_unit' => null,
    ]);

    expect(FormPrivacyPolicy::retentionIssues($form))
        ->toContain('retention_justification_required')
        ->toContain('retention_owner_required');

    // A bounded window settles it outright.
    $form->submission_retention_value = 30;
    $form->submission_retention_unit = 'day';
    expect(FormPrivacyPolicy::retentionIssues($form))->toBe([]);

    // So does a consciously documented decision to keep them, which is a
    // legitimate answer and sometimes a legally required one — it just has to
    // be a decision with a name on it rather than a default nobody chose.
    $form->submission_retention_value = null;
    $form->submission_retention_unit = null;
    $form->privacy_retention_justification = 'Tax records, seven-year obligation.';
    $form->privacy_retention_owner = 'Dana Cohen';
    expect(FormPrivacyPolicy::retentionIssues($form))->toBe([]);
});

it('does not demand a retention decision from an ordinary form', function () {
    // Retention is required *because* the preset promises deletion. An
    // ordinary form makes no such promise, so it must not inherit the demand.
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    expect(FormPrivacyPolicy::retentionIssues($form))->toBe([]);
});
