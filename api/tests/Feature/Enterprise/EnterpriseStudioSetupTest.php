<?php

use App\Models\AdminAuditLog;
use App\Models\Studio\StudioTemplate;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Studio\StudioAudit;
use App\Service\Studio\StudioProfile;
use App\Service\Studio\StudioStorage;
use App\Service\Studio\StudioTemplates;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\Helpers\StudioFakes;
use Tests\Support\EnterpriseFixtures;

/*
 * The organisation's studio set-up from /admin/enterprise: a workspace's
 * profile (the emblem only staff set), the profile applied to all the
 * customer's workspaces, and a house template copied to all of them.
 */

beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    config(['audit.categories.workspace' => true]);
});

function studioSetupStaff(): User
{
    config(['opnform.admin_emails' => ['studio-setup-admin@example.test']]);

    return User::factory()->create(['email' => 'studio-setup-admin@example.test', 'name' => 'Staff Admin']);
}

/**
 * A customer with three linked workspaces and one that left.
 *
 * @return array{0: \App\Models\Enterprise\EnterpriseCustomer, 1: list<Workspace>, 2: Workspace}
 */
function studioSetupCustomer(): array
{
    $customer = EnterpriseFixtures::customer(['slug' => 'btl']);
    EnterpriseFixtures::activeContract($customer);
    $owner = User::factory()->create();
    $workspaces = [];
    foreach (['מטה', 'גמלאות', 'גבייה'] as $name) {
        $workspace = Workspace::factory()->create(['name' => $name]);
        EnterpriseFixtures::addMember($workspace, $owner, 'admin');
        EnterpriseFixtures::link($customer, $workspace);
        $workspaces[] = $workspace;
    }
    $gone = Workspace::factory()->create(['name' => 'ישנה']);
    EnterpriseFixtures::link($customer, $gone);
    app(\App\Service\Enterprise\EnterpriseLinks::class)->unlink(
        \App\Models\Enterprise\EnterpriseCustomerWorkspace::query()->where('workspace_id', $gone->id)->sole(),
        null,
    );

    return [$customer, $workspaces, $gone];
}

/** A quick template with a logo kept as the workspace's asset. */
function studioSetupQuickTemplate(Workspace $workspace, string $name = 'תבנית הבית', bool $default = false): StudioTemplate
{
    $assetId = (string) Str::uuid();
    $path = StudioTemplates::assetFile($workspace->id, $assetId, 'png');
    app(StudioStorage::class)->put($path, StudioFakes::png());

    return StudioTemplate::query()->create([
        'workspace_id' => $workspace->id,
        'name' => $name,
        'kind' => StudioTemplate::KIND_QUICK,
        'status' => StudioTemplate::STATUS_READY,
        'settings' => ['org_name' => 'המוסד לביטוח לאומי', 'logo_path' => $path, 'accent' => 'teal'],
        'is_default' => $default,
    ]);
}

it('copies a template\'s logo given the template API from before kinds as an asset of the workspace it lands in, and nothing that is not the template\'s own', function () {
    [, [$source, $second]] = studioSetupCustomer();
    $template = StudioTemplate::query()->create(['workspace_id' => $source->id, 'name' => 'תבנית ישנה', 'kind' => StudioTemplate::KIND_QUICK, 'status' => StudioTemplate::STATUS_READY, 'settings' => []]);
    $logo = app(StudioStorage::class)->templatePath($source->id, $template->id, 'logo.jpeg');
    app(StudioStorage::class)->put($logo, StudioFakes::png());
    app(StudioStorage::class)->disk()->put('forms/42/submissions/1337/render.pdf', '%PDF-1.7');
    $template->forceFill(['settings' => ['logo_path' => $logo, 'header_image_path' => 'forms/42/submissions/1337/render.pdf']])->save();

    $this->actingAs(studioSetupStaff())->postJson('/admin/enterprise/customers/btl/studio/templates/copy', [
        'source_workspace_id' => $source->id,
        'template_id' => $template->id,
    ])->assertOk();

    $copy = StudioTemplate::forWorkspace($second)->where('name', 'תבנית ישנה')->sole();
    expect($copy->settings)->not->toHaveKey('header_image_path')
        ->and(StudioTemplates::assetId($copy->settings['logo_path']))->not->toBeNull()
        ->and($copy->settings['logo_path'])->toStartWith("studio/{$second->id}/templates/assets/")->toEndWith('.jpg')
        ->and(app(StudioStorage::class)->exists($copy->settings['logo_path']))->toBeTrue();
});

it('is for Formy staff only, and only for the customer\'s own workspaces', function () {
    [$customer, [$workspace], $gone] = studioSetupCustomer();
    $stranger = User::factory()->create();

    $this->actingAs($stranger)->getJson("/admin/enterprise/customers/btl/studio/workspaces/{$workspace->id}/profile")->assertStatus(403);
    $this->actingAs($stranger)->postJson('/admin/enterprise/customers/btl/studio/profile/apply', ['source_workspace_id' => $workspace->id])->assertStatus(403);

    $admin = studioSetupStaff();
    $other = Workspace::factory()->create();
    $this->actingAs($admin)->getJson("/admin/enterprise/customers/btl/studio/workspaces/{$other->id}/profile")->assertNotFound();
    $this->actingAs($admin)->getJson("/admin/enterprise/customers/btl/studio/workspaces/{$gone->id}/profile")->assertNotFound();
    $this->actingAs($admin)->getJson("/admin/enterprise/customers/btl/studio/workspaces/{$workspace->id}/profile")
        ->assertOk()
        ->assertJsonPath('data.workspace_id', $workspace->id)
        ->assertJsonPath('data.logos', array_keys(StudioProfile::LOGOS))
        ->assertJsonPath('data.profile.logo', null)
        ->assertJsonPath('data.equivalents', []);
});

it('sets a workspace profile with its emblem, audited on both trails', function () {
    [$customer, [$workspace]] = studioSetupCustomer();
    $admin = studioSetupStaff();
    $pairs = [['he' => 'המוסד לביטוח לאומי', 'ar' => 'مؤسسة التأمين الوطني']];
    app(StudioProfile::class)->put($workspace, ['equivalents' => $pairs]);

    $this->actingAs($admin)->putJson("/admin/enterprise/customers/btl/studio/workspaces/{$workspace->id}/profile", [
        'examples' => ['אילו טפסים מזכירים פקס?'],
        'logo' => 'builtin:btl_emblem',
        'logo_alt_he' => 'סמל המוסד לביטוח לאומי',
    ])->assertOk()
        ->assertJsonPath('data.profile.logo', 'builtin:btl_emblem')
        ->assertJsonPath('data.profile.logo_alt_he', 'סמל המוסד לביטוח לאומי')
        ->assertJsonPath('data.profile.examples', ['אילו טפסים מזכירים פקס?'])
        // The names in Hebrew and Arabic are set from the command line: shown, and kept by a save here.
        ->assertJsonPath('data.equivalents', $pairs);

    expect(app(StudioProfile::class)->logo($workspace))->toMatchArray(['alt_he' => 'סמל המוסד לביטוח לאומי'])
        ->and(app(StudioProfile::class)->equivalents($workspace))->toBe($pairs);

    $this->actingAs($admin)->putJson("/admin/enterprise/customers/btl/studio/workspaces/{$workspace->id}/profile", ['logo' => 'builtin:other'])
        ->assertStatus(422);

    $studio = AdminAuditLog::query()->where('action', StudioAudit::PROFILE_UPDATED)->sole();
    expect($studio->workspace_id)->toBe($workspace->id)
        ->and($studio->meta['fields'])->toBe(['examples', 'logo', 'logo_alt_he'])
        ->and(AdminAuditLog::query()->where('action', 'enterprise.studio.profile')->sole()->meta['workspace_id'])->toBe($workspace->id);
});

it('applies one workspace\'s profile to the customer\'s other linked workspaces', function () {
    [$customer, [$source, $second, $third], $gone] = studioSetupCustomer();
    $admin = studioSetupStaff();
    StudioFakes::btlProfile($source);
    app(StudioProfile::class)->put($third, ['terms' => ['מילה ישנה']]);

    $this->actingAs($admin)->postJson('/admin/enterprise/customers/btl/studio/profile/apply', ['source_workspace_id' => $source->id])
        ->assertOk()
        ->assertJsonPath('data.changed_workspace_ids', [$second->id, $third->id]);

    // The same profile, whatever order the settings keep its keys in: its names in Hebrew and Arabic too.
    $profile = app(StudioProfile::class)->get($source);
    expect($profile)->toHaveKey('equivalents')
        ->and(app(StudioProfile::class)->equivalents($source))->not->toBe([])
        ->and(app(StudioProfile::class)->get($second))->toEqual($profile)
        ->and(app(StudioProfile::class)->get($third))->toEqual($profile)
        ->and(app(StudioProfile::class)->get($gone))->toBe([]);

    expect(AdminAuditLog::query()->where('action', StudioAudit::PROFILE_UPDATED)->pluck('workspace_id')->sort()->values()->all())
        ->toBe([$second->id, $third->id])
        ->and(AdminAuditLog::query()->where('action', 'enterprise.studio.profile_applied')->sole()->meta['workspace_ids'])
        ->toBe([$second->id, $third->id]);

    // The editor shows the copied names too.
    $this->actingAs($admin)->getJson("/admin/enterprise/customers/btl/studio/workspaces/{$second->id}/profile")
        ->assertOk()
        ->assertJsonPath('data.equivalents', app(StudioProfile::class)->equivalents($source));

    // A workspace not linked to the customer is not a source.
    $this->actingAs($admin)->postJson('/admin/enterprise/customers/btl/studio/profile/apply', ['source_workspace_id' => $gone->id])
        ->assertNotFound();
});

it('copies the house template to every linked workspace, its logo with it, and copies again in place', function () {
    [$customer, [$source, $second, $third], $gone] = studioSetupCustomer();
    $admin = studioSetupStaff();
    $template = studioSetupQuickTemplate($source);
    // The second already has its own default.
    StudioTemplate::query()->create(['workspace_id' => $second->id, 'name' => 'תבנית כללית', 'settings' => [], 'is_default' => true, 'kind' => StudioTemplate::KIND_FORMY]);

    $this->actingAs($admin)->getJson("/admin/enterprise/customers/btl/studio/workspaces/{$source->id}/templates")
        ->assertOk()
        ->assertJsonPath('data.0.id', $template->id)
        ->assertJsonPath('data.0.kind', 'quick');

    $this->actingAs($admin)->postJson('/admin/enterprise/customers/btl/studio/templates/copy', [
        'source_workspace_id' => $source->id,
        'template_id' => $template->id,
    ])->assertOk()->assertJsonPath('data', [
        ['workspace_id' => $source->id, 'outcome' => 'source'],
        ['workspace_id' => $second->id, 'outcome' => 'created'],
        ['workspace_id' => $third->id, 'outcome' => 'created'],
    ]);

    $copy = StudioTemplate::forWorkspace($second)->where('name', 'תבנית הבית')->sole();
    $assetId = StudioTemplates::assetId($template->settings['logo_path']);
    expect($copy->settings['logo_path'])->toBe(StudioTemplates::assetFile($second->id, $assetId, 'png'))
        ->and(app(StudioStorage::class)->exists($copy->settings['logo_path']))->toBeTrue()
        ->and($copy->settings['org_name'])->toBe('המוסד לביטוח לאומי')
        // The second keeps its own default; the third had none, so the copy is it.
        ->and($copy->is_default)->toBeFalse()
        ->and(StudioTemplate::forWorkspace($third)->sole()->is_default)->toBeTrue()
        ->and(StudioTemplate::forWorkspace($gone)->count())->toBe(0);

    // The copy stays editable where it landed: its logo is that workspace's own asset.
    $settings = app(StudioTemplates::class)->settingsFromFields($second, ['logo_asset_id' => $assetId], (array) $copy->settings);
    expect($settings['logo_path'])->toBe($copy->settings['logo_path']);

    // Again, as the default: the same copy, updated, now the default everywhere.
    $template->forceFill(['settings' => ['org_name' => 'הביטוח הלאומי'] + $template->settings])->save();
    $this->actingAs($admin)->postJson('/admin/enterprise/customers/btl/studio/templates/copy', [
        'source_workspace_id' => $source->id,
        'template_id' => $template->id,
        'make_default' => true,
    ])->assertOk()->assertJsonPath('data.1', ['workspace_id' => $second->id, 'outcome' => 'updated']);

    expect(StudioTemplate::forWorkspace($second)->where('name', 'תבנית הבית')->sole()->settings['org_name'])->toBe('הביטוח הלאומי')
        ->and(StudioTemplate::forWorkspace($second)->where('is_default', true)->sole()->name)->toBe('תבנית הבית')
        ->and(StudioTemplate::forWorkspace($source)->where('is_default', true)->sole()->id)->toBe($template->id)
        ->and(StudioTemplate::forWorkspace($third)->count())->toBe(1);

    $trail = AdminAuditLog::query()->where('action', StudioAudit::TEMPLATE_SAVED)->where('workspace_id', $second->id)->get();
    expect($trail)->toHaveCount(2)
        ->and($trail->first()->actor_id)->toBe($admin->id)
        ->and($trail->first()->meta['change'])->toBe('copied')
        ->and(AdminAuditLog::query()->where('action', 'enterprise.studio.template_copied')->count())->toBe(2);
});

it('skips a workspace that has no room for another template', function () {
    [$customer, [$source, $second]] = studioSetupCustomer();
    $admin = studioSetupStaff();
    $template = studioSetupQuickTemplate($source);
    foreach (range(1, StudioTemplates::MAX_TEMPLATES) as $index) {
        StudioTemplate::query()->create(['workspace_id' => $second->id, 'name' => "תבנית {$index}", 'settings' => [], 'is_default' => $index === 1]);
    }

    $this->actingAs($admin)->postJson('/admin/enterprise/customers/btl/studio/templates/copy', [
        'source_workspace_id' => $source->id,
        'template_id' => $template->id,
    ])->assertOk()->assertJsonPath('data.1', ['workspace_id' => $second->id, 'outcome' => 'full']);

    expect(StudioTemplate::forWorkspace($second)->count())->toBe(StudioTemplates::MAX_TEMPLATES);
});
