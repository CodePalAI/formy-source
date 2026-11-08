<?php

use App\Mail\Email\RenderedTemplateMail;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Mail;

beforeEach(function () {
    Config::set('opnform.admin_emails', ['template-admin@example.com']);
    Config::set('opnform.moderator_emails', ['template-admin@example.com']);
});

function templateAdmin(): User
{
    return User::factory()->create(['email' => 'template-admin@example.com']);
}

it('refuses templates to a non-admin and to an anonymous caller', function () {
    $this->getJson('/admin/email-templates')->assertUnauthorized();

    $this->actingAs(User::factory()->create())
        ->getJson('/admin/email-templates')
        ->assertForbidden();
});

it('lists templates most recently edited first, without their bodies', function () {
    $admin = templateAdmin();

    EmailTemplate::factory()->create(['name' => 'ישן', 'updated_at' => now()->subDay()]);
    EmailTemplate::factory()->create(['name' => 'חדש', 'updated_at' => now()]);

    $response = $this->actingAs($admin)->getJson('/admin/email-templates')->assertOk();

    expect($response->json('data.*.name'))->toBe(['חדש', 'ישן']);
    // The list renders a table; shipping every locale's blocks to draw it would
    // make this the largest payload in the backoffice.
    expect($response->json('data.0'))->not->toHaveKey('content');
});

it('returns the body, the trigger variables and sample data on show', function () {
    $template = EmailTemplate::factory()->create();

    $response = $this->actingAs(templateAdmin())
        ->getJson('/admin/email-templates/'.$template->uuid)
        ->assertOk();

    expect($response->json('content.he.subject'))->toBe('שלום {{ user.first_name }}')
        ->and($response->json('variables'))->toHaveKey('user.first_name')
        ->and($response->json('sample_data.user.first_name'))->not->toBeNull();
});

it('filters by search term, status and category', function () {
    $admin = templateAdmin();

    EmailTemplate::factory()->create(['name' => 'תזכורת הפעלה', 'key' => 'lifecycle.activation']);
    EmailTemplate::factory()->active()->transactional()->create(['name' => 'תשלום נכשל']);

    // Encoded rather than inlined: a raw UTF-8 query string does not survive
    // the test client's request building.
    $search = '/admin/email-templates?'.http_build_query(['q' => 'הפעלה']);

    expect($this->actingAs($admin)->getJson($search)->json('data.*.key'))
        ->toBe(['lifecycle.activation']);

    expect($this->actingAs($admin)->getJson('/admin/email-templates?status=active')->json('data.*.name'))
        ->toBe(['תשלום נכשל']);

    expect($this->actingAs($admin)->getJson('/admin/email-templates?category=transactional')->json('data.*.name'))
        ->toBe(['תשלום נכשל']);
});

it('creates a template as a draft and records the first version', function () {
    $response = $this->actingAs(templateAdmin())
        ->postJson('/admin/email-templates', [
            'key' => 'lifecycle.welcome',
            'name' => 'ברוכים הבאים',
            'category' => EmailMessage::CATEGORY_LIFECYCLE,
            'trigger_key' => 'user.registered',
            'content' => ['he' => [
                'subject' => 'שלום {{ user.first_name }}',
                'blocks' => [['type' => 'paragraph', 'text' => 'ברוך הבא. {{ unsubscribe_url }}']],
            ]],
        ])
        ->assertCreated();

    // New content is never live on arrival, however valid it is.
    expect($response->json('status'))->toBe(EmailTemplate::STATUS_DRAFT)
        ->and($response->json('version'))->toBe(1);

    expect(EmailTemplate::where('key', 'lifecycle.welcome')->first()->versions()->count())->toBe(1);
});

it('rejects a duplicate key and a key that is not a slug', function () {
    $admin = templateAdmin();
    EmailTemplate::factory()->create(['key' => 'lifecycle.taken']);

    $payload = [
        'name' => 'שם',
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'content' => ['he' => ['subject' => 'נושא', 'blocks' => []]],
    ];

    $this->actingAs($admin)
        ->postJson('/admin/email-templates', $payload + ['key' => 'lifecycle.taken'])
        ->assertJsonValidationErrors('key');

    $this->actingAs($admin)
        ->postJson('/admin/email-templates', $payload + ['key' => 'Lifecycle Welcome!'])
        ->assertJsonValidationErrors('key');
});

it('rejects a trigger that does not exist', function () {
    $this->actingAs(templateAdmin())
        ->postJson('/admin/email-templates', [
            'key' => 'lifecycle.x',
            'name' => 'שם',
            'category' => EmailMessage::CATEGORY_LIFECYCLE,
            'trigger_key' => 'invented.trigger',
            'content' => ['he' => ['subject' => 'נושא', 'blocks' => []]],
        ])
        ->assertJsonValidationErrors('trigger_key');
});

it('snapshots the previous content before overwriting it', function () {
    $template = EmailTemplate::factory()->create();
    $original = $template->content;

    $this->actingAs(templateAdmin())
        ->putJson('/admin/email-templates/'.$template->uuid, [
            'content' => ['he' => ['subject' => 'נושא חדש', 'blocks' => []]],
            'note' => 'שינוי ניסוח',
        ])
        ->assertOk()
        ->assertJsonPath('version', 2);

    // A rollback needs the content as it was, not a diff of what changed.
    $version = $template->versions()->where('version', 1)->first();

    expect($version->content)->toEqual($original)
        ->and($version->note)->toBe('שינוי ניסוח');
});

it('stores validation errors on save without blocking the save', function () {
    $template = EmailTemplate::factory()->create();

    $this->actingAs(templateAdmin())
        ->putJson('/admin/email-templates/'.$template->uuid, [
            'content' => ['he' => [
                'subject' => 'שלום',
                'blocks' => [['type' => 'paragraph', 'text' => '{{ form.title }} {{ unsubscribe_url }}']],
            ]],
        ])
        // Saving a half-written draft must always work.
        ->assertOk()
        ->assertJsonPath('status', EmailTemplate::STATUS_DRAFT);

    expect($template->fresh()->validation_errors)->toHaveKey('he');
});

it('refuses to activate a template with errors', function () {
    $template = EmailTemplate::factory()->create([
        'content' => ['he' => [
            'subject' => 'שלום',
            'blocks' => [['type' => 'paragraph', 'text' => '{{ nonsense.value }}']],
        ]],
    ]);

    $this->actingAs(templateAdmin())
        ->patchJson('/admin/email-templates/'.$template->uuid.'/status', ['status' => 'active'])
        ->assertJsonValidationErrors('status');

    expect($template->fresh()->status)->toBe(EmailTemplate::STATUS_DRAFT);
});

it('activates a clean template', function () {
    $template = EmailTemplate::factory()->create();

    $this->actingAs(templateAdmin())
        ->patchJson('/admin/email-templates/'.$template->uuid.'/status', ['status' => 'active'])
        ->assertOk()
        ->assertJsonPath('status', EmailTemplate::STATUS_ACTIVE);
});

// Otherwise the activation gate only applies to people who use the button.
it('demotes a live template that an edit has broken', function () {
    $template = EmailTemplate::factory()->active()->create();

    $this->actingAs(templateAdmin())
        ->putJson('/admin/email-templates/'.$template->uuid, [
            'content' => ['he' => [
                'subject' => 'שלום',
                'blocks' => [['type' => 'paragraph', 'text' => '{{ form.title }} {{ unsubscribe_url }}']],
            ]],
        ])
        ->assertOk()
        ->assertJsonPath('status', EmailTemplate::STATUS_DRAFT);
});

it('protects system templates from renaming, archiving and deletion', function () {
    $admin = templateAdmin();
    $template = EmailTemplate::factory()->create(['is_system' => true, 'key' => 'system.verify']);

    $this->actingAs($admin)
        ->putJson('/admin/email-templates/'.$template->uuid, ['key' => 'system.renamed'])
        ->assertJsonValidationErrors('key');

    $this->actingAs($admin)
        ->patchJson('/admin/email-templates/'.$template->uuid.'/status', ['status' => 'archived'])
        ->assertJsonValidationErrors('status');

    $this->actingAs($admin)
        ->deleteJson('/admin/email-templates/'.$template->uuid)
        ->assertJsonValidationErrors('uuid');

    expect($template->fresh()->key)->toBe('system.verify');
});

it('soft deletes a normal template and keeps its key reserved', function () {
    $admin = templateAdmin();
    $template = EmailTemplate::factory()->create(['key' => 'lifecycle.gone']);

    $this->actingAs($admin)->deleteJson('/admin/email-templates/'.$template->uuid)->assertOk();

    expect($template->fresh()->trashed())->toBeTrue();

    // The ledger names templates by key, so a reused key would merge a retired
    // email and a new one into the same statistics.
    $this->actingAs($admin)
        ->postJson('/admin/email-templates', [
            'key' => 'lifecycle.gone',
            'name' => 'חדש',
            'category' => EmailMessage::CATEGORY_LIFECYCLE,
            'content' => ['he' => ['subject' => 'נושא', 'blocks' => []]],
        ])
        ->assertJsonValidationErrors('key');
});

it('rolls forward to old content instead of deleting history', function () {
    $admin = templateAdmin();
    $template = EmailTemplate::factory()->create();
    $original = $template->content;

    $this->actingAs($admin)->putJson('/admin/email-templates/'.$template->uuid, [
        'content' => ['he' => ['subject' => 'טעות', 'blocks' => []]],
    ])->assertOk();

    $this->actingAs($admin)
        ->postJson('/admin/email-templates/'.$template->uuid.'/rollback', ['version' => 1])
        ->assertOk()
        ->assertJsonPath('version', 3);

    $fresh = $template->fresh();

    expect($fresh->content)->toEqual($original);
    // The bad version is still in the log, which is what makes the log useful.
    expect($fresh->versions()->pluck('version')->all())->toBe([2, 1]);
});

it('lists version history with its authors', function () {
    $admin = templateAdmin();
    $template = EmailTemplate::factory()->create();

    $this->actingAs($admin)->putJson('/admin/email-templates/'.$template->uuid, [
        'content' => ['he' => ['subject' => 'נושא', 'blocks' => []]],
        'note' => 'תיקון',
    ])->assertOk();

    $versions = $this->actingAs($admin)
        ->getJson('/admin/email-templates/'.$template->uuid.'/versions')
        ->assertOk()
        ->json('versions');

    expect($versions[0]['note'])->toBe('תיקון')
        ->and($versions[0]['author'])->toBe($admin->name);
});

it('previews unsaved blocks', function () {
    $response = $this->actingAs(templateAdmin())
        ->postJson('/admin/email-templates/preview', [
            'subject' => 'שלום {{ user.first_name }}',
            'preheader' => 'תצוגה מקדימה',
            'blocks' => [['type' => 'heading', 'text' => 'כותרת {{ app.name }}']],
            'trigger_key' => 'user.registered',
            'locale' => 'he',
        ])
        ->assertOk();

    expect($response->json('subject'))->toBe('שלום תומר')
        ->and($response->json('html'))->toContain('dir="rtl"')
        ->and($response->json('html'))->toContain('תצוגה מקדימה');
});

it('previews in ltr for a latin locale', function () {
    $html = $this->actingAs(templateAdmin())
        ->postJson('/admin/email-templates/preview', [
            'blocks' => [['type' => 'paragraph', 'text' => 'Hello']],
            'locale' => 'en',
        ])
        ->assertOk()
        ->json('html');

    expect($html)->toContain('dir="ltr"');
});

it('sends a test through the real mail pipeline so it lands in the ledger', function () {
    Mail::fake();
    $template = EmailTemplate::factory()->create();

    $this->actingAs(templateAdmin())
        ->postJson('/admin/email-templates/'.$template->uuid.'/test', ['email' => 'qa@example.com'])
        ->assertOk();

    Mail::assertSent(RenderedTemplateMail::class, function (RenderedTemplateMail $mail) {
        return $mail->hasTo('qa@example.com') && str_starts_with($mail->renderedSubject, '[בדיקה]');
    });
});

it('records a template send under its own key rather than the shared mailable', function () {
    $template = EmailTemplate::factory()->create([
        'key' => 'lifecycle.identified',
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
    ]);

    $this->actingAs(templateAdmin())
        ->postJson('/admin/email-templates/'.$template->uuid.'/test', ['email' => 'qa@example.com'])
        ->assertOk();

    $record = EmailMessage::where('to_email', 'qa@example.com')->firstOrFail();

    // One Mailable serves every template, so without the declared headers this
    // would read `system.rendered-template-mail` for all of them.
    expect($record->template_key)->toBe('lifecycle.identified')
        ->and($record->category)->toBe(EmailMessage::CATEGORY_LIFECYCLE);
});

it('offers the editor every trigger with its variables', function () {
    $response = $this->actingAs(templateAdmin())
        ->getJson('/admin/email-templates/options')
        ->assertOk();

    expect($response->json('triggers'))->not->toBeEmpty()
        ->and($response->json('triggers.0'))->toHaveKeys(['key', 'label', 'category', 'variables'])
        ->and($response->json('block_types'))->toContain('paragraph')
        ->and($response->json('global_variables'))->toHaveKey('app.name');
});
