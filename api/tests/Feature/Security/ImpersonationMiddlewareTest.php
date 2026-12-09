<?php

use App\Http\Middleware\ImpersonationMiddleware;
use App\Models\User;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\Log;
use Tymon\JWTAuth\Facades\JWTAuth;

/**
 * Guards the two properties respondents are told about in
 * docs/security/respondent-data-privacy.md: staff cannot silently widen their
 * own reach while impersonating, and staff reading respondent answers leaves a
 * trace. Neither had any coverage before, which is how the admin claim came to
 * skip the middleware entirely.
 */
beforeEach(function () {
    config(['app.jwt_skip_ip_ua_validation' => true]);
});

/**
 * Collects only this middleware's log lines.
 *
 * Deliberately not Log::spy() plus shouldHaveReceived()->once(): that counts
 * every warning the request happens to emit, so an unrelated warning elsewhere
 * in the stack fails the test for the wrong reason. Filtering on our own prefix
 * keeps the assertion about this middleware and nothing else.
 */
function impersonationLogLines(): ArrayObject
{
    $lines = new ArrayObject();

    Log::listen(function (MessageLogged $event) use ($lines) {
        if ($event->level === 'warning' && str_starts_with($event->message, ImpersonationMiddleware::ADMIN_LOG_PREFIX)) {
            $lines->append($event);
        }
    });

    return $lines;
}

function impersonationToken(User $account, User $staff, bool $asAdmin): string
{
    return JWTAuth::claims([
        $asAdmin ? 'admin_impersonating' : 'impersonating' => true,
        'impersonator_id' => $staff->id,
    ])->fromUser($account);
}

function impersonatedForm(): array
{
    $owner = test()->actingAsProUser();
    $workspace = test()->createUserWorkspace($owner);
    $form = test()->createForm($owner, $workspace, [
        'properties' => [
            ['id' => 'answer_field', 'name' => 'Answer', 'type' => 'text', 'required' => true],
        ],
    ]);

    test()->postJson(
        route('forms.answer', $form->slug),
        test()->generateFormSubmissionData($form, ['answer_field' => 'private-answer-canary'])
    )->assertSuccessful();

    return [$owner, $form, test()->createUser(['email' => 'staff@business-fixture.invalid'])];
}

it('keeps a moderator inside the route allowlist', function () {
    [$owner, $form, $staff] = impersonatedForm();

    test()->withHeader('Authorization', 'Bearer ' . impersonationToken($owner, $staff, false))
        ->deleteJson(route('open.forms.destroy', ['form' => $form->id]))
        ->assertStatus(403);
});

it('does not bind an admin to the allowlist, because the admin API grants the same reach anyway', function () {
    [$owner, $form, $staff] = impersonatedForm();

    test()->withHeader('Authorization', 'Bearer ' . impersonationToken($owner, $staff, true))
        ->deleteJson(route('open.forms.destroy', ['form' => $form->id]), [
            'expected_revision' => $form->fresh()->definition_revision,
        ])
        ->assertSuccessful();
});

it('logs an impersonated write for both claim types', function (bool $asAdmin, string $role) {
    [$owner, $form, $staff] = impersonatedForm();
    $lines = impersonationLogLines();

    test()->withHeader('Authorization', 'Bearer ' . impersonationToken($owner, $staff, $asAdmin))
        ->putJson(route('open.forms.update', ['form' => $form->id]), array_merge($form->toArray(), [
            'title' => 'Renamed while impersonating',
            'expected_revision' => $form->fresh()->definition_revision,
        ]))->assertSuccessful();

    expect($lines)->toHaveCount(1);
    expect($lines[0]->message)->toBe(ImpersonationMiddleware::ADMIN_LOG_PREFIX . 'Impersonator action');
    expect($lines[0]->context)
        ->toMatchArray([
            'route' => 'open.forms.update',
            'impersonator' => $staff->id,
            'impersonated_account' => $owner->id,
            'impersonator_role' => $role,
        ])
        ->toHaveKey('payload');
})->with([[false, 'moderator'], [true, 'admin']]);

it('logs staff reading respondent answers, without copying the answers into the log', function (string $routeName) {
    [$owner, $form, $staff] = impersonatedForm();
    $lines = impersonationLogLines();

    test()->withHeader('Authorization', 'Bearer ' . impersonationToken($owner, $staff, false))
        ->getJson(route($routeName, ['form' => $form->id]))
        ->assertSuccessful();

    expect($lines)->toHaveCount(1);
    expect($lines[0]->context)->toMatchArray(['route' => $routeName]);
    expect($lines[0]->context)->not->toHaveKey('payload');
    expect(json_encode($lines[0]->context))->not->toContain('private-answer-canary');
})->with(['open.forms.submissions.index']);

it('says nothing about requests that are not impersonated', function () {
    [$owner, $form] = impersonatedForm();
    $lines = impersonationLogLines();

    test()->actingAs($owner)
        ->getJson(route('open.forms.submissions.index', ['form' => $form->id]))
        ->assertSuccessful();

    expect($lines)->toHaveCount(0);
});

it('logs every route that can expose respondent answers', function () {
    expect(ImpersonationMiddleware::LOG_ROUTES)->toContain(
        'forms.fetchSubmission',
        'open.forms.submissions.index',
        'open.forms.submissions.file',
        'open.forms.submissions.export',
        'open.forms.pdf-templates.download',
    );
});

it('never records a request body for a route that reads answers', function () {
    $readRoutes = array_diff(
        ImpersonationMiddleware::LOG_ROUTES,
        ['open.forms.store', 'open.forms.update', 'open.forms.duplicate', 'open.forms.regenerate-link']
    );

    expect(array_intersect($readRoutes, ImpersonationMiddleware::LOG_PAYLOAD_ROUTES))->toBe([]);
});
