<?php

use App\Service\AI\FormChat\FormChatEditor;
use App\Service\AI\Prompts\Form\FormChatEditPrompt;
use App\Service\AI\Prompts\Form\FormChatOperationSchemas;

/**
 * The listing is the only thing standing between the model and a form's real
 * contents. What it renders decides both what the model can act on and what the
 * turn costs, so the shape is worth pinning even though the model call itself
 * is not exercised here.
 */

it('tells the model to act rather than ask, because asking spends a message', function () {
    // Every turn costs one of a small monthly allowance, so a reply that only
    // requests permission has spent the owner's money and changed nothing.
    // This is a product contract, not a style preference: it is the difference
    // between an assistant that is worth its price and one that is not.
    $template = FormChatEditPrompt::PROMPT_TEMPLATE;
    $system = (new ReflectionClass(FormChatEditPrompt::class))
        ->newInstanceWithoutConstructor();
    $method = (new ReflectionClass(FormChatEditPrompt::class))->getMethod('getSystemMessage');
    $method->setAccessible(true);

    expect($template)->toContain('ACT, DO NOT ASK')
        // Carrying out the doable part of a mixed request is the whole point:
        // refusing everything because one piece is out of reach forces a second
        // message to ask for the first piece again.
        ->and($template)->toContain('Carry out every part of the request you can')
        ->and($template)->toContain('Never end with a question.')
        ->and($method->invoke($system))->toContain('You act rather than ask');
});

it('reserves edit completion claims for the executor rather than the model', function () {
    $schema = FormChatOperationSchemas::build(['text']);
    $summary = $schema['properties']['summary']['description'];

    expect($summary)->toContain('execution determines the actual receipt')
        ->toContain('not a claim that it has been applied or saved');
});

it('can expose an existing restricted type for updates without offering it for additions', function () {
    $schema = FormChatOperationSchemas::build(['text', 'repeater'], ['text']);
    $operations = $schema['properties']['operations']['items']['anyOf'];
    $add = array_values(array_filter($operations, fn (array $operation): bool => $operation['title'] === 'AddBlock'))[0];
    $update = array_values(array_filter($operations, fn (array $operation): bool => $operation['title'] === 'UpdateBlock'))[0];

    expect(array_column($add['properties']['block']['anyOf'], '$ref'))->not->toContain('#/definitions/repeaterProperty')
        ->and(array_column($update['properties']['block']['anyOf'], '$ref'))->toContain('#/definitions/repeaterProperty');
});

it('states what it cannot do as a fact instead of inviting another message', function () {
    $template = FormChatEditPrompt::PROMPT_TEMPLATE;

    expect($template)->toContain('state these as facts and move on, never as an offer')
        // Inventing menu names is the other way a "help" answer wastes a turn:
        // it sends the owner looking for a control that may not be there.
        ->and($template)->toContain('Never invent menu names');
});

it('renders only settings the answer format can express', function () {
    // A block carries editor-only state and timestamps too. None of it is
    // actionable, so spending context on it would be paying to confuse the
    // model — and it widens what a pasted field label could be read alongside.
    $settings = FormChatEditPrompt::readableSettings([
        'id' => '11111111-1111-4111-8111-111111111111',
        'type' => 'text',
        'name' => 'שם מלא',
        'required' => true,
        'placeholder' => 'ישראל ישראלי',
        'created_at' => '2026-01-01T00:00:00Z',
        'some_editor_only_flag' => true,
    ]);

    expect($settings)->toHaveKey('required')
        ->and($settings)->toHaveKey('placeholder')
        ->and($settings)->not->toHaveKey('id')
        ->and($settings)->not->toHaveKey('name')
        ->and($settings)->not->toHaveKey('type')
        ->and($settings)->not->toHaveKey('created_at')
        ->and($settings)->not->toHaveKey('some_editor_only_flag');
});

it('lists current conditional rules with short refs without rewriting the stored rule', function () {
    $blocks = [
        ['id' => 'source-field', 'type' => 'text', 'name' => 'Source'],
        [
            'id' => 'target-field', 'type' => 'text', 'name' => 'Details',
            'logic' => [
                'actions' => ['show-block'],
                'conditions' => [
                    'operatorIdentifier' => 'and',
                    'children' => [['value' => [
                        'property_meta' => ['id' => 'source-field', 'type' => 'text'],
                        'operator' => 'is_not_empty', 'value' => true,
                    ]]],
                ],
            ],
        ],
    ];
    $reflection = new ReflectionClass(FormChatEditPrompt::class);
    $prompt = $reflection->newInstanceWithoutConstructor();
    $reflection->getProperty('blocksByRef')->setValue($prompt, FormChatEditor::mapRefs($blocks));
    $reflection->getProperty('params')->setValue($prompt, []);
    $listing = $reflection->getMethod('formatBlocks')->invoke($prompt);

    expect($listing)->toContain('current_rules:')
        ->toContain('"id":"b1"')->not->toContain('"id":"source-field"')
        ->and($reflection->getProperty('blocksByRef')->getValue($prompt)['b2']['logic'])
        ->toBe($blocks[1]['logic']);
});

it('leaves out empty settings but retains explicit false values', function () {
    $settings = FormChatEditPrompt::readableSettings([
        'type' => 'text',
        'name' => 'שם',
        'required' => false,
        'placeholder' => '',
        'help' => null,
        'multi_lines' => true,
    ]);

    expect(array_keys($settings))->toBe(['required', 'multi_lines'])
        ->and($settings['required'])->toBeFalse();
});

it('abridges a value only once it is pathologically long, and marks it when it does', function () {
    // The ceiling exists to stop one runaway value from eating the context
    // window on its own — not to abridge the ordinary long blocks a contract
    // form is made of. When it does fire, the marker is what stops the
    // fragment from being written back over the owner's text.
    $long = str_repeat('א', FormChatEditPrompt::MAX_SETTING_LENGTH + 200);

    $settings = FormChatEditPrompt::readableSettings([
        'type' => 'nf-text',
        'name' => 'הסבר',
        'content' => $long,
    ]);

    expect(mb_strlen($settings['content']))
        ->toBe(FormChatEditPrompt::MAX_SETTING_LENGTH + mb_strlen(FormChatEditPrompt::ABRIDGED_MARKER))
        ->and($settings['content'])->toEndWith(FormChatEditPrompt::ABRIDGED_MARKER);
});

it('sends a full page of terms to the model unabridged', function () {
    // The block this used to destroy: several paragraphs of a service
    // agreement, well past the old 400-character ceiling.
    $terms = str_repeat('התשלום החודשי ייגבה באמצעות הוראת קבע ביום 1 בכל חודש. ', 60);

    $settings = FormChatEditPrompt::readableSettings([
        'type' => 'nf-text',
        'name' => 'תנאי השירות',
        'content' => $terms,
    ]);

    expect($settings['content'])->toBe($terms);
});

it('lists choice options by label, under the key the answer must use', function () {
    // What the model reads back is the shape it has to produce: options live
    // nested under the field type, not under a bare `options`.
    $settings = FormChatEditPrompt::readableSettings([
        'type' => 'select',
        'name' => 'עיר',
        'select' => ['options' => [
            ['name' => 'תל אביב', 'id' => 'tlv'],
            ['name' => 'חיפה', 'id' => 'hfa'],
        ]],
    ]);

    expect($settings['select']['options'])->toBe([
        ['id' => 'tlv', 'name' => 'תל אביב'],
        ['id' => 'hfa', 'name' => 'חיפה'],
    ]);
});

it('caps a very long option list instead of listing every entry', function () {
    $options = [];
    for ($i = 0; $i < FormChatEditPrompt::MAX_LISTED_OPTIONS + 15; $i++) {
        $options[] = ['name' => 'אפשרות ' . $i, 'id' => (string) $i];
    }

    $settings = FormChatEditPrompt::readableSettings([
        'type' => 'select',
        'name' => 'בחירה',
        'select' => ['options' => $options],
    ]);

    expect($settings['select']['options'])->toHaveCount(FormChatEditPrompt::MAX_LISTED_OPTIONS + 1)
        ->and(end($settings['select']['options'])['name'])->toBe(FormChatEditPrompt::ABRIDGED_MARKER . '+15');
});

it('lists a realistic country picker in full rather than abridging it', function () {
    // The old cap was 25, which abridged nearly every real select. An owner
    // asking to translate or reorder a country list is a normal request, and it
    // cannot be served from a listing that shows a quarter of the entries.
    $options = [];
    for ($i = 0; $i < 195; $i++) {
        $options[] = ['name' => 'מדינה ' . $i, 'id' => (string) $i];
    }

    $settings = FormChatEditPrompt::readableSettings([
        'type' => 'select',
        'name' => 'מדינה',
        'select' => ['options' => $options],
    ]);

    expect($settings['select']['options'])->toHaveCount(195)
        ->and(implode('', array_column($settings['select']['options'], 'name')))->not->toContain(FormChatEditPrompt::ABRIDGED_MARKER);
});

it('offers every block type the presentation mode allows, computed included', function () {
    // Unlike the append-only field generator, an edit turn is given the ref of
    // every block in the form, so a formula it writes has real targets.
    $classic = FormChatEditPrompt::allowedFieldTypes([]);

    expect($classic)->toContain('computed')
        ->and($classic)->toContain('nf-page-break')
        ->and($classic)->toContain('signature');

    $focused = FormChatEditPrompt::allowedFieldTypes(['presentation_style' => 'focused']);

    // Focused mode shows one question per step, so there is nowhere to put a
    // page break.
    expect($focused)->not->toContain('nf-page-break');
});

it('derives a type\'s setting vocabulary from the schema itself', function () {
    // Read from the schema rather than hand-listed, so a setting added there is
    // immediately visible to an edit turn instead of silently unsupported.
    $date = FormChatEditPrompt::settingKeysFor('date');

    expect($date)->toContain('with_time')
        ->and($date)->toContain('disable_past_dates')
        // Shared core settings come along with the type's own.
        ->and($date)->toContain('required')
        ->and($date)->toContain('width')
        // `ref` is the model's handle for a block, never a setting it edits.
        ->and($date)->not->toContain('ref')
        ->and($date)->not->toContain('core');
});

/**
 * The filling experience is the one thing the chat asks about instead of doing.
 *
 * Before this existed the model had no operation for it, was never told it
 * couldn't, and so reported success on a change that never happened. The prompt
 * carries the whole fix: the tool, the permission rule, and the ban on claiming
 * it is done.
 */
it('gives the model a way to request the filling experience instead of pretending', function () {
    $template = FormChatEditPrompt::PROMPT_TEMPLATE;

    expect($template)->toContain('set_presentation_style')
        // Named in the owner's words, because the summary is written in them.
        ->and($template)->toContain('רציף')
        ->and($template)->toContain('שאלה בכל פעם')
        // The specific lie this section exists to stop.
        ->and($template)->toContain('עברתי לרציף');
});

it('does not let the general rules override the one action that must ask', function () {
    // "If they ask how to do something you can do, return the operations"
    // and "form-level settings live elsewhere" would each, read alone, produce
    // exactly the false success this feature was built to end.
    $template = FormChatEditPrompt::PROMPT_TEMPLATE;

    expect($template)->toContain('The filling experience is the one')
        ->and($template)->toContain('filling experience excepted');
});

it('lets an explicit request to confirm first outrank the act-do-not-ask rule', function () {
    // An owner editing a signed agreement asked to be told what would change
    // before it changed. The rule that saves everyone else a message made the
    // turn ignore them and edit the contract anyway.
    $template = FormChatEditPrompt::PROMPT_TEMPLATE;

    expect($template)->toContain('That instruction outranks this rule')
        ->and($template)->toContain('waiting for their go-ahead');
});

it('requires wording the owner pasted to be reproduced word for word', function () {
    // A request that pastes two paragraphs of a contract and gets back a
    // paraphrase costs the owner another message to report, and still does not
    // put their words in their form.
    $template = FormChatEditPrompt::PROMPT_TEMPLATE;

    expect($template)->toContain('reproduce it word for word')
        ->and($template)->toContain('Do not summarise it');
});

it('can answer where pre-filling lives instead of going silent', function () {
    // Four consecutive paid messages were spent asking how to pre-fill a field.
    // The turn could not answer, because it was told never to describe the
    // interface — so the owner paid four times for nothing.
    $template = FormChatEditPrompt::PROMPT_TEMPLATE;

    expect($template)->toContain('מילוי מראש ב-URL')
        ->and($template)->toContain('?<מזהה השדה>=<ערך>')
        ->and($template)->toContain('answering it *is*')
        // The question the owner asked outright — "is there an API endpoint
        // that creates a signing request with values already filled in?" — now
        // has a real answer, so the model has to be able to give it.
        ->and($template)->toContain('signing-requests');
});

it('still refuses to invent an interface it cannot see', function () {
    // The capability list is an allow-list for exactly this reason: answering
    // from it must not become licence to guess about everything else.
    $template = FormChatEditPrompt::PROMPT_TEMPLATE;

    expect($template)->toContain('answer from this list, and only this list')
        ->and($template)->toContain('say you do not know');
});

it('permits the summary to say a form operation is still waiting', function () {
    // The blanket "never an offer" rule would otherwise force the model to
    // choose between disobeying it and claiming a pending change was applied.
    $schema = FormChatOperationSchemas::build(['text']);

    expect($schema['properties']['summary']['description'])
        ->toContain('waiting for confirmation');
});

it('states the current mode outright so a no-op switch is never requested', function () {
    foreach ([
        'classic' => 'currently in CLASSIC mode',
        'focused' => 'currently in FOCUSED mode',
    ] as $mode => $expected) {
        // Built without the constructor: it resolves a completer from the
        // container, which this unit test has no reason to stand up. Every
        // typed property `getPromptVariables` reads has to be seeded by hand
        // as a result.
        $reflection = new ReflectionClass(FormChatEditPrompt::class);
        $prompt = $reflection->newInstanceWithoutConstructor();

        $seed = [
            'formPrompt' => 'עברו לרציף',
            'formTitle' => 'טופס',
            'blocksByRef' => [],
            'focusRefs' => [],
            'history' => [],
            'params' => ['presentation_style' => $mode],
        ];

        foreach ($seed as $name => $value) {
            $property = $reflection->getProperty($name);
            $property->setAccessible(true);
            $property->setValue($prompt, $value);
        }

        $method = $reflection->getMethod('getPromptVariables');
        $method->setAccessible(true);

        expect($method->invoke($prompt)['{modeConstraints}'])->toContain($expected);
    }
});

it('stops the summary from re-reading the change list back to the owner', function () {
    // The modal renders every changed block as its own line under the reply.
    // A summary that names them again is the same information twice, which is
    // how a four-field request came back as a paragraph followed by a wall of
    // receipts. The instruction lives in both places the model reads: the
    // template it reasons from, and the field description it writes into.
    $template = FormChatEditPrompt::PROMPT_TEMPLATE;
    $schema = FormChatOperationSchemas::build(['text']);

    expect($template)->toContain('the interface already lists your changes')
        ->and($template)->toContain('the same information twice')
        // No warm-up and no wind-down: both are pure length on a reply whose
        // whole job is to be scanned.
        ->and($template)->toContain('No preamble and no sign-off');

    expect($schema['properties']['summary']['description'])
        ->toContain('briefly describe the proposed work')
        ->toContain('No preamble or sign-off');
});

it('does not clamp an answer that has no change list under it', function () {
    // The brevity rule exists because the UI repeats the detail. When the turn
    // answered a question and changed nothing, there is no list to lean on, so
    // the same rule would truncate the entire reply into one sentence.
    $template = FormChatEditPrompt::PROMPT_TEMPLATE;
    $schema = FormChatOperationSchemas::build(['text']);

    expect($template)->toContain('the summary is the entire')
        ->and($template)->toContain('do not truncate a real answer');

    // The description used to end this sentence with "so answer properly" and
    // then say "Past tense" for every summary alike. The two cannot both be
    // obeyed: the only past-tense way to answer a question is to report that
    // you answered it, and the model duly produced "הסברתי איך מעבירים ערכים"
    // — the claim of an answer, in the one field where the answer itself was
    // supposed to be.
    expect($schema['properties']['summary']['description'])
        ->toContain('this is the whole response, so write the answer itself');
});

it('keeps a huge form inside the listing budget', function () {
    // The shrink loop is bounded, so a form large enough to survive every step
    // used to be sent whole regardless: an owner with a few hundred blocks got
    // a prompt several times the intended size, which is a bill they did not
    // agree to and a request the provider may refuse outright.
    $blocks = [];
    for ($i = 0; $i < 400; $i++) {
        $blocks["b$i"] = [
            'id' => sprintf('%08d-1111-4111-8111-111111111111', $i),
            'type' => 'nf-text',
            'name' => "Block $i",
            'content' => str_repeat('א', 2_000),
        ];
    }

    $prompt = (new ReflectionClass(FormChatEditPrompt::class))->newInstanceWithoutConstructor();
    foreach (['blocksByRef' => $blocks, 'params' => []] as $name => $value) {
        $property = (new ReflectionClass(FormChatEditPrompt::class))->getProperty($name);
        $property->setAccessible(true);
        $property->setValue($prompt, $value);
    }

    $method = (new ReflectionClass(FormChatEditPrompt::class))->getMethod('formatBlocks');
    $method->setAccessible(true);
    $listing = $method->invoke($prompt);

    expect(mb_strlen($listing))->toBeLessThanOrEqual(FormChatEditPrompt::MAX_LISTING_LENGTH + 200)
        // and it says it is partial rather than pretending the rest do not exist
        ->and($listing)->toContain('not listed');
});

it('shrinks a long choice list too when the form will not fit', function () {
    // Options are counted in entries, not characters, so a fixed cap sits
    // outside the shrink loop entirely: forty country pickers are the same size
    // at every step and the loop can never bring them under budget.
    $options = array_map(fn ($i) => ['id' => "o$i", 'name' => "Country $i"], range(1, 300));

    $roomy = FormChatEditPrompt::readableSettings(
        ['type' => 'select', 'select' => ['options' => $options]],
        FormChatEditPrompt::MAX_SETTING_LENGTH
    );

    $tight = FormChatEditPrompt::readableSettings(
        ['type' => 'select', 'select' => ['options' => $options]],
        400
    );

    expect(count($tight['select']['options']))->toBeLessThan(count($roomy['select']['options']))
        // still marked, so the editor restores what was hidden
        ->and(end($tight['select']['options'])['name'])->toContain(FormChatEditPrompt::ABRIDGED_MARKER);
});

it('tells the model that an "@" in the message points at a block', function () {
    // The owner tags blocks inside the sentence now — "make @Email required" —
    // so the message the model reads contains the marker. Left unexplained, a
    // tag is just text, and the likeliest reading of text in an instruction is
    // that it should be copied into the block being written.
    $reflection = new ReflectionClass(FormChatEditPrompt::class);
    $prompt = $reflection->newInstanceWithoutConstructor();

    $property = $reflection->getProperty('focusRefs');
    $property->setAccessible(true);
    $property->setValue($prompt, ['b3']);

    $method = $reflection->getMethod('formatFocus');
    $method->setAccessible(true);
    $note = $method->invoke($prompt);

    expect($note)->toContain('b3')
        ->and($note)->toContain('"@"')
        ->and($note)->toContain('rather than as words to use')
        // The list that follows is refs, and the sentence has to say so: named
        // right after "writing @ before the block name", a bare list of refs
        // reads as though the refs were the names the owner typed.
        ->and($note)->toContain('by ref')
        // And the refs have to outrank the names, because the editor numbers
        // repeats — a form with two blocks called "Phone" sends "@Phone 2",
        // which appears nowhere in the block list.
        ->and($note)->toContain('the refs are right');
});

it('tells the model to work the blocks out for itself when nothing is tagged', function () {
    $reflection = new ReflectionClass(FormChatEditPrompt::class);
    $prompt = $reflection->newInstanceWithoutConstructor();

    $property = $reflection->getProperty('focusRefs');
    $property->setAccessible(true);
    $property->setValue($prompt, []);

    $method = $reflection->getMethod('formatFocus');
    $method->setAccessible(true);

    expect($method->invoke($prompt))->toContain('did not single out any block');
});
