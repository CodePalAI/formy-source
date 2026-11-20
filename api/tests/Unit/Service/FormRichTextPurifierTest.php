<?php

use App\Service\Forms\FormRichTextPurifier;

uses(\Tests\TestCase::class);

it('purifies the description, help, text blocks and repeater help', function () {
    $marker = '<img src=x onerror=document.body.prepend(String.fromCharCode(88))>';
    $form = FormRichTextPurifier::purify([
        'description' => "<p>hi</p>{$marker}",
        'properties' => [
            ['id' => 'a', 'type' => 'text', 'help' => "<p>help</p><<x>img src=x onerror=alert(1)>"],
            ['id' => 'b', 'type' => 'nf-text', 'content' => "<p>text</p>{$marker}"],
            ['id' => 'c', 'type' => 'repeater', 'repeater' => ['fields' => [['id' => 'd', 'type' => 'text', 'help' => "<b>x</b>{$marker}"]]]],
        ],
    ]);

    $all = json_encode($form);
    expect($all)->not->toContain('<img')
        ->and($all)->not->toContain('<\\/x>')
        ->and($form['properties'][0]['help'])->toContain('&lt;')
        ->and($form['description'])->toContain('<p>hi</p>')
        ->and($form['properties'][0]['help'])->toContain('<p>help</p>')
        ->and($form['properties'][2]['repeater']['fields'][0]['help'])->toContain('<b>x</b>');
});

it('serves the public form with purified rich text', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public']);
    $properties = $form->properties;
    $properties[0]['help'] = '<p>ok</p><img src=x onerror=alert(1)>';
    $form->forceFill(['description' => '<p>d</p><svg onload=alert(1)></svg>', 'properties' => $properties])->saveQuietly();
    $this->actingAsGuest();

    $response = $this->getJson(route('forms.show', $form->slug))->assertSuccessful();

    expect($response->json('description'))->toBe('<p>d</p>')
        ->and($response->json('properties.0.help'))->toBe('<p>ok</p>');
});
