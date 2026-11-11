<?php

declare(strict_types=1);

/*
| Formy — add one standing notice to many forms.
|
| The companion to find & replace, and the half that request could not cover.
| The prompt was a government body adding "פנו אלינו ב-WhatsApp" to a library of
| several hundred printable forms: there is no existing sentence to anchor a
| replacement to, so the text has to be *added*.
|
| The promise these tests hold is that the run is safe to repeat. A form that
| already carries the notice is left exactly as it was, so a run resumed after a
| partial failure tops up the forms that missed it rather than giving the rest a
| second copy.
|
| The service is pure, so no database is needed: an unsaved `Form` is enough.
*/

use App\Models\Forms\Form;
use App\Service\Forms\FormNoticeAppender;

uses(Tests\TestCase::class);

function noticeForm(array $properties = []): Form
{
    $form = new Form();
    $form->forceFill([
        'title' => 'טופס תביעה',
        'properties' => $properties,
    ]);

    $form->syncOriginal();

    return $form;
}

function appender(): FormNoticeAppender
{
    return new FormNoticeAppender();
}

function textField(string $name = 'שם מלא'): array
{
    return ['id' => 'field-' . md5($name), 'name' => $name, 'type' => 'text'];
}

const WHATSAPP = '<p>פנו אלינו ב-WhatsApp: 03-6living</p>';

describe('placement', function () {
    it('adds the notice to the end by default position', function () {
        $form = noticeForm([textField('שם'), textField('טלפון')]);

        expect(appender()->apply($form, WHATSAPP, FormNoticeAppender::POSITION_END))->toBeTrue();

        $properties = $form->properties;

        expect($properties)->toHaveCount(3)
            ->and($properties[2]['type'])->toBe('nf-text')
            ->and($properties[2]['content'])->toBe(WHATSAPP)
            ->and($properties[0]['name'])->toBe('שם');
    });

    it('adds the notice to the start when asked', function () {
        $form = noticeForm([textField('שם'), textField('טלפון')]);

        appender()->apply($form, WHATSAPP, FormNoticeAppender::POSITION_START);

        $properties = $form->properties;

        expect($properties)->toHaveCount(3)
            ->and($properties[0]['type'])->toBe('nf-text')
            ->and($properties[1]['name'])->toBe('שם');
    });

    it('works on a form with no fields at all', function () {
        $form = noticeForm([]);

        expect(appender()->apply($form, WHATSAPP, FormNoticeAppender::POSITION_END))->toBeTrue();
        expect($form->properties)->toHaveCount(1);
    });

    it('leaves every existing field untouched', function () {
        $fields = [textField('שם'), textField('טלפון'), textField('דוא״ל')];
        $form = noticeForm($fields);

        appender()->apply($form, WHATSAPP, FormNoticeAppender::POSITION_END);

        $after = array_slice($form->properties, 0, 3);

        expect($after)->toBe($fields);
    });
});

describe('the block it builds', function () {
    it('is an ordinary prose block the editor can move and delete', function () {
        $block = appender()->block(WHATSAPP);

        // `nf-text` is the builder's own block type, so nothing about a notice
        // is special-cased afterwards.
        expect($block['type'])->toBe('nf-text')
            ->and($block['content'])->toBe(WHATSAPP)
            ->and($block['hidden'])->toBeFalse();
    });

    it('carries an id of its own', function () {
        $first = appender()->block(WHATSAPP);
        $second = appender()->block(WHATSAPP);

        expect($first['id'])->not->toBe($second['id'])
            ->and($first['id'])->not->toBeEmpty();
    });

    it('is named from its own text rather than its markup', function () {
        $block = appender()->block('<p><strong>פנו אלינו</strong> ב-WhatsApp</p>');

        expect($block['name'])->not->toContain('<')
            ->and($block['name'])->toContain('פנו אלינו');
    });

    it('shortens a long notice into a readable name', function () {
        $block = appender()->block('<p>' . str_repeat('א', 300) . '</p>');

        expect(mb_strlen($block['name']))->toBeLessThanOrEqual(41);
    });

    it('names an empty notice rather than leaving the block nameless', function () {
        $block = appender()->block('<p>   </p>');

        expect($block['name'])->not->toBeEmpty();
    });
});

describe('running twice', function () {
    it('does not add the notice a second time', function () {
        $form = noticeForm([textField()]);

        expect(appender()->apply($form, WHATSAPP, FormNoticeAppender::POSITION_END))->toBeTrue();
        expect(appender()->apply($form, WHATSAPP, FormNoticeAppender::POSITION_END))->toBeFalse();

        expect($form->properties)->toHaveCount(2);
    });

    it('recognises the notice even when its markup was reformatted', function () {
        // An author who edited the block in the builder — bolding a word,
        // re-wrapping the paragraph — has still got the notice. Adding a second
        // copy because the tags moved would be the wrong answer.
        $form = noticeForm([textField()]);
        appender()->apply($form, WHATSAPP, FormNoticeAppender::POSITION_END);

        $properties = $form->properties;
        $properties[1]['content'] = '<div><em>פנו אלינו ב-WhatsApp:   03-6living</em></div>';
        unset($properties[1]['formy_notice']);
        $form->properties = $properties;

        expect(appender()->accepts($form, WHATSAPP))->toBeFalse();
    });

    it('still adds a genuinely different notice', function () {
        $form = noticeForm([textField()]);
        appender()->apply($form, WHATSAPP, FormNoticeAppender::POSITION_END);

        expect(appender()->apply($form, '<p>המשרד עבר לרחוב אחר</p>', FormNoticeAppender::POSITION_END))->toBeTrue();
        expect($form->properties)->toHaveCount(3);
    });

    it('treats a form that already had the text as already carrying it', function () {
        // Typed by hand in the editor, or added before this feature existed.
        $form = noticeForm([
            textField(),
            ['id' => 'x', 'name' => 'Notice', 'type' => 'nf-text', 'content' => WHATSAPP],
        ]);

        expect(appender()->accepts($form, WHATSAPP))->toBeFalse();
    });

    it('does not mistake the same words in a field label for the notice', function () {
        // Only a prose block counts. A field whose label happens to match must
        // not suppress the notice.
        $form = noticeForm([
            ['id' => 'x', 'name' => 'פנו אלינו ב-WhatsApp: 03-6living', 'type' => 'text'],
        ]);

        expect(appender()->accepts($form, WHATSAPP))->toBeTrue();
    });
});

describe('what it refuses to disturb', function () {
    it('does not touch the form title or any other attribute', function () {
        $form = noticeForm([textField()]);
        $form->submit_button_text = 'שליחה';

        appender()->apply($form, WHATSAPP, FormNoticeAppender::POSITION_END);

        expect($form->title)->toBe('טופס תביעה')
            ->and($form->submit_button_text)->toBe('שליחה');
    });

    it('survives a form whose properties are not an array', function () {
        $form = new Form();
        $form->forceFill(['title' => 'טופס', 'properties' => null]);
        $form->syncOriginal();

        expect(appender()->apply($form, WHATSAPP, FormNoticeAppender::POSITION_END))->toBeTrue();
        expect($form->properties)->toHaveCount(1);
    });

    it('does not leave a gap in the property list', function () {
        $form = noticeForm([textField('א'), textField('ב')]);

        appender()->apply($form, WHATSAPP, FormNoticeAppender::POSITION_START);

        expect(array_keys($form->properties))->toBe([0, 1, 2]);
    });
});

describe('the marker', function () {
    it('is the same for the same words however they are marked up', function () {
        $one = appender()->marker('<p>פנו אלינו</p>');
        $two = appender()->marker('<div>  פנו אלינו  </div>');

        expect($one)->toBe($two);
    });

    it('differs for different words', function () {
        expect(appender()->marker('<p>אחד</p>'))->not->toBe(appender()->marker('<p>שתיים</p>'));
    });
});
