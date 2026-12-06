<?php

use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Payments\PaymentConnection;
use App\Models\Template;
use App\Models\User;
use App\Service\Morning\Config\MorningIntegrationSettings;
use App\Service\Morning\MorningConfigurationValidator;
use App\Service\Payments\PaymentBlock;
use App\Service\Payments\PaymentFormConflicts;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Config;
use Tests\Helpers\PaymentScenario;

/*
|--------------------------------------------------------------------------
| A payment block among the form's other settings
|--------------------------------------------------------------------------
|
| What the form payload tells a respondent and the owner, the settings that
| cannot live with a payment (in both directions), and the copies of a form
| that must not keep pointing at the business's terminal.
|
*/

beforeEach(function () {
    Cache::flush();
    PaymentScenario::enable();
});

function blockOf(array $properties): ?array
{
    return PaymentBlock::find($properties);
}

describe('the form payload', function () {
    it('shows a respondent only what the summary card needs', function () {
        $scenario = PaymentScenario::create($this, ['document' => ['mode' => 'cardcom', 'name_field_id' => 'name', 'email_field_id' => 'email']]);
        $scenario->form->forceFill(['visibility' => 'public'])->save();
        $this->actingAsGuest();

        $form = $this->getJson(route('forms.show', $scenario->form->slug))->assertOk()->json();
        $block = blockOf($form['properties']);

        expect($block)->not->toHaveKeys(['connection_id', 'prefill'])
            ->and($block['document'])->toBe(['mode' => 'cardcom'])
            ->and($block['amount'])->toBe('180')
            ->and($form['payment_state'])->toBe(['state' => 'ready', 'test_mode' => false])
            ->and(json_encode($form))->not->toContain($scenario->connection->public_id);
    });

    it('tells the owner why the form cannot take payments', function () {
        $scenario = PaymentScenario::create($this);
        $scenario->connection->forceFill(['status' => PaymentConnection::STATUS_INVALID])->save();

        $form = $this->getJson(route('open.forms.show', $scenario->form->slug))->assertOk()->json();

        expect(blockOf($form['properties'])['connection_id'])->toBe($scenario->connection->public_id)
            ->and($form['payment_state'])->toBe([
                'state' => 'unavailable',
                'reason' => 'connection_invalid',
                'test_mode' => false,
                'connection_id' => $scenario->connection->public_id,
            ]);
    });

    it('closes the form to respondents, in neutral words, while it cannot take payments', function () {
        $scenario = PaymentScenario::create($this);
        $scenario->form->forceFill(['visibility' => 'public'])->save();
        $this->actingAsGuest();

        expect($this->getJson(route('forms.show', $scenario->form->slug))->assertOk()->json('temporarily_unavailable'))->toBeFalse();

        $scenario->connection->forceFill(['status' => PaymentConnection::STATUS_INVALID])->save();
        $form = $this->getJson(route('forms.show', $scenario->form->slug))->assertOk()->json();

        expect($form['temporarily_unavailable'])->toBeTrue()
            ->and($form['payment_state'])->toBe(['state' => 'unavailable', 'test_mode' => false]);
    });

    it('says nothing about payments on a form without the block', function () {
        $user = $this->actingAsTierUser('lite');
        $form = $this->createForm($user, $this->createUserWorkspace($user));

        expect($this->getJson(route('open.forms.show', $form->slug))->assertOk()->json())
            ->not->toHaveKey('payment_state');
    });

    // The inherited Stripe block charges before sending, so it keeps forcing
    // auto-save; a Cardcom block charges after the response is saved.
    it('leaves the owner\'s auto-save choice alone on a Cardcom form', function () {
        $scenario = PaymentScenario::create($this);
        $scenario->form->forceFill(['auto_save' => false])->save();
        $autoSave = fn () => $this->getJson(route('open.forms.show', $scenario->form->slug))->assertOk()->json('auto_save');

        expect($autoSave())->toBeFalse();

        $scenario->form->forceFill(['properties' => [
            ['id' => 'stripe', 'type' => 'payment', 'name' => 'Pay', 'amount' => 10, 'currency' => 'USD'],
        ]])->save();

        expect($autoSave())->toBeTrue();
    });
});

describe('settings a payment cannot live with', function () {
    // Editable responses are a Pro feature: on Lite the plan takes them away
    // before anything else looks at the form.
    it('refuses to make responses editable on a form that takes payments', function () {
        $scenario = PaymentScenario::create($this, [], [], 'pro');
        $data = (new \App\Http\Resources\FormResource($scenario->form))->toArray(request());
        $data['editable_submissions'] = true;

        $this->putJson(route('open.forms.update', $scenario->form), $data, ['If-Match' => $data['etag']])
            ->assertStatus(422)
            ->assertJsonPath('errors.editable_submissions.0', PaymentFormConflicts::message(PaymentFormConflicts::EDITABLE_SUBMISSIONS));

        expect((bool) $scenario->form->fresh()->editable_submissions)->toBeFalse();
    });

    it('refuses a payment block on a form whose responses are editable', function () {
        $scenario = PaymentScenario::create($this, [], [], 'pro');
        $properties = $scenario->form->properties;
        $scenario->form->forceFill([
            'editable_submissions' => true,
            'properties' => array_values(array_filter($properties, fn ($p) => !PaymentBlock::isProviderBlock($p))),
        ])->save();
        $data = (new \App\Http\Resources\FormResource($scenario->form->fresh()))->toArray(request());
        $data['properties'] = $properties;

        $this->putJson(route('open.forms.update', $scenario->form), $data, ['If-Match' => $data['etag']])
            ->assertStatus(422)
            ->assertJsonPath('errors.editable_submissions.0', PaymentFormConflicts::message(PaymentFormConflicts::EDITABLE_SUBMISSIONS));
    });

    it('refuses a signing round on a form that takes payments', function () {
        config(['feature-flags.enabled' => true, 'formy.pricing_enabled' => true]);
        $scenario = PaymentScenario::create($this, [], [], 'pro');

        $this->putJson(route('open.forms.signing-steps.update', $scenario->form->id), [
            'signing_flow_enabled' => true,
            'steps' => [[
                'routing_order' => 1,
                'action' => FormSigningStep::ACTION_APPROVE,
                'assignment_mode' => FormSigningStep::ASSIGNMENT_FIXED,
                'assigned_email' => 'manager@example.com',
                'assigned_name' => 'דנה',
            ]],
            'expected_revision' => $scenario->form->fresh()->definition_revision,
        ])->assertStatus(422)
            ->assertJsonPath('errors.signing_flow_enabled.0', PaymentFormConflicts::message(PaymentFormConflicts::SIGNING_ROUND));

        expect($scenario->form->signingSteps()->count())->toBe(0);
    });

    it('refuses a Morning tax invoice where Cardcom already issues the document', function () {
        $scenario = PaymentScenario::create($this, ['document' => ['mode' => 'cardcom', 'name_field_id' => 'name']]);
        $codes = fn (Form $form, int $type) => collect(app(MorningConfigurationValidator::class)->problems(
            $form,
            MorningIntegrationSettings::fromArray(['document_type' => $type]),
            null,
        ))->pluck('code')->all();

        expect($codes($scenario->form, 305))->toContain('payment_document_conflict')
            ->and($codes($scenario->form, 300))->not->toContain('payment_document_conflict');

        $plain = $this->createForm($scenario->owner, $scenario->workspace, [
            'properties' => [PaymentScenario::block($scenario->connection)],
        ]);
        expect($codes($plain, 305))->not->toContain('payment_document_conflict');
    });
});

describe('copies that leave the workspace', function () {
    it('keeps the terminal on a copy in the same workspace', function () {
        $scenario = PaymentScenario::create($this);

        $copyId = $this->postJson(route('open.forms.duplicate', $scenario->form->id), [
            'expected_revision' => $scenario->form->definition_revision,
        ])->assertSuccessful()->json('new_form.id');

        expect(PaymentBlock::connectionId(PaymentBlock::ofForm(Form::findOrFail($copyId))))
            ->toBe($scenario->connection->public_id);
    });

    it('lets go of the terminal when the form moves to another workspace', function () {
        $scenario = PaymentScenario::create($this);
        $destination = $this->createUserWorkspace($this->createUser());
        $scenario->owner->workspaces()->sync([$destination->id => ['role' => 'admin']], false);

        $this->postJson(route('open.forms.workspace.update', [$scenario->form, $destination]), [
            'expected_revision' => $scenario->form->definition_revision,
        ])->assertSuccessful();

        $block = PaymentBlock::ofForm($scenario->form->fresh());
        expect($block)->not->toBeNull()
            ->and($block)->not->toHaveKey('connection_id')
            ->and($block['amount'])->toBe('180');
    });

    it('lets go of the terminal in an admin\'s clone of a customer form', function () {
        $scenario = PaymentScenario::create($this);
        Config::set('opnform.admin_emails', ['admin@example.com']);
        Config::set('opnform.moderator_emails', ['admin@example.com']);
        $admin = User::factory()->create(['email' => 'admin@example.com']);
        $this->createUserWorkspace($admin);

        $cloneId = $this->actingAs($admin)
            ->postJson('/admin/forms/'.$scenario->form->slug.'/clone', [
                'expected_revision' => $scenario->form->definition_revision,
            ])->assertSuccessful()->json('new_form.id');

        expect(PaymentBlock::ofForm(Form::findOrFail($cloneId)))->not->toHaveKey('connection_id')
            ->and(PaymentBlock::connectionId(PaymentBlock::ofForm($scenario->form->fresh())))->toBe($scenario->connection->public_id);
    });

    it('lets go of the terminal in a template', function () {
        $scenario = PaymentScenario::create($this);
        $this->actingAs($this->createUser(['email' => 'admin@opnform.com']));

        $form = $scenario->form->getAttributes();
        $form['properties'] = $scenario->form->properties;
        $form['payment_state'] = ['state' => 'ready', 'reason' => null, 'connection_id' => $scenario->connection->public_id];

        $this->postJson(route('templates.create'), [
            'name' => 'סדנה בתשלום',
            'slug' => 'paid-workshop',
            'short_description' => 'short',
            'description' => 'long',
            'image_url' => 'https://example.com/image.jpg',
            'form' => $form,
            'types' => [],
            'industries' => [],
            'related_templates' => [],
            'questions' => [],
        ])->assertSuccessful();

        $structure = Template::whereSlug('paid-workshop')->firstOrFail()->structure;
        expect($structure)->not->toHaveKey('payment_state')
            ->and(PaymentBlock::find($structure['properties']))->not->toHaveKey('connection_id')
            ->and(json_encode($structure))->not->toContain($scenario->connection->public_id);
    });
});

it('sweeps unsettled payments every five minutes', function () {
    $events = collect(app(\Illuminate\Console\Scheduling\Schedule::class)->events())
        ->filter(fn ($event) => str_contains((string) $event->command, 'payments:reconcile'));

    expect($events)->toHaveCount(1)
        ->and($events->first()->expression)->toBe('*/5 * * * *')
        ->and($events->first()->withoutOverlapping)->toBeTrue();
});
