<?php

use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\AdminAuditLog;
use App\Models\User;
use App\Service\Audit\AuditLogger;
use App\Service\Audit\RespondentRequest;
use App\Service\Privacy\FormPrivacyPolicy;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Queue;
use Tymon\JWTAuth\Facades\JWTAuth;

/**
 * The audit trail must not become the place the respondent's IP survives.
 *
 * `AuditLogger::record()` attaches `RequestContext::fromRequest()` to every
 * row, and for `submission.created` the current request belongs to the person
 * filling in the form. So the audit table stored the respondent's IP, device,
 * user agent and session for every submission to every form — regardless of
 * the owner's `enable_ip_tracking` setting, regardless of the plan gate, and
 * regardless of the protected preset that exists specifically to suppress it.
 *
 * That made two published statements false:
 *   - docs/security/respondent-data-privacy.md: "IP address collection — off
 *     unless enabled (`enable_ip_tracking`, Basic and up)"
 *   - the Hebrew customer reply in the same document: "לא נאספת כתובת IP"
 *
 * It was found while fact-checking that second line for a customer building a
 * patient intake questionnaire, where the respondent's IP is precisely the
 * value that de-anonymises an otherwise anonymous answer.
 *
 * The control case at the bottom is the important one. Nulling the columns
 * unconditionally would pass every other test in this file while quietly
 * destroying the audit trail for the owners who deliberately turned IP
 * collection on, so one test asserts the IP is still there when it should be.
 */
beforeEach(function () {
    Queue::fake();

    // phpunit.xml disables every audit category except `admin`, so without
    // this the observer under test writes nothing and all of these pass
    // vacuously. See the note in AuditServiceProvider.
    config(['audit.categories.submission' => true]);
});

function submitTo($form, string $ip = '203.0.113.77')
{
    app('request')->server->set('REMOTE_ADDR', $ip);

    $job = new StoreFormSubmissionJob($form, test()->generateFormSubmissionData($form, []));
    $job->handle();

    return $job;
}

function lastAuditRow(string $action = 'submission.created'): ?AdminAuditLog
{
    return AdminAuditLog::where('action', $action)->latest('id')->first();
}

it('keeps the respondent IP out of the audit trail on a protected questionnaire', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'privacy_preset' => FormPrivacyPolicy::PRESET_PROTECTED,
    ]);

    expect(FormPrivacyPolicy::isProtected($form))->toBeTrue();

    submitTo($form);

    $row = lastAuditRow();

    expect($row)->not->toBeNull('the event itself must still be recorded');
    expect($row->ip)->toBeNull(
        'A protected questionnaire tells respondents their IP is not stored. The audit trail is part of "not stored".'
    );
});

it('drops every respondent fingerprint field, not only the IP', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'privacy_preset' => FormPrivacyPolicy::PRESET_PROTECTED,
    ]);

    submitTo($form);

    $row = lastAuditRow();

    // User agent + platform + device is a fingerprint even without the IP, and
    // session_id is worse than any of them on an anonymous questionnaire: it
    // links two separate responses back to one person.
    expect($row->user_agent)->toBeNull();
    expect($row->device)->toBeNull();
    expect($row->browser)->toBeNull();
    expect($row->platform)->toBeNull();
    expect($row->country)->toBeNull();
    expect($row->session_id)->toBeNull(
        'Correlating two anonymous responses to one respondent is the thing such a form promises not to do.'
    );
});

it('still records that the submission happened', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'privacy_preset' => FormPrivacyPolicy::PRESET_PROTECTED,
    ]);

    submitTo($form);

    $row = lastAuditRow();

    // Suppressing identity must not suppress the event. An audit trail with
    // holes in it is the failure mode this whole subsystem exists to avoid.
    expect($row)->not->toBeNull();
    expect($row->action)->toBe('submission.created');
    expect($row->workspace_id)->toBe($workspace->id);
    expect($row->meta['form_id'] ?? null)->toBe($form->id);
});

it('keeps the respondent IP out of the audit trail on an ordinary form that never enabled IP collection', function () {
    // The leak was never specific to the protected preset. `enable_ip_tracking`
    // is false by default, so this is the case that covers almost every form
    // on the platform.
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    expect($form->privacy_preset)->toBeNull();
    expect((bool) $form->enable_ip_tracking)->toBeFalse();

    submitTo($form);

    expect(lastAuditRow()->ip)->toBeNull(
        'The documented promise is that IP is collected only when the owner turns it on. It applies to every form, not only protected ones.'
    );
});

it('still records the respondent IP when the owner deliberately enabled IP collection', function () {
    // The control. Without it, nulling these columns unconditionally would look
    // like a passing privacy fix while silently deleting the audit evidence
    // owners on a paid plan switched on on purpose.
    $user = $this->createUserOnTier('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['enable_ip_tracking' => true]);

    expect(FormPrivacyPolicy::storesRespondentIp($form))->toBeTrue(
        'This test is meaningless unless the workspace plan actually grants ip_tracking.'
    );

    submitTo($form, '198.51.100.9');

    expect(lastAuditRow()->ip)->toBe('198.51.100.9');
});

it('still records the actor IP when a submission is deleted', function () {
    // `deleted` is raised by whoever removed the row — an owner in the
    // dashboard or the retention job — so the request context describes the
    // actor rather than the respondent. Scrubbing it would remove exactly the
    // evidence an investigation into a deletion needs.
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'privacy_preset' => FormPrivacyPolicy::PRESET_PROTECTED,
    ]);

    $job = submitTo($form);

    $this->actingAs($user);
    app('request')->server->set('REMOTE_ADDR', '198.51.100.44');

    \App\Models\Forms\FormSubmission::find($job->getSubmissionId())->delete();

    $deleted = lastAuditRow('submission.deleted');

    expect($deleted)->not->toBeNull();
    expect($deleted->ip)->toBe(
        '198.51.100.44',
        'Who deleted a submission, and from where, is the core question an audit trail answers.'
    );
    expect($deleted->actor_id)->toBe(
        $user->id,
        'The respondent scope must close with the respondent\'s request; the owner who deletes is still named.'
    );
});

/*
 * The respondent's account, not only their device.
 *
 * The client sends the dashboard token with every API call, so a respondent
 * who is signed in to Formy arrives authenticated. The logger took the actor
 * from that token and wrote the respondent's account id, name and email onto
 * submission.created and submission.completed, on every form whatever its IP
 * setting. The owner's activity log then listed the respondent as a workspace
 * member. These tests go through the answer endpoint with a real bearer token,
 * because the token riding along with the answer is the bug.
 *
 * The forms enable partial submissions so the answer is stored inside the
 * request, which is where the token is. A queued answer runs in a worker that
 * has no token at all.
 */
function answerSignedIn($form, User $respondent, array $data, array $claims = [], string $ip = '203.0.113.77')
{
    Config::set('app.jwt_skip_ip_ua_validation', true);
    $token = JWTAuth::claims($claims)->fromUser($respondent);

    return test()->withServerVariables(['REMOTE_ADDR' => $ip])
        ->withHeader('Authorization', 'Bearer ' . $token)
        ->postJson(route('forms.answer', $form->slug), $data)
        ->assertSuccessful();
}

function expectNoRespondentAccount(?AdminAuditLog $row): void
{
    expect($row)->not->toBeNull('the event itself must still be recorded');
    expect($row->actor_id)->toBeNull('The respondent\'s account id must not reach the audit trail.');
    expect($row->actor_name)->toBeNull('The respondent\'s name must not reach the audit trail.');
    expect($row->actor_email)->toBeNull('The respondent\'s email must not reach the audit trail.');
    expect($row->actor_role)->toBeNull();
    expect($row->actor_type)->toBe(AdminAuditLog::ACTOR_GUEST);
}

it('never records a signed-in respondent as the actor of their submission', function (bool $keepsIp) {
    $owner = $this->createUserOnTier('basic');
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), [
        'enable_partial_submissions' => true,
        'enable_ip_tracking' => $keepsIp,
    ]);
    expect(FormPrivacyPolicy::storesRespondentIp($form))->toBe($keepsIp);

    $respondent = $this->createUser(['name' => 'Signed In Respondent', 'email' => 'respondent@example.test']);
    answerSignedIn($form, $respondent, $this->generateFormSubmissionData($form, []), ip: '198.51.100.9');

    $row = lastAuditRow();
    expectNoRespondentAccount($row);

    // The account rule does not depend on the IP setting, and must not
    // disturb it: an owner who turned IP collection on still gets the IP.
    expect($row->ip)->toBe($keepsIp ? '198.51.100.9' : null);
})->with([
    'form that keeps no IP' => false,
    'form that keeps the IP' => true,
]);

it('never records a signed-in respondent as the actor when they complete a partial response', function () {
    $owner = $this->createUserOnTier('basic');
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), [
        'enable_partial_submissions' => true,
    ]);
    $respondent = $this->createUser();

    $partial = $this->generateFormSubmissionData($form, []);
    $partial['is_partial'] = true;
    $saved = answerSignedIn($form, $respondent, $partial);

    $complete = $this->generateFormSubmissionData($form, []);
    $complete['submission_hash'] = $saved->json('submission_hash');
    $complete['expected_submission_revision'] = $saved->json('submission_revision');
    answerSignedIn($form, $respondent, $complete);

    expectNoRespondentAccount(lastAuditRow('submission.created'));
    expectNoRespondentAccount(lastAuditRow('submission.completed'));
});

it('keeps a support session visible when staff submit a form while impersonating', function () {
    $owner = $this->createUserOnTier('basic');
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), [
        'enable_partial_submissions' => true,
    ]);
    $customer = $this->createUser();
    $staff = $this->createUser();

    answerSignedIn($form, $customer, $this->generateFormSubmissionData($form, []), [
        'impersonating' => true,
        'impersonator_id' => $staff->id,
    ]);

    $row = lastAuditRow();
    expectNoRespondentAccount($row);
    expect($row->impersonator_id)->toBe(
        $staff->id,
        'Hiding the respondent must not hide a support session; that is the one actor the trail must keep.'
    );
});

it('names the actor again once the respondent request is over, and honours an explicit one inside it', function () {
    $user = $this->createUser();
    $this->actingAs($user);

    RespondentRequest::run(function () use ($user) {
        AuditLogger::record('submission.created', ['summary' => 'inside, inferred']);
        expect(lastAuditRow()->actor_id)->toBeNull();

        AuditLogger::record('submission.created', ['actor' => $user, 'summary' => 'inside, explicit']);
        expect(lastAuditRow()->actor_id)->toBe($user->id);
    });

    AuditLogger::record('submission.created', ['summary' => 'outside']);
    expect(lastAuditRow()->actor_id)->toBe($user->id);
    expect(RespondentRequest::active())->toBeFalse();
});

it('closes the respondent scope when the stored answer throws', function () {
    expect(fn () => RespondentRequest::run(fn () => throw new RuntimeException('boom')))
        ->toThrow(RuntimeException::class);

    expect(RespondentRequest::active())->toBeFalse();
});
