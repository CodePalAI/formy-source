<?php

use App\Models\BulkSend;
use App\Models\Contact;
use App\Models\ContactGroup;
use App\Models\Forms\Form;

describe('Workspace admin-only endpoints', function () {
    it('forbids non-admin users from updating custom domains', function () {
        $owner = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($owner);

        // Create a non-admin member
        $viewer = $this->createUser();
        $viewer->workspaces()->sync([$workspace->id => ['role' => 'user']], false);
        $this->actingAs($viewer, 'api');

        $this->putJson(route('open.workspaces.save-custom-domains', $workspace), [
            'custom_domains' => ['example.com']
        ])->assertStatus(403);
    });

    it('allows admins to update custom domains', function () {
        $owner = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($owner);

        $this->putJson(route('open.workspaces.save-custom-domains', $workspace), [
            'custom_domains' => ['example.com']
        ])->assertSuccessful();
    });

    it('forbids non-admin users from updating email settings', function () {
        $owner = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($owner);

        $viewer = $this->createUser();
        $viewer->workspaces()->sync([$workspace->id => ['role' => 'user']], false);
        $this->actingAs($viewer, 'api');

        $this->putJson(route('open.workspaces.save-email-settings', $workspace), [
            'host' => 'smtp.example.com',
            'port' => '587',
            'username' => 'user',
            'password' => 'secret',
        ])->assertStatus(403);
    });

    it('allows admins to update email settings', function () {
        $owner = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($owner);

        $this->putJson(route('open.workspaces.save-email-settings', $workspace), [
            'host' => 'smtp.example.com',
            'port' => '587',
            'username' => 'user',
            'password' => 'secret',
        ])->assertSuccessful();
    });
});

describe('workspace rename permissions', function () {
    it('forbids a readonly member from renaming the workspace', function () {
        $owner = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($owner);

        $readonly = $this->createUser();
        $readonly->workspaces()->sync([$workspace->id => ['role' => 'readonly']], false);
        $this->actingAs($readonly, 'api');

        $this->putJson(route('open.workspaces.update', $workspace), [
            'name' => 'Renamed By Readonly',
        ])->assertStatus(403);

        expect($workspace->fresh()->name)->not->toBe('Renamed By Readonly');
    });

    it('still allows an admin to rename the workspace', function () {
        $owner = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($owner);

        $this->putJson(route('open.workspaces.update', $workspace), [
            'name' => 'Renamed By Admin',
        ])->assertSuccessful();

        expect($workspace->fresh()->name)->toBe('Renamed By Admin');
    });

    it('lets the owner and an admin member rename and re-icon the workspace', function () {
        $owner = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($owner);

        $this->putJson(route('open.workspaces.update', $workspace), [
            'name' => 'Renamed By Owner',
            'emoji' => '🧾',
        ])->assertSuccessful();

        expect($workspace->fresh())->name->toBe('Renamed By Owner')->icon->toBe('🧾');

        $admin = $this->createUser();
        $admin->workspaces()->sync([$workspace->id => ['role' => 'admin']], false);
        $this->actingAs($admin, 'api');

        $this->putJson(route('open.workspaces.update', $workspace), [
            'name' => 'Renamed By Admin Member',
            'emoji' => '📋',
        ])->assertSuccessful();

        expect($workspace->fresh())->name->toBe('Renamed By Admin Member')->icon->toBe('📋');
    });

    it('gives a moderator no bypass: member access stays, non-member access is refused', function () {
        config(['opnform.moderator_emails' => ['moderator@example.test']]);
        $owner = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($owner);
        $otherOwner = $this->createUser();
        $otherWorkspace = $this->createUserWorkspace($otherOwner);

        $moderator = $this->createUser(['email' => 'moderator@example.test']);
        $moderator->workspaces()->sync([$workspace->id => ['role' => 'user']], false);
        expect($moderator->fresh()->moderator)->toBeTrue();
        $this->actingAs($moderator->fresh(), 'api');

        $this->putJson(route('open.workspaces.update', $workspace), [
            'name' => 'Renamed By Moderator Member',
        ])->assertSuccessful();
        $this->putJson(route('open.workspaces.update', $otherWorkspace), [
            'name' => 'Renamed By Moderator Outsider',
        ])->assertStatus(403);

        expect($workspace->fresh()->name)->toBe('Renamed By Moderator Member')
            ->and($otherWorkspace->fresh()->name)->not->toBe('Renamed By Moderator Outsider');
    });

    it('allows a member with the user role to rename the workspace', function () {
        $owner = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($owner);

        $member = $this->createUser();
        $member->workspaces()->sync([$workspace->id => ['role' => 'user']], false);
        $this->actingAs($member, 'api');

        $this->putJson(route('open.workspaces.update', $workspace), [
            'name' => 'Renamed By Member',
        ])->assertSuccessful();

        expect($workspace->fresh()->name)->toBe('Renamed By Member');
    });

    it('forbids a signed-in non-member from renaming or re-iconing the workspace', function () {
        $owner = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($owner);
        $workspace->forceFill(['name' => 'Owner Workspace', 'icon' => '🏢'])->save();

        $outsider = $this->createUser();
        $this->actingAs($outsider, 'api');

        $response = $this->putJson(route('open.workspaces.update', $workspace), [
            'name' => 'Renamed By Outsider',
            'emoji' => '🎣',
        ])->assertStatus(403);

        $body = json_encode($response->json(), JSON_UNESCAPED_UNICODE);
        expect($body)->not->toContain('Owner Workspace')
            ->and($body)->not->toContain('🏢')
            ->and($response->json())->not->toHaveKey('workspace')
            ->and($response->json())->not->toHaveKey('data');

        $fresh = $workspace->fresh();
        expect($fresh->name)->toBe('Owner Workspace')
            ->and($fresh->icon)->toBe('🏢');
    });
});

describe('workspace-scoped writes by a non-member', function () {
    it('refuses contact, contact-group and bulk-send writes without returning contact data', function () {
        $owner = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($owner);
        $contact = Contact::factory()->create([
            'workspace_id' => $workspace->id,
            'email' => 'dana@example.com',
            'name' => 'דנה כהן',
            'phone' => '+972522345678',
        ]);

        $outsider = $this->createUser();
        $this->actingAs($outsider, 'api');

        $responses = [
            $this->postJson(route('open.workspaces.contacts.store', $workspace->id), [
                'email' => 'dana@example.com',
                'name' => 'Overwritten',
            ]),
            $this->putJson(route('open.workspaces.contacts.update', [$workspace->id, $contact->id]), [
                'name' => 'Overwritten',
            ]),
            $this->deleteJson(route('open.workspaces.contacts.destroy', [$workspace->id, $contact->id])),
            $this->postJson(route('open.workspaces.contact-groups.store', $workspace->id), [
                'name' => 'Injected group',
            ]),
            $this->postJson(route('open.workspaces.bulk-sends.store', $workspace->id), []),
        ];

        foreach ($responses as $response) {
            $response->assertStatus(403);
            $body = json_encode($response->json(), JSON_UNESCAPED_UNICODE);
            expect($body)->not->toContain('dana@example.com')
                ->and($body)->not->toContain('דנה כהן')
                ->and($body)->not->toContain('+972522345678');
        }

        expect(Contact::where('workspace_id', $workspace->id)->pluck('name')->all())->toBe(['דנה כהן'])
            ->and(ContactGroup::where('workspace_id', $workspace->id)->count())->toBe(0)
            ->and(BulkSend::where('workspace_id', $workspace->id)->count())->toBe(0);
    });
});

describe('form creation membership', function () {
    it('lets only writable members create forms in a workspace', function () {
        $owner = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($owner);

        $member = $this->createUser();
        $member->workspaces()->sync([$workspace->id => ['role' => 'user']], false);
        $readonly = $this->createUser();
        $readonly->workspaces()->sync([$workspace->id => ['role' => 'readonly']], false);
        $outsider = $this->createUser();

        $workspace = $workspace->fresh();
        expect($owner->fresh()->can('create', [Form::class, $workspace]))->toBeTrue()
            ->and($member->fresh()->can('create', [Form::class, $workspace]))->toBeTrue()
            ->and($readonly->fresh()->can('create', [Form::class, $workspace]))->toBeFalse()
            ->and($outsider->fresh()->can('create', [Form::class, $workspace]))->toBeFalse();
    });
});
