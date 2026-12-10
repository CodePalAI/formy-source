<?php

use App\Models\Forms\FormSubmission;
use App\Service\Forms\FormSummaryService;
use App\Service\Storage\FilenameUrlEncoder;
use Illuminate\Support\Facades\Cache;

it('returns per-field response summaries for a pro workspace', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, []);

    $select = collect($form->properties)->firstWhere('type', 'select');
    $number = collect($form->properties)->firstWhere('type', 'number');
    expect($select)->not->toBeNull()
        ->and($number)->not->toBeNull();

    $optionId = $select['select']['options'][0]['id'] ?? 'Option 1';

    foreach ([10, 20, 30] as $n) {
        $form->submissions()->create([
            'status' => FormSubmission::STATUS_COMPLETED,
            'data' => [$select['id'] => $optionId, $number['id'] => $n],
        ]);
    }

    $this->getJson(route('open.workspaces.form.summary', [$workspace, $form]))
        ->assertSuccessful()
        ->assertJsonPath('total_submissions', 3)
        ->assertJson(function (\Illuminate\Testing\Fluent\AssertableJson $json) use ($select, $number) {
            return $json->where('fields', function ($fields) use ($select, $number) {
                $byId = collect($fields)->keyBy('id');
                $sel = $byId->get($select['id']);
                $num = $byId->get($number['id']);

                return $sel['summary_type'] === 'distribution'
                    && $sel['data']['distribution'][0]['count'] === 3
                    && $num['summary_type'] === 'numeric_stats'
                    && (float) $num['data']['average'] === 20.0;
            })->etc();
        });
});

it('lets a free workspace read the response summary endpoint', function () {
    // Inverted deliberately. This used to assert 403: `analytics` gated both
    // the traffic dashboard and the per-question summary, so a Free user could
    // collect responses and then not read them. The two are now separate
    // features — `response_summary` is free on every tier, `analytics` (views,
    // completion, drop-off, traffic) stays paid — because a form whose answers
    // cannot be read is the exact comparison we lose to Google Forms.
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->getJson(route('open.workspaces.form.summary', [$workspace, $form]))
        ->assertSuccessful();
});

it('still blocks a free workspace from the paid analytics endpoints', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    // The dates are required by the request object, which validates before the
    // plan gate runs — without them this asserts 422 and proves nothing.
    $this->getJson(route('open.workspaces.form.stats', [$workspace, $form]) . '?' . http_build_query([
        'date_from' => now()->subMonth()->toDateString(),
        'date_to' => now()->toDateString(),
    ]))->assertForbidden();
});

it('validates response summary filters and pagination', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $textField = collect($form->properties)->firstWhere('type', 'text');

    expect($textField)->not->toBeNull();

    $this->getJson(route('open.workspaces.form.summary', [$workspace, $form]) . '?status=invalid')
        ->assertUnprocessable()
        ->assertJsonValidationErrors('status');

    $this->getJson(route('open.workspaces.form.summary', [$workspace, $form]) . '?status=')
        ->assertSuccessful();

    $this->getJson(route('open.workspaces.form.summary', [$workspace, $form]) . '?date_from=2026-07-01')
        ->assertSuccessful();

    $this->getJson(route('open.workspaces.form.summary', [$workspace, $form]) . '?date_to=2026-07-31')
        ->assertSuccessful();

    $this->getJson(route('open.workspaces.form.summary', [$workspace, $form]) . '?date_from=2026-07-31&date_to=2026-07-01')
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['date_from', 'date_to']);

    $this->getJson(route('open.workspaces.form.summary.field-values', [
        $workspace,
        $form,
        $textField['id'],
    ]) . '?offset=-1')
        ->assertUnprocessable()
        ->assertJsonValidationErrors('offset');
});

it('returns sums decimals and kinds for numeric summary cards', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'amount', 'name' => 'Amount', 'type' => 'number'],
            ['id' => 'score', 'name' => 'Score', 'type' => 'scale'],
            ['id' => 'position', 'name' => 'Position', 'type' => 'slider'],
        ],
    ]);

    foreach ([['0.1', 3, 10], [0.2, 4, 20]] as [$amount, $score, $position]) {
        $form->submissions()->create([
            'status' => FormSubmission::STATUS_COMPLETED,
            'data' => ['amount' => $amount, 'score' => $score, 'position' => $position],
        ]);
    }

    $fields = collect($this->getJson(route('open.workspaces.form.summary', [$workspace, $form]))
        ->assertOk()
        ->json('fields'))->keyBy('id');

    expect($fields['amount']['data'])->toMatchArray([
        'count' => 2,
        'sum' => 0.3,
        'average' => 0.15,
        'min' => 0.1,
        'max' => 0.2,
        'decimals' => 1,
        'kind' => 'quantity',
    ])->and($fields['score']['data']['kind'])->toBe('measure')
        ->and($fields['score']['data']['sum'])->toBeNull()
        ->and($fields['position']['data']['kind'])->toBe('measure')
        ->and($fields['position']['data']['sum'])->toBeNull();
});

it('summarizes computed fields by mode only when the feature flag is enabled', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $properties = [
        ['id' => 'computed_number', 'name' => 'Computed number', 'type' => 'computed'],
        ['id' => 'duration', 'name' => 'Duration', 'type' => 'computed', 'mode' => 'time_difference'],
        ['id' => 'month_part', 'name' => 'Month', 'type' => 'computed', 'mode' => 'date_part'],
    ];
    $form = $this->createForm($user, $workspace, ['properties' => $properties]);
    $form->submissions()->create([
        'status' => FormSubmission::STATUS_COMPLETED,
        'data' => ['computed_number' => 2.5, 'duration' => 90, 'month_part' => 10],
    ]);
    $form->submissions()->create([
        'status' => FormSubmission::STATUS_COMPLETED,
        'data' => ['computed_number' => 1.25, 'duration' => 30, 'month_part' => 11],
    ]);

    config(['formy.computed_fields' => false]);
    expect($this->getJson(route('open.workspaces.form.summary', [$workspace, $form]))
        ->assertOk()
        ->json('fields'))->toHaveCount(0);

    config(['formy.computed_fields' => true]);
    app(FormSummaryService::class)->clearFormSummaryCache($form);
    $fields = collect($this->getJson(route('open.workspaces.form.summary', [$workspace, $form]))
        ->assertOk()
        ->json('fields'))->keyBy('id');

    expect($fields['computed_number']['data']['kind'])->toBe('quantity')
        ->and($fields['computed_number']['data']['sum'])->toBe(3.75)
        ->and($fields['duration']['data']['kind'])->toBe('duration')
        ->and($fields['duration']['data']['sum'])->toBe(120)
        ->and($fields['duration']['data']['decimals'])->toBe(0)
        ->and($fields['month_part']['data']['kind'])->toBe('measure')
        ->and($fields['month_part']['data']['sum'])->toBeNull();
});

it('groups field breakdowns by eligible answer dimensions', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'amount', 'name' => 'Amount', 'type' => 'number'],
            ['id' => 'segment', 'name' => 'Segment', 'type' => 'select'],
            ['id' => 'tags', 'name' => 'Tags', 'type' => 'multi_select'],
            ['id' => 'accepted', 'name' => 'Accepted', 'type' => 'checkbox'],
            ['id' => 'city', 'name' => 'City', 'type' => 'text'],
            ['id' => 'age', 'name' => 'Age', 'type' => 'number'],
            ['id' => 'day', 'name' => 'Day', 'type' => 'date'],
        ],
    ]);

    for ($i = 1; $i <= 12; $i++) {
        $form->submissions()->create([
            'status' => FormSubmission::STATUS_COMPLETED,
            'data' => [
                'amount' => $i <= 2 ? 100 : $i,
                'segment' => "Group {$i}",
                'tags' => $i === 1 ? ['Red', 'Blue'] : ['Red'],
                'accepted' => $i % 2 === 0,
                'city' => $i <= 2 ? [' Tel   Aviv ', 'tel aviv'][$i - 1] : "City {$i}",
                'age' => $i === 1 ? '12.0' : (string) $i,
                'day' => $i === 1 ? '2026-10-15' : '2026-11-01',
            ],
        ]);
    }
    $form->submissions()->create([
        'status' => FormSubmission::STATUS_COMPLETED,
        'data' => ['amount' => 50],
    ]);

    $selectBreakdown = $this->getJson(route('open.workspaces.form.summary.field-breakdown', [$workspace, $form, 'amount']) . '?by=segment')
        ->assertOk()
        ->json();
    expect($selectBreakdown['by_type'])->toBe('choice')
        ->and($selectBreakdown['groups'])->toHaveCount(10)
        ->and($selectBreakdown['others']['groups'])->toBe(2)
        ->and($selectBreakdown['empty'])->toMatchArray(['count' => 1, 'sum' => 50.0, 'average' => 50.0]);

    $multi = $this->getJson(route('open.workspaces.form.summary.field-breakdown', [$workspace, $form, 'amount']) . '?by=tags')
        ->assertOk()
        ->json();
    expect($multi['by_type'])->toBe('multi_choice')
        ->and($multi['multi_valued'])->toBeTrue()
        ->and(collect($multi['groups'])->keyBy('key')['Red']['count'])->toBe(12)
        ->and(collect($multi['groups'])->keyBy('key')['Blue']['count'])->toBe(1)
        ->and($multi['total']['count'])->toBe(13);

    $checkbox = collect($this->getJson(route('open.workspaces.form.summary.field-breakdown', [$workspace, $form, 'amount']) . '?by=accepted')
        ->assertOk()
        ->json('groups'))->keyBy('key');
    expect($checkbox->keys()->sort()->values()->all())->toBe(['false', 'true']);

    $text = collect($this->getJson(route('open.workspaces.form.summary.field-breakdown', [$workspace, $form, 'amount']) . '?by=city')
        ->assertOk()
        ->json('groups'))->keyBy('key');
    expect($text['tel aviv']['count'])->toBe(2)
        ->and($text['tel aviv']['label'])->toBe('Tel Aviv');

    $number = collect($this->getJson(route('open.workspaces.form.summary.field-breakdown', [$workspace, $form, 'amount']) . '?by=age')
        ->assertOk()
        ->json('groups'))->keyBy('key');
    expect($number)->toHaveKey('12');

    $date = collect($this->getJson(route('open.workspaces.form.summary.field-breakdown', [$workspace, $form, 'amount']) . '?by=day')
        ->assertOk()
        ->json('groups'))->keyBy('key');
    expect($date['2026-10']['count'])->toBe(1)
        ->and($date['2026-11']['count'])->toBe(11);
});

it('filters summary dates and response months in the viewer timezone', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [['id' => 'amount', 'name' => 'Amount', 'type' => 'number']],
    ]);
    \Illuminate\Support\Facades\DB::table('form_submissions')->insert([
        [
            'form_id' => $form->id,
            'status' => FormSubmission::STATUS_COMPLETED,
            'data' => json_encode(['amount' => 10]),
            'created_at' => '2026-09-30 22:30:00',
            'updated_at' => '2026-09-30 22:30:00',
        ],
        [
            'form_id' => $form->id,
            'status' => FormSubmission::STATUS_COMPLETED,
            'data' => json_encode(['amount' => 20]),
            'created_at' => '2026-10-31 22:30:00',
            'updated_at' => '2026-10-31 22:30:00',
        ],
    ]);

    $october = $this->getJson(route('open.workspaces.form.summary', [$workspace, $form]) . '?date_from=2026-10-01&date_to=2026-10-31')
        ->assertOk()
        ->json();
    expect($october['total_submissions'])->toBe(1)
        ->and($october['fields'][0]['data']['sum'])->toBe(10);

    $september = $this->getJson(route('open.workspaces.form.summary', [$workspace, $form]) . '?date_from=2026-09-01&date_to=2026-09-30')
        ->assertOk()
        ->json();
    expect($september['total_submissions'])->toBe(0);

    $this->getJson(route('open.workspaces.form.summary', [$workspace, $form]) . '?date_from=2026-10-01&date_to=2026-10-31T00:00:00%2B02:00')
        ->assertOk()
        ->assertJsonPath('total_submissions', 1);

    $month = $this->getJson(route('open.workspaces.form.summary.field-breakdown', [$workspace, $form, 'amount']) . '?by=_month&date_from=2026-10-01&date_to=2026-10-31')
        ->assertOk()
        ->json('groups.0.key');
    expect($month)->toBe('2026-10');
});

it('validates breakdown access and timezone-specific cache keys', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'amount', 'name' => 'Amount', 'type' => 'number'],
            ['id' => 'name', 'name' => 'Name', 'type' => 'text'],
            ['id' => 'notes', 'name' => 'Notes', 'type' => 'text', 'multi_lines' => true],
        ],
    ]);
    \Illuminate\Support\Facades\DB::table('form_submissions')->insert([
        'form_id' => $form->id,
        'status' => FormSubmission::STATUS_COMPLETED,
        'data' => json_encode(['amount' => 7, 'name' => 'A', 'notes' => 'Nope']),
        'created_at' => '2026-09-30 22:30:00',
        'updated_at' => '2026-09-30 22:30:00',
    ]);

    $this->getJson(route('open.workspaces.form.summary.field-breakdown', [$workspace, $form, 'amount']) . '?by=name')
        ->assertOk()
        ->assertJsonPath('total.count', 1);

    // An unknown zone falls back to Israel time; an alias the browser reports still counts.
    $this->getJson(route('open.workspaces.form.summary', [$workspace, $form]) . '?tz=Not/AZone')
        ->assertOk();
    $this->getJson(route('open.workspaces.form.summary', [$workspace, $form]) . '?tz=Asia/Calcutta')
        ->assertOk();

    $this->getJson(route('open.workspaces.form.summary.field-breakdown', [$workspace, $form, 'name']) . '?by=_month')
        ->assertNotFound();

    $this->getJson(route('open.workspaces.form.summary.field-breakdown', [$workspace, $form, 'amount']) . '?by=notes')
        ->assertUnprocessable()
        ->assertJsonValidationErrors('by');

    $base = route('open.workspaces.form.summary', [$workspace, $form]) . '?date_from=2026-10-01&date_to=2026-10-31';
    $this->getJson($base . '&tz=Asia/Jerusalem')
        ->assertOk()
        ->assertJsonPath('total_submissions', 1);
    $this->getJson($base . '&tz=UTC')
        ->assertOk()
        ->assertJsonPath('total_submissions', 0);
});

it('paginates every uploaded file without changing response-level counts', function (string $type, bool $fileUpload) {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'attachments', 'name' => 'Attachments', 'type' => $type, 'file_upload' => $fileUpload],
        ],
    ]);
    $files = array_map(fn (int $index) => "file_{$index}.pdf", range(1, 12));
    foreach ([array_slice($files, 0, 6), array_slice($files, 6), []] as $answers) {
        $form->submissions()->create([
            'status' => FormSubmission::STATUS_COMPLETED,
            'data' => ['attachments' => $answers],
        ]);
    }

    $summary = $this->getJson(route('open.workspaces.form.summary', [$workspace, $form]))
        ->assertOk()
        ->assertJsonPath('total_submissions', 3)
        ->json('fields.0');
    expect($summary['answered_count'])->toBe(2)
        ->and($summary['total_submissions'])->toBe(3)
        ->and($summary['data']['displayed_count'])->toBe(10)
        ->and($summary['data']['total_count'])->toBe(12)
        ->and($summary['data']['has_more'])->toBeTrue();

    $next = $this->getJson(route('open.workspaces.form.summary.field-values', [
        $workspace, $form, 'attachments',
    ]) . '?offset=10')
        ->assertOk()
        ->assertJsonCount(2, 'values')
        ->assertJsonPath('total_count', 12)
        ->assertJsonPath('has_more', false)
        ->json();

    $values = array_merge($summary['data']['values'], $next['values']);
    expect(collect($values)->pluck('file_name')->sort()->values()->all())
        ->toBe(collect($files)->sort()->values()->all());
    foreach ($values as $value) {
        expect($value['value'])->toContain('signature=');
        expect(rawurldecode(basename(parse_url($value['value'], PHP_URL_PATH))))
            ->toBe(FilenameUrlEncoder::encode($value['file_name']));
    }
})->with([
    'files field' => ['files', false],
    'upload url field' => ['url', true],
]);

it('does not reuse summary payloads cached before value-based pagination', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'attachments', 'name' => 'Attachments', 'type' => 'files'],
        ],
    ]);
    $form->submissions()->create([
        'status' => FormSubmission::STATUS_COMPLETED,
        'data' => ['attachments' => array_map(fn (int $index) => "file_{$index}.pdf", range(1, 12))],
    ]);
    $oldPreview = app(FormSummaryService::class)->getFieldTextValues($form, 'attachments');
    $oldPreview['total_count'] = 1;
    $oldPreview['has_more'] = false;
    $version = (int) Cache::get('form_summary_version_' . $form->id, 0);
    $legacyKey = sprintf('form_summary_%d_v%d_all_all_completed_%d', $form->id, $version, $form->updated_at->timestamp);
    Cache::put($legacyKey, [
        'total_submissions' => 1,
        'processed_submissions' => 1,
        'is_limited' => false,
        'fields' => [
            ['id' => 'attachments', 'answered_count' => 1, 'total_submissions' => 1, 'data' => $oldPreview],
        ],
    ], 900);

    $this->getJson(route('open.workspaces.form.summary', [$workspace, $form]))
        ->assertOk()
        ->assertJsonPath('fields.0.data.total_count', 12)
        ->assertJsonPath('fields.0.data.has_more', true);
});

it('keeps scalar answer counts and text pagination consistent', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [['id' => 'answer', 'name' => 'Answer', 'type' => 'text']],
    ]);
    $answers = array_map(fn (int $index) => "Answer {$index}", range(1, 12));
    foreach ([...$answers, null] as $answer) {
        $form->submissions()->create([
            'status' => FormSubmission::STATUS_COMPLETED,
            'data' => ['answer' => $answer],
        ]);
    }
    $field = $this->getJson(route('open.workspaces.form.summary', [$workspace, $form]))
        ->assertOk()
        ->json('fields.0');
    expect($field['answered_count'])->toBe(12)
        ->and($field['total_submissions'])->toBe(13)
        ->and($field['data']['total_count'])->toBe(12)
        ->and($field['data']['has_more'])->toBeTrue();

    $next = $this->getJson(route('open.workspaces.form.summary.field-values', [
        $workspace, $form, 'answer',
    ]) . '?offset=10')
        ->assertOk()
        ->assertJsonCount(2, 'values')
        ->assertJsonPath('has_more', false)
        ->json('values');
    expect(collect(array_merge($field['data']['values'], $next))->pluck('value')->sort()->values()->all())
        ->toBe(collect($answers)->sort()->values()->all());
});

it('counts each response once when responses share a second across a chunk boundary', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, []);
    $number = collect($form->properties)->firstWhere('type', 'number');

    // A burst of responses in one second, more than one 1000-row chunk deep.
    $createdAt = now()->subHour()->startOfSecond();
    $rows = array_map(fn () => [
        'form_id' => $form->id,
        'data' => json_encode([$number['id'] => 1]),
        'status' => FormSubmission::STATUS_COMPLETED,
        'created_at' => $createdAt,
        'updated_at' => $createdAt,
    ], range(1, 1200));
    foreach (array_chunk($rows, 400) as $batch) {
        \Illuminate\Support\Facades\DB::table('form_submissions')->insert($batch);
    }

    $pages = [];
    \Illuminate\Support\Facades\DB::listen(function ($query) use (&$pages) {
        if (str_contains($query->sql, 'offset')) {
            $pages[] = $query->sql;
        }
    });

    $this->getJson(route('open.workspaces.form.summary', [$workspace, $form]))
        ->assertSuccessful()
        ->assertJsonPath('processed_submissions', 1200)
        ->assertJson(fn (\Illuminate\Testing\Fluent\AssertableJson $json) => $json->where(
            'fields',
            fn ($fields) => collect($fields)->firstWhere('id', $number['id'])['answered_count'] === 1200
        )->etc());

    // Chunks are OFFSET pages, and Postgres keeps no order among rows that
    // share a `created_at` from one page's query to the next — SQLite happens
    // to, so the count above cannot catch it here. Every page has to be
    // ordered by something unique as well, or a tie straddling a boundary is
    // read twice and its neighbour never.
    expect($pages)->toHaveCount(2);
    foreach ($pages as $sql) {
        expect($sql)->toMatch('/order by "created_at" desc, "id" desc/');
    }
});

it('cleans rich text answers that were stored raw before the field became rich text', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [['id' => 'answer', 'name' => 'Answer', 'type' => 'text']],
    ]);
    // Stored as typed: a short-text answer is never cleaned on the way in.
    $form->submissions()->create([
        'status' => FormSubmission::STATUS_COMPLETED,
        'data' => ['answer' => '<b>kept</b><img src=x onerror=alert(1)>'],
    ]);
    $form->update(['properties' => [['id' => 'answer', 'name' => 'Answer', 'type' => 'rich_text']]]);
    Cache::flush();

    $summary = $this->getJson(route('open.workspaces.form.summary', [$workspace, $form]))
        ->assertOk()
        ->json('fields.0.data.values.0.value');
    $values = $this->getJson(route('open.workspaces.form.summary.field-values', [$workspace, $form, 'answer']))
        ->assertOk()
        ->json('values.0.value');

    foreach ([$summary, $values] as $value) {
        expect($value)->toContain('<b>kept</b>')
            ->and($value)->not->toContain('onerror');
    }
});
