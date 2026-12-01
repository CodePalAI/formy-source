<?php

use App\Service\AI\FormChat\FormChatEditor;

/**
 * Renaming the form from the chat.
 *
 * Owners ask for this constantly, and until now the assistant had no way to do
 * it — which in practice meant saying it had. The rename is applied outright
 * rather than proposed, so the guards live here: anything that would report a
 * change the form did not take is dropped before it reaches the owner.
 */
it('takes a new name', function () {
    expect(FormChatEditor::renameTo('אישור התקשרות והזמנת שירותים', ['form_title' => 'טופס ללא שם']))
        ->toBe('אישור התקשרות והזמנת שירותים');
});

it('drops a rename to the name the form already has', function () {
    // Otherwise the turn banks an undo step and reports work for nothing.
    expect(FormChatEditor::renameTo('  טופס קשר  ', ['form_title' => 'טופס קשר']))->toBeNull();
});

it('drops a blank name', function () {
    expect(FormChatEditor::renameTo('   ', []))->toBeNull();
    expect(FormChatEditor::renameTo('', []))->toBeNull();
});

it('drops anything that is not a string', function () {
    expect(FormChatEditor::renameTo(null, []))->toBeNull();
    expect(FormChatEditor::renameTo(['a'], []))->toBeNull();
    expect(FormChatEditor::renameTo(42, []))->toBeNull();
});

it('collapses a name a model wrapped over two lines', function () {
    // A form name is one line everywhere it is shown.
    expect(FormChatEditor::renameTo("אישור התקשרות\n  והזמנת שירותים", []))
        ->toBe('אישור התקשרות והזמנת שירותים');
});

it('drops a name longer than the column can hold', function () {
    // Reporting a rename the database then rejects is the exact failure this
    // area exists to stop.
    expect(FormChatEditor::renameTo(str_repeat('א', FormChatEditor::MAX_TITLE_LENGTH + 1), []))
        ->toBeNull();

    expect(FormChatEditor::renameTo(str_repeat('א', FormChatEditor::MAX_TITLE_LENGTH), []))
        ->toBe(str_repeat('א', FormChatEditor::MAX_TITLE_LENGTH));
});

it('renames when the form has no name yet', function () {
    expect(FormChatEditor::renameTo('טופס חדש', ['form_title' => '']))->toBe('טופס חדש');
});

/**
 * Telling the two silences apart.
 *
 * `renameTo` returns null for a request that asked for no rename and for one
 * that asked for an impossible rename, and the caller has to distinguish them:
 * the first is nothing to say, the second is a turn whose summary may already
 * claim the form was renamed. Normalising separately is what makes that
 * possible.
 */
it('reports a proposed name even when it is too long to use', function () {
    $tooLong = str_repeat('א', FormChatEditor::MAX_TITLE_LENGTH + 1);

    expect(FormChatEditor::renameTo($tooLong, []))->toBeNull()
        ->and(FormChatEditor::normalizeTitle($tooLong))->toBe($tooLong);
});

it('reports nothing at all when no rename was asked for', function () {
    expect(FormChatEditor::normalizeTitle(null))->toBeNull()
        ->and(FormChatEditor::normalizeTitle('   '))->toBeNull()
        ->and(FormChatEditor::normalizeTitle(42))->toBeNull();
});

it('measures a proposed name after collapsing it, not before', function () {
    // A model that wrapped and indented a long legal name has not written a
    // longer name — it has written the same name with whitespace in it.
    // Measuring the raw string would reject a title that fits perfectly once
    // collapsed, and the owner would be told their name was too long by a
    // count they cannot see.
    $name = trim(str_repeat('אישור התקשרות ', 8));
    $wrapped = str_replace(' ', "\n        ", $name);

    expect(mb_strlen($wrapped))->toBeGreaterThan(mb_strlen($name))
        ->and(FormChatEditor::normalizeTitle($wrapped))->toBe($name)
        ->and(FormChatEditor::renameTo($wrapped, []))->toBe($name);
});

it('states the length it enforces in the schema the model is given', function () {
    // The model cannot avoid a ceiling nobody told it about. Pinned because the
    // description is prose and the constant is code, and they drift apart in
    // exactly the direction that produces a rejected rename.
    $schema = json_encode(
        \App\Service\AI\Prompts\Form\FormChatOperationSchemas::build(),
        JSON_UNESCAPED_UNICODE
    );

    expect($schema)->toContain((string) FormChatEditor::MAX_TITLE_LENGTH);
});
