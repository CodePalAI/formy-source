<?php

namespace Tests\Feature\Audit;

use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Audit\AuditLogger;
use App\Service\Audit\RequestContext;
use Illuminate\Support\Facades\Config;
use Sentry\ClientBuilder;
use Sentry\Event;
use Sentry\State\Hub;
use Sentry\Transport\Result;
use Sentry\Transport\ResultStatus;
use Sentry\Transport\TransportInterface;

/**
 * Turn on every automatic source for the duration of a test.
 *
 * They are off by default under test (see phpunit.xml) because otherwise every
 * factory in the suite writes audit rows. These tests are the ones that
 * actually want them, so they say so.
 */
function enableAuditCategories(): void
{
    Config::set('audit.enabled', true);
    foreach (AdminAuditLog::categories() as $category) {
        Config::set("audit.categories.{$category}", true);
        Config::set("audit.sample_rates.{$category}", 1.0);
    }
}

function auditRows(string $action): \Illuminate\Support\Collection
{
    return AdminAuditLog::query()->where('action', $action)->get();
}

beforeEach(function () {
    enableAuditCategories();
});

/*
|--------------------------------------------------------------------------
| AuditLogger
|--------------------------------------------------------------------------
*/

/**
 * The whole point of the expansion. A guest has no user to hang a row on, and
 * the original schema made `actor_id` NOT NULL — so the events most worth
 * having (someone reading pricing who never signs up) could not be stored at
 * all.
 */
it('records an event with no actor at all', function () {
    $log = AuditLogger::record('navigation.page_view', [
        'actor' => null,
        'url' => 'https://formy.co/pricing',
    ]);

    expect($log)->not->toBeNull()
        ->and($log->actor_id)->toBeNull()
        ->and($log->actor_type)->toBe(AdminAuditLog::ACTOR_GUEST)
        ->and($log->category)->toBe(AdminAuditLog::CATEGORY_NAVIGATION);
});

/**
 * `actor => null` and a missing `actor` key mean different things and must not
 * collapse into each other: one asserts "nobody", the other says "whoever is
 * signed in". If they were treated alike, either guest rows would be attributed
 * to a user or every authenticated event would lose its actor.
 */
it('distinguishes an explicit guest from an unspecified actor', function () {
    $user = User::factory()->create();
    $this->actingAs($user);

    $implicit = AuditLogger::record('navigation.page_view', ['url' => 'https://formy.co/home']);
    $explicit = AuditLogger::record('navigation.page_view', ['actor' => null, 'url' => 'https://formy.co/home']);

    expect($implicit->actor_id)->toBe($user->id)
        ->and($explicit->actor_id)->toBeNull();
});

/**
 * A deleted account is exactly when someone reads the audit log, so identity
 * has to survive on the row itself rather than in a join that no longer
 * resolves.
 */
it('snapshots the actor identity so it survives the account', function () {
    $user = User::factory()->create(['name' => 'Departing User', 'email' => 'gone@example.com']);

    $log = AuditLogger::record('form.created', ['actor' => $user]);

    expect($log->actor_name)->toBe('Departing User')
        ->and($log->actor_email)->toBe('gone@example.com');
});

/**
 * Audit logging is a side effect of real work. If a full disk or a locked table
 * could propagate out of here, a broken audit table would take down form
 * submission, login and every observer that hangs off a model event — trading a
 * missing log line for an outage.
 *
 * The failure is injected through a model event rather than by feeding the
 * database something invalid: SQLite does not enforce varchar length, so an
 * over-long value is a real failure on Postgres and a silent success under
 * test — the test would pass by not testing anything.
 */
it('never throws when the write fails', function () {
    AdminAuditLog::creating(function () {
        throw new \RuntimeException('audit table unavailable');
    });

    try {
        expect(AuditLogger::record('form.created', []))->toBeNull();
    } finally {
        AdminAuditLog::flushEventListeners();
    }
});

/**
 * Swallowing the failure above is right; staying quiet about it is not. An
 * audit trail with silent holes is worse than no audit trail, because it gets
 * trusted. This asserts the write failure actually raises a Sentry issue —
 * before, it was a `Log::warning()`, which is below the production
 * `SENTRY_LOG_LEVEL=error` threshold and so raised nothing at all.
 */
it('reports a failed audit write to Sentry', function () {
    $captured = new \ArrayObject();

    $transport = new class ($captured) implements TransportInterface {
        public function __construct(private \ArrayObject $captured)
        {
        }

        public function send(Event $event): Result
        {
            $this->captured[] = $event;

            return new Result(ResultStatus::success());
        }

        public function close(?int $timeout = null): Result
        {
            return new Result(ResultStatus::success());
        }
    };

    $originalHub = \Sentry\SentrySdk::getCurrentHub();
    \Sentry\SentrySdk::setCurrentHub(new Hub(
        (new ClientBuilder(new \Sentry\Options(['dsn' => 'https://public@example.test/1'])))
            ->setTransport($transport)
            ->getClient()
    ));

    AdminAuditLog::creating(function () {
        throw new \RuntimeException('audit table unavailable');
    });

    try {
        AuditLogger::record('form.created', []);
    } finally {
        AdminAuditLog::flushEventListeners();
        \Sentry\SentrySdk::setCurrentHub($originalHub);
    }

    expect($captured)->toHaveCount(1);
    expect($captured[0]->getTags()['fail_open_operation'])->toBe('audit.persistence');
});

/**
 * `meta` is free-form, and the client-facing beacon is a caller nobody vouches
 * for. Without a cap one request can write a megabyte into a table that is
 * never pruned aggressively.
 */
it('caps oversized metadata instead of storing it whole', function () {
    Config::set('audit.limits.meta_bytes', 200);

    $log = AuditLogger::record('navigation.page_view', [
        'meta' => ['small' => 'ok', 'huge' => str_repeat('y', 5000)],
    ]);

    expect(strlen(json_encode($log->meta)))->toBeLessThan(400)
        ->and($log->meta)->toHaveKey('_audit_truncated')
        // The small key is what a reader actually needs; the giant one is what
        // should go.
        ->and($log->meta)->toHaveKey('small');
});

it('drops an event whose category is switched off', function () {
    Config::set('audit.categories.' . AdminAuditLog::CATEGORY_NAVIGATION, false);

    expect(AuditLogger::record('navigation.page_view', []))->toBeNull()
        // A different category is unaffected: the switches are independent so a
        // volume problem in one never costs us the others.
        ->and(AuditLogger::record('form.created', []))->not->toBeNull();
});

it('honours a zero sample rate', function () {
    Config::set('audit.sample_rates.' . AdminAuditLog::CATEGORY_NAVIGATION, 0.0);

    expect(AuditLogger::record('navigation.page_view', []))->toBeNull();
});

/*
|--------------------------------------------------------------------------
| Automatic sources
|--------------------------------------------------------------------------
*/

it('records the form lifecycle with a link back to the form', function () {
    $user = User::factory()->create();
    $this->actingAs($user);
    $workspace = Workspace::factory()->create();

    $form = Form::factory()->create([
        'workspace_id' => $workspace->id,
        'creator_id' => $user->id,
        'title' => 'Intake',
        'properties' => [],
    ]);

    expect(auditRows('form.created'))->toHaveCount(1);

    $form->update(['title' => 'Intake v2']);
    $updated = auditRows('form.updated')->first();

    expect($updated)->not->toBeNull()
        ->and($updated->meta['changed'] ?? [])->toContain('title')
        ->and($updated->target_id)->toBe((string) $form->id);

    $form->delete();
    expect(auditRows('form.deleted'))->toHaveCount(1);
});

/**
 * Publishing a form is a different question from editing one — it is the moment
 * a form starts collecting data from the public — so it gets its own action
 * rather than being one name inside a `changed` array.
 */
it('separates a visibility change from an ordinary edit', function () {
    $user = User::factory()->create();
    $this->actingAs($user);
    $form = Form::factory()->create([
        'workspace_id' => Workspace::factory()->create()->id,
        'creator_id' => $user->id,
        'visibility' => 'draft',
        'properties' => [],
    ]);

    $form->update(['visibility' => 'public']);

    expect(auditRows('form.visibility_changed'))->toHaveCount(1);
});

/**
 * Integration settings hold API keys and webhook secrets. The row must record
 * that the integration changed without ever copying what it changed to.
 */
it('records an integration change without copying its secrets', function () {
    $user = User::factory()->create();
    $this->actingAs($user);
    $form = Form::factory()->create([
        'workspace_id' => Workspace::factory()->create()->id,
        'creator_id' => $user->id,
        'properties' => [],
    ]);

    $form->integrations()->create([
        'integration_id' => 'webhook',
        'status' => 'active',
        'data' => ['webhook_url' => 'https://example.com/hook?token=SUPERSECRET'],
    ]);

    $row = auditRows('integration.created')->first();

    expect($row)->not->toBeNull()
        ->and(json_encode($row->meta))->not->toContain('SUPERSECRET')
        ->and($row->meta['integration_id'] ?? null)->toBe('webhook');
});

/**
 * The JWT guard does not fire Laravel's auth events, so this is really a test
 * that the login flow announces itself at all — without it the entire auth
 * category is silently empty in production while every unit below still passes.
 */
it('records a successful sign-in', function () {
    User::factory()->create(['email' => 'auth@example.com', 'password' => bcrypt('secret-password')]);

    $this->postJson('/login', ['email' => 'auth@example.com', 'password' => 'secret-password'])
        ->assertSuccessful();

    $row = auditRows('auth.login')->first();

    expect($row)->not->toBeNull()
        ->and($row->category)->toBe(AdminAuditLog::CATEGORY_AUTH);
});

/**
 * Kept apart from the success case on purpose: a successful login leaves the
 * guard holding a user for the rest of the test, and the login route is behind
 * `guest` middleware — so a second attempt in the same test never reaches the
 * failure path and the assertion would pass or fail for the wrong reason.
 */
it('records a rejected sign-in attempt without the password', function () {
    User::factory()->create(['email' => 'auth@example.com', 'password' => bcrypt('secret-password')]);

    $this->postJson('/login', ['email' => 'auth@example.com', 'password' => 'wrong-password'])
        ->assertStatus(422);

    $failure = auditRows('auth.login_failed')->first();

    expect($failure)->not->toBeNull()
        ->and($failure->status)->toBe(AdminAuditLog::STATUS_FAILURE)
        // A failed attempt names the address that was tried — that is the whole
        // value of the row — but there is no user to attribute it to.
        ->and($failure->actor_id)->toBeNull()
        ->and($failure->meta['email'] ?? null)->toBe('auth@example.com')
        // The address exists; only the password was wrong. An operator reading
        // this row has to be able to tell that apart from a spray at addresses
        // that were never registered.
        ->and($failure->meta['user_exists'] ?? null)->toBeTrue()
        ->and(json_encode($failure->meta))->not->toContain('wrong-password');
});

/**
 * The counterpart to the row above: nothing was registered at this address, so
 * `user_exists` has to say so. The two rows are only worth writing if they can
 * be told apart.
 */
it('marks a rejected sign-in at an unknown address as such', function () {
    $this->postJson('/login', ['email' => 'nobody@example.com', 'password' => 'wrong-password'])
        ->assertStatus(422);

    $failure = auditRows('auth.login_failed')->first();

    expect($failure)->not->toBeNull()
        ->and($failure->meta['email'] ?? null)->toBe('nobody@example.com')
        ->and($failure->meta['user_exists'] ?? null)->toBeFalse()
        ->and($failure->target_id)->toBeNull();
});

/**
 * A password change has to be recorded by name only. Storing the before/after
 * of a credential in a table many people can read is the one thing an audit
 * log must never do.
 */
it('records a credential change without the credential', function () {
    $user = User::factory()->create();
    $this->actingAs($user);

    $user->update(['password' => bcrypt('a-brand-new-password')]);

    $row = auditRows('security.credentials_changed')->first();

    expect($row)->not->toBeNull()
        ->and($row->meta['changed'] ?? [])->toContain('password')
        ->and(json_encode($row->meta))->not->toContain('a-brand-new-password');
});

/**
 * Registrations are the account holder's own act. Letting them inherit the
 * `user.` prefix default would file every signup into the administrative trail,
 * where a reviewer counting staff activity would find one row per new customer.
 */
it('files a registration under auth rather than the admin trail', function () {
    User::factory()->create();

    $row = auditRows('user.account_created')->first();

    expect($row)->not->toBeNull()
        ->and($row->category)->toBe(AdminAuditLog::CATEGORY_AUTH)
        ->and($row->category)->not->toBe(AdminAuditLog::CATEGORY_ADMIN);
});

/**
 * Regression: a user deleting their own account produced *no audit row at all*.
 *
 * The `deleted` observer fires after the row is gone, so the log write carried
 * an `actor_id` pointing at a user that no longer existed. On Postgres that is
 * a foreign key violation; the logger swallows its own exceptions by design, so
 * the failure was completely silent — account deletion, one of the few events
 * that can never be reconstructed afterwards, was the single event guaranteed
 * to be missing from the trail.
 *
 * SQLite does not enforce foreign keys here, so this asserts the property that
 * actually prevents it: no dangling `actor_id` is ever written.
 */
it('records a self-deletion without a dangling actor reference', function () {
    $user = User::factory()->create();
    $id = $user->id;

    $this->actingAs($user);
    $user->delete();

    $row = AdminAuditLog::query()->where('action', 'user.account_deleted')->sole();

    expect($row->actor_id)->toBeNull()
        ->and($row->category)->toBe(AdminAuditLog::CATEGORY_AUTH)
        // The account is gone, so the row itself has to carry who it was.
        ->and($row->actor_type)->toBe(AdminAuditLog::ACTOR_USER)
        ->and($row->actor_email)->toBe($user->email)
        ->and($row->target_id)->toBe((string) $id);
});

/**
 * The complementary case. An admin deleting someone else's account still has a
 * live account of their own, so that reference must be kept — otherwise the
 * guard above would have "fixed" the crash by discarding the attribution.
 */
it('keeps the actor reference when the deleted account is not the actor', function () {
    $admin = User::factory()->create();
    $victim = User::factory()->create();

    $this->actingAs($admin);
    $victim->delete();

    $row = AdminAuditLog::query()->where('action', 'user.account_deleted')->sole();

    expect($row->actor_id)->toBe($admin->id)
        ->and($row->target_id)->toBe((string) $victim->id);
});

/**
 * Regression: the redaction list named the SPA route (`/pro-offer/{token}`) but
 * not the API route (`/pro-offers/{token}`), and the two differ by one letter.
 *
 * Server-side rows store `$request->fullUrl()`, so accepting a pro offer wrote
 * the offer token into a billing row kept for two years — the redaction looked
 * present and was in fact bypassed on the only path that mattered.
 */
it('redacts the token on the api spelling of a route, not just the spa one', function () {
    $urls = [
        'https://api.formy.co/pro-offers/LIVE-TOKEN/accept',
        'https://api.formy.co/pro-offers/LIVE-TOKEN',
        'https://formy.co/pro-offer/LIVE-TOKEN',
        'https://formy.co/password/reset/LIVE-TOKEN',
        'https://api.formy.co/email/verify/LIVE-TOKEN',
        'https://example.test/signing/LIVE-TOKEN.inert-mac',
        'https://example.test/signing/LIVE-TOKEN.inert-mac/submit',
        'https://example.test/evidence/copies/LIVE-TOKEN/package',
        'https://example.test/api/evidence/copies/LIVE-TOKEN/certificate',
        'https://example.test/bulk-invites/LIVE-TOKEN.inert-mac',
    ];

    foreach ($urls as $url) {
        expect(RequestContext::redactUrl($url))->not->toContain('LIVE-TOKEN');
    }
});

/**
 * The browser router matches routes case-insensitively, so a signing or copy
 * link typed with capitals opens the same page and reaches the server as the
 * referrer of every request that page makes.
 */
it('redacts a credential path regardless of how its prefix is cased', function () {
    expect(RequestContext::redactUrl('https://formy.co/Signing/LIVE-TOKEN.inert-mac/submit'))
        ->toBe('https://formy.co/Signing/[redacted]/submit')
        ->and(RequestContext::redactUrl('https://formy.co/API/Evidence/Copies/LIVE-TOKEN'))
        ->toBe('https://formy.co/API/Evidence/Copies/[redacted]');
});

/**
 * The other half of the trade. Redaction that swallows ordinary URLs would
 * quietly gut the log, and `/settings/tokens/{id}` is deliberately *not*
 * redacted — that parameter is a model id, and which token was revoked is the
 * entire content of that row.
 */
it('leaves urls without a credential exactly as they were', function () {
    foreach (['https://formy.co/pricing?q=hello', 'https://formy.co/settings/tokens/17'] as $url) {
        expect(RequestContext::redactUrl($url))->toBe($url);
    }
});

/**
 * A guard on the config rather than on a URL: every prefix listed for path
 * redaction must correspond to a route that really exists, in either the API
 * or the SPA. A typo'd prefix redacts nothing and looks like protection.
 */
it('lists only prefixes that match a real route', function () {
    $prefixes = (array) config('audit.tracking.redact_path_prefixes');

    expect($prefixes)->toContain('pro-offers')
        ->and($prefixes)->toContain('pro-offer')
        ->and($prefixes)->toContain('password/reset')
        ->and($prefixes)->toContain('email/verify')
        ->and($prefixes)->toContain('signing')
        ->and($prefixes)->toContain('evidence/copies')
        ->and($prefixes)->toContain('bulk-invites');
});
