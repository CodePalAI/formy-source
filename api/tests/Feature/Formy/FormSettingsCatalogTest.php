<?php

use App\Service\AI\FormChat\FormSettingsCatalog;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;
use App\Models\Forms\Form;
use App\Http\Requests\StoreFormRequest;
use Illuminate\Http\Request;

/*
 * The settings catalog against the three things outside it that have to agree.
 *
 * The catalog is the single source of truth for what the chat assistant may
 * change about a form. Three separate consumers read it — the response schema,
 * the validator, and the prompt listing — and all three are in PHP, so they
 * cannot drift. Two things can:
 *
 *  - the *values* it offers the model, against the values the form model and
 *    the save-time request actually accept. A theme the catalog invents is not
 *    rejected anywhere the model can see; it is accepted by the turn, applied
 *    in the editor, and refused at save with a validation error on a field the
 *    owner never touched.
 *  - the client's copy of the key list, which is what sends the current
 *    settings, merges the patch, and captures the undo snapshot. A key missing
 *    there is a change the owner cannot undo.
 */

it('only offers enum values the form itself accepts', function () {
    $domains = [
        'theme' => Form::THEMES,
        'size' => Form::SIZES,
        'border_radius' => Form::BORDER_RADIUS,
        'width' => Form::WIDTHS,
        'dark_mode' => Form::DARK_MODE_VALUES,
        'success_template' => Form::SUCCESS_TEMPLATES,
    ];

    foreach (FormSettingsCatalog::spec() as $action => $descriptors) {
        foreach ($descriptors as $key => $descriptor) {
            if (! isset($domains[$key])) {
                continue;
            }

            expect($descriptor['kind'])->toBe('enum', "{$action}.{$key} must be an enum");
            expect($descriptor['values'])->toEqualCanonicalizing(
                $domains[$key],
                "{$action}.{$key} offers values the form does not accept",
            );
        }
    }
});

it('only offers settings the save request itself accepts', function () {
    // The gap this closes is invisible from either side alone: a key the
    // catalog invents is applied happily in the editor and then refused at
    // save, as a validation error on a field the owner never went near and
    // cannot find.
    // The request overrides `FormRequest::__construct` to pick the form out of
    // the route, so its own HTTP state is never initialised. Doing it by hand
    // is the cost of reading the rules without going through the router.
    $request = new StoreFormRequest(Request::create('/open/forms', 'POST'));
    $request->initialize();
    $request->setContainer(app());

    $rules = array_keys($request->rules());

    foreach (FormSettingsCatalog::spec() as $action => $descriptors) {
        foreach ($descriptors as $key => $descriptor) {
            [$container, $target] = FormSettingsCatalog::target($key, $descriptor);
            $path = $container === null ? $target : "{$container}.{$target}";

            expect(in_array($path, $rules, true))
                ->toBeTrue("{$action}.{$key} writes `{$path}`, which the form save rejects");
        }
    }
});

it('gates every paid setting on a feature the capability map knows', function () {
    // `GeneratedFormCapabilities::allows()` fails open on an unknown key, so a
    // feature name with a typo in it does not raise — it silently ungates a
    // paid setting for every account. The map is the only place that can catch
    // it, which is why the catalog's names are checked against it here.
    $known = array_values(GeneratedFormCapabilities::FORM_SETTING_FEATURES);

    foreach (FormSettingsCatalog::spec() as $action => $descriptors) {
        foreach ($descriptors as $key => $descriptor) {
            if (! isset($descriptor['feature'])) {
                continue;
            }

            expect(in_array($descriptor['feature'], $known, true))
                ->toBeTrue("{$action}.{$key} is gated on a feature nothing maps to");
        }
    }
});

it('keeps the client key list in step with the catalog', function () {
    $module = base_path('../client/lib/forms/ai-chat-settings.js');
    expect(file_exists($module))->toBeTrue('the client settings module has moved or been deleted');

    $source = file_get_contents($module);

    $list = function (string $name) use ($source): array {
        expect(preg_match('/export const ' . $name . ' = \[(.*?)\]/s', $source, $matches))->toBe(1, "{$name} not found");
        preg_match_all("/'([a-z_]+)'/", $matches[1], $keys);

        return $keys[1];
    };

    $expectedDirect = [];
    $expectedContainers = [];

    foreach (FormSettingsCatalog::spec() as $descriptors) {
        foreach ($descriptors as $key => $descriptor) {
            [$container, $target] = FormSettingsCatalog::target($key, $descriptor);

            if ($container === null) {
                $expectedDirect[] = $target;
                continue;
            }

            $expectedContainers[] = $container;
        }
    }

    expect($list('AI_CHAT_SETTING_KEYS'))->toEqualCanonicalizing(array_values(array_unique($expectedDirect)));
    expect($list('AI_CHAT_SETTING_CONTAINERS'))->toEqualCanonicalizing(array_values(array_unique($expectedContainers)));
});

it('names a translated group for every action the client can be sent', function () {
    // The change row reads "Form settings updated: <group>", and the group is
    // translated client-side from the action name. An action with no entry
    // renders the fallback, which is true but says nothing.
    $he = json_decode(file_get_contents(base_path('../client/i18n/lang/he.json')), true);
    $groups = $he['editor']['ai_chat']['setting_groups'] ?? [];

    foreach (array_keys(FormSettingsCatalog::spec()) as $action) {
        expect(isset($groups[$action]))->toBeTrue("no Hebrew name for the {$action} group");
    }
});
