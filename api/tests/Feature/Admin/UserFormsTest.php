<?php

namespace Tests\Feature\Admin;

use App\Models\User;
use Illuminate\Support\Facades\Config;

function moderatorUser(): User
{
    Config::set('opnform.moderator_emails', ['mod@example.com']);
    return User::factory()->create(['email' => 'mod@example.com']);
}

it('rejects unauthenticated calls to the user forms endpoint', function () {
    $owner = User::factory()->create();

    $this->getJson('/moderator/forms/' . $owner->id . '/forms')->assertStatus(401);
});

it('rejects non-moderators from the user forms endpoint', function () {
    Config::set('opnform.moderator_emails', ['mod@example.com']);
    $owner = User::factory()->create();

    $this->actingAs($owner)
        ->getJson('/moderator/forms/' . $owner->id . '/forms')
        ->assertStatus(403);
});

it('lists the active forms of a user for moderators', function () {
    $moderator = moderatorUser();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    $form = $this->createForm($owner, $workspace, [
        'title' => 'Live form',
        'visibility' => 'public',
    ]);

    $payload = $this->actingAs($moderator)
        ->getJson('/moderator/forms/' . $owner->id . '/forms')
        ->assertSuccessful()
        ->json('forms');

    expect($payload)->toHaveCount(1);
    expect($payload[0]['id'])->toBe($form->id);
    expect($payload[0]['slug'])->toBe($form->slug);
    expect($payload[0]['title'])->toBe('Live form');
    expect($payload[0]['visibility'])->toBe('public');
    expect($payload[0]['workspace'])->toBe($workspace->name);
    expect($payload[0]['created_by'])->toBe($owner->email);
    expect($payload[0]['submissions_count'])->toBe(0);
    expect($payload[0]['created_at'])->not->toBeNull();
});

it('excludes trashed forms from the user forms endpoint', function () {
    $moderator = moderatorUser();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    $this->createForm($owner, $workspace, ['title' => 'Live form']);
    $trashed = $this->createForm($owner, $workspace, ['title' => 'Trashed form']);
    $trashed->delete();

    $payload = $this->actingAs($moderator)
        ->getJson('/moderator/forms/' . $owner->id . '/forms')
        ->assertSuccessful()
        ->json('forms');

    expect($payload)->toHaveCount(1);
    expect($payload[0]['title'])->toBe('Live form');
});

it('includes workspace forms created by another member', function () {
    $moderator = moderatorUser();
    $owner = User::factory()->create();
    $teammate = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $workspace->users()->sync([$teammate->id => ['role' => 'admin']], false);

    $this->createForm($teammate, $workspace, ['title' => 'Teammate form']);

    $payload = $this->actingAs($moderator)
        ->getJson('/moderator/forms/' . $owner->id . '/forms')
        ->assertSuccessful()
        ->json('forms');

    expect($payload)->toHaveCount(1);
    expect($payload[0]['title'])->toBe('Teammate form');
    expect($payload[0]['created_by'])->toBe($teammate->email);
});

it('excludes forms belonging to other users', function () {
    $moderator = moderatorUser();
    $owner = User::factory()->create();
    $this->createUserWorkspace($owner);

    $stranger = User::factory()->create();
    $strangerWorkspace = $this->createUserWorkspace($stranger);
    $this->createForm($stranger, $strangerWorkspace, ['title' => 'Someone else form']);

    $payload = $this->actingAs($moderator)
        ->getJson('/moderator/forms/' . $owner->id . '/forms')
        ->assertSuccessful()
        ->json('forms');

    expect($payload)->toBeEmpty();
});
