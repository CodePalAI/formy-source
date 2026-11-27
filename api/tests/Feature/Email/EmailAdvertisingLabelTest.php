<?php

use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailSuppression;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\EmailConsentService;
use App\Service\Email\EmailTemplateRenderer;
use App\Service\Email\EmailTemplateValidator;
use App\Service\Email\TemplateMailer;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

beforeEach(function () {
    config([
        'opnform.admin_emails' => ['label-admin@example.test'],
        'mail.default' => 'array',
        'mail.mailers.array' => ['transport' => 'array'],
        'email.advertising_label.text' => 'פרסומת',
        'email.advertising_label.categories' => [EmailMessage::CATEGORY_MARKETING, EmailMessage::CATEGORY_LIFECYCLE],
        'email.consent.enabled' => true,
        'email.ledger.enabled' => true,
        'email.deliverability.enabled' => true,
    ]);
    $this->actingAs(User::factory()->create(['email' => 'label-admin@example.test']));
    $this->labelPayload = [
        'key' => 'marketing.label-setting',
        'name' => 'Subject label',
        'category' => EmailMessage::CATEGORY_MARKETING,
        'body_format' => EmailTemplate::FORMAT_BLOCKS,
        'default_locale' => 'he',
        'content' => [
            'he' => [
                'subject' => 'עדכון חדש',
                'blocks' => [['type' => 'paragraph', 'text' => 'הסרה: {{ unsubscribe_url }}']],
            ],
            'en' => [
                'subject' => 'An update',
                'blocks' => [['type' => 'paragraph', 'text' => 'Unsubscribe: {{ unsubscribe_url }}']],
            ],
        ],
    ];
    $this->labelImportPath = 'storage/framework/testing/label-'.Str::uuid().'.json';
});

afterEach(function () {
    File::delete(base_path($this->labelImportPath));
});

it('keeps the existing subject label default on new and persisted templates', function () {
    $template = new EmailTemplate($this->labelPayload);
    expect($template->advertising_label_enabled)->toBeTrue()
        ->and(app(EmailTemplateRenderer::class)->render($template, [])['subject'])->toBe('פרסומת: עדכון חדש');

    $uuid = $this->postJson('/admin/email-templates', $this->labelPayload)
        ->assertCreated()->assertJsonPath('advertising_label_enabled', true)->json('uuid');
    $template = EmailTemplate::where('uuid', $uuid)->firstOrFail();
    expect($template->advertising_label_enabled)->toBeTrue()
        ->and($template->versions()->sole()->advertising_label_enabled)->toBeTrue();
});

it('preserves the enabled policy for existing template and history rows during migration', function () {
    $uuid = $this->postJson('/admin/email-templates', $this->labelPayload)->assertCreated()->json('uuid');
    $migration = require database_path('migrations/2026_09_06_090000_add_advertising_label_to_email_templates.php');
    $migration->down();
    $migration->up();

    $template = EmailTemplate::where('uuid', $uuid)->firstOrFail();
    expect($template->advertising_label_enabled)->toBeTrue()
        ->and($template->versions()->sole()->advertising_label_enabled)->toBeTrue()
        ->and(app(EmailTemplateRenderer::class)->render($template, [])['subject'])->toBe('פרסומת: עדכון חדש');
});

it('persists the opt-out without changing another template or any locale content', function () {
    $uuid = $this->postJson('/admin/email-templates', $this->labelPayload + ['advertising_label_enabled' => false])
        ->assertCreated()->assertJsonPath('advertising_label_enabled', false)->json('uuid');
    $other = EmailTemplate::factory()->create(['category' => EmailMessage::CATEGORY_MARKETING]);
    $template = EmailTemplate::where('uuid', $uuid)->firstOrFail();

    $this->getJson('/admin/email-templates/'.$uuid)->assertOk()->assertJsonPath('advertising_label_enabled', false);
    $this->putJson('/admin/email-templates/'.$uuid, ['name' => 'Another name'])
        ->assertOk()->assertJsonPath('advertising_label_enabled', false);

    foreach (['he' => 'עדכון חדש', 'en' => 'An update'] as $locale => $subject) {
        expect(app(EmailTemplateRenderer::class)->render($template->fresh(), [], $locale)['subject'])->toBe($subject);
    }
    expect($template->fresh()->category)->toBe(EmailMessage::CATEGORY_MARKETING)
        ->and($template->fresh()->content)->toBe($this->labelPayload['content'])
        ->and($other->fresh()->advertising_label_enabled)->toBeTrue();
});

it('keeps immutable label choices in history and restores them on rollback', function () {
    $uuid = $this->postJson('/admin/email-templates', $this->labelPayload)
        ->assertCreated()->json('uuid');
    $url = '/admin/email-templates/'.$uuid;
    $this->putJson($url, ['advertising_label_enabled' => false])
        ->assertOk()->assertJsonPath('advertising_label_enabled', false)->assertJsonPath('version', 2);
    $this->putJson($url, ['name' => 'Next version'])->assertOk();

    $this->getJson($url.'/versions')->assertOk()
        ->assertJsonPath('versions.0.advertising_label_enabled', false)
        ->assertJsonPath('versions.1.advertising_label_enabled', true);
    $this->postJson($url.'/rollback', ['version' => 1])->assertOk()->assertJsonPath('advertising_label_enabled', true);
    $this->postJson($url.'/rollback', ['version' => 2])->assertOk()->assertJsonPath('advertising_label_enabled', false);
});

it('rejects invalid label flags in create, update and preview requests', function (mixed $value) {
    $template = EmailTemplate::factory()->create();
    $this->postJson('/admin/email-templates', $this->labelPayload + ['advertising_label_enabled' => $value])
        ->assertUnprocessable()->assertJsonValidationErrors('advertising_label_enabled');
    $this->putJson('/admin/email-templates/'.$template->uuid, ['advertising_label_enabled' => $value])
        ->assertUnprocessable()->assertJsonValidationErrors('advertising_label_enabled');
    $this->postJson('/admin/email-templates/preview', ['advertising_label_enabled' => $value])
        ->assertUnprocessable()->assertJsonValidationErrors('advertising_label_enabled');
    expect($template->fresh()->advertising_label_enabled)->toBeTrue();
})->with(['string false' => ['false'], 'null' => [null], 'array' => [[]], 'number' => [2]]);

it('keeps preview and real transport subjects identical for the per-template choice', function (
    string $category,
    bool $enabled,
    string $prefix,
    string $format,
) {
    $template = EmailTemplate::factory()->create(array_replace($this->labelPayload, [
        'category' => $category,
        'advertising_label_enabled' => $enabled,
        'body_format' => $format,
        'content' => ['he' => [
            'subject' => 'עדכון חדש',
            'blocks' => [['type' => 'paragraph', 'text' => '{{ unsubscribe_url }}']],
            'html' => '<p>{{ unsubscribe_url }}</p>',
        ]],
    ]));
    $this->postJson('/admin/email-templates/preview', $template->contentFor() + [
        'category' => $category,
        'advertising_label_enabled' => $enabled,
        'body_format' => $format,
    ])->assertOk()->assertJsonPath('subject', $prefix.'עדכון חדש');

    expect(app(TemplateMailer::class)->send($template, 'reader@example.test'))->toBeTrue();
    $this->postJson('/admin/email-templates/'.$template->uuid.'/test', ['email' => 'reader@example.test'])
        ->assertOk()->assertJsonPath('sent', true);

    $messages = Mail::mailer('array')->getSymfonyTransport()->messages();
    expect($messages)->toHaveCount(2)
        ->and($messages[0]->getOriginalMessage()->getSubject())->toBe($prefix.'עדכון חדש')
        ->and($messages[1]->getOriginalMessage()->getSubject())->toBe('[בדיקה] '.$prefix.'עדכון חדש')
        ->and($messages[0]->getOriginalMessage()->getTo()[0]->getAddress())->toBe('reader@example.test');
    if (in_array($category, [EmailMessage::CATEGORY_MARKETING, EmailMessage::CATEGORY_LIFECYCLE], true)) {
        expect($messages[0]->getOriginalMessage()->getHeaders()->has('List-Unsubscribe'))->toBeTrue();
    }
})->with([
    'marketing enabled' => [EmailMessage::CATEGORY_MARKETING, true, 'פרסומת: ', 'blocks'],
    'marketing disabled' => [EmailMessage::CATEGORY_MARKETING, false, '', 'blocks'],
    'lifecycle disabled' => [EmailMessage::CATEGORY_LIFECYCLE, false, '', 'blocks'],
    'lifecycle never labelled' => [EmailMessage::CATEGORY_LIFECYCLE, true, '', 'blocks'],
    'transactional unchanged' => [EmailMessage::CATEGORY_TRANSACTIONAL, true, '', 'blocks'],
    'operational unchanged' => [EmailMessage::CATEGORY_OPERATIONAL, true, '', 'blocks'],
    'html enabled' => [EmailMessage::CATEGORY_MARKETING, true, 'פרסומת: ', 'html'],
    'html disabled' => [EmailMessage::CATEGORY_MARKETING, false, '', 'html'],
]);

it('previews the deployment default when no opt-out is supplied', function () {
    $this->postJson('/admin/email-templates/preview', [
        'subject' => 'עדכון חדש',
        'category' => EmailMessage::CATEGORY_MARKETING,
    ])->assertOk()->assertJsonPath('subject', 'פרסומת: עדכון חדש');

    $this->postJson('/admin/email-templates/preview', ['subject' => 'עדכון חדש'])
        ->assertOk()->assertJsonPath('subject', 'עדכון חדש');
});

it('does not bypass the deployment category policy or invent a missing label', function () {
    $template = new EmailTemplate($this->labelPayload);
    config(['email.advertising_label.categories' => []]);
    expect(app(EmailTemplateRenderer::class)->render($template, [])['subject'])->toBe('עדכון חדש');

    config(['email.advertising_label.categories' => [EmailMessage::CATEGORY_MARKETING], 'email.advertising_label.text' => '']);
    expect(app(EmailTemplateRenderer::class)->render($template, [])['subject'])->toBe('עדכון חדש');
});

it('does not remove an authored prefix or add a second one', function (bool $enabled) {
    $template = new EmailTemplate(array_replace($this->labelPayload, [
        'advertising_label_enabled' => $enabled,
        'content' => ['he' => ['subject' => 'פרסומת: עדכון חדש', 'blocks' => []]],
    ]));
    expect(app(EmailTemplateRenderer::class)->render($template, [])['subject'])->toBe('פרסומת: עדכון חדש');
})->with([true, false]);

it('never labels non-advertising mail and removes a typed label from it', function (string $category) {
    config(['email.advertising_label.categories' => EmailMessage::CATEGORIES]);
    $template = new EmailTemplate(array_replace($this->labelPayload, [
        'category' => $category,
        'content' => ['he' => ['subject' => 'פרסומת: פרסומת: עדכון חדש', 'blocks' => []]],
    ]));
    expect(app(EmailTemplateRenderer::class)->render($template, [])['subject'])->toBe('עדכון חדש');

    $template->content = ['he' => ['subject' => 'פרסומת חדשה בעיתון', 'blocks' => []]];
    expect(app(EmailTemplateRenderer::class)->render($template, [])['subject'])->toBe('פרסומת חדשה בעיתון');
})->with([
    EmailMessage::CATEGORY_TRANSACTIONAL,
    EmailMessage::CATEGORY_LIFECYCLE,
    EmailMessage::CATEGORY_OPERATIONAL,
]);

it('strips a stored label only from non-advertising subjects', function () {
    $marketing = EmailTemplate::factory()->create(array_replace($this->labelPayload, [
        'content' => ['he' => ['subject' => 'פרסומת: מבצע', 'blocks' => []]],
    ]));
    $service = EmailTemplate::factory()->create(array_replace($this->labelPayload, [
        'key' => 'transactional.label-cleanup',
        'version' => 1,
        'category' => EmailMessage::CATEGORY_TRANSACTIONAL,
        'content' => ['he' => ['subject' => 'פרסומת: אימות כתובת', 'blocks' => []], 'en' => ['subject' => 'Verify', 'blocks' => []]],
    ]));
    $service->snapshot();
    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => $service->key,
        'dispatch_snapshot' => ['template' => [
            'category' => EmailMessage::CATEGORY_LIFECYCLE,
            'content' => ['he' => ['subject' => 'פרסומת: ברוכים הבאים', 'blocks' => []]],
        ], 'approved_at' => 'kept'],
    ]);
    $promo = EmailBroadcast::factory()->create([
        'template_key' => $marketing->key,
        'dispatch_snapshot' => ['template' => [
            'category' => EmailMessage::CATEGORY_MARKETING,
            'content' => ['he' => ['subject' => 'פרסומת: מבצע', 'blocks' => []]],
        ]],
    ]);

    (require database_path('migrations/2026_10_31_200000_strip_advertising_label_from_non_advertising_email_subjects.php'))->up();

    expect($marketing->fresh()->content['he']['subject'])->toBe('פרסומת: מבצע')
        ->and($service->fresh()->content['he']['subject'])->toBe('אימות כתובת')
        ->and($service->fresh()->content['en']['subject'])->toBe('Verify')
        ->and($service->versions()->sole()->content['he']['subject'])->toBe('אימות כתובת')
        ->and($broadcast->fresh()->dispatch_snapshot['template']['content']['he']['subject'])->toBe('ברוכים הבאים')
        ->and($broadcast->fresh()->dispatch_snapshot['approved_at'])->toBe('kept')
        ->and($promo->fresh()->dispatch_snapshot['template']['content']['he']['subject'])->toBe('פרסומת: מבצע');
});

it('keeps unsubscribe validation and suppression even when the label is disabled', function () {
    $template = EmailTemplate::factory()->create($this->labelPayload + ['advertising_label_enabled' => false]);
    app(EmailConsentService::class)->suppress(
        'reader@example.test',
        EmailSuppression::SCOPE_OPTIONAL,
        EmailSuppression::REASON_UNSUBSCRIBE,
    );
    expect(app(TemplateMailer::class)->send($template, 'reader@example.test'))->toBeFalse();
    $this->postJson('/admin/email-templates/'.$template->uuid.'/test', ['email' => 'reader@example.test'])
        ->assertOk()->assertJsonPath('sent', false);
    expect(Mail::mailer('array')->getSymfonyTransport()->messages())->toHaveCount(0);

    $template->content = ['he' => ['subject' => 'עדכון חדש', 'blocks' => []]];
    expect(app(EmailTemplateValidator::class)->validate($template)['he'])
        ->toContain('דיוור שיווקי או מחזור-חיים חייב לכלול קישור הסרה ({{ unsubscribe_url }}).');
});

it('returns the configured label and categories to the admin editor', function () {
    config(['email.advertising_label.text' => ' Notice ']);
    $this->getJson('/admin/email-templates/options')->assertOk()
        ->assertJsonPath('advertising_label.text', 'Notice')
        ->assertJsonPath('advertising_label.categories', [EmailMessage::CATEGORY_MARKETING]);
});

it('imports the flag, preserves an omitted flag, and exports it for round-trip review', function () {
    File::ensureDirectoryExists(dirname(base_path($this->labelImportPath)));
    File::put(base_path($this->labelImportPath), json_encode(
        $this->labelPayload + ['advertising_label_enabled' => false],
        JSON_THROW_ON_ERROR,
    ));
    $this->artisan('email:templates:import', ['--path' => $this->labelImportPath])->assertSuccessful();
    $template = EmailTemplate::where('key', $this->labelPayload['key'])->firstOrFail();
    expect($template->advertising_label_enabled)->toBeFalse();

    File::put(base_path($this->labelImportPath), json_encode($this->labelPayload, JSON_THROW_ON_ERROR));
    $this->artisan('email:templates:import', ['--path' => $this->labelImportPath])->assertSuccessful();
    expect($template->fresh()->advertising_label_enabled)->toBeFalse()
        ->and($template->versions()->sole()->advertising_label_enabled)->toBeFalse();

    $this->artisan('email:templates:export', ['--key' => [$template->key], '--stdout' => true])
        ->expectsOutputToContain('"advertising_label_enabled": false')->assertSuccessful();

    File::put(base_path($this->labelImportPath), json_encode(
        $this->labelPayload + ['advertising_label_enabled' => true],
        JSON_THROW_ON_ERROR,
    ));
    $this->artisan('email:templates:import', ['--path' => $this->labelImportPath, '--dry-run' => true])->assertSuccessful();
    expect($template->fresh()->advertising_label_enabled)->toBeFalse();
    $this->artisan('email:templates:import', ['--path' => $this->labelImportPath])->assertSuccessful();
    expect($template->fresh()->advertising_label_enabled)->toBeTrue();
});

it('defaults old import documents to the existing enabled policy', function () {
    File::ensureDirectoryExists(dirname(base_path($this->labelImportPath)));
    File::put(base_path($this->labelImportPath), json_encode($this->labelPayload, JSON_THROW_ON_ERROR));
    $this->artisan('email:templates:import', ['--path' => $this->labelImportPath])->assertSuccessful();
    expect(EmailTemplate::where('key', $this->labelPayload['key'])->sole()->advertising_label_enabled)->toBeTrue();
});

it('rejects an invalid imported flag rather than casting it to true', function (mixed $value) {
    File::ensureDirectoryExists(dirname(base_path($this->labelImportPath)));
    File::put(base_path($this->labelImportPath), json_encode(
        $this->labelPayload + ['advertising_label_enabled' => $value],
        JSON_THROW_ON_ERROR,
    ));
    $this->artisan('email:templates:import', ['--path' => $this->labelImportPath])->assertFailed();
    expect(EmailTemplate::where('key', $this->labelPayload['key'])->exists())->toBeFalse();
})->with(['string false' => ['false'], 'null' => [null], 'array' => [[]]]);
