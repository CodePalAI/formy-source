<?php

use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;

it('check formstat chart data', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, []);

    $views = [];
    $submissions = [];
    // Create 10 views & submissions for past days
    for ($i = 1; $i <= 10; $i++) {
        $date = now()->subDays($i);
        $dateString = $date->format('d-m-Y');

        $submission = $form->submissions()->make();
        $submission->created_at = $date;
        $submission->save();
        $view = $form->views()->create();
        $view->created_at = $date;
        $view->save();

        $views[$dateString] = isset($views[$dateString]) ? ($views[$dateString] + 1) : 1;
        $submissions[$dateString] = isset($submissions[$dateString]) ? ($submissions[$dateString] + 1) : 1;
    }

    // Run Command
    Artisan::call('forms:database-cleanup');

    // Create 5 views & submissions
    for ($i = 1; $i <= 5; $i++) {
        $form->views()->create();
        $form->submissions()->create();

        $dateString = now()->format('d-m-Y');
        $views[$dateString] = isset($views[$dateString]) ? ($views[$dateString] + 1) : 1;
        $submissions[$dateString] = isset($submissions[$dateString]) ? ($submissions[$dateString] + 1) : 1;
    }

    // Now check chart data
    $this->getJson(route('open.workspaces.form.stats', [$workspace, $form]) . '?date_from=' . now()->subDays(29)->format('Y-m-d') . '&date_to=' . now()->format('Y-m-d'))
        ->assertSuccessful()
        ->assertJson(function (\Illuminate\Testing\Fluent\AssertableJson $json) use ($views, $submissions) {
            return $json->whereType('views', 'array')
                ->whereType('submissions', 'array')
                ->where('views', function ($values) use ($views) {
                    foreach ($values as $date => $count) {
                        if ((isset($views[$date]) && $views[$date] != $count) || (!isset($views[$date]) && $count != 0)) {
                            return false;
                        }
                    }

                    return true;
                })
                ->where('submissions', function ($values) use ($submissions) {
                    foreach ($values as $date => $count) {
                        if ((isset($submissions[$date]) && $submissions[$date] != $count) || (!isset($submissions[$date]) && $count != 0)) {
                            return false;
                        }
                    }

                    return true;
                })
                ->etc();
        });
});


it('checks form stats details', function () {
    if (config('database.default') === 'sqlite') {
        $this->markTestSkipped('Skipped on sqlite because the stats query uses PostgreSQL JSON casting syntax.');
    }

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, []);

    // Create form submissions with varying completion times
    $form->submissions()->createMany([
        ['completion_time' => 60],  // 1 minute
        ['completion_time' => 60],  // 1 minute
        ['completion_time' => 60],  // 1 minute
        ['completion_time' => 120], // 2 minutes
        ['completion_time' => 120], // 2 minutes
        [] // Incomplete submission
    ]);

    // Create form views with metadata for testing aggregation
    $form->views()->createMany([
        ['meta' => ['source' => 'Google', 'device' => 'Desktop', 'country' => 'US', 'browser' => 'Chrome', 'os' => 'Windows']],
        ['meta' => ['source' => 'Google', 'device' => 'Mobile', 'country' => 'US', 'browser' => 'Chrome', 'os' => 'Android']],
        ['meta' => ['source' => 'Facebook', 'device' => 'Desktop', 'country' => 'UK', 'browser' => 'Firefox', 'os' => 'MacOS']],
        ['meta' => ['source' => 'Direct', 'device' => 'Desktop', 'country' => 'CA', 'browser' => 'Safari', 'os' => 'MacOS']],
        ['meta' => ['source' => 'Google', 'device' => 'Tablet', 'country' => 'US', 'browser' => 'Safari', 'os' => 'iOS']],
        // Views with incomplete metadata (should default to 'Unknown')
        ['meta' => ['source' => null]],
        ['meta' => ['device' => null]],
        ['meta' => []],  // Empty metadata object
        ['meta' => null], // Null metadata
        []  // No metadata field at all
    ]);

    $this->getJson(route('open.workspaces.form.stats-details', [$workspace, $form]))
        ->assertSuccessful()
        ->assertJson(function (\Illuminate\Testing\Fluent\AssertableJson $json) {
            return $json->has('views')
                ->has('submissions')
                ->has('completion_rate')
                ->has('average_duration')
                ->has('meta_stats')
                ->where('views', 10)
                ->where('submissions', 6)
                ->where('completion_rate', 60)
                ->where('average_duration', '1m 24s')
                // Test metadata aggregation
                ->where('meta_stats.source.Google', 3)
                ->where('meta_stats.source.Facebook', 1)
                ->where('meta_stats.source.Direct', 1)
                ->where('meta_stats.source.Unknown', 5)
                ->where('meta_stats.device.Desktop', 3)
                ->where('meta_stats.device.Mobile', 1)
                ->where('meta_stats.device.Tablet', 1)
                ->where('meta_stats.device.Unknown', 5)
                ->where('meta_stats.country.US', 3)
                ->where('meta_stats.country.UK', 1)
                ->where('meta_stats.country.CA', 1)
                ->where('meta_stats.country.Unknown', 5)
                ->where('meta_stats.browser.Chrome', 2)
                ->where('meta_stats.browser.Firefox', 1)
                ->where('meta_stats.browser.Safari', 2)
                ->where('meta_stats.browser.Unknown', 5)
                ->where('meta_stats.os.Windows', 1)
                ->where('meta_stats.os.Android', 1)
                ->where('meta_stats.os.MacOS', 2)
                ->where('meta_stats.os.iOS', 1)
                ->where('meta_stats.os.Unknown', 5)
                ->etc();
        });
});

it('returns 404 when workspace and form do not match on stats endpoints', function () {
    $user = $this->actingAsProUser();
    $workspaceA = $this->createUserWorkspace($user);
    $workspaceB = $this->createUserWorkspace($user);
    $formInWorkspaceA = $this->createForm($user, $workspaceA);

    $this->getJson(route('open.workspaces.form.stats', [$workspaceB, $formInWorkspaceA]) . '?date_from=' . now()->subDays(7)->format('Y-m-d') . '&date_to=' . now()->format('Y-m-d'))
        ->assertStatus(404);

    $this->getJson(route('open.workspaces.form.stats-details', [$workspaceB, $formInWorkspaceA]))
        ->assertStatus(404);
});

it('builds the chart series without a query per day', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, []);

    // Two completed and one partial submission on the same day, plus one
    // completed submission a week earlier, so the grouped query has to split
    // by both date and status.
    foreach ([[6, 'completed'], [6, 'completed'], [6, 'partial'], [13, 'completed']] as [$daysAgo, $status]) {
        $submission = $form->submissions()->make(['status' => $status]);
        $submission->created_at = now()->subDays($daysAgo);
        $submission->save();
    }

    $url = route('open.workspaces.form.stats', [$workspace, $form])
        . '?date_from=' . now()->subDays(29)->format('Y-m-d')
        . '&date_to=' . now()->format('Y-m-d');

    $queries = 0;
    DB::listen(function () use (&$queries) {
        $queries++;
    });

    $response = $this->getJson($url)->assertSuccessful();

    $sixDaysAgo = now()->subDays(6)->format('d-m-Y');
    $thirteenDaysAgo = now()->subDays(13)->format('d-m-Y');
    $yesterday = now()->subDay()->format('d-m-Y');

    expect($response->json('submissions.' . $sixDaysAgo))->toBe(2)
        ->and($response->json('partial_submissions.' . $sixDaysAgo))->toBe(1)
        ->and($response->json('submissions.' . $thirteenDaysAgo))->toBe(1)
        // Days with no activity must still be present and zeroed, so the chart
        // keeps a continuous x-axis.
        ->and($response->json('submissions.' . $yesterday))->toBe(0)
        ->and($response->json('partial_submissions.' . $yesterday))->toBe(0)
        ->and($response->json('submissions'))->toHaveCount(30);

    // The endpoint used to run two counts per day in the range (~60 here, and
    // up to ~184 at the three-month cap enforced by FormStatsRequest).
    // Everything else on this request is a handful of auth/lookup queries.
    expect($queries)->toBeLessThan(20);
});

it('keeps live views on their actual dates before and after the daily rollup', function () {
    $this->travelTo(now()->startOfDay()->addHours(12));
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $form->statistics()->createMany([
        ['date' => now()->subDays(2)->toDateString(), 'data' => ['views' => 3]],
        ['date' => now()->toDateString(), 'data' => ['views' => 4]],
    ]);
    foreach ([5, 2, 2, 1, 0] as $daysAgo) {
        $view = $form->views()->make();
        $view->created_at = now()->subDays($daysAgo)->subHour();
        $view->save();
    }
    $otherForm = $this->createForm($user, $workspace);
    $otherForm->views()->create();

    $expected = [
        now()->subDays(2)->format('d-m-Y') => 5,
        now()->subDay()->format('d-m-Y') => 1,
        now()->format('d-m-Y') => 5,
    ];
    $url = route('open.workspaces.form.stats', [$workspace, $form])
        . '?date_from=' . now()->subDays(2)->toDateString()
        . '&date_to=';

    $this->getJson($url . now()->toDateString())
        ->assertSuccessful()
        ->assertJsonPath('views', $expected);
    $this->getJson($url . now()->subDay()->toDateString())
        ->assertSuccessful()
        ->assertJsonPath('views', array_slice($expected, 0, 2, true));

    Artisan::call('forms:database-cleanup');

    $this->getJson($url . now()->toDateString())
        ->assertSuccessful()
        ->assertJsonPath('views', $expected);
    $this->getJson($url . now()->subDay()->toDateString())
        ->assertSuccessful()
        ->assertJsonPath('views', array_slice($expected, 0, 2, true));
});
