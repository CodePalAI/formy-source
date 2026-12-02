<?php

use App\Integrations\Google\Drive\FolderPath;

/**
 * A folder name in someone's Drive, built out of what a respondent typed.
 *
 * Every rule here is a way the path could otherwise be turned against the owner
 * — an invented folder level, a hidden folder, two answers collapsing into one
 * — or simply made useless, which for a feature whose whole point is sorting is
 * the same failure.
 */
beforeEach(function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $this->form = $this->createForm($user, $workspace);
    $this->textField = collect($this->form->properties)->firstWhere('type', 'text')['id'];
});

function mention(string $fieldId): string
{
    return '<span mention="true" mention-field-id="' . $fieldId . '">שדה</span>';
}

function dateMention(string $fieldId, string $part): string
{
    return '<span mention="true" mention-field-id="' . $fieldId
        . '" mention-date-part="' . $part . '">תאריך</span>';
}

function dateFieldId($form): string
{
    return collect($form->properties)->firstWhere('type', 'date')['id'];
}

it('answers nothing for a template nobody wrote', function () {
    expect(FolderPath::resolve('', $this->form, []))->toBe([]);
    expect(FolderPath::resolve(null, $this->form, []))->toBe([]);
});

it('splits a literal path into folders', function () {
    expect(FolderPath::resolve('מרכז החינוך/2026', $this->form, []))
        ->toBe(['מרכז החינוך', '2026']);
});

it('fills the path from the answers that came with the files', function () {
    $template = 'תיקים/' . mention($this->textField);

    expect(FolderPath::resolve($template, $this->form, [$this->textField => 'מרכז החינוך']))
        ->toBe(['תיקים', 'מרכז החינוך']);
});

it('names an empty answer rather than dropping the folder', function () {
    $template = mention($this->textField) . '/קבצים';

    // Dropping it would quietly move a whole branch of files one level up,
    // into the folder belonging to a different institution.
    expect(FolderPath::resolve($template, $this->form, []))
        ->toBe([FolderPath::EMPTY_SEGMENT, 'קבצים']);
});

it('refuses to let an answer invent a folder level', function () {
    expect(FolderPath::resolve(mention($this->textField), $this->form, [$this->textField => 'א/ב']))
        ->toBe(['א ב']);
});

it('strips the characters a synced folder cannot hold', function () {
    expect(FolderPath::resolve(mention($this->textField), $this->form, [$this->textField => 'a:b*c?d|e']))
        ->toBe(['a b c d e']);
});

it('drops anything in an answer that looks like markup', function () {
    // `<...>` is removed as a tag before the character filter ever sees it,
    // which is the same outcome by a different route: it cannot reach a folder
    // name either way.
    expect(FolderPath::resolve(mention($this->textField), $this->form, [$this->textField => 'a<b>c']))
        ->toBe(['ac']);
});

it('does not let an answer hide the folder it makes', function () {
    expect(FolderPath::resolve(mention($this->textField), $this->form, [$this->textField => '.hidden']))
        ->toBe(['hidden']);
});

it('folds trailing dots and spaces, which some systems strip anyway', function () {
    // Left alone, "2026." and "2026" are one folder on Windows and two here.
    expect(FolderPath::resolve(mention($this->textField), $this->form, [$this->textField => '2026. ']))
        ->toBe(['2026']);
});

it('keeps markup out of a folder name', function () {
    expect(FolderPath::resolve('<b>שנה</b>', $this->form, []))->toBe(['שנה']);
});

it('caps a name long enough to be a nuisance', function () {
    $long = FolderPath::resolve(mention($this->textField), $this->form, [$this->textField => str_repeat('א', 250)]);

    expect(mb_strlen($long[0]))->toBe(100);
});

it('stops a runaway template from making a folder per level forever', function () {
    expect(FolderPath::resolve('a/b/c/d/e/f/g/h', $this->form, []))->toHaveCount(5);
});

it('drops the empty segments a trailing or doubled slash leaves behind', function () {
    expect(FolderPath::resolve('a//b/', $this->form, []))->toBe(['a', 'b']);
});


/**
 * Filing by date is the first thing anyone reaches for, and a full date makes a
 * folder per day: a year of invoices became 250-odd folders, which is the same
 * as not sorting them at all.
 */
it('files a date by its month when that is what the author asked for', function () {
    $date = dateFieldId($this->form);

    expect(FolderPath::resolve(dateMention($date, 'month'), $this->form, [$date => '2026-07-12']))
        ->toBe(['07']);
});

it('files a date by its year', function () {
    $date = dateFieldId($this->form);

    expect(FolderPath::resolve(dateMention($date, 'year'), $this->form, [$date => '2026-07-12']))
        ->toBe(['2026']);
});

it('builds the year-then-month tree that sorts in Drive', function () {
    $date = dateFieldId($this->form);
    $template = dateMention($date, 'year') . '/' . dateMention($date, 'month');

    expect(FolderPath::resolve($template, $this->form, [$date => '2026-07-12']))
        ->toBe(['2026', '07']);
});

it('lets an author compose one flat month folder', function () {
    $date = dateFieldId($this->form);
    $template = dateMention($date, 'month') . '.' . dateMention($date, 'year');

    expect(FolderPath::resolve($template, $this->form, [$date => '2026-07-12']))
        ->toBe(['07.2026']);
});

it('zero-pads a month so every folder in a year reads the same width', function () {
    $date = dateFieldId($this->form);

    expect(FolderPath::resolve(dateMention($date, 'month'), $this->form, [$date => '2026-03-04']))
        ->toBe(['03']);
});

it('files a date range by the date the filing is about', function () {
    $date = dateFieldId($this->form);

    expect(FolderPath::resolve(dateMention($date, 'month'), $this->form, [$date => ['2026-07-12', '2026-08-02']]))
        ->toBe(['07']);
});

it('leaves a full date exactly as it rendered before', function () {
    $date = dateFieldId($this->form);

    // No attribute means no change: the mention goes through the same path it
    // always did, so every folder path written before this existed still
    // resolves to the folder it resolved to then.
    expect(FolderPath::resolve(mention($date), $this->form, [$date => '2026-07-12']))
        ->toBe(['12 07 2026']);
});

it('names the gap when the date never arrived', function () {
    $date = dateFieldId($this->form);

    expect(FolderPath::resolve(dateMention($date, 'month'), $this->form, []))
        ->toBe([FolderPath::EMPTY_SEGMENT]);
});

it('files an unreadable date under what was actually stored', function () {
    // A field switched from text to date keeps the answers it already had.
    // There is no month to file this under, but there *is* an answer, so
    // calling it "no value" would be a lie the owner cannot trace. The odd
    // folder is the trail back to the bad answer.
    $date = dateFieldId($this->form);

    expect(FolderPath::resolve(dateMention($date, 'month'), $this->form, [$date => 'לא תאריך']))
        ->toBe(['לא תאריך']);
});

it('ignores a part it does not know rather than guessing one', function () {
    $date = dateFieldId($this->form);

    expect(FolderPath::resolve(dateMention($date, 'century'), $this->form, [$date => '2026-07-12']))
        ->toBe(['12 07 2026']);
});

it('refuses to shorten a field that is not a date', function () {
    // The attribute is written by the picker, but a stored template is just a
    // string, and a field can change type long after it was written.
    expect(FolderPath::resolve(dateMention($this->textField, 'month'), $this->form, [$this->textField => 'מרכז החינוך']))
        ->toBe(['מרכז החינוך']);
});

it('does not put back the trailing space that truncation would reintroduce', function () {
    // Trailing dots and spaces are stripped by Windows on sync, so two answers
    // that Drive keeps apart collapse into one folder. Trimming before cutting
    // to length left the cut free to undo the trim.
    $answer = str_repeat('א', 99) . ' בית';

    $resolved = FolderPath::resolve(mention($this->textField), $this->form, [$this->textField => $answer]);

    expect($resolved[0])->toBe(rtrim($resolved[0]))
        ->and(mb_strlen($resolved[0]))->toBeLessThanOrEqual(100);
});

it('does not put back a trailing dot either', function () {
    $answer = str_repeat('x', 99) . '.yyyy';

    $resolved = FolderPath::resolve(mention($this->textField), $this->form, [$this->textField => $answer]);

    expect(str_ends_with($resolved[0], '.'))->toBeFalse();
});

it('refuses to take a month from a field that only holds a time', function () {
    // An "hours only" field is still `type: date` but stores a bare H:i, and
    // Carbon reads that by grafting today onto it — which would file every
    // submission under whichever month the queue happened to run in.
    $form = $this->form;
    $properties = $form->properties;
    $properties[] = ['id' => 'clock', 'name' => 'שעה', 'type' => 'date', 'time_only' => true];
    $form->properties = $properties;

    $resolved = FolderPath::resolve(dateMention('clock', 'month'), $form, ['clock' => '14:30']);

    // The wall-clock month is exactly the wrong answer here.
    expect($resolved)->not->toBe([now()->format('m')]);
});
