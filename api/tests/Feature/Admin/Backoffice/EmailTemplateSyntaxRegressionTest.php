<?php

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\EmailTemplateRenderer;
use App\Service\Email\EmailTemplateValidator;
use App\Service\Email\LiquidRenderer;

beforeEach(function () {
    config(['opnform.admin_emails' => ['template-syntax@example.test']]);
    $this->actingAs(User::factory()->create(['email' => 'template-syntax@example.test']));
});

it('saves malformed Liquid as a draft but refuses activation in every rendered field', function (string $field, string $source) {
    $content = [
        'subject' => 'Hello {{ user.first_name }}',
        'blocks' => [['type' => 'paragraph', 'text' => '{{ unsubscribe_url }}']],
    ];
    $format = EmailTemplate::FORMAT_BLOCKS;

    if ($field === 'text') {
        $content['blocks'][0]['text'] = $source.' {{ unsubscribe_url }}';
    } elseif ($field === 'html') {
        $format = EmailTemplate::FORMAT_HTML;
        $content['html'] = $source.' {{ unsubscribe_url }}';
    } else {
        $content[$field] = $source;
    }

    $response = $this->postJson('/admin/email-templates', [
        'key' => 'lifecycle.syntax-regression',
        'name' => 'Syntax regression',
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'trigger_key' => 'user.registered',
        'default_locale' => 'he',
        'body_format' => $format,
        'content' => ['he' => $content],
    ])->assertCreated()->assertJsonPath('status', EmailTemplate::STATUS_DRAFT);

    expect($response->json('validation_errors.he'))->not->toBeEmpty();
    $this->patchJson('/admin/email-templates/'.$response->json('uuid').'/status', ['status' => 'active'])
        ->assertJsonValidationErrors('status');
    expect(EmailTemplate::where('uuid', $response->json('uuid'))->firstOrFail()->status)
        ->toBe(EmailTemplate::STATUS_DRAFT);
})->with([
    'unclosed subject condition' => ['subject', '{% if user.first_name %}Hello'],
    'unclosed body condition' => ['text', '{% if user.first_name %}Hello'],
    'unclosed raw HTML condition' => ['html', '<p>{% if user.first_name %}Hello</p>'],
    'unclosed preheader condition' => ['preheader', '{% if user.first_name %}Hello'],
    'unknown subject filter' => ['subject', '{{ user.first_name | not_a_filter }}'],
    'unknown body filter' => ['text', '{{ user.first_name | not_a_filter }}'],
    'unknown raw HTML filter' => ['html', '<p>{{ user.first_name | not_a_filter }}</p>'],
    'unclosed variable' => ['subject', 'Hello {{ user.first_name'],
    'unknown body tag' => ['text', '{% missing_tag %}Hello'],
    'bad syntax inside an unused branch' => ['text', '{% if false %}{{ user.first_name | }}{% endif %}'],
    'unknown filter inside an unused branch' => ['text', '{% if false %}{{ user.first_name | not_a_filter }}{% endif %}'],
    'unknown assignment filter inside an unused branch' => ['text', '{% if false %}{% assign name = user.first_name | not_a_filter %}{% endif %}'],
]);

it('demotes a live template when a subject or body edit introduces malformed Liquid', function (string $field) {
    $template = EmailTemplate::factory()->active()->create();
    $content = $template->content;

    if ($field === 'subject') {
        $content['he']['subject'] = '{% if user.first_name %}Hello';
    } else {
        $content['he']['blocks'][0]['text'] = '{% if user.first_name %}Hello {{ unsubscribe_url }}';
    }

    $this->putJson('/admin/email-templates/'.$template->uuid, ['content' => $content])
        ->assertOk()->assertJsonPath('status', EmailTemplate::STATUS_DRAFT);
    expect($template->fresh()->validation_errors['he'])->not->toBeEmpty();
})->with(['subject', 'body']);

it('keeps valid conditionals and supported filters sendable without changing lenient delivery', function () {
    $template = EmailTemplate::factory()->create([
        'content' => ['he' => [
            'subject' => '{% if user.first_name %}Hello {{ user.first_name | upcase }}{% else %}Hello{% endif %}',
            'blocks' => [[
                'type' => 'paragraph',
                'text' => '{{ user.first_name | default: "Hello" }} {{ unsubscribe_url }}',
            ]],
        ]],
    ]);

    $this->patchJson('/admin/email-templates/'.$template->uuid.'/status', ['status' => 'active'])
        ->assertOk()->assertJsonPath('status', EmailTemplate::STATUS_ACTIVE);

    expect(app(EmailTemplateRenderer::class)->renderSubject('Hello {{ user.first_name }}', []))->toBe('Hello')
        ->and(app(LiquidRenderer::class)->render('{% if user.first_name %}Hello', []))->toBe('');
});

it('does not interpret pipes in literals or raw text as filter names', function () {
    $template = EmailTemplate::factory()->create([
        'content' => ['he' => [
            'subject' => '{{ "Hello | not_a_filter" | upcase }}',
            'blocks' => [['type' => 'paragraph', 'text' => '{% raw %}{{ "Hello" | not_a_filter }}{% endraw %} {{ unsubscribe_url }}']],
        ]],
    ]);

    $this->patchJson('/admin/email-templates/'.$template->uuid.'/status', ['status' => 'active'])
        ->assertOk()->assertJsonPath('status', EmailTemplate::STATUS_ACTIVE);
});

it('loads Hebrew parser diagnostics from the shipped translation catalogue', function () {
    app()->setLocale('he');
    $template = EmailTemplate::factory()->make([
        'content' => ['he' => [
            'subject' => '{{ user.first_name | not_a_filter }}',
            'blocks' => [['type' => 'paragraph', 'text' => '{{ unsubscribe_url }}']],
        ]],
    ]);

    expect(app(EmailTemplateValidator::class)->validate($template)['he'])
        ->toBe(['המסנן "not_a_filter" אינו נתמך ב-Liquid.']);
});

it('localizes parser diagnostics without exposing raw vendor error strings', function (string $source, string $expected) {
    app()->setLocale('he');
    app('translator')->setLoaded(['*' => ['*' => ['he' => [
        'Invalid Liquid syntax. Check template tags and expressions.' => 'תחביר Liquid אינו תקין.',
        'Unsupported Liquid filter ":filter".' => 'מסנן Liquid לא נתמך: :filter.',
        'A Liquid expression could not be rendered with the template variables.' => 'לא ניתן לעבד את ביטוי Liquid עם משתני התבנית.',
    ]]]]);
    $template = EmailTemplate::factory()->make([
        'content' => ['he' => [
            'subject' => $source,
            'blocks' => [['type' => 'paragraph', 'text' => '{{ unsubscribe_url }}']],
        ]],
    ]);

    expect(app(EmailTemplateValidator::class)->validate($template)['he'])->toBe([$expected]);
})->with([
    'syntax' => ['{% if user.first_name %}Hello', 'תחביר Liquid אינו תקין.'],
    'filter' => ['{{ user.first_name | not_a_filter }}', 'מסנן Liquid לא נתמך: not_a_filter.'],
    'expression' => ['{{ user.first_name | plus }}', 'לא ניתן לעבד את ביטוי Liquid עם משתני התבנית.'],
]);
