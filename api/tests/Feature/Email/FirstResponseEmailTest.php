<?php

use App\Models\Email\EmailTemplate;
use App\Service\Email\EmailTemplateRenderer;
use App\Service\Email\EmailTriggerRegistry;

/*
 * The "first response received" email's only button promised the owner their
 * responses and opened the public fill page, where a blank form reads as an
 * empty response. These pin the button to the responses page, and check that
 * the migration carries the fix to a stored copy without clobbering an edit.
 */

function firstResponseShippedDocument(): array
{
    return json_decode(
        file_get_contents(database_path('email-templates/lifecycle.form-first-submission.json')),
        true,
    );
}

function firstResponsePreviousContent(): array
{
    $content = firstResponseShippedDocument()['content'];
    $content['he']['subject'] = 'התקבלה התשובה הראשונה ב{{ form.title }}';
    $content['he']['preheader'] = 'אפשר לראות אותה בלוח התשובות';
    $content['he']['blocks'] = [
        ['type' => 'heading', 'text' => 'יש תשובה ראשונה'],
        ['type' => 'paragraph', 'text' => '{{ form.title }} קיבל את התשובה הראשונה שלו. מכאן זה בדרך כלל מתגלגל.'],
        ['type' => 'button', 'text' => 'צפייה בתשובות', 'url' => '{{ form.url }}'],
        ['type' => 'divider'],
        $content['he']['blocks'][array_key_last($content['he']['blocks'])],
    ];

    return $content;
}

function storedFirstResponseTemplate(array $content): EmailTemplate
{
    test()->artisan('email:templates:import', [
        '--path' => 'database/email-templates/lifecycle.form-first-submission.json',
        '--activate' => true,
    ])->assertSuccessful();

    $template = EmailTemplate::where('key', 'lifecycle.form-first-submission')->sole();
    $template->forceFill(['content' => $content])->save();

    return $template->fresh();
}

function runFirstResponseMigration(string $direction = 'up'): void
{
    (require database_path('migrations/2026_10_29_100000_point_first_response_email_at_the_submissions_page.php'))->{$direction}();
}

it('sends the owner to the responses page, not to the public form', function () {
    $document = firstResponseShippedDocument();
    $html = app(EmailTemplateRenderer::class)->render(
        new EmailTemplate($document),
        EmailTriggerRegistry::sampleDataFor('form.first_submission'),
    )['html'];

    expect($html)->toContain('href="https://formy.co.il/forms/contact-form/show/submissions"')
        ->toContain('href="https://formy.co.il/forms/contact-form/show/integrations"')
        ->not->toContain('href="https://formy.co.il/forms/contact-form"')
        ->and(json_encode($document['content'], JSON_UNESCAPED_UNICODE))->not->toContain('form.url');
});

it('updates a stored copy that still holds the previously shipped content', function () {
    $template = storedFirstResponseTemplate(firstResponsePreviousContent());
    $version = $template->version;

    runFirstResponseMigration();

    $template->refresh();
    expect($template->content)->toEqual(firstResponseShippedDocument()['content'])
        ->and($template->version)->toBe($version + 1)
        ->and($template->status)->toBe(EmailTemplate::STATUS_ACTIVE)
        ->and($template->validation_errors)->toBeNull()
        ->and($template->versions()->where('version', $version)->sole()->content)
        ->toEqual(firstResponsePreviousContent());

    runFirstResponseMigration();
    expect($template->fresh()->version)->toBe($version + 1);

    runFirstResponseMigration('down');
    expect($template->fresh()->content)->toEqual(firstResponsePreviousContent());
});

it('leaves a stored copy an admin has edited alone', function () {
    $edited = firstResponsePreviousContent();
    $edited['he']['subject'] = 'נושא שנערך בפאנל';
    $template = storedFirstResponseTemplate($edited);

    runFirstResponseMigration();

    expect($template->fresh()->content)->toEqual($edited)
        ->and($template->fresh()->version)->toBe($template->version);
});

it('also updates a copy imported with the footer the template first shipped with', function () {
    $first = firstResponsePreviousContent();
    $first['he']['blocks'][4]['text'] = 'אם אינך מעוניין לקבל עדכונים מסוג זה אפשר <a href="{{ unsubscribe_url }}">להסיר את עצמך מהרשימה</a> או <a href="{{ preferences_url }}">לעדכן את העדפות הדיוור</a>.';
    $template = storedFirstResponseTemplate($first);

    runFirstResponseMigration();

    expect($template->fresh()->content)->toEqual(firstResponseShippedDocument()['content']);
});

it('does nothing on an installation without the template', function () {
    runFirstResponseMigration();

    expect(EmailTemplate::where('key', 'lifecycle.form-first-submission')->exists())->toBeFalse();
});
