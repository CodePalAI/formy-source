<?php

use App\Integrations\External\AutomationProvider;
use App\Integrations\External\AutomationWebhookSubscription;
use App\Integrations\Handlers\AbstractIntegrationHandler;
use App\Models\Forms\Form;
use App\Models\Payments\FormPayment;
use App\Models\Payments\PaymentAttempt;
use App\Service\Forms\SubmissionExportWorkDirectory;
use App\Service\Forms\SubmissionExportWriter;
use App\Service\Payments\PaymentFacts;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use PhpOffice\PhpSpreadsheet\IOFactory;
use Tests\Helpers\PaymentScenario;

/*
|--------------------------------------------------------------------------
| Where the owner sees a payment
|--------------------------------------------------------------------------
|
| The submissions table and its filter, the export, the integrations'
| payload and the notification email all read the one server record of what
| Cardcom confirmed. None of them carries the payer's link.
|
*/

beforeEach(function () {
    PaymentScenario::enable();
    Http::preventStrayRequests();

    $root = Storage::fake('payment-export-work')->path('generation');
    File::ensureDirectoryExists($root);
    app()->instance(SubmissionExportWorkDirectory::class, new SubmissionExportWorkDirectory($root));
});

/** Mark the scenario's page as the charge Cardcom confirmed. */
function confirmedCharge(PaymentScenario $scenario, array $facts = []): PaymentScenario
{
    if ($scenario->attempt === null) {
        $scenario->withPage();
    }

    $scenario->attempt->forceFill(array_replace([
        'status' => PaymentAttempt::STATUS_PAID,
        'transaction_id' => '180000001',
        'approval_number' => '0012345',
        'paid_amount_minor' => 18000,
        'installments' => 3,
        'card_last4' => '0008',
        'card_brand' => 'Visa',
        'verified_at' => now(),
    ], $facts))->save();

    $scenario->payment->forceFill([
        'status' => FormPayment::STATUS_PAID,
        'paid_attempt_id' => $scenario->attempt->id,
        'paid_at' => now(),
    ])->save();

    return $scenario;
}

/**
 * One response per standing, plus one that owes nothing.
 *
 * @return array{form: Form, ids: array<string, int>}
 */
function paymentStandings(PaymentScenario $paid): array
{
    $owing = $paid->another([], ['name' => 'ממתינה']);
    $expired = $paid->another(['status' => FormPayment::STATUS_EXPIRED, 'expired_at' => now()], ['name' => 'פג תוקף']);
    $review = confirmedCharge($paid->another([], ['name' => 'לבדיקה']));
    PaymentAttempt::factory()->create([
        'form_payment_id' => $review->payment->id,
        'payment_connection_id' => $review->connection->id,
        'status' => PaymentAttempt::STATUS_DUPLICATE_PAID,
        'transaction_id' => '180000002',
        'paid_amount_minor' => 18000,
        'verified_at' => now(),
    ]);
    $plain = $paid->form->submissions()->create(['data' => ['name' => 'בלי תשלום'], 'status' => 'completed']);

    return [
        'form' => $paid->form,
        'ids' => [
            'paid' => $paid->submission->id,
            'awaiting_payment' => $owing->submission->id,
            'not_paid' => $expired->submission->id,
            'needs_review' => $review->submission->id,
            'plain' => $plain->id,
        ],
    ];
}

it('shows each response\'s payment as Cardcom confirmed it, and nothing that unlocks it', function () {
    $paid = confirmedCharge(PaymentScenario::create($this)->owing(['amount_minor' => 18000]));
    $owing = $paid->another();
    $plain = $paid->form->submissions()->create(['data' => ['name' => 'בלי תשלום'], 'status' => 'completed']);

    $response = $this->getJson(route('open.forms.submissions.index', $paid->form))->assertOk();
    $rows = collect($response->json('data'))->keyBy('id');

    expect($rows[$paid->submission->id]['payment'])
        ->toMatchArray(['status' => 'paid', 'amount_minor' => 18000, 'currency' => 'ILS', 'test_mode' => false])
        ->and($rows[$paid->submission->id]['payment']['paid'])
        ->toMatchArray(['transaction_id' => '180000001', 'card_last4' => '0008', 'installments' => 3])
        ->and($rows[$owing->submission->id]['payment']['status'])->toBe('awaiting_payment')
        ->and($rows[$owing->submission->id]['payment']['paid'])->toBeNull()
        ->and($rows[$plain->id])->not->toHaveKey('payment')
        ->and($response->getContent())->not->toContain($owing->token)
        ->and($response->getContent())->not->toContain('formyApi01');
});

it('loads the payments of a page of responses in a fixed number of queries', function () {
    $scenario = confirmedCharge(PaymentScenario::create($this)->owing());
    $scenario->another();

    $count = function () use ($scenario) {
        DB::flushQueryLog();
        DB::enableQueryLog();
        $this->getJson(route('open.forms.submissions.index', $scenario->form))->assertOk();
        DB::disableQueryLog();

        return collect(DB::getQueryLog())
            ->filter(fn ($query) => str_contains($query['query'], 'payment'))
            ->count();
    };

    $before = $count();
    foreach (range(1, 4) as $i) {
        confirmedCharge($scenario->another([], ['name' => "עוד {$i}"]));
    }

    expect($count())->toBe($before);
});

it('filters the table by where each payment stands', function (string $filter, array $standings) {
    ['form' => $form, 'ids' => $ids] = paymentStandings(confirmedCharge(PaymentScenario::create($this)->owing()));

    $listed = collect($this->getJson(route('open.forms.submissions.index', ['form' => $form, 'payment_status' => $filter]))
        ->assertOk()->json('data'))->pluck('id')->all();

    expect($listed)->toEqualCanonicalizing(array_map(fn ($standing) => $ids[$standing], $standings));
})->with([
    // A response charged twice is paid, and its extra charge also lists it
    // for review: "paid" stays the complete list of who paid.
    'paid' => ['paid', ['paid', 'needs_review']],
    'awaiting payment' => ['awaiting_payment', ['awaiting_payment']],
    'not paid' => ['not_paid', ['not_paid']],
    'needs review' => ['needs_review', ['needs_review']],
]);

it('lists every response when the payment filter is missing, "all" or malformed', function (mixed $filter) {
    ['form' => $form] = paymentStandings(confirmedCharge(PaymentScenario::create($this)->owing()));

    $query = $filter === null ? [] : ['payment_status' => $filter];
    $this->getJson(route('open.forms.submissions.index', ['form' => $form, ...$query]))
        ->assertOk()
        ->assertJsonCount(5, 'data');
})->with([
    'missing' => [null],
    'all' => ['all'],
    'unknown' => ['refunded'],
    'array' => [['paid', 'expired']],
]);

it('expands the payment block into payment columns in every export format', function (string $format) {
    $scenario = confirmedCharge(PaymentScenario::create($this)->owing(['amount_minor' => 18000]));
    $owing = $scenario->another(['amount_minor' => 25000], ['name' => 'ממתינה']);
    $labels = collect(PaymentFacts::columns())->pluck('label')->all();

    $artifact = app(SubmissionExportWriter::class)->write($scenario->form, ['name' => true, 'pay' => true], [], $format);
    try {
        $bytes = file_get_contents($artifact['path']);
        expect($bytes)->not->toContain($owing->token);

        if ($format === 'json') {
            $data = json_decode($bytes, true, 512, JSON_THROW_ON_ERROR);
            $rows = collect($data['submissions'])->keyBy('name');
            expect(collect($data['fields'])->pluck('label')->all())->toContain(...$labels)
                ->and(collect($data['fields'])->pluck('id')->all())->not->toContain('pay')
                ->and($rows['דנה כהן'])->toMatchArray([
                    'payment.status' => 'paid',
                    'payment.amount' => '180.00',
                    'payment.installments' => 3,
                    'payment.transaction_id' => '180000001',
                    'payment.card_last4' => '0008',
                    'payment.test_mode' => false,
                ])
                ->and($rows['ממתינה'])->toMatchArray([
                    'payment.status' => 'awaiting_payment',
                    'payment.amount' => '250.00',
                    'payment.transaction_id' => null,
                ]);
        } elseif ($format === 'csv') {
            $stream = fopen($artifact['path'], 'rb');
            try {
                $header = fgetcsv($stream);
                $rows = [];
                while (($row = fgetcsv($stream)) !== false) {
                    $rows[] = array_combine($header, $row);
                }
            } finally {
                fclose($stream);
            }
            $paid = collect($rows)->firstWhere('שם מלא', 'דנה כהן');
            expect($header)->toContain(...$labels)
                ->and($paid[trans('messages.payments.export.status')])->toBe(trans('messages.payments.status.paid'))
                ->and($paid[trans('messages.payments.export.transaction_id')])->toBe('180000001')
                ->and($paid[trans('messages.payments.export.card_last4')])->toBe('0008');
        } else {
            $book = IOFactory::load($artifact['path']);
            $sheet = $book->getActiveSheet()->toArray();
            $book->disconnectWorksheets();
            expect($sheet[0])->toContain(...$labels)
                ->and(collect($sheet)->flatten()->all())->toContain(trans('messages.payments.status.paid'), '180000001', '0008');
        }
    } finally {
        File::deleteDirectory($artifact['directory']);
    }
})->with(['csv', 'xlsx', 'json']);

it('exports only the responses the payment filter shows', function () {
    ['form' => $form] = paymentStandings(confirmedCharge(PaymentScenario::create($this)->owing()));

    $artifact = app(SubmissionExportWriter::class)
        ->write($form, ['name' => true, 'pay' => true], [], 'json', null, 'all', null, null, null, false, 'not_paid');
    try {
        $rows = json_decode(file_get_contents($artifact['path']), true)['submissions'];
        expect($rows)->toHaveCount(1)->and($rows[0]['name'])->toBe('פג תוקף');
    } finally {
        File::deleteDirectory($artifact['directory']);
    }
});

it('refuses an export payment filter it does not know', function () {
    $scenario = PaymentScenario::create($this)->owing();

    $this->postJson(route('open.forms.submissions.export', $scenario->form), [
        'format' => 'csv',
        'columns' => ['name' => true],
        'payment_status' => 'refunded',
    ])->assertUnprocessable()->assertJsonValidationErrors('payment_status');
});

it('gives integrations the payment Cardcom confirmed, and nothing for a form without one', function () {
    $scenario = confirmedCharge(PaymentScenario::create($this)->owing(['amount_minor' => 18000]), [
        'document_type' => 'TaxInvoiceAndReceipt',
        'document_number' => '1234',
        'document_url' => 'https://secure.cardcom.solutions/doc/1234',
    ]);

    $payload = AbstractIntegrationHandler::formatWebhookData(
        $scenario->form,
        [...$scenario->submission->data, 'submission_id' => $scenario->submission->id],
    );

    expect($payload['payment'])->toMatchArray([
        'provider' => 'cardcom',
        'status' => 'paid',
        'test_mode' => false,
        'amount' => '180.00',
        'currency' => 'ILS',
        'installments' => 3,
        'transaction_id' => '180000001',
        'approval_number' => '0012345',
        'card_last4' => '0008',
        'card_brand' => 'Visa',
        'document' => [
            'type' => 'TaxInvoiceAndReceipt',
            'number' => '1234',
            'url' => 'https://secure.cardcom.solutions/doc/1234',
        ],
    ])->and($payload['payment']['paid_at'])->not->toBeNull()
        ->and(json_encode($payload))->not->toContain($scenario->token);

    $other = $this->createForm($scenario->owner, $scenario->workspace);
    $submission = $other->submissions()->create(['data' => [], 'status' => 'completed']);
    expect(AbstractIntegrationHandler::formatWebhookData($other, ['submission_id' => $submission->id]))
        ->not->toHaveKey('payment');
});

it('never attaches another form\'s payment to a delivery', function () {
    $scenario = confirmedCharge(PaymentScenario::create($this)->owing());
    $other = $this->createForm($scenario->owner, $scenario->workspace);

    expect(AbstractIntegrationHandler::formatWebhookData($other, ['submission_id' => $scenario->submission->id]))
        ->not->toHaveKey('payment');
});

it('shows an automation the payment fields before the form has a response', function () {
    Cache::flush();
    $scenario = PaymentScenario::create($this, ['document' => ['mode' => 'cardcom']]);

    $sample = AutomationWebhookSubscription::for(AutomationProvider::Make)->sample($scenario->form)[0];

    expect($sample['payment'])->toMatchArray([
        'provider' => 'cardcom',
        'status' => 'paid',
        'amount' => '180.00',
        'currency' => 'ILS',
        'product_name' => 'סדנת קרמיקה',
    ])->and($sample['payment']['document'])->toBeArray();

    $plain = $this->createForm($scenario->owner, $scenario->workspace);
    expect(AutomationWebhookSubscription::for(AutomationProvider::Make)->sample($plain)[0])
        ->not->toHaveKey('payment');
});

it('sums up a confirmed payment in one line for the owner\'s email', function () {
    $scenario = confirmedCharge(PaymentScenario::create($this)->owing(['amount_minor' => 18000]));

    expect(PaymentFacts::summary($scenario->payment->fresh()))
        ->toContain(trans('messages.payments.summary.paid', ['amount' => '₪180']))
        ->toContain('180000001')
        ->and(PaymentFacts::summary($scenario->another()->payment))->toBeNull()
        ->and(PaymentFacts::summary(null))->toBeNull();
});

it('marks a test-terminal payment wherever it is shown', function () {
    $scenario = confirmedCharge(PaymentScenario::create($this)->owing(['test_mode' => true]));
    $payment = $scenario->payment->fresh();

    expect(PaymentFacts::payload($payment)['test_mode'])->toBeTrue()
        ->and(PaymentFacts::cell($payment, 'payment.test_mode', false))->toBe(trans('messages.payments.export.test_yes'))
        ->and(PaymentFacts::summary($payment))->toContain(trans('messages.payments.summary.test'));
});

it('words every payment status and export column in Hebrew and English', function () {
    foreach (['he', 'en'] as $locale) {
        foreach (FormPayment::STATUSES as $status) {
            expect(trans('messages.payments.status.'.$status, [], $locale))
                ->not->toBe('messages.payments.status.'.$status);
        }
        foreach (array_keys(PaymentFacts::COLUMNS) as $column) {
            expect(trans('messages.payments.export.'.$column, [], $locale))
                ->not->toBe('messages.payments.export.'.$column);
        }
    }
});
