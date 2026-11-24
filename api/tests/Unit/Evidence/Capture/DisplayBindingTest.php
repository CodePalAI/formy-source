<?php

use App\Models\Forms\Form;
use App\Services\Evidence\Binding\ChangedDefinitionBinding;
use App\Services\Evidence\Binding\DisplayBinding;
use App\Services\Evidence\Binding\InvalidBinding;
use App\Services\Evidence\Binding\MalformedBinding;
use App\Services\Evidence\Binding\WrongFormBinding;
use App\Services\Evidence\Core\Base64Url;
use App\Services\Evidence\Core\CanonicalJson;

uses(Tests\TestCase::class);

function evidenceBindingForm(int $id = 42): Form
{
    $form = new Form(['signing_evidence_profile' => 'protected']);
    $form->id = $id;

    return $form;
}

it('I-5 rejects a changed form definition for an earlier display binding', function (): void {
    config(['evidence.binding.secret' => str_repeat('a', 32)]);
    $binding = app(DisplayBinding::class)->issue(evidenceBindingForm(), 'sha-256:' . str_repeat('1', 64));

    app(DisplayBinding::class)->verify($binding['token'], evidenceBindingForm(), 'sha-256:' . str_repeat('2', 64));
})->throws(ChangedDefinitionBinding::class);

it('rejects tampered malformed and wrong-form bindings', function (): void {
    config(['evidence.binding.secret' => str_repeat('a', 32)]);
    $binding = app(DisplayBinding::class)->issue(evidenceBindingForm(), 'sha-256:' . str_repeat('1', 64));

    app(DisplayBinding::class)->verify($binding['token'] . 'x', evidenceBindingForm(), 'sha-256:' . str_repeat('1', 64));
})->throws(InvalidBinding::class);

it('rejects malformed binding tokens', function (): void {
    config(['evidence.binding.secret' => str_repeat('a', 32)]);

    app(DisplayBinding::class)->verify('not-a-token', evidenceBindingForm(), 'sha-256:' . str_repeat('1', 64));
})->throws(MalformedBinding::class);

it('rejects bindings for another form', function (): void {
    config(['evidence.binding.secret' => str_repeat('a', 32)]);
    $binding = app(DisplayBinding::class)->issue(evidenceBindingForm(1), 'sha-256:' . str_repeat('1', 64));

    app(DisplayBinding::class)->verify($binding['token'], evidenceBindingForm(2), 'sha-256:' . str_repeat('1', 64));
})->throws(WrongFormBinding::class);

it('requires protected profile and uuid id claims', function (): void {
    config(['evidence.binding.secret' => str_repeat('a', 32)]);
    $claims = [
        'v' => 1,
        'id' => 'not-a-uuid',
        'form_id' => '42',
        'definition_digest' => 'sha-256:' . str_repeat('1', 64),
        'profile' => 'standard',
        'issued_at' => '2026-09-23T00:00:00.000Z',
        'expires_at' => '2099-09-23T00:00:00.000Z',
    ];
    $payload = Base64Url::encode(CanonicalJson::encode($claims));
    $signature = Base64Url::encode(hash_hmac('sha256', 'formy-evidence-binding/v1.' . $payload, str_repeat('a', 32), true));

    app(DisplayBinding::class)->verify($payload . '.' . $signature, evidenceBindingForm(), 'sha-256:' . str_repeat('1', 64));
})->throws(MalformedBinding::class);
