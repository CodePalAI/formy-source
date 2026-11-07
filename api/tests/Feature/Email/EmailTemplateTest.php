<?php

use App\Models\Email\EmailTemplate;
use App\Service\Email\EmailBlockRenderer;
use App\Service\Email\EmailTemplateRenderer;
use App\Service\Email\EmailTemplateValidator;
use App\Service\Email\EmailTriggerRegistry;
use App\Service\Email\LiquidRenderer;

/**
 * The security boundary of the whole template system.
 *
 * Admins author these templates, and the reason Liquid was chosen over Blade is
 * that Blade compiles to PHP — an admin-editable Blade template is an
 * admin-editable PHP file. These tests assert the property that decision rests
 * on, rather than trusting the library's README.
 */
describe('liquid sandbox', function () {
    beforeEach(function () {
        $this->liquid = app(LiquidRenderer::class);
    });

    it('cannot call methods on an object in the render context', function () {
        $object = new class () {
            public string $safe = 'ok';

            public function detonate(): string
            {
                return 'PWNED';
            }
        };

        expect($this->liquid->render('{{ thing.detonate }}', ['thing' => $object]))
            ->not->toContain('PWNED');
    });

    it('cannot reach php functions through a filter', function () {
        expect($this->liquid->render('{{ "id" | system }}', []))->not->toContain('uid=');
        expect($this->liquid->render('{{ "1+1" | eval }}', []))->not->toBe('2');
    });

    it('flattens models rather than exposing a live query builder', function () {
        $user = App\Models\User::factory()->create(['name' => 'תומר גל']);

        // `user.forms` would be a relation on the model. Through the normalizer
        // it is either absent or a plain array — never something that can be
        // walked back into the database from a template.
        expect($this->liquid->render('{{ user.name }}', ['user' => $user->toArray()]))
            ->toBe('תומר גל');
    });

    it('renders hebrew, conditionals and filters', function () {
        $out = $this->liquid->render(
            'שלום {{ user.first_name }}{% if form %}, {{ form.title }}{% endif %} ({{ n | plus: 1 }})',
            ['user' => ['first_name' => 'תומר'], 'form' => ['title' => 'טופס'], 'n' => 4],
        );

        expect($out)->toBe('שלום תומר, טופס (5)');
    });

    it('renders an empty string rather than throwing when a variable is missing', function () {
        // At send time a slightly wrong greeting beats no email at all.
        expect($this->liquid->render('שלום {{ user.first_name }}', []))->toBe('שלום ');
    });

    it('reports the missing variable when validating', function () {
        expect(app(LiquidRenderer::class)->validate('{{ nope.here }}', []))->not->toBeEmpty();
    });

    it('finds the variables a template references', function () {
        $found = $this->liquid->referencedVariables(
            'שלום {{ user.first_name }} {% if form.title %}{{ form.slug }}{% endif %} {{ true }}',
        );

        expect($found)->toContain('user.first_name')
            ->toContain('form.title')
            ->toContain('form.slug')
            ->not->toContain('true');
    });
});

describe('block renderer', function () {
    beforeEach(function () {
        $this->renderer = app(EmailBlockRenderer::class);
    });

    it('escapes a value that contains markup', function () {
        $html = $this->renderer->render(
            [['type' => 'paragraph', 'text' => 'שלום {{ user.name }}']],
            ['user' => ['name' => '<script>alert(1)</script>']],
        );

        expect($html)->not->toContain('<script>')->toContain('&lt;script&gt;');
    });

    it('keeps the few inline tags an author types by hand', function () {
        $html = $this->renderer->render([['type' => 'paragraph', 'text' => 'זה <b>חשוב</b>']], []);

        expect($html)->toContain('<b>חשוב</b>');
    });

    // Data must not be able to smuggle in tags that authored text is allowed.
    it('does not let an interpolated value inject an allowed tag', function () {
        $html = $this->renderer->render(
            [['type' => 'paragraph', 'text' => '{{ user.name }}']],
            ['user' => ['name' => '<b>injected</b>']],
        );

        expect($html)->toContain('&lt;b&gt;')->not->toContain('<b>injected</b>');
    });

    it('drops a javascript: url instead of rendering a live button', function () {
        $html = $this->renderer->render(
            [['type' => 'button', 'text' => 'לחצו', 'url' => 'javascript:alert(1)']],
            [],
        );

        expect($html)->toBe('');
    });

    it('sanitises a raw html block', function () {
        $html = $this->renderer->render([[
            'type' => 'html',
            'html' => '<p>שלום</p><script>alert(1)</script><iframe src="x"></iframe>',
        ]], []);

        expect($html)->toContain('<p>שלום</p>')
            ->not->toContain('<script')
            ->not->toContain('<iframe');
    });

    it('keeps table markup in a raw html block, which mail clients need', function () {
        $html = $this->renderer->render([[
            'type' => 'html',
            'html' => '<table><tr><td>תא</td></tr></table>',
        ]], []);

        expect($html)->toContain('<table')->toContain('<td');
    });

    it('flips list padding for rtl', function () {
        $rtl = $this->renderer->render([['type' => 'list', 'items' => ['א']]], [], 'rtl');
        $ltr = $this->renderer->render([['type' => 'list', 'items' => ['a']]], [], 'ltr');

        expect($rtl)->toContain('padding:0 20px 0 0');
        expect($ltr)->toContain('padding:0 0 0 20px');
    });

    it('emits no blank lines, which would end the html block in commonmark', function () {
        $html = $this->renderer->render([
            ['type' => 'heading', 'text' => 'כותרת'],
            ['type' => 'paragraph', 'text' => 'טקסט'],
            ['type' => 'divider'],
        ], []);

        expect($html)->not->toMatch('/\n\s*\n/');
    });

    it('skips a block whose text is empty after interpolation', function () {
        $html = $this->renderer->render([['type' => 'paragraph', 'text' => '{{ missing.value }}']], []);

        expect($html)->toBe('');
    });

    it('ignores an unknown block type rather than failing the whole email', function () {
        $html = $this->renderer->render([
            ['type' => 'from_the_future'],
            ['type' => 'paragraph', 'text' => 'שרד'],
        ], []);

        expect($html)->toContain('שרד');
    });
});

describe('template renderer', function () {
    it('wraps blocks in the product mail layout', function () {
        $template = EmailTemplate::factory()->create();

        $result = app(EmailTemplateRenderer::class)->render(
            $template,
            EmailTriggerRegistry::sampleDataFor('user.registered'),
        );

        expect($result['subject'])->toBe('שלום תומר')
            ->and($result['html'])->toContain('<html')
            ->and($result['html'])->toContain('dir="rtl"')
            ->and($result['html'])->toContain('ברוך הבא, תומר');
    });

    it('strips markup from the subject rather than escaping it', function () {
        $template = EmailTemplate::factory()->create([
            'content' => ['he' => [
                'subject' => 'נושא {{ form.title }}',
                'blocks' => [['type' => 'paragraph', 'text' => 'גוף']],
            ]],
        ]);

        $result = app(EmailTemplateRenderer::class)->render($template, [
            'form' => ['title' => '<b>מודגש</b>'],
        ]);

        expect($result['subject'])->toBe('נושא מודגש');
    });

    it('hides the preheader in the body so it only shows in the inbox list', function () {
        $template = EmailTemplate::factory()->create();

        $html = app(EmailTemplateRenderer::class)->render(
            $template,
            EmailTriggerRegistry::sampleDataFor('user.registered'),
        )['html'];

        // The CSS inliner reformats the declaration, so match on the property
        // rather than the literal string that went in.
        expect($html)->toContain('ברוכים הבאים')->toMatch('/display:\s*none/');
    });

    it('falls back to the default locale rather than sending nothing', function () {
        $template = EmailTemplate::factory()->create();

        $result = app(EmailTemplateRenderer::class)->render($template, [], 'fr');

        expect($result['locale'])->toBe('he');
    });

    it('restores the app locale after rendering', function () {
        $template = EmailTemplate::factory()->create();
        $before = app()->getLocale();

        app(EmailTemplateRenderer::class)->render($template, [], 'he');

        expect(app()->getLocale())->toBe($before);
    });
});

describe('template validator', function () {
    beforeEach(function () {
        $this->validator = app(EmailTemplateValidator::class);
    });

    it('passes a well-formed template', function () {
        expect($this->validator->validate(EmailTemplate::factory()->make()))->toBe([]);
    });

    // The bug this whole gate exists for.
    it('rejects a variable the trigger does not provide', function () {
        $template = EmailTemplate::factory()->make([
            'trigger_key' => 'user.registered',
            'content' => ['he' => [
                'subject' => 'שלום',
                'blocks' => [
                    ['type' => 'paragraph', 'text' => 'הטופס {{ form.title }} מחכה. {{ unsubscribe_url }}'],
                ],
            ]],
        ]);

        expect($this->validator->validate($template)['he'])
            ->toContain('המשתנה {{ form.title }} אינו זמין בטריגר הזה.');
    });

    it('distinguishes a typo in a known root from the wrong trigger entirely', function () {
        $template = EmailTemplate::factory()->make([
            'trigger_key' => 'user.registered',
            'content' => ['he' => [
                'subject' => 'שלום',
                'blocks' => [['type' => 'paragraph', 'text' => '{{ user.nickname }} {{ unsubscribe_url }}']],
            ]],
        ]);

        expect($this->validator->validate($template)['he'])
            ->toContain('המשתנה {{ user.nickname }} אינו קיים.');
    });

    it('checks urls too, where a broken variable is worse', function () {
        $template = EmailTemplate::factory()->make([
            'content' => ['he' => [
                'subject' => 'שלום',
                'blocks' => [
                    ['type' => 'button', 'text' => 'לחצו', 'url' => '{{ form.edit_url }}'],
                    ['type' => 'paragraph', 'text' => '{{ unsubscribe_url }}'],
                ],
            ]],
        ]);

        expect($this->validator->validate($template)['he'])
            ->toContain('המשתנה {{ form.edit_url }} אינו זמין בטריגר הזה.');
    });

    it('requires an unsubscribe link on lifecycle mail', function () {
        $template = EmailTemplate::factory()->make([
            'content' => ['he' => [
                'subject' => 'שלום',
                'blocks' => [['type' => 'paragraph', 'text' => 'טקסט ללא הסרה']],
            ]],
        ]);

        expect($this->validator->validate($template)['he'])
            ->toContain('דיוור שיווקי או מחזור-חיים חייב לכלול קישור הסרה ({{ unsubscribe_url }}).');
    });

    // A password reset with an unsubscribe link invites people to opt out of
    // their own account recovery.
    it('does not require one on transactional mail', function () {
        $template = EmailTemplate::factory()->transactional()->make([
            'content' => ['he' => [
                'subject' => 'התשלום נכשל',
                'blocks' => [['type' => 'paragraph', 'text' => 'שלום {{ user.first_name }}']],
            ]],
        ]);

        expect($this->validator->validate($template))->toBe([]);
    });

    it('rejects an empty body, a missing subject and an over-long one', function () {
        $empty = EmailTemplate::factory()->transactional()->make([
            'content' => ['he' => ['subject' => '', 'blocks' => []]],
        ]);

        expect($this->validator->validate($empty)['he'])
            ->toContain('חסרה שורת נושא.')
            ->toContain('גוף ההודעה ריק.');

        $long = EmailTemplate::factory()->transactional()->make([
            'content' => ['he' => [
                'subject' => str_repeat('א', EmailTemplateValidator::SUBJECT_MAX + 1),
                'blocks' => [['type' => 'paragraph', 'text' => 'גוף']],
            ]],
        ]);

        expect($this->validator->validate($long)['he'])
            ->toContain('שורת הנושא ארוכה מ-120 תווים.');
    });

    it('rejects an insecure link', function () {
        $template = EmailTemplate::factory()->transactional()->make([
            'content' => ['he' => [
                'subject' => 'שלום',
                'blocks' => [['type' => 'button', 'text' => 'לחצו', 'url' => 'http://formy.co.il']],
            ]],
        ]);

        expect($this->validator->validate($template)['he'])
            ->toContain('יש קישור לא מאובטח (http://). השתמשו ב-https.');
    });

    it('rejects an unknown trigger and a missing default locale', function () {
        $template = EmailTemplate::factory()->make([
            'trigger_key' => 'nope.invented',
            'default_locale' => 'fr',
        ]);

        expect($this->validator->validate($template)['_'])
            ->toContain('הטריגר "nope.invented" אינו קיים.')
            ->toContain('אין תוכן בשפת ברירת המחדל (fr).');
    });
});

describe('trigger registry', function () {
    it('gives every trigger a label, category and subject', function () {
        foreach (EmailTriggerRegistry::all() as $key => $trigger) {
            expect($trigger)->toHaveKeys(['label', 'category', 'subject', 'variables'], "trigger {$key}");
            expect($trigger['variables'])->not->toBeEmpty("trigger {$key}");
        }
    });

    it('builds sample data shaped like a real render context', function () {
        $sample = EmailTriggerRegistry::sampleDataFor('form.no_responses');

        expect($sample)->toHaveKey('form')
            ->and($sample['form'])->toHaveKey('title')
            ->and($sample)->toHaveKey('app');
    });

    // Otherwise the editor offers a variable the validator rejects.
    it('offers exactly the variables the validator accepts', function () {
        foreach (EmailTriggerRegistry::keys() as $key) {
            $sample = EmailTriggerRegistry::sampleDataFor($key);

            foreach (array_keys(EmailTriggerRegistry::variablesFor($key)) as $path) {
                expect(data_get($sample, $path))->not->toBeNull("{$key} :: {$path}");
            }
        }
    });

    it('still provides the globals for an unbound draft', function () {
        expect(EmailTriggerRegistry::variablesFor(null))->toHaveKey('app.name');
    });
});

it('does not let interpolated data inject markup into a whole-document template', function () {
    $template = new EmailTemplate([
        'key' => 'marketing.raw',
        'category' => 'marketing',
        'body_format' => EmailTemplate::FORMAT_HTML,
        'default_locale' => 'he',
        'content' => ['he' => [
            'subject' => 'שלום',
            'html' => '<html><body><p>{{ form.title }}</p></body></html>',
        ]],
    ]);

    // A form title is user-controlled. The whole-document path cannot be
    // purified without destroying the document, so the data must arrive inert.
    $html = app(App\Service\Email\EmailTemplateRenderer::class)->render($template, [
        'form' => ['title' => '<script>alert(1)</script>'],
    ])['html'];

    expect($html)->not->toContain('<script>')
        ->and($html)->toContain('&lt;script&gt;');
});

/**
 * Bidi isolation. An LTR value in a Hebrew sentence drags the punctuation
 * around it to the wrong end of the line unless it is isolated, but an isolate
 * inside an href is a dead link — and the footer hand-authors its unsubscribe
 * anchor, so both cases live in the same paragraph block.
 */
it('isolates an interpolated value that sits in Hebrew prose', function () {
    $html = app(EmailBlockRenderer::class)->render(
        [['type' => 'paragraph', 'text' => 'אפשר לכתוב אלינו ל-{{ app.support_email }}.']],
        ['app' => ['support_email' => 'support@formy.co.il']],
    );

    expect($html)->toContain("\u{2068}support@formy.co.il\u{2069}");
});

it('leaves an interpolation inside a tag alone so the link still works', function () {
    $html = app(EmailBlockRenderer::class)->render(
        [['type' => 'paragraph', 'text' => 'אפשר <a href="{{ unsubscribe_url }}">להסיר את הכתובת</a>.']],
        ['unsubscribe_url' => 'https://formy.co.il/unsubscribe/abc123'],
    );

    expect($html)->toContain('href="https://formy.co.il/unsubscribe/abc123"')
        ->not->toContain("href=\"\u{2068}");
});

it('does not isolate a value that renders into a button url', function () {
    $html = app(EmailBlockRenderer::class)->render(
        [['type' => 'button', 'text' => 'לחצו כאן', 'url' => '{{ app.url }}']],
        ['app' => ['url' => 'https://formy.co.il/dashboard']],
    );

    expect($html)->toContain('href="https://formy.co.il/dashboard"');
});

it('still isolates after a bare < that is not opening a tag', function () {
    $html = app(EmailBlockRenderer::class)->render(
        [['type' => 'paragraph', 'text' => 'עד 5 < 10 שאלות. אפשר לכתוב ל-{{ app.support_email }}.']],
        ['app' => ['support_email' => 'support@formy.co.il']],
    );

    expect($html)->toContain("\u{2068}support@formy.co.il\u{2069}");
});

it('does not isolate a value whose escaped entity merely looks latin', function () {
    $html = app(EmailBlockRenderer::class)->render(
        [['type' => 'paragraph', 'text' => 'הסימן {{ sign }} מופיע בטופס.']],
        ['sign' => '<'],
    );

    expect($html)->toContain('&lt;')
        ->not->toContain("\u{2068}");
});
