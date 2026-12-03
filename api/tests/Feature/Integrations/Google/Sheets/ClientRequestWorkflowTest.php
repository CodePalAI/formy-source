<?php

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Data\SpreadsheetTarget;
use App\Integrations\Google\Google;
use App\Integrations\Google\Sheets\HeaderReconciler;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Models\Integration\FormIntegration;
use App\Service\Plans\PlanPolicy;
use Carbon\Carbon;
use Google\Client;
use GuzzleHttp\Client as GuzzleClient;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;

// The real formatter/SDK runs against synthetic transport only. No OAuth
// provider, credentials or remote spreadsheet is read or created by this suite.
function requestWorkflowManager(FormIntegration $integration, array $responses): array
{
    $transport = new MockHandler(array_map(
        fn (array|Response $response) => $response instanceof Response
            ? $response
            : new Response(200, ['Content-Type' => 'application/json'], json_encode($response)),
        $responses
    ));
    $requests = new ArrayObject();
    $stack = HandlerStack::create($transport);
    $stack->push(Middleware::history($requests));
    $client = new Client();
    $client->setHttpClient(new GuzzleClient(['handler' => $stack]));
    $google = Mockery::mock(Google::class);
    $google->shouldReceive('getClient')->andReturn($client);

    return [new SpreadsheetManager($google, $integration), $transport, $requests];
}

beforeEach(function () {
    Queue::fake();
    Http::preventStrayRequests();
    $this->user = $this->createUser();
    $this->workspace = $this->createUserWorkspace($this->user);
    $this->form = $this->createForm($this->user, $this->workspace, [
        'title' => 'פניות בדיקה',
        'language' => 'he',
        'properties' => [
            ['id' => 'name', 'name' => 'שם מלא', 'type' => 'text'],
            ['id' => 'email', 'name' => 'אימייל', 'type' => 'email'],
            ['id' => 'phone', 'name' => 'טלפון', 'type' => 'text'],
            ['id' => 'date', 'name' => 'מועד מועדף', 'type' => 'date'],
            ['id' => 'description', 'name' => 'תיאור הבקשה', 'type' => 'text'],
            ['id' => 'source', 'name' => 'מקור', 'type' => 'text', 'hidden' => true],
        ],
    ]);
    $this->columns = [
        ['id' => SpreadsheetManager::SUBMITTED_AT_COLUMN, 'name' => 'חותמת זמן'],
        ...array_map(
            fn (array $field) => ['id' => $field['id'], 'name' => $field['name']],
            $this->form->properties
        ),
        ['id' => null, 'name' => 'אחראי טיפול'],
        ['id' => null, 'name' => 'סטטוס טיפול'],
    ];
    $this->integration = FormIntegration::factory()->for($this->form)->create([
        'integration_id' => 'google_sheets',
        'data' => new SpreadsheetData(
            spreadsheet_id: 'synthetic-requests',
            columns: $this->columns,
            sheet_id: 0,
            sheet_name: 'פניות',
        ),
    ]);
});

it('allows the connector without buying upload or Formy team features', function () {
    expect(FormIntegration::getIntegration('google_sheets')['required_tier'])->toBe('free');
    expect(PlanPolicy::workspaceHasFeature($this->workspace, 'file_upload'))->toBeFalse();
    expect(PlanPolicy::workspaceHasFeature($this->workspace, 'team_invites'))->toBeFalse();

    PlanPolicy::assertCanUseIntegration($this->workspace, 'google_sheets');
});

it('builds a new-file setup request without pretending it configures RTL or a local sheet timezone', function () {
    $this->integration->update(['data' => []]);
    [$manager, $transport, $requests] = requestWorkflowManager($this->integration, [
        [
            'spreadsheetId' => 'synthetic-new',
            'spreadsheetUrl' => 'https://docs.google.com/spreadsheets/d/synthetic-new',
            'sheets' => [['properties' => ['sheetId' => 0, 'title' => 'Sheet1']]],
        ],
        ['sheets' => [['properties' => ['sheetId' => 0, 'title' => 'Sheet1']]]],
        ['values' => []],
        ['spreadsheetId' => 'synthetic-new'],
    ]);

    $manager->configure(new SpreadsheetTarget(), $this->form);

    $create = json_decode((string) $requests[0]['request']->getBody(), true);
    expect($create['properties'])->toBe(['title' => 'פניות בדיקה']);
    expect($create)->not->toHaveKey('sheets');
    expect($transport->count())->toBe(0);
    expect($requests)->toHaveCount(4);
    expect($this->integration->fresh()->data->spreadsheet_id)->toBe('synthetic-new');
    expect($this->integration->fresh()->data->columns[0]->name)->toBe('חותמת זמן');
});

it('serializes two independent requests and an added field as literal append payloads', function () {
    $headers = array_column($this->columns, 'name');
    [$manager, $transport, $requests] = requestWorkflowManager($this->integration, [
        ['sheets' => [['properties' => ['sheetId' => 0, 'title' => 'פניות']]]],
        ['values' => [$headers]],
        ['updates' => ['updatedRows' => 1]],
        ['sheets' => [['properties' => ['sheetId' => 0, 'title' => 'פניות']]]],
        ['values' => [$headers]],
        ['updates' => ['updatedRows' => 1]],
        ['sheets' => [['properties' => ['sheetId' => 0, 'title' => 'פניות']]]],
        ['values' => [$headers]],
        ['spreadsheetId' => 'synthetic-requests'],
        ['updates' => ['updatedRows' => 1]],
    ]);
    $this->travelTo(Carbon::parse('2026-09-05 09:15:00', 'UTC'));
    $answersA = [
        'name' => 'פניית בדיקה א',
        'email' => 'request-a@example.test',
        'phone' => '0500000001',
        'date' => '2026-09-12',
        'description' => '=1+1',
        'source' => 'synthetic-a',
    ];
    $a = $this->form->submissions()->create(['data' => $answersA]);
    $this->travelTo(Carbon::parse('2026-09-05 10:20:00', 'UTC'));
    $answersB = ['name' => 'פניית בדיקה ב', 'email' => 'request-b@example.test', 'date' => '2026-09-13'];
    $b = $this->form->submissions()->create(['data' => $answersB]);
    $this->travelTo(Carbon::parse('2026-09-05 11:30:00', 'UTC'));

    $manager->submit([...$answersA, 'submission_id' => $a->id]);
    $manager->submit([...$answersB, 'submission_id' => $b->id]);

    $this->form->update(['properties' => [
        ...$this->form->properties,
        ['id' => 'urgency', 'name' => 'דחיפות', 'type' => 'text'],
    ]]);
    $this->integration->setRelation('form', $this->form);
    $answersC = ['name' => 'פניית בדיקה ג', 'urgency' => 'רגילה'];
    $c = $this->form->submissions()->create(['data' => $answersC]);
    $manager->submit([...$answersC, 'submission_id' => $c->id]);

    $appends = collect($requests)->filter(
        fn (array $entry) => str_ends_with($entry['request']->getUri()->getPath(), ':append')
    )->values();
    expect($appends)->toHaveCount(3);
    foreach ($appends as $append) {
        parse_str($append['request']->getUri()->getQuery(), $query);
        expect($query['valueInputOption'])->toBe('RAW');
        expect($query['insertDataOption'])->toBe('INSERT_ROWS');
        expect(urldecode($append['request']->getUri()->getPath()))->toContain("'פניות'!");
    }
    $rows = $appends->map(fn (array $entry) => json_decode((string) $entry['request']->getBody(), true)['values'][0]);
    expect($rows[0])->toBe(['2026-09-05 12:15', 'פניית בדיקה א', 'request-a@example.test', '0500000001', '12/09/2026', '=1+1', 'synthetic-a', null, null]);
    expect($rows[1])->toBe(['2026-09-05 13:20', 'פניית בדיקה ב', 'request-b@example.test', '', '13/09/2026', '', '', null, null]);
    expect($rows[2])->toBe(['2026-09-05 14:30', 'פניית בדיקה ג', '', '', '', '', '', null, null, 'רגילה']);
    expect($this->form->submissions()->findOrFail($a->id)->data)->toBe($a->data);
    expect($this->form->submissions()->findOrFail($b->id)->data)->toBe($b->data);
    expect($this->integration->fresh()->data->columns[9]->name)->toBe('דחיפות');
    expect($transport->count())->toBe(0);
    expect($requests)->toHaveCount(10);
});

it('formats submission time with Jerusalem winter offset rather than converting the requested date', function () {
    [$manager] = requestWorkflowManager($this->integration, []);
    $this->travelTo(Carbon::parse('2026-01-05 09:15:00', 'UTC'));
    $submission = $this->form->submissions()->create(['data' => ['date' => '2026-01-12']]);
    $this->travelTo(Carbon::parse('2026-01-05 12:00:00', 'UTC'));

    $row = $manager->buildRow(['submission_id' => $submission->id, 'date' => '2026-01-12']);

    expect($row[0])->toBe('2026-01-05 11:15');
    expect($row[4])->toBe('12/01/2026');
});

it('can rename a header shared by two forms after adopting it by name', function () {
    $firstForm = [['id' => 'first-email', 'name' => 'אימייל']];
    $secondForm = [['id' => 'second-email', 'name' => 'אימייל']];
    $firstMapping = HeaderReconciler::reconcile([], [], $firstForm);
    $secondMapping = HeaderReconciler::reconcile(array_column($firstMapping, 'name'), [], $secondForm);

    expect($secondMapping)->toBe([['id' => 'second-email', 'name' => 'אימייל']]);
    $renamed = HeaderReconciler::reconcile(
        array_column($firstMapping, 'name'),
        $secondMapping,
        [['id' => 'second-email', 'name' => 'אימייל לפנייה']]
    );

    expect($renamed)->toHaveCount(1);
    expect($renamed[0]['name'])->toBe('אימייל לפנייה');
    expect($renamed[0]['name'])->not->toBe($firstMapping[0]['name']);
});

it('does not turn a rejected append into an automatic replay when the tab name has not changed', function () {
    [$manager, $transport, $requests] = requestWorkflowManager($this->integration, [
        ['sheets' => [['properties' => ['sheetId' => 0, 'title' => 'פניות']]]],
        ['values' => [array_column($this->columns, 'name')]],
        new Response(400, ['Content-Type' => 'application/json'], '{"error":{"code":400,"message":"Synthetic rejected append"}}'),
    ]);

    expect(fn () => $manager->submit(['name' => 'פניית בדיקה']))->toThrow(\Google\Service\Exception::class);
    expect(collect($requests)->filter(
        fn (array $entry) => str_ends_with($entry['request']->getUri()->getPath(), ':append')
    ))->toHaveCount(1);
    expect($transport->count())->toBe(0);
});

it('issues another append when the same request is manually replayed instead of deduplicating it', function () {
    [$manager, $transport, $requests] = requestWorkflowManager($this->integration, [
        ['sheets' => [['properties' => ['sheetId' => 0, 'title' => 'פניות']]]],
        ['values' => [array_column($this->columns, 'name')]],
        ['updates' => ['updatedRows' => 1]],
        ['sheets' => [['properties' => ['sheetId' => 0, 'title' => 'פניות']]]],
        ['values' => [array_column($this->columns, 'name')]],
        ['updates' => ['updatedRows' => 1]],
    ]);
    $submission = $this->form->submissions()->create(['data' => ['name' => 'פניית בדיקה']]);
    $answers = ['name' => 'פניית בדיקה', 'submission_id' => $submission->id];

    $manager->submit($answers);
    $manager->submit($answers);

    $appends = collect($requests)->filter(
        fn (array $entry) => str_ends_with($entry['request']->getUri()->getPath(), ':append')
    )->values();
    expect($appends)->toHaveCount(2);
    expect((string) $appends[0]['request']->getBody())->toBe((string) $appends[1]['request']->getBody());
    expect($transport->count())->toBe(0);
});
