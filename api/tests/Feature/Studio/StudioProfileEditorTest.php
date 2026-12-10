<?php

use App\Models\AdminAuditLog;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Studio\StudioAudit;
use App\Service\Studio\StudioProfile;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\StudioFakes;
use Tests\Support\EnterpriseFixtures;

/*
 * The organisation profile's editor in the studio (/studio/profile): anyone
 * with the studio reads it; the workspace's admins change its lists while a
 * contract covers the workspace; the emblem stays with Formy's staff.
 */

beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    config(['audit.categories.workspace' => true]);
});

/**
 * A studio workspace under an active contract, its admin logged in.
 *
 * @return array{0: User, 1: Workspace}
 */
function studioProfileContractWorkspace(): array
{
    [$user, $workspace] = StudioFakes::actingMember();
    $customer = EnterpriseFixtures::customer();
    EnterpriseFixtures::activeContract($customer);
    EnterpriseFixtures::link($customer, $workspace, $user);

    return [$user, $workspace];
}

it('shows the profile with its defaults and limits, and who may change it', function () {
    [$admin, $workspace] = studioProfileContractWorkspace();
    StudioFakes::btlProfile($workspace);

    $response = $this->getJson(route('studio.profile.show', $workspace))->assertOk();

    expect($response->json('can_edit'))->toBeTrue()
        ->and($response->json('profile.examples'))->toHaveCount(4)
        ->and($response->json('profile.has_logo'))->toBeTrue()
        ->and($response->json('profile'))->not->toHaveKey('logo')
        ->and($response->json('defaults.examples'))->toBe(StudioProfile::defaultExamples())
        ->and($response->json('limits'))->toBe(['examples' => 4, 'protected_phrases' => 30, 'terms' => 20, 'length' => 200]);

    $member = User::factory()->create();
    EnterpriseFixtures::addMember($workspace, $member, 'user');
    $this->actingAs($member)->getJson(route('studio.profile.show', $workspace))
        ->assertOk()
        ->assertJsonPath('can_edit', false);
});

it('lets the admin set the lists, an empty one going back to the default, audited', function () {
    [$admin, $workspace] = studioProfileContractWorkspace();

    $this->putJson(route('studio.profile.update', $workspace), [
        'examples' => ['  אילו טפסים מזכירים פקס?  ', '', 'כמה טפסים יש בכל תיקייה?'],
        'protected_phrases' => ['חוק הביטוח הלאומי'],
        'terms' => ['דמי לידה'],
        // Not the admins' to set: ignored.
        'logo' => 'builtin:btl_emblem',
    ])->assertOk()
        ->assertJsonPath('profile.examples', ['אילו טפסים מזכירים פקס?', 'כמה טפסים יש בכל תיקייה?'])
        ->assertJsonPath('profile.protected_phrases', ['חוק הביטוח הלאומי'])
        ->assertJsonPath('profile.terms', ['דמי לידה'])
        ->assertJsonPath('profile.has_logo', false);

    expect(app(StudioProfile::class)->examples($workspace)['source'])->toBe('workspace');

    $log = AdminAuditLog::query()->where('action', StudioAudit::PROFILE_UPDATED)->sole();
    expect($log->workspace_id)->toBe($workspace->id)
        ->and($log->actor_id)->toBe($admin->id)
        ->and($log->meta['fields'])->toBe(['examples', 'protected_phrases', 'terms']);

    // Empty lists: the generic examples and the phrases found in the library again.
    $this->putJson(route('studio.profile.update', $workspace), ['examples' => [], 'protected_phrases' => []])
        ->assertOk()
        ->assertJsonPath('profile.examples', null)
        ->assertJsonPath('profile.protected_phrases', null)
        ->assertJsonPath('profile.terms', ['דמי לידה']);

    expect(app(StudioProfile::class)->protectedPhrases($workspace))->toBeNull()
        ->and(app(StudioProfile::class)->examples($workspace)['source'])->toBe('default');

    // Nothing changed: nothing recorded.
    $this->putJson(route('studio.profile.update', $workspace), ['terms' => ['דמי לידה']])->assertOk();
    expect(AdminAuditLog::query()->where('action', StudioAudit::PROFILE_UPDATED)->count())->toBe(2);

    // The workspace's own trail says which lists changed, never what they hold.
    $rows = $this->getJson(route('studio.audit.index', ['workspace' => $workspace, 'group' => 'settings']))->assertOk()->json('data');
    expect(array_column($rows, 'details'))->toBe([
        ['fields' => ['examples', 'protected_phrases']],
        ['fields' => ['examples', 'protected_phrases', 'terms']],
    ]);
    $csv = $this->get(route('studio.audit.export', ['workspace' => $workspace, 'group' => 'settings', 'locale' => 'he']))->assertOk()->streamedContent();
    expect($csv)->toContain('עדכון פרופיל הארגון')
        ->toContain('שאלות לדוגמה · ביטויים מוגנים · שמות שנספרים תמיד')
        ->not->toContain('דמי לידה');
});

it('refuses lists over their limits in Hebrew', function () {
    [, $workspace] = studioProfileContractWorkspace();
    // The product answers in Hebrew; the suite pins English unless a test asks.
    config(['app.locale' => 'he']);
    app()->setLocale('he');

    $this->putJson(route('studio.profile.update', $workspace), ['examples' => ['א', 'ב', 'ג', 'ד', 'ה']])
        ->assertStatus(422)
        ->assertJsonPath('errors.examples.0', 'ברשימה "שאלות לדוגמה" יכולים להיות עד 4 פריטים.');

    $this->putJson(route('studio.profile.update', $workspace), ['terms' => [str_repeat('א', 201)]])
        ->assertStatus(422)
        ->assertJsonPath('errors', ['terms.0' => ['כל פריט ברשימה "שמות שנספרים תמיד" יכול להכיל עד 200 תווים.']]);

    expect(app(StudioProfile::class)->get($workspace))->toBe([]);
});

it('keeps changes to the admins of a workspace a contract covers', function () {
    [$admin, $workspace] = studioProfileContractWorkspace();
    $member = User::factory()->create();
    $readonly = User::factory()->create();
    EnterpriseFixtures::addMember($workspace, $member, 'user');
    EnterpriseFixtures::addMember($workspace, $readonly, 'readonly');

    $this->actingAs($member)->putJson(route('studio.profile.update', $workspace), ['terms' => ['x']])
        ->assertStatus(403)
        ->assertJsonPath('message', trans('studio.profile.not_editable'));
    $this->actingAs($readonly)->putJson(route('studio.profile.update', $workspace), ['terms' => ['x']])->assertStatus(403);

    // A studio workspace with no contract: its admin reads, but does not change.
    $owner = $this->createUser();
    $plain = $this->createUserWorkspace($owner);
    StudioFakes::grant($plain);
    $this->actingAs($owner)->getJson(route('studio.profile.show', $plain))->assertOk()->assertJsonPath('can_edit', false);
    $this->actingAs($owner)->putJson(route('studio.profile.update', $plain), ['terms' => ['x']])->assertStatus(403);

    expect(app(StudioProfile::class)->get($workspace))->toBe([])
        ->and(app(StudioProfile::class)->get($plain))->toBe([]);
});
