<?php

use App\Models\Template;
use App\Rules\CustomSlugRule;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

/**
 * Slugs are generated with `Str::slug()`, whose default `en` transliteration map drops
 * every Hebrew character. On a Hebrew-first product that meant the generated slug carried
 * none of the title, and for `Template` -- which has no random suffix -- it collapsed to
 * the empty string, which `spatie/laravel-sluggable` then "uniquified" into `-1`, `-2`, ...
 * Those values are not accepted by this application's own `CustomSlugRule`, so the system
 * was generating slugs it would reject on input.
 */
function makeTemplateNamed(App\Models\User $user, string $name): Template
{
    return Template::create([
        'creator_id' => $user->id,
        'name' => $name,
        'description' => 'תיאור',
        'short_description' => 'תיאור קצר',
        'publicly_listed' => true,
        'structure' => ['title' => $name, 'properties' => []],
        'questions' => [],
        'industries' => [],
        'types' => [],
        'related_templates' => [],
    ]);
}

it('gives a hebrew-named template a slug carrying its name, not a bare counter', function () {
    $user = $this->actingAsUser();

    $template = makeTemplateNamed($user, 'טופס יצירת קשר');

    expect($template->slug)->toBe('tvps-ytsyrt-qshr');
});

it('keeps hebrew-named template slugs distinct rather than colliding on a counter', function () {
    $user = $this->actingAsUser();

    $first = makeTemplateNamed($user, 'שאלון שביעות רצון');
    $second = makeTemplateNamed($user, 'טופס הרשמה לאירוע');

    // Before the fix both slugified to '' and became '-1' and '-2': neither carried any
    // information about the template, and the ordering was global rather than per-name.
    expect($first->slug)->toBe('shalvn-shbyvt-rtsvn')
        ->and($second->slug)->not->toBe($first->slug)
        ->and($second->slug)->not->toStartWith('-');
});

it('generates hebrew template slugs this application would itself accept', function () {
    $user = $this->actingAsUser();

    foreach (['טופס יצירת קשר', 'שאלון שביעות רצון', 'טופס 2026', 'נספח צה"ל'] as $name) {
        $template = makeTemplateNamed($user, $name);

        $validator = Validator::make(
            ['slug' => $template->slug],
            ['slug' => [new CustomSlugRule()]]
        );

        expect($validator->passes())->toBeTrue(
            "Generated slug '{$template->slug}' for '{$name}' fails CustomSlugRule"
        );
    }
});

it('leaves non-hebrew template names slugifying exactly as before', function () {
    $user = $this->actingAsUser();

    // The `he` map must be strictly additive: adopting it may not move Latin, Cyrillic
    // or Arabic names off the slug they already had, or existing links would rot.
    $expected = [
        'Contact Form' => 'contact-form',
        'señor & co' => 'senor-co',
        'Ünnepi űrlap' => 'unnepi-urlap',
        'нужный опрос' => 'nuznyi-opros',
        'نموذج اتصال' => 'nmothg-atsal',
    ];

    foreach ($expected as $name => $slug) {
        expect(makeTemplateNamed($user, $name)->slug)->toBe($slug);
    }
});

it('gives a hebrew-titled form a slug that carries its title', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'טופס יצירת קשר']);

    // The form generator appends `Str::random(6)`, so the slug was never empty -- but it
    // was *only* the random suffix, leaving every Hebrew form with an opaque public URL
    // while English forms kept a readable one.
    expect($form->slug)->toStartWith('tvps-ytsyrt-qshr-')
        ->and(Str::after($form->slug, 'tvps-ytsyrt-qshr-'))->not->toBe('');
});

it('keeps generated form slugs valid for this application own slug rule', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'שאלון שביעות רצון']);

    $validator = Validator::make(
        ['slug' => $form->slug],
        ['slug' => [new CustomSlugRule()]]
    );

    expect($validator->passes())->toBeTrue("Generated form slug '{$form->slug}' fails CustomSlugRule");
});
