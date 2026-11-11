<?php

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Data\SpreadsheetTarget;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Integrations\Google\Sheets\SheetsPreparationFailed;
use App\Integrations\Google\Sheets\TableRowWriteFailed;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsSubmissionDelivery;
use App\Models\OAuthProvider;
use App\Service\Integrations\Sheets\SheetsItemRowWriter;
use Google\Service\Exception as GoogleServiceException;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Psr7\Request;
use Illuminate\Support\Facades\Queue;

/**
 * How a failed append is classified.
 *
 * Every case here is answering one question: could those rows already be in
 * the owner's spreadsheet? Getting it wrong in one direction loses a response
 * they are waiting for; getting it wrong in the other files the same invoice
 * twice, which is worse — it is a number in someone's books that nobody put
 * there.
 *
 * So the rule is that only a failure that provably never reached Google is
 * safe to retry. "Probably fine" is not a category.
 */
beforeEach(function () {
    Queue::fake();
});

/** A writer whose append fails in a chosen way, with Google out of the picture. */
function writerThrowing(\Throwable $error): SheetsItemRowWriter
{
    return new class ($error) extends SheetsItemRowWriter {
        public function __construct(private \Throwable $error)
        {
        }

        protected function manager(FormIntegration $integration): SpreadsheetManager
        {
            return new class ($this->error) extends SpreadsheetManager {
                public function __construct(private \Throwable $error)
                {
                }

                public function submitFrozenRows(SheetsSubmissionDelivery $delivery): int
                {
                    throw $this->error;
                }
            };
        }
    };
}

/** A writer that appends successfully and reports how many rows landed. */
function writerWriting(int $rows): SheetsItemRowWriter
{
    return new class ($rows) extends SheetsItemRowWriter {
        public array $seen = [];

        public function __construct(private int $rows)
        {
        }

        protected function manager(FormIntegration $integration): SpreadsheetManager
        {
            $writer = $this;

            return new class ($this->rows, $writer) extends SpreadsheetManager {
                public function __construct(private int $rows, private object $writer)
                {
                }

                public function submitFrozenRows(SheetsSubmissionDelivery $delivery): int
                {
                    $this->writer->seen[] = [$delivery->frozenAnswers(), $delivery->response_ref];

                    return $this->rows;
                }
            };
        }
    };
}

function deliverableDelivery($test): SheetsSubmissionDelivery
{
    /** @var \App\Models\User $user */
    $user = $test->createUser();
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace);

    $form->update([
        'properties' => [
            ['id' => 'supplier', 'name' => 'ספק', 'type' => 'text'],
            [
                'id' => 'lines',
                'name' => 'סעיפים',
                'type' => 'repeater',
                'repeater' => ['fields' => [
                    ['id' => 'budget', 'name' => 'סעיף', 'type' => 'text'],
                    ['id' => 'amount', 'name' => 'סכום', 'type' => 'number'],
                ]],
            ],
        ],
    ]);

    $provider = OAuthProvider::factory()->for($user)->create();

    /** @var FormIntegration $integration */
    $integration = FormIntegration::factory()
        ->for($form->fresh())
        ->for($provider, 'provider')
        ->create([
            'integration_id' => 'google_sheets',
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => SpreadsheetData::from([
                'url' => 'https://google.com',
                'spreadsheet_id' => 'sp_items',
                'row_mode' => SpreadsheetTarget::ROW_MODE_ITEMS,
                'repeater_field_id' => 'lines',
                'columns' => [['id' => 'supplier', 'name' => 'ספק']],
            ]),
        ]);

    return SheetsSubmissionDelivery::create([
        'form_integration_id' => $integration->id,
        'form_id' => $form->id,
        'workspace_id' => $workspace->id,
        'state' => SheetsSubmissionDelivery::STATE_PROCESSING,
        'response_ref' => 'R-501',
        'expected_rows' => 3,
        // The same versioned envelope the registrar freezes. A fixture that
        // stores bare answers here would let a writer that never opens the
        // envelope pass its tests while writing blank rows in production.
        'payload' => [
            'version' => SheetsSubmissionDelivery::PAYLOAD_VERSION,
            'answers' => ['supplier' => 'ספק', 'lines' => [['budget' => 'א', 'amount' => 100]]],
            'meta' => null,
            'schema' => ['properties' => $form->properties, 'removed_properties' => [], 'language' => $form->language],
        ],
    ]);
}

test('a confirmed append records how many rows landed', function () {
    $delivery = deliverableDelivery($this);
    $writer = writerWriting(3);

    $outcome = $writer->write($delivery);

    expect($outcome->state)->toBe(SheetsSubmissionDelivery::STATE_SUCCEEDED);
    expect($outcome->attributes()['confirmed_rows'])->toBe(3);

    // The frozen answers are what goes up, not whatever the response says now.
    // A response edited after the fact must not silently rewrite the sheet —
    // and what goes up is the answers, not the envelope carrying them.
    expect($writer->seen[0][0])->toBe($delivery->frozenAnswers());
    expect($writer->seen[0][1])->toBe('R-501');
});

test('a request Google refused outright is safe to try again', function () {
    $delivery = deliverableDelivery($this);

    // 400 means it was rejected before anything happened to the spreadsheet.
    $outcome = writerThrowing(new GoogleServiceException('Invalid range', 400))->write($delivery);

    expect($outcome->state)->toBe(SheetsSubmissionDelivery::STATE_FAILED_SAFE);
    expect($outcome->errorCode)->toBe('rejected_by_google');
});

test('an expired connection is a waiting state, not a failure', function () {
    $delivery = deliverableDelivery($this);

    $outcome = writerThrowing(new GoogleServiceException('Unauthorized', 401))->write($delivery);

    // Reconnecting the account makes exactly these rows deliverable again, so
    // the response is kept rather than written off.
    expect($outcome->state)->toBe(SheetsSubmissionDelivery::STATE_BLOCKED);
    expect($outcome->errorCode)->toBe('google_disconnected');
});

test('lost access and a deleted destination are both recoverable', function () {
    $delivery = deliverableDelivery($this);

    expect(writerThrowing(new GoogleServiceException('Forbidden', 403))->write($delivery)->errorCode)
        ->toBe('google_permission_denied');

    // The file may be in the Drive bin, and restoring it is a click.
    expect(writerThrowing(new GoogleServiceException('Not Found', 404))->write($delivery)->errorCode)
        ->toBe('destination_missing');
})->group('sheets-delivery');

test('a quota limit only means not yet', function () {
    $delivery = deliverableDelivery($this);

    $outcome = writerThrowing(new GoogleServiceException('Rate Limit Exceeded', 429))->write($delivery);

    expect($outcome->state)->toBe(SheetsSubmissionDelivery::STATE_BLOCKED);
    expect($outcome->errorCode)->toBe('google_rate_limited');
});

test('a preparation wrapper preserves recoverable Google causes without losing frozen answers', function (int $status, string $state, string $code) {
    $delivery = deliverableDelivery($this);
    $outcome = writerThrowing(new SheetsPreparationFailed(
        'Could not prepare headers. No rows were sent.',
        previous: new GoogleServiceException('Synthetic provider failure', $status)
    ))->write($delivery);

    expect($outcome->state)->toBe($state)
        ->and($outcome->errorCode)->toBe($code)
        ->and($outcome->releasesPayload())->toBeFalse();
})->with([
    [400, SheetsSubmissionDelivery::STATE_FAILED_SAFE, 'rejected_by_google'],
    [401, SheetsSubmissionDelivery::STATE_BLOCKED, 'google_disconnected'],
    [403, SheetsSubmissionDelivery::STATE_BLOCKED, 'google_permission_denied'],
    [404, SheetsSubmissionDelivery::STATE_BLOCKED, 'destination_missing'],
    [429, SheetsSubmissionDelivery::STATE_BLOCKED, 'google_rate_limited'],
    [503, SheetsSubmissionDelivery::STATE_FAILED_SAFE, 'google_preparation_unavailable'],
]);

test('a timed out preparation is safely retryable unlike a timed out append', function () {
    $delivery = deliverableDelivery($this);
    $outcome = writerThrowing(new SheetsPreparationFailed(
        'Could not read the headers.',
        previous: new ConnectException(
            'cURL error 28: Operation timed out',
            new Request('GET', 'https://sheets.googleapis.com'),
        )
    ))->write($delivery);

    expect($outcome->state)->toBe(SheetsSubmissionDelivery::STATE_FAILED_SAFE)
        ->and($outcome->errorCode)->toBe('network_unreachable')
        ->and($outcome->releasesPayload())->toBeFalse();
});

test('a server fault at Google is never assumed to have failed', function () {
    $delivery = deliverableDelivery($this);

    // A 500 can follow a write that was applied and whose acknowledgement was
    // lost. Calling that safe is how the same invoice ends up in the sheet
    // twice.
    $outcome = writerThrowing(new GoogleServiceException('Backend Error', 500))->write($delivery);

    expect($outcome->state)->toBe(SheetsSubmissionDelivery::STATE_UNCERTAIN);
    expect($outcome->errorCode)->toBe('google_unavailable');
});

test('a name that would not resolve never sent anything', function () {
    $delivery = deliverableDelivery($this);

    $outcome = writerThrowing(new ConnectException(
        'cURL error 6: Could not resolve host: sheets.googleapis.com',
        new Request('POST', 'https://sheets.googleapis.com'),
    ))->write($delivery);

    expect($outcome->state)->toBe(SheetsSubmissionDelivery::STATE_FAILED_SAFE);
    expect($outcome->errorCode)->toBe('network_unreachable');
});

test('a request that timed out is not the same as one that failed', function () {
    $delivery = deliverableDelivery($this);

    // cURL 28 is a timeout, which fires just as readily after Google received
    // and applied the append as before it.
    $outcome = writerThrowing(new ConnectException(
        'cURL error 28: Operation timed out after 30000 milliseconds',
        new Request('POST', 'https://sheets.googleapis.com'),
    ))->write($delivery);

    expect($outcome->state)->toBe(SheetsSubmissionDelivery::STATE_UNCERTAIN);
    expect($outcome->errorCode)->toBe('no_response_from_google');
});

test('a failed write into a table is left for a human to check', function () {
    $delivery = deliverableDelivery($this);

    $outcome = writerThrowing(TableRowWriteFailed::from(new \RuntimeException('boom')))->write($delivery);

    expect($outcome->state)->toBe(SheetsSubmissionDelivery::STATE_UNCERTAIN);
    expect($outcome->errorCode)->toBe('table_write_failed');
});

test('an unrecognised failure is treated as the ambiguity it is', function () {
    $delivery = deliverableDelivery($this);

    $outcome = writerThrowing(new \RuntimeException('something new'))->write($delivery);

    expect($outcome->state)->toBe(SheetsSubmissionDelivery::STATE_UNCERTAIN);
    expect($outcome->errorCode)->toBe('unexpected_error');
});

test('an error message never carries the response with it', function () {
    $delivery = deliverableDelivery($this);

    $outcome = writerThrowing(new GoogleServiceException(str_repeat('x', 900), 500))->write($delivery);

    // Stored on the delivery and shown to the owner, so it stays short and
    // stays free of anyone's answers.
    expect(strlen((string) $outcome->message))->toBeLessThanOrEqual(SheetsItemRowWriter::MESSAGE_LIMIT);
});
