<?php

use App\Models\Email\EmailAutomationRun;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Email\EmailAudienceResolver;
use App\Service\Email\EmailConditionRegistry;
use App\Service\Email\Recovery\RecoveryStage;
use App\Service\Email\Recovery\RecoveryStateResolver;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;

/*
 * Lifecycle mail reads "has a form" the way the admin user list does: a draft
 * the editor kept by itself when a template was opened, and nobody touched
 * since, is not a form the person built.
 */

beforeEach(function () {
    Config::set('opnform.admin_emails', ['authored-admin@example.com']);
});

function onlyAutoKeptDraft(User $user, $test): Form
{
    $form = $test->createForm($user, $test->createUserWorkspace($user), ['visibility' => 'draft']);
    DB::table('forms')->where('id', $form->id)->update(['auto_kept_at' => now()]);

    return $form->fresh();
}

it('keeps someone with only an untouched kept draft in the no-form recovery stage', function () {
    $user = User::factory()->create(['email_verified_at' => now()->subDay()]);
    onlyAutoKeptDraft($user, $this);

    $state = app(RecoveryStateResolver::class)->resolve($user);

    expect($state->stage)->toBe(RecoveryStage::NoForm);

    DB::table('forms')->where('creator_id', $user->id)->update(['auto_kept_at' => null]);
    expect(app(RecoveryStateResolver::class)->resolve($user)->stage)->toBe(RecoveryStage::DraftForm);
});

it('counts only authored forms in the forms-count audience filter', function () {
    $looker = User::factory()->create();
    onlyAutoKeptDraft($looker, $this);
    $author = User::factory()->create();
    $this->createForm($author, $this->createUserWorkspace($author));

    $none = app(EmailAudienceResolver::class)
        ->resolve(['all' => [['key' => 'forms_count', 'value' => ['max' => 0]]]])->pluck('users.id');
    $some = app(EmailAudienceResolver::class)
        ->resolve(['all' => [['key' => 'forms_count', 'value' => ['min' => 1]]]])->pluck('users.id');

    expect($none->all())->toContain($looker->id)->not->toContain($author->id)
        ->and($some->all())->toContain($author->id)->not->toContain($looker->id);
});

it('still reads an account with only an untouched kept draft as having no form', function () {
    $user = User::factory()->create();
    onlyAutoKeptDraft($user, $this);
    $run = new EmailAutomationRun();
    $run->setRelation('user', $user);
    $run->setRelation('subject', $user);

    expect(app(EmailConditionRegistry::class)->evaluate('user.still_has_no_forms', $run))->toBeTrue();

    DB::table('forms')->where('creator_id', $user->id)->update(['auto_kept_at' => null]);
    expect(app(EmailConditionRegistry::class)->evaluate('user.still_has_no_forms', $run))->toBeFalse();
});
