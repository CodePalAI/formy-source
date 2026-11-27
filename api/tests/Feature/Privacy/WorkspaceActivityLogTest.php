<?php

use App\Models\AdminAuditLog;
use App\Service\FeatureFlags\FeatureFlags;

/**
 * The customer-visible activity log.
 *
 * Two failure modes are worth more than the happy path, and most of this file
 * is about them.
 *
 * The first is exposure. This endpoint reads the same table the admin console
 * reads, so a lazy projection hands a customer the respondent IPs, session
 * ids and staff email addresses stored beside the rows they are entitled to.
 * The assertions below name the forbidden values literally and search the
 * whole encoded response for them, rather than checking that a particular key
 * is absent — a leak through a renamed or nested key is still a leak.
 *
 * The second is the feature appearing for people who were never given it. The
 * plan matrix lists `activity_log` as false on every tier during rollout, so
 * an account flag is the only way in; the first test pins that, because a
 * regression there is silent — the screen simply starts working for everyone.
 */
beforeEach(function () {
    // phpunit.xml disables every audit category except `admin`. Without these
    // the observers write nothing and the reads below would pass vacuously
    // against an empty table.
    config([
        'audit.categories.form' => true,
        'audit.categories.submission' => true,
        'audit.categories.workspace' => true,
        'feature-flags.enabled' => true,
    ]);
});

function grantActivityLog($user): void
{
    FeatureFlags::set($user, 'activity_log', true);
    FeatureFlags::invalidate($user->fresh());
}

function rowsFor(array $data, string $action): array
{
    return array_values(array_filter($data, static fn (array $row): bool => $row['action'] === $action));
}

function seedRow(int $workspaceId, string $action, array $attributes = []): AdminAuditLog
{
    return AdminAuditLog::create(array_merge([
        'category' => explode('.', $action)[0],
        'action' => $action,
        'workspace_id' => $workspaceId,
        'status' => 'success',
        'summary' => 'seeded',
        'created_at' => now(),
        'updated_at' => now(),
    ], $attributes));
}

it('is refused when the account has no flag, even on a paid plan', function () {
    $admin = $this->createProUser();
    $workspace = $this->createUserWorkspace($admin);
    $this->actingAsUser($admin);

    expect($workspace->fresh()->hasFeature('activity_log'))->toBeFalse(
        'no tier grants this during rollout; if a tier starts granting it, that is a product decision that needs its own test'
    );

    $this->getJson(route('open.workspaces.activity-log.index', $workspace))
        ->assertForbidden();
});

it('is served once the account flag is granted', function () {
    $admin = $this->createProUser();
    $workspace = $this->createUserWorkspace($admin);
    grantActivityLog($admin);
    $this->actingAsUser($admin);

    seedRow($workspace->id, 'form.created', ['meta' => ['form_id' => 7, 'form_title' => 'שאלון קבלה']]);

    $response = $this->getJson(route('open.workspaces.activity-log.index', $workspace))
        ->assertOk();

    // Creating the workspace writes a genuine `workspace.created` row, which
    // is itself on the allowlist — so assert on the seeded row, not the total.
    $created = rowsFor($response->json('data'), 'form.created');

    expect($created)->toHaveCount(1)
        ->and($created[0]['context']['form_title'])->toBe('שאלון קבלה');
});

it('never returns a row belonging to another workspace', function () {
    $admin = $this->createProUser();
    $workspace = $this->createUserWorkspace($admin);
    grantActivityLog($admin);
    $this->actingAsUser($admin);

    $stranger = $this->createProUser();
    $otherWorkspace = $this->createUserWorkspace($stranger);

    seedRow($workspace->id, 'form.created', ['meta' => ['form_title' => 'mine']]);
    seedRow($otherWorkspace->id, 'form.created', ['meta' => ['form_title' => 'theirs']]);

    $response = $this->getJson(route('open.workspaces.activity-log.index', $workspace))
        ->assertOk();

    expect(rowsFor($response->json('data'), 'form.created'))->toHaveCount(1);
    expect(json_encode($response->json()))->not->toContain('theirs');
});

it('withholds every respondent fingerprint column', function () {
    $admin = $this->createProUser();
    $workspace = $this->createUserWorkspace($admin);
    grantActivityLog($admin);
    $this->actingAsUser($admin);

    // A row as it looks *before* the scrub added in AuditTrailRespondentIdentityTest:
    // the projection must not depend on that scrub having run.
    seedRow($workspace->id, 'submission.created', [
        'ip' => '203.0.113.77',
        'user_agent' => 'Mozilla/5.0 canary-agent',
        'session_id' => 'sess-canary-9931',
        'country' => 'IL',
        'device' => 'canary-device',
        'browser' => 'canary-browser',
        'platform' => 'canary-platform',
        'url' => 'https://example.test/canary-url',
        'referrer' => 'https://example.test/canary-referrer',
        'search_query' => 'canary-query',
    ]);

    $body = json_encode(
        $this->getJson(route('open.workspaces.activity-log.index', $workspace))->assertOk()->json()
    );

    foreach ([
        '203.0.113.77', 'canary-agent', 'sess-canary-9931', 'canary-device',
        'canary-browser', 'canary-platform', 'canary-url', 'canary-referrer',
        'canary-query',
    ] as $forbidden) {
        expect($body)->not->toContain($forbidden);
    }
});

it('reports staff activity without naming the employee', function () {
    $admin = $this->createProUser();
    $workspace = $this->createUserWorkspace($admin);
    grantActivityLog($admin);
    $this->actingAsUser($admin);

    seedRow($workspace->id, 'form.deleted', [
        'actor_id' => 4242,
        'actor_role' => AdminAuditLog::ROLE_MODERATOR,
        'actor_name' => 'Staff Member',
        'actor_email' => 'staff-canary@formy.test',
    ]);

    $response = $this->getJson(route('open.workspaces.activity-log.index', $workspace))
        ->assertOk();

    expect($response->json('data.0.actor.type'))->toBe('staff')
        ->and($response->json('data.0.actor.name'))->toBeNull();

    $body = json_encode($response->json());
    expect($body)->not->toContain('staff-canary@formy.test')
        ->and($body)->not->toContain('Staff Member');
});

it('reads an impersonated session as staff rather than as the customer', function () {
    $admin = $this->createProUser();
    $workspace = $this->createUserWorkspace($admin);
    grantActivityLog($admin);
    $this->actingAsUser($admin);

    // Impersonation carries the customer's own actor_id, so a naive "has an
    // actor_id => it was a colleague" check reports support activity as the
    // customer acting on their own account.
    seedRow($workspace->id, 'form.deleted', [
        'actor_id' => $admin->id,
        'actor_name' => $admin->name,
        'impersonator_id' => 4242,
    ]);

    expect($this->getJson(route('open.workspaces.activity-log.index', $workspace))
        ->assertOk()
        ->json('data.0.actor.type'))->toBe('staff');
});

it('names a colleague but never their email address', function () {
    $admin = $this->createProUser();
    $workspace = $this->createUserWorkspace($admin);
    grantActivityLog($admin);
    $this->actingAsUser($admin);

    seedRow($workspace->id, 'form.deleted', [
        'actor_id' => 99,
        'actor_name' => 'Dana Colleague',
        'actor_email' => 'colleague-canary@example.test',
    ]);

    $response = $this->getJson(route('open.workspaces.activity-log.index', $workspace))
        ->assertOk();

    expect($response->json('data.0.actor.type'))->toBe('member')
        ->and($response->json('data.0.actor.name'))->toBe('Dana Colleague');

    expect(json_encode($response->json()))->not->toContain('colleague-canary@example.test');
});

it('describes an anonymous submission as coming from a respondent', function () {
    $admin = $this->createProUser();
    $workspace = $this->createUserWorkspace($admin);
    grantActivityLog($admin);
    $this->actingAsUser($admin);

    seedRow($workspace->id, 'submission.created');

    expect($this->getJson(route('open.workspaces.activity-log.index', $workspace))
        ->assertOk()
        ->json('data.0.actor.type'))->toBe('respondent');
});

it('hides actions outside the allowlist, including ones carrying a workspace id', function () {
    $admin = $this->createProUser();
    $workspace = $this->createUserWorkspace($admin);
    grantActivityLog($admin);
    $this->actingAsUser($admin);

    seedRow($workspace->id, 'user.email_changed', ['meta' => ['to' => 'private-canary@example.test']]);
    seedRow($workspace->id, 'security.credentials_changed', ['meta' => ['name' => 'credentials-canary']]);
    seedRow($workspace->id, 'form.created');

    $response = $this->getJson(route('open.workspaces.activity-log.index', $workspace))
        ->assertOk();

    $actions = array_column($response->json('data'), 'action');

    expect($actions)->toContain('form.created')
        ->and($actions)->not->toContain('user.email_changed')
        ->and($actions)->not->toContain('security.credentials_changed');

    $body = json_encode($response->json());
    expect($body)->not->toContain('private-canary@example.test')
        ->and($body)->not->toContain('credentials-canary');
});

it('drops meta keys that are not on the allowlist', function () {
    $admin = $this->createProUser();
    $workspace = $this->createUserWorkspace($admin);
    grantActivityLog($admin);
    $this->actingAsUser($admin);

    seedRow($workspace->id, 'form.created', [
        'meta' => [
            'form_title' => 'visible title',
            'impersonated_user' => 'meta-canary@example.test',
            'answers' => ['secret-answer-canary'],
        ],
    ]);

    $response = $this->getJson(route('open.workspaces.activity-log.index', $workspace))
        ->assertOk();

    expect($response->json('data.0.context.form_title'))->toBe('visible title');

    $body = json_encode($response->json());
    expect($body)->not->toContain('meta-canary@example.test')
        ->and($body)->not->toContain('secret-answer-canary');
});

it('refuses a workspace member who is not an admin of it', function () {
    $admin = $this->createProUser();
    $workspace = $this->createUserWorkspace($admin);
    grantActivityLog($admin);

    $member = $this->createUser();
    $workspace->users()->attach($member, ['role' => 'user']);
    $this->actingAsUser($member);

    $this->getJson(route('open.workspaces.activity-log.index', $workspace))
        ->assertForbidden();
});

it('refuses someone who is not in the workspace at all', function () {
    $admin = $this->createProUser();
    $workspace = $this->createUserWorkspace($admin);
    grantActivityLog($admin);

    $stranger = $this->createProUser();
    $this->createUserWorkspace($stranger);
    $this->actingAsUser($stranger);

    $this->getJson(route('open.workspaces.activity-log.index', $workspace))
        ->assertForbidden();
});

it('rejects a filter for an action outside the allowlist', function () {
    $admin = $this->createProUser();
    $workspace = $this->createUserWorkspace($admin);
    grantActivityLog($admin);
    $this->actingAsUser($admin);

    $this->getJson(route('open.workspaces.activity-log.index', $workspace) . '?action=user.email_changed')
        ->assertStatus(422);
});

/**
 * The settings tab is gated client-side on `workspace.features`, so an
 * entitlement the API honours but the features map omits would leave the
 * screen unreachable for exactly the customers it was granted to — working
 * endpoint, no way in. These two pin the halves together.
 */
it('advertises the entitlement to the client once the flag is granted', function () {
    $admin = $this->createProUser();
    $workspace = $this->createUserWorkspace($admin);
    grantActivityLog($admin);
    $this->actingAsUser($admin);

    $listed = collect($this->getJson(route('open.workspaces.index'))->assertOk()->json())
        ->firstWhere('id', $workspace->id);

    expect($listed['features']['activity_log'] ?? false)->toBeTrue();
});

it('does not advertise the entitlement without the flag', function () {
    $admin = $this->createProUser();
    $workspace = $this->createUserWorkspace($admin);
    $this->actingAsUser($admin);

    $listed = collect($this->getJson(route('open.workspaces.index'))->assertOk()->json())
        ->firstWhere('id', $workspace->id);

    expect($listed['features']['activity_log'] ?? false)->toBeFalse();
});
