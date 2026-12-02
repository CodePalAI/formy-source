<?php

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailSuppression;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\EmailResender;
use Illuminate\Support\Facades\Config;

beforeEach(function () {
    Config::set('opnform.admin_emails', ['resend-admin@example.com']);
    Config::set('opnform.moderator_emails', ['resend-admin@example.com']);
});

function resendAdmin(): User
{
    return User::factory()->create(['email' => 'resend-admin@example.com']);
}

/**
 * Resending is the one admin action whose cost lands in somebody else's inbox,
 * so most of this file is about the cases where it must refuse.
 */
function resendableTemplate(array $overrides = [], string $subject = 'שלום {{ user.first_name }}'): EmailTemplate
{
    return EmailTemplate::factory()->create(array_merge([
        'key' => 'lifecycle.resendable',
        'category' => EmailMessage::CATEGORY_TRANSACTIONAL,
        'status' => EmailTemplate::STATUS_ACTIVE,
        'default_locale' => 'he',
        'content' => ['he' => [
            'subject' => $subject,
            'preheader' => '',
            'blocks' => [['type' => 'paragraph', 'text' => 'גוף ההודעה.']],
        ]],
    ], $overrides));
}

function ledgerRow(User $user, EmailTemplate $template, array $overrides = []): EmailMessage
{
    return EmailMessage::factory()->create(array_merge([
        'template_key' => $template->key,
        'category' => $template->category,
        'status' => EmailMessage::STATUS_BOUNCED,
        'to_email' => $user->email,
        'user_id' => $user->id,
        'locale' => 'he',
    ], $overrides));
}

it('sends the email again as a new message, leaving the original alone', function () {
    $user = User::factory()->create();
    $template = resendableTemplate();
    $original = ledgerRow($user, $template);

    $result = app(EmailResender::class)->resend($original, $user);

    expect($result['ok'])->toBeTrue();

    $copy = EmailMessage::query()->where('id', '!=', $original->id)->latest('id')->first();

    expect($copy)->not->toBeNull()
        ->and($copy->to_email)->toBe($user->email)
        ->and($copy->template_key)->toBe($template->key)
        ->and($copy->metadata['resend_of'] ?? null)->toBe($original->uuid);

    // The original keeps the history that made somebody click resend.
    expect($original->fresh()->status)->toBe(EmailMessage::STATUS_BOUNCED);
});

it('counts resends on the original so the limit cannot be walked past', function () {
    $user = User::factory()->create();
    $template = resendableTemplate();
    $original = ledgerRow($user, $template);
    $resender = app(EmailResender::class);

    config()->set('email.resend.max_per_message', 2);

    expect($resender->resend($original)['ok'])->toBeTrue()
        ->and($resender->resend($original->fresh())['ok'])->toBeTrue();

    $blocked = $resender->resend($original->fresh());

    expect($blocked['ok'])->toBeFalse()
        ->and($blocked['reason'])->toBe(EmailResender::REASON_LIMIT);
});

it('counts a resend of a resend against the same limit', function () {
    $user = User::factory()->create();
    $template = resendableTemplate();
    $original = ledgerRow($user, $template);
    $resender = app(EmailResender::class);

    config()->set('email.resend.max_per_message', 1);

    expect($resender->resend($original)['ok'])->toBeTrue();

    $copy = EmailMessage::query()->where('id', '!=', $original->id)->latest('id')->first();

    // Clicking resend on the copy must not reset the counter. Otherwise the cap
    // is one click of indirection away from being no cap at all.
    $again = $resender->resend($copy);

    expect($again['ok'])->toBeFalse()
        ->and($again['reason'])->toBe(EmailResender::REASON_LIMIT);
});

it('refuses to resend to a suppressed address', function () {
    $user = User::factory()->create();
    $template = resendableTemplate(['category' => EmailMessage::CATEGORY_LIFECYCLE]);
    $original = ledgerRow($user, $template, ['category' => EmailMessage::CATEGORY_LIFECYCLE]);

    EmailSuppression::query()->create([
        'email' => $user->email,
        'reason' => EmailSuppression::REASON_UNSUBSCRIBE,
        'scope' => EmailMessage::CATEGORY_LIFECYCLE,
    ]);

    $result = app(EmailResender::class)->resend($original);

    expect($result['ok'])->toBeFalse()
        ->and($result['reason'])->toBe(EmailResender::REASON_BLOCKED);
});

it('refuses when the template is no longer active', function () {
    $user = User::factory()->create();
    $template = resendableTemplate(['status' => EmailTemplate::STATUS_ARCHIVED]);
    $original = ledgerRow($user, $template);

    expect(app(EmailResender::class)->resend($original)['reason'])
        ->toBe(EmailResender::REASON_TEMPLATE_INACTIVE);
});

it('refuses when the row came from a Mailable rather than a template', function () {
    $user = User::factory()->create();
    $original = EmailMessage::factory()->create([
        'template_key' => null,
        'mailable_class' => 'App\\Mail\\SomeLegacyMail',
        'to_email' => $user->email,
        'user_id' => $user->id,
    ]);

    expect(app(EmailResender::class)->resend($original)['reason'])
        ->toBe(EmailResender::REASON_NOT_TEMPLATED);
});

it('refuses to resend a shadow row, which was deliberately never sent', function () {
    $user = User::factory()->create();
    $template = resendableTemplate();
    $original = ledgerRow($user, $template, ['status' => EmailMessage::STATUS_SHADOW]);

    expect(app(EmailResender::class)->resend($original)['reason'])
        ->toBe(EmailResender::REASON_NEVER_SENT);
});

it('refuses when the template needs data the context can no longer supply', function () {
    $user = User::factory()->create();
    $template = resendableTemplate(['key' => 'lifecycle.invoice'], 'החשבונית שלך על {{ subscription.amount }}');
    $original = ledgerRow($user, $template);

    // Sending this now would produce "your invoice for  is overdue".
    $result = app(EmailResender::class)->resend($original);

    expect($result['ok'])->toBeFalse()
        ->and($result['reason'])->toBe(EmailResender::REASON_CONTEXT_LOST)
        ->and($result['missing'])->toContain('subscription.amount');
});

it('reuses the run context so a journey email says what it said the first time', function () {
    $user = User::factory()->create();
    $template = resendableTemplate(['key' => 'lifecycle.with-form'], 'הטופס {{ form.title }}');

    $automation = EmailAutomation::factory()->create([
        'key' => 'resend.journey',
        'trigger_event' => 'user.registered',
    ]);

    $run = EmailAutomationRun::factory()->for($automation, 'automation')->create([
        'user_id' => $user->id,
        'email' => $user->email,
        'context' => ['form' => ['title' => 'סקר שביעות רצון']],
    ]);

    $original = ledgerRow($user, $template, ['email_automation_run_id' => $run->id]);

    $result = app(EmailResender::class)->resend($original);

    expect($result['ok'])->toBeTrue();

    $copy = EmailMessage::query()->where('id', '!=', $original->id)->latest('id')->first();

    expect($copy->subject)->toContain('סקר שביעות רצון');
});

it('does not treat the mailer globals as missing context', function () {
    $user = User::factory()->create();
    $template = resendableTemplate(['key' => 'lifecycle.globals'], 'ברוכים הבאים ל{{ app.name }}');
    $original = ledgerRow($user, $template);

    // `app.*` is added by TemplateMailer at send time. Counting it as missing
    // would block every resend in the system.
    expect(app(EmailResender::class)->resend($original)['ok'])->toBeTrue();
});

it('exposes the verdict on the message detail endpoint', function () {
    $admin = resendAdmin();
    $user = User::factory()->create();
    $template = resendableTemplate();
    $original = ledgerRow($user, $template);

    $this->actingAs($admin)
        ->getJson('/admin/emails/'.$original->uuid)
        ->assertOk()
        ->assertJsonPath('resend.can', true)
        ->assertJsonPath('resend.count', 0)
        ->assertJsonPath('related.template.key', $template->key);
});

it('resends through the admin endpoint and records an audit entry', function () {
    $admin = resendAdmin();
    $user = User::factory()->create();
    $template = resendableTemplate();
    $original = ledgerRow($user, $template);

    $this->actingAs($admin)
        ->postJson('/admin/emails/'.$original->uuid.'/resend')
        ->assertOk()
        ->assertJsonPath('resend.count', 1);

    expect(EmailMessage::query()->count())->toBe(2);

    $this->assertDatabaseHas('admin_audit_logs', [
        'action' => 'email.message.resent',
        'target_id' => $original->uuid,
    ]);
});

it('explains the refusal in Hebrew rather than returning a bare code', function () {
    $admin = resendAdmin();
    $user = User::factory()->create();
    $template = resendableTemplate(['status' => EmailTemplate::STATUS_DRAFT]);
    $original = ledgerRow($user, $template);

    $this->actingAs($admin)
        ->postJson('/admin/emails/'.$original->uuid.'/resend')
        ->assertStatus(422)
        ->assertJsonPath('reason', EmailResender::REASON_TEMPLATE_INACTIVE)
        ->assertJsonStructure(['message', 'reason', 'missing']);
});

it('retries a failed run from the step that failed, not from the start', function () {
    $admin = resendAdmin();
    $user = User::factory()->create();
    $template = resendableTemplate();

    $automation = EmailAutomation::factory()->create([
        'key' => 'retry.journey',
        'trigger_event' => 'user.registered',
        'status' => EmailAutomation::STATUS_ACTIVE,
    ]);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 1]);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 2]);

    $run = EmailAutomationRun::factory()->for($automation, 'automation')->create([
        'user_id' => $user->id,
        'email' => $user->email,
        'status' => EmailAutomationRun::STATUS_FAILED,
        'current_position' => 2,
        'exit_reason' => 'template_unavailable:lifecycle.resendable',
        'completed_at' => now(),
        'next_run_at' => null,
    ]);

    $this->actingAs($admin)
        ->postJson('/admin/email-automations/'.$automation->uuid.'/runs/'.$run->id.'/retry')
        ->assertOk()
        ->assertJsonPath('status', EmailAutomationRun::STATUS_ACTIVE)
        // Rewinding to the start would re-send step 1 to somebody who got it.
        ->assertJsonPath('current_position', 2);

    $run->refresh();

    expect($run->exit_reason)->toBeNull()
        ->and($run->completed_at)->toBeNull()
        ->and($run->next_run_at)->not->toBeNull();
});

it('refuses to retry a run that did not fail', function () {
    $admin = resendAdmin();
    $automation = EmailAutomation::factory()->create([
        'key' => 'retry.completed',
        'trigger_event' => 'user.registered',
    ]);

    $run = EmailAutomationRun::factory()->for($automation, 'automation')->create([
        'user_id' => User::factory()->create()->id,
        'status' => EmailAutomationRun::STATUS_COMPLETED,
    ]);

    $this->actingAs($admin)
        ->postJson('/admin/email-automations/'.$automation->uuid.'/runs/'.$run->id.'/retry')
        ->assertStatus(422);
});
