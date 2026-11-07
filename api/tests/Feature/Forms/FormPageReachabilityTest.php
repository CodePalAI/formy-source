<?php

use App\Models\Forms\Form;
use App\Service\Forms\FormPageReachability;

/**
 * The pages a respondent's route never reaches, walked the way the browser
 * walks them: a skip on a page that shows nothing is never taken, a skip to
 * a page that shows nothing lands on the next one that does, and a focused
 * form has no skips. The browser's walk asserts the same cases.
 *
 * @see client/test/fixtures/logic-hidden-parity.json (`routes`)
 * @see client/lib/forms/page-reachability.js
 */
function pageRouteParityCases(): array
{
    $fixture = json_decode(
        file_get_contents(__DIR__ . '/../../../../client/test/fixtures/logic-hidden-parity.json'),
        true,
        512,
        JSON_THROW_ON_ERROR,
    );

    return collect($fixture['routes']['cases'])
        ->mapWithKeys(fn (array $case) => [$case['name'] => [$case]])
        ->all();
}

it('finds the same unreached pages as the browser', function (array $case) {
    $form = new Form();
    $form->properties = $case['properties'];
    if (isset($case['presentation_style'])) {
        $form->presentation_style = $case['presentation_style'];
    }
    if (isset($case['document_template'])) {
        $form->document_template = $case['document_template'];
    }

    $unreached = array_map('strval', FormPageReachability::unreachedPropertyIds($form, $case['values']));
    $expected = $case['unreached'];
    sort($unreached);
    sort($expected);

    expect($unreached)->toBe($expected);
})->with(pageRouteParityCases());
