<?php

use App\Http\Requests\Integration\FormIntegrationsRequest;

/**
 * `trans()` answers with the key it was handed when a line is missing, and an
 * attribute name is interpolated straight into the message an author reads. A
 * line present in one locale and absent in the other therefore does not degrade
 * — it prints `validation.attributes.integration_setting` into the middle of an
 * English sentence, which is how "The selected
 * validation.attributes.integration_setting is invalid." reached a real screen.
 */
it('answers with nothing, never with the key, when a line is missing', function () {
    // The whole failure was that `trans()` answers with the key it was handed.
    // That value is interpolated into a message an author reads, so a missing
    // line printed "The selected validation.attributes.integration_setting is
    // invalid." rather than degrading to something readable.
    $resolve = new ReflectionMethod(FormIntegrationsRequest::class, 'translatedOrNull');
    $resolve->setAccessible(true);

    expect($resolve->invoke(null, 'validation.attributes.no_such_line_anywhere'))->toBeNull()
        ->and($resolve->invoke(null, 'validation.attributes.integration_setting'))
        ->toBe(trans('validation.attributes.integration_setting'));
});

it('has an English line for every attribute the code asks for by name', function () {
    // Laravel humanises an unknown attribute on its own, so a missing line is
    // usually harmless. It is not harmless where the code calls `trans()` and
    // uses the answer unconditionally — those keys must exist in both locales.
    $explicit = [];

    foreach (glob(app_path('Integrations/Handlers/*.php')) as $file) {
        preg_match_all(
            "/trans\('validation\.attributes\.([a-z_]+)'\)/",
            file_get_contents($file),
            $matches
        );
        $explicit = array_merge($explicit, $matches[1]);
    }

    preg_match_all(
        "/trans(?:latedOrNull)?\('validation\.attributes\.([a-z_]+)'\)/",
        file_get_contents(app_path('Http/Requests/Integration/FormIntegrationsRequest.php')),
        $matches
    );
    $explicit = array_unique(array_merge($explicit, $matches[1]));

    expect($explicit)->not->toBeEmpty();

    foreach (['en', 'he'] as $locale) {
        $lines = require lang_path($locale . '/validation.php');

        foreach ($explicit as $key) {
            expect($lines['attributes'][$key] ?? null)
                ->not->toBeNull("validation.attributes.{$key} is missing from {$locale}");
        }
    }
});
