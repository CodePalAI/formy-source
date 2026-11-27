<?php

use App\Exceptions\PlanLimitException;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\Payments\PaymentConnection;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Payments\CardcomPaymentBlockValidator;
use App\Service\Payments\PaymentFormConflicts;
use Illuminate\Validation\ValidationException;

/*
|--------------------------------------------------------------------------
| Saving a Cardcom payment block
|--------------------------------------------------------------------------
|
| Availability and the connection are checked when the block is added or
| pointed at another terminal, never on an unrelated save, so an owner whose
| terminal broke or whose plan lapsed can still fix the rest of the form.
| The rest of the block (amount, installments, document) is checked always.
|
*/

beforeEach(function () {
    config([
        'payments.cardcom.enabled' => true,
        'payments.cardcom.customers_enabled' => true,
        'payments.cardcom.workspace_allowlist' => [],
        'payments.cardcom.max_installments' => 12,
        'formy.computed_fields' => true,
    ]);
});

/** @return array{0: User, 1: Workspace, 2: PaymentConnection} */
function blockOwner(object $test, string $tier = 'lite'): array
{
    $user = $tier === 'free' ? $test->actingAsUser() : $test->actingAsTierUser($tier);
    $workspace = $test->createUserWorkspace($user);
    $connection = PaymentConnection::factory()->create(['workspace_id' => $workspace->id]);

    return [$user, $workspace, $connection];
}

function cardcomBlock(PaymentConnection|string|null $connection, array $overrides = []): array
{
    return array_replace([
        'id' => 'pay',
        'name' => 'תשלום',
        'type' => 'payment',
        'provider' => 'cardcom',
        'connection_id' => $connection instanceof PaymentConnection ? $connection->public_id : $connection,
        'amount_source' => 'fixed',
        'amount' => '180',
        'max_installments' => 3,
        'product_name' => 'סדנת קרמיקה',
        'document' => ['mode' => 'none'],
    ], $overrides);
}

function validateBlock(array $block, Workspace $workspace, ?User $user, array $fields = [], ?array $stored = null): array
{
    return app(CardcomPaymentBlockValidator::class)->validate($block, [
        'properties' => [...$fields, $block],
        'workspace' => $workspace,
        'user' => $user,
        'stored_properties' => $stored,
    ]);
}

describe('adding the block', function () {
    it('accepts a complete block on a plan with payments', function () {
        [$user, $workspace, $connection] = blockOwner($this);

        expect(validateBlock(cardcomBlock($connection), $workspace, $user))->toBe([]);
    });

    it('asks for an upgrade on a plan without payments', function () {
        [$user, $workspace, $connection] = blockOwner($this, 'free');

        expect(fn () => validateBlock(cardcomBlock($connection), $workspace, $user))
            ->toThrow(fn (PlanLimitException $e) => expect($e->limitCode)->toBe('form_payments'));
    });

    it('refuses while payments are off for the workspace', function () {
        [$user, $workspace, $connection] = blockOwner($this);
        config(['payments.cardcom.customers_enabled' => false]);

        expect(validateBlock(cardcomBlock($connection), $workspace, $user))->toHaveKey('type');
    });

    it('lets an allowlisted workspace in before the launch', function () {
        [$user, $workspace, $connection] = blockOwner($this);
        config(['payments.cardcom.customers_enabled' => false, 'payments.cardcom.workspace_allowlist' => [$workspace->id]]);

        expect(validateBlock(cardcomBlock($connection), $workspace, $user))->toBe([]);
    });

    it('needs a working terminal of this workspace', function (Closure $connection) {
        [$user, $workspace] = blockOwner($this);

        expect(validateBlock(cardcomBlock($connection($workspace)), $workspace, $user))
            ->toHaveKey('connection_id');
    })->with([
        'none' => [fn () => null],
        'unknown' => [fn () => 'pc_unknown'],
        'another workspace' => [fn () => PaymentConnection::factory()->create()],
        'revoked' => [fn (Workspace $w) => PaymentConnection::factory()->revoked()->create(['workspace_id' => $w->id])],
        'invalid' => [fn (Workspace $w) => PaymentConnection::factory()->invalid()->create(['workspace_id' => $w->id])],
    ]);

    it('keeps the shared test terminal to staff', function () {
        config(['opnform.admin_emails' => ['staff@formy.test']]);
        [$user, $workspace] = blockOwner($this);
        $testTerminal = PaymentConnection::factory()->testTerminal()->create(['workspace_id' => $workspace->id]);

        expect(validateBlock(cardcomBlock($testTerminal), $workspace, $user))
            ->toHaveKey('connection_id');

        $staff = $this->createUser(['email' => 'staff@formy.test']);
        expect(validateBlock(cardcomBlock($testTerminal), $workspace, $staff))->toBe([]);
    });

    it('allows one payment block per form', function () {
        [$user, $workspace, $connection] = blockOwner($this);
        $second = cardcomBlock($connection, ['id' => 'pay-2']);

        expect(validateBlock(cardcomBlock($connection), $workspace, $user, [$second]))->toHaveKey('type');
    });
});

describe('saving a form that already has the block', function () {
    it('does not re-check availability or the terminal on an unrelated save', function () {
        [$user, $workspace, $connection] = blockOwner($this);
        $block = cardcomBlock($connection);
        $connection->forceFill(['status' => PaymentConnection::STATUS_INVALID])->save();
        config(['payments.cardcom.customers_enabled' => false]);

        expect(validateBlock(cardcomBlock($connection, ['amount' => '200']), $workspace, $user, [], [$block]))
            ->toBe([]);
    });

    it('checks the terminal again when the block moves to another one', function () {
        [$user, $workspace, $connection] = blockOwner($this);
        $revoked = PaymentConnection::factory()->revoked()->create(['workspace_id' => $workspace->id]);

        expect(validateBlock(cardcomBlock($revoked), $workspace, $user, [], [cardcomBlock($connection)]))
            ->toHaveKey('connection_id');
    });
});

describe('the amount', function () {
    it('keeps a fixed amount within the limits', function (string $amount) {
        [$user, $workspace, $connection] = blockOwner($this);

        expect(validateBlock(cardcomBlock($connection, ['amount' => $amount]), $workspace, $user))
            ->toHaveKey('amount');
    })->with(['0', '0.99', '50000.01', 'abc', '10.005']);

    it('prices options of a choice field, at least one, each within the limits', function () {
        [$user, $workspace, $connection] = blockOwner($this);
        $course = ['id' => 'course', 'name' => 'מסלול', 'type' => 'select', 'select' => ['options' => [
            ['id' => 'o1', 'name' => 'בסיסי'],
            ['id' => 'o2', 'name' => 'מתקדם'],
        ]]];
        $priced = fn (array $prices) => cardcomBlock($connection, [
            'amount_source' => 'option_prices', 'amount' => null, 'amount_field_id' => 'course', 'option_prices' => $prices,
        ]);

        expect(validateBlock($priced(['o1' => '120', 'o2' => null]), $workspace, $user, [$course]))->toBe([])
            ->and(validateBlock($priced(['o1' => null, 'o2' => '']), $workspace, $user, [$course]))->toHaveKey('option_prices')
            ->and(validateBlock($priced(['o1' => '120', 'o2' => '0.10']), $workspace, $user, [$course]))->toHaveKey('option_prices');

        $text = ['id' => 'course', 'name' => 'מסלול', 'type' => 'text'];
        expect(validateBlock($priced(['o1' => '120']), $workspace, $user, [$text]))->toHaveKey('amount_field_id');
    });

    it('takes a computed amount only from a computed field, and only while computed fields are on', function () {
        [$user, $workspace, $connection] = blockOwner($this);
        $fields = [
            ['id' => 'people', 'name' => 'משתתפים', 'type' => 'number'],
            ['id' => 'total', 'name' => 'סך הכול', 'type' => 'computed', 'formula' => '{people} * 90'],
        ];
        $computed = fn (string $fieldId) => cardcomBlock($connection, [
            'amount_source' => 'computed', 'amount' => null, 'amount_field_id' => $fieldId,
        ]);

        expect(validateBlock($computed('total'), $workspace, $user, $fields))->toBe([])
            ->and(validateBlock($computed('people'), $workspace, $user, $fields))->toHaveKey('amount_field_id');

        config(['formy.computed_fields' => false]);
        expect(validateBlock($computed('total'), $workspace, $user, $fields))->toHaveKey('amount_field_id');
    });

    it('needs a known amount source', function () {
        [$user, $workspace, $connection] = blockOwner($this);

        expect(validateBlock(cardcomBlock($connection, ['amount_source' => 'donation']), $workspace, $user))
            ->toHaveKey('amount_source');
    });
});

it('keeps installments between 1 and the configured maximum', function (mixed $installments) {
    [$user, $workspace, $connection] = blockOwner($this);

    expect(validateBlock(cardcomBlock($connection, ['max_installments' => $installments]), $workspace, $user))
        ->toHaveKey('max_installments');
})->with([[0], [13], ['three'], [null], [2.5]]);

it('limits the product name', function () {
    [$user, $workspace, $connection] = blockOwner($this);

    expect(validateBlock(cardcomBlock($connection, ['product_name' => str_repeat('א', 251)]), $workspace, $user))
        ->toHaveKey('product_name');
});

describe('the document Cardcom issues', function () {
    it('needs the field holding the customer\'s name, and an email field if one is named', function () {
        [$user, $workspace, $connection] = blockOwner($this);
        $fields = [
            ['id' => 'name', 'name' => 'שם מלא', 'type' => 'text'],
            ['id' => 'mail', 'name' => 'אימייל', 'type' => 'email'],
            ['id' => 'notes', 'name' => 'הערות', 'type' => 'text'],
        ];
        $document = fn (array $document) => cardcomBlock($connection, ['document' => ['mode' => 'cardcom', ...$document]]);

        expect(validateBlock($document(['name_field_id' => 'name', 'email_field_id' => 'mail']), $workspace, $user, $fields))->toBe([])
            ->and(validateBlock($document([]), $workspace, $user, $fields))->toHaveKey('document.name_field_id')
            ->and(validateBlock($document(['name_field_id' => 'gone']), $workspace, $user, $fields))->toHaveKey('document.name_field_id')
            ->and(validateBlock($document(['name_field_id' => 'name', 'email_field_id' => 'notes']), $workspace, $user, $fields))
            ->toHaveKey('document.email_field_id');
    });

    it('refuses an unknown document mode', function () {
        [$user, $workspace, $connection] = blockOwner($this);

        expect(validateBlock(cardcomBlock($connection, ['document' => ['mode' => 'morning']]), $workspace, $user))
            ->toHaveKey('document.mode');
    });
});

it('copies the payer\'s details only from questions the respondent answers', function () {
    [$user, $workspace, $connection] = blockOwner($this);
    $fields = [
        ['id' => 'name', 'name' => 'שם', 'type' => 'text'],
        ['id' => 'sig', 'name' => 'חתימה', 'type' => 'signature'],
        ['id' => 'phone', 'name' => 'טלפון', 'type' => 'phone_number'],
    ];

    $errors = validateBlock(cardcomBlock($connection, ['prefill' => [
        'name_field_id' => 'sig', 'email_field_id' => 'name', 'phone_field_id' => 'phone',
    ]]), $workspace, $user, $fields);

    expect($errors)->toHaveKeys(['prefill.name_field_id', 'prefill.email_field_id'])
        ->not->toHaveKey('prefill.phone_field_id');
});

describe('form settings a payment cannot live with', function () {
    function conflictProbe(array $attributes = []): Form
    {
        $form = new Form();
        $form->forceFill(array_replace(['editable_submissions' => false, 'database_fields_update' => null], $attributes));

        return $form;
    }

    it('finds none on an ordinary form', function () {
        expect(app(PaymentFormConflicts::class)->forForm(conflictProbe(), cardcomBlock('pc_x')))->toBe([]);
    });

    it('refuses editable responses and record matching', function () {
        $conflicts = app(PaymentFormConflicts::class)->forForm(
            conflictProbe(['editable_submissions' => true, 'database_fields_update' => ['email']]),
            cardcomBlock('pc_x'),
        );

        expect($conflicts)->toContain(PaymentFormConflicts::EDITABLE_SUBMISSIONS, PaymentFormConflicts::DATABASE_FIELDS_UPDATE);
    });

    it('refuses a Morning tax invoice when Cardcom already issues the document', function () {
        [$user, $workspace] = blockOwner($this);
        $form = $this->createForm($user, $workspace);
        FormIntegration::create([
            'form_id' => $form->id,
            'integration_id' => 'morning',
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => ['document_type' => 305],
        ]);

        expect(app(PaymentFormConflicts::class)->forForm($form, cardcomBlock('pc_x', ['document' => ['mode' => 'cardcom', 'name_field_id' => 'n']])))
            ->toContain(PaymentFormConflicts::MORNING_TAX_INVOICE)
            ->and(app(PaymentFormConflicts::class)->forForm($form, cardcomBlock('pc_x')))->toBe([]);
    });

    it('does not start a signing round on a form that takes payments', function () {
        [$user, $workspace] = blockOwner($this);
        $form = $this->createForm($user, $workspace, ['properties' => [cardcomBlock('pc_x')]]);

        expect(fn () => app(PaymentFormConflicts::class)->assertSigningRoundAllowed($form))
            ->toThrow(ValidationException::class);
    });
});
