<?php

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Google\Google;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Models\Integration\FormIntegration;
use App\Models\OAuthProvider;
use Carbon\Carbon;

use function PHPUnit\Framework\assertCount;
use function PHPUnit\Framework\assertEquals;
use function PHPUnit\Framework\assertSame;

test('build columns', function () {
    /** @var \App\Models\User $user */
    $user = $this->createUser();

    /** @var \App\Models\Workspace $workspace */
    $workspace = $this->createUserWorkspace($user);

    /** @var \App\Models\Forms $form */
    $form = $this->createForm($user, $workspace);

    /** @var \App\Models\OAuthProvider $provider */
    $provider = OAuthProvider::factory()
        ->for($user)
        ->create();

    /** @var FormIntegration $integration */
    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'data' => new SpreadsheetData(
                url: 'https://google.com',
                spreadsheet_id: 'sp_test',
                columns: []
            )
        ]);

    $google = new Google($integration);

    $manager = new SpreadsheetManager($google, $integration);

    $columns = $manager->buildColumns();

    assertCount(15, $columns);

    // A sheet laid out from scratch leads with when the answers arrived.
    assertSame(SpreadsheetManager::SUBMITTED_AT_COLUMN, $columns[0]['id']);

    foreach (array_slice($columns, 1) as $key => $column) {
        assertEquals($form->properties[$key]['id'], $column['id']);
        assertEquals($form->properties[$key]['name'], $column['name']);
    }
});

test('update columns', function () {
    /** @var \App\Models\User $user */
    $user = $this->createUser();

    /** @var \App\Models\Workspace $workspace */
    $workspace = $this->createUserWorkspace($user);

    /** @var \App\Models\Forms $form */
    $form = $this->createForm($user, $workspace);

    $form->update([
        'properties' => [
            ['id' => '000', 'name' => 'First', 'type' => 'text'],
            ['id' => '001', 'name' => 'Second', 'type' => 'text'],
        ]
    ]);

    /** @var \App\Models\OAuthProvider $provider */
    $provider = OAuthProvider::factory()
        ->for($user)
        ->create();

    /** @var FormIntegration $integration */
    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'data' => new SpreadsheetData(
                url: 'https://google.com',
                spreadsheet_id: 'sp_test',
                columns: [
                    ['id' => '000', 'name' => 'First', 'type' => 'text'],
                    ['id' => '001', 'name' => 'Second', 'type' => 'text'],
                ]
            )
        ]);


    $google = new Google($integration);
    $manager = new SpreadsheetManager($google, $integration);

    $manager->buildColumns();

    $form->update([
        'properties' => [
            ['id' => '000', 'name' => 'First name', 'type' => 'text'],
            ['id' => '002', 'name' => 'Email', 'type' => 'text'],
        ]
    ]);

    $integration->refresh();
    $columns = $manager->buildColumns();

    assertCount(4, $columns);
    assertEquals('First name', $columns[0]['name']);
    assertEquals('Second', $columns[1]['name']);
    // A spreadsheet that already had columns gets the timestamp appended rather
    // than inserted, because inserting would shift every row written so far.
    assertSame(SpreadsheetManager::SUBMITTED_AT_COLUMN, $columns[2]['id']);
    assertEquals('Email', $columns[3]['name']);
});

test('build row', function () {
    /** @var \App\Models\User $user */
    $user = $this->createUser();

    /** @var \App\Models\Workspace $workspace */
    $workspace = $this->createUserWorkspace($user);

    /** @var \App\Models\Forms $form */
    $form = $this->createForm($user, $workspace);

    $form->update([
        'properties' => [
            ['id' => '000', 'name' => 'First', 'type' => 'text'],
            ['id' => '001', 'name' => 'Second', 'type' => 'text'],
            ['id' => '002', 'name' => 'Third', 'type' => 'text'],
        ]
    ]);

    /** @var \App\Models\OAuthProvider $provider */
    $provider = OAuthProvider::factory()
        ->for($user)
        ->create();

    /** @var FormIntegration $integration */
    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'data' => new SpreadsheetData(
                url: 'https://google.com',
                spreadsheet_id: 'sp_test',
                columns: [
                    ['id' => '000', 'name' => 'First'],
                    ['id' => '001', 'name' => 'Second'],
                    ['id' => '002', 'name' => 'Third'],
                ]
            )
        ]);


    $google = new Google($integration);
    $manager = new SpreadsheetManager($google, $integration);

    $submission = [
        '002' => 'Third value',
        '000' => 'First value',
    ];

    $row = $manager->buildRow($submission);

    assertSame(['First value', '', 'Third value'], $row);
});

test('build row stamps the submission time, not the delivery time', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => '000', 'name' => 'First', 'type' => 'text'],
        ],
    ]);
    $provider = OAuthProvider::factory()->for($user)->create();

    // Two hours between answering and delivering: a backed-up queue, or a
    // retry. The sheet has to report the former.
    $this->travelTo(Carbon::parse('2026-08-17 09:05:00', 'UTC'));

    $submission = $form->submissions()->create([
        'data' => ['000' => 'First value'],
    ]);

    $this->travelTo(Carbon::parse('2026-08-17 11:05:00', 'UTC'));

    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'data' => new SpreadsheetData(
                url: 'https://google.com',
                spreadsheet_id: 'sp_test',
                columns: [
                    ['id' => SpreadsheetManager::SUBMITTED_AT_COLUMN, 'name' => 'חותמת זמן'],
                    ['id' => '000', 'name' => 'First'],
                ]
            )
        ]);

    $manager = new SpreadsheetManager(new Google($integration), $integration);

    $row = $manager->buildRow([
        '000' => 'First value',
        'submission_id' => $submission->id,
    ]);

    // 09:05 UTC read in the timezone the sheet is read in.
    assertSame(['2026-08-17 12:05', 'First value'], $row);
});

test('build row still stamps a time when the submission cannot be read back', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => '000', 'name' => 'First', 'type' => 'text'],
        ],
    ]);
    $provider = OAuthProvider::factory()->for($user)->create();

    $this->travelTo(Carbon::parse('2026-08-17 11:05:00', 'UTC'));

    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'data' => new SpreadsheetData(
                url: 'https://google.com',
                spreadsheet_id: 'sp_test',
                columns: [
                    ['id' => SpreadsheetManager::SUBMITTED_AT_COLUMN, 'name' => 'חותמת זמן'],
                    ['id' => '000', 'name' => 'First'],
                ]
            )
        ]);

    $manager = new SpreadsheetManager(new Google($integration), $integration);

    // No `submission_id` at all, and one that no longer exists: neither may
    // leave the cell blank, or the column reads as "never submitted".
    assertSame('2026-08-17 14:05', $manager->buildRow(['000' => 'x'])[0]);
    assertSame(
        '2026-08-17 14:05',
        $manager->buildRow(['000' => 'x', 'submission_id' => 999999])[0]
    );
});

test('build row uses the workspace policy for file links', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $workspace->update([
        'settings' => [
            'external_file_links' => [
                'expires_in_hours' => 72,
            ],
        ],
    ]);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'upload', 'name' => 'Upload', 'type' => 'files'],
        ],
    ]);
    $form->load('workspace');
    $provider = OAuthProvider::factory()->for($user)->create();
    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'data' => new SpreadsheetData(
                url: 'https://google.com',
                spreadsheet_id: 'sp_test',
                columns: [
                    ['id' => 'upload', 'name' => 'Upload'],
                ]
            ),
        ]);

    $now = \Carbon\Carbon::parse('2026-07-17 17:00:00');
    \Carbon\Carbon::setTestNow($now);

    try {
        $manager = new SpreadsheetManager(new Google($integration), $integration);
        $row = $manager->buildRow(['upload' => ['weekend-upload.png']]);
    } finally {
        \Carbon\Carbon::setTestNow();
    }

    parse_str((string) parse_url($row[0], PHP_URL_QUERY), $queryParameters);

    expect((int) ($queryParameters['expires'] ?? 0))->toBe($now->copy()->addHours(72)->timestamp)
        ->and($queryParameters['signature'] ?? null)->not->toBeEmpty();
});

test('the timestamp column is kept out of the header fingerprint', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => '000', 'name' => 'First', 'type' => 'text'],
            ['id' => 'nf-text', 'name' => 'A heading', 'type' => 'nf-text'],
            ['id' => '001', 'name' => 'Second', 'type' => 'text'],
        ],
    ]);

    $provider = OAuthProvider::factory()->for($user)->create();

    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'data' => new SpreadsheetData(
                url: 'https://google.com',
                spreadsheet_id: 'sp_test',
                sheet_id: 0,
                columns: [
                    ['id' => '000', 'name' => 'First'],
                    ['id' => '001', 'name' => 'Second'],
                ]
            )
        ]);

    $manager = new SpreadsheetManager(new Google($integration), $integration);

    $signature = new ReflectionMethod($manager, 'signature');
    $signature->setAccessible(true);

    // The fingerprint every integration created before the timestamp existed is
    // still carrying. Folding the timestamp into it would invalidate all of
    // them at once and force a reconcile that re-decides ownership of every
    // column — silently orphaning any header their owner had retitled in
    // Google. The column is added on the next real form change instead.
    $expected = md5(json_encode([
        'spreadsheet' => 'sp_test',
        'sheet' => 0,
        'fields' => [
            ['id' => '000', 'name' => 'First'],
            ['id' => '001', 'name' => 'Second'],
        ],
    ]));

    expect($signature->invoke($manager))->toBe($expected);
});

test('a rich text answer lands in the row as plain multi-line text', function () {
    /** @var \App\Models\User $user */
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $form->update([
        'properties' => [
            ['id' => 'name', 'name' => 'שם האמן', 'type' => 'text'],
            ['id' => 'about', 'name' => 'טקסט קצר על המופע/האמן', 'type' => 'rich_text'],
        ],
    ]);

    $provider = OAuthProvider::factory()->for($user)->create();

    /** @var FormIntegration $integration */
    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'data' => new SpreadsheetData(
                url: 'https://google.com',
                spreadsheet_id: 'sp_rich',
                columns: [
                    ['id' => 'name', 'name' => 'שם האמן'],
                    ['id' => 'about', 'name' => 'טקסט קצר על המופע/האמן'],
                ]
            ),
        ]);

    $manager = new SpreadsheetManager(new Google($integration), $integration);

    $row = $manager->buildRow([
        'name' => 'להקת הבית',
        'about' => '<p>הופעה <strong>חיה</strong> &amp; אקוסטית</p>'
            . '<p>שורה&nbsp;שנייה<br>המשך</p>'
            . '<ul><li>גיטרה</li><li>תופים</li></ul>',
    ]);

    assertSame([
        'להקת הבית',
        "הופעה חיה & אקוסטית\n\nשורה שנייה\nהמשך\n\n• גיטרה\n• תופים",
    ], $row);
});
