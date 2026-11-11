<?php

use App\Service\Privacy\FormPrivacyPolicy;
use Illuminate\Support\Facades\Http;

// A configured ipinfo token, so a lookup that should not happen would.
beforeEach(function () {
    config(['services.ipinfo.token' => 'test-token']);
    Http::fake([
        'api.ipinfo.io/*' => Http::response(['country' => 'IL']),
    ]);
});

it('can see form without counting view for form owner', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->getJson(route('forms.view', $form->slug))
        ->assertSuccessful();

    expect($form->views()->count())->toBe(0);
});

it('can see form and count view for guest', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->actingAsGuest();

    $this->getJson(route('forms.view', $form->slug))
        ->assertSuccessful();

    expect($form->views()->count())->toBe(1);
});

it('refreshes cached totals and metadata immediately after guest views', function (int $archivedViews) {
    $this->travelTo(now()->startOfDay()->addHours(12));
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $form->submissions()->createMany([[], []]);
    if ($archivedViews > 0) {
        $form->statistics()->create([
            'date' => now()->subDay()->toDateString(),
            'data' => ['views' => $archivedViews],
        ]);
    }

    $formUrl = route('open.forms.show', $form->slug);
    $detailsUrl = route('open.workspaces.form.stats-details', [$workspace, $form]);
    $chartUrl = route('open.workspaces.form.stats', [$workspace, $form])
        . '?date_from=' . now()->subDay()->toDateString()
        . '&date_to=' . now()->toDateString();
    $updatedAt = $form->updated_at;

    $this->getJson($formUrl)->assertSuccessful()->assertJsonPath('views_count', $archivedViews);
    $this->getJson($detailsUrl)
        ->assertSuccessful()
        ->assertJsonPath('views', $archivedViews)
        ->assertJsonPath('submissions', 2)
        ->assertJsonPath('meta_stats.source', []);

    $this->travel(1)->minutes();

    foreach ([1, 2] as $guestViews) {
        $this->actingAsGuest();
        $this->getJson(route('forms.view', $form->slug))->assertSuccessful();
        expect($form->views()->count())->toBe($guestViews);

        $this->actingAsUser($user);
        $totalViews = $archivedViews + $guestViews;
        $this->getJson($formUrl)->assertSuccessful()->assertJsonPath('views_count', $totalViews);
        $details = $this->getJson($detailsUrl)
            ->assertSuccessful()
            ->assertJsonPath('views', $totalViews)
            ->assertJsonPath('submissions', 2);

        expect((float) $details->json('completion_rate'))->toBe(round(2 / $totalViews * 100, 2));
        foreach ($details->json('meta_stats') as $counts) {
            expect(array_sum($counts))->toBe($guestViews);
        }

        $chart = $this->getJson($chartUrl)->assertSuccessful();
        expect(array_sum($chart->json('views')))->toBe($totalViews);
        expect($form->fresh()->updated_at->equalTo($updatedAt))->toBeTrue();
    }
})->with([0, 5]);

/*
 * What a counted view keeps about the visitor.
 *
 * Each guest view used to store sha256(ip . date) next to its device, browser,
 * OS, source and country, on every form. The hash fed no chart, and hashing
 * every IPv4 address for one day reverses it. Finding the country meant
 * sending the visitor's IP to ipinfo, which the privacy document promises
 * happens only where the owner enabled IP collection. A protected
 * questionnaire promises no collection beyond the answers.
 */
function guestViewOf($form): ?array
{
    test()->actingAsGuest();
    test()->withServerVariables(['REMOTE_ADDR' => '8.8.8.8'])
        ->getJson(route('forms.view', $form->slug))
        ->assertSuccessful();

    expect($form->views()->count())->toBe(1);

    return $form->views()->sole()->meta;
}

it('keeps nothing derived from the visitor IP on a form that does not collect it', function () {
    $user = $this->createUserOnTier('basic');
    $form = $this->createForm($user, $this->createUserWorkspace($user));

    $meta = guestViewOf($form);

    expect($meta)->toHaveKeys(['source', 'device', 'browser', 'os']);
    expect($meta)->not->toHaveKey('ip');
    expect($meta)->not->toHaveKey('country');
    Http::assertNothingSent();
});

it('looks up the country only where the owner enabled IP collection', function () {
    $user = $this->createUserOnTier('basic');
    $form = $this->createForm($user, $this->createUserWorkspace($user), ['enable_ip_tracking' => true]);
    expect(FormPrivacyPolicy::storesRespondentIp($form))->toBeTrue();

    $meta = guestViewOf($form);

    expect($meta['country'])->toBe('IL');
    expect($meta)->not->toHaveKey('ip');
    Http::assertSentCount(1);
});

it('counts a protected questionnaire view without recording anything about the visitor', function () {
    $user = $this->createUserOnTier('basic');
    $form = $this->createForm($user, $this->createUserWorkspace($user), [
        'privacy_preset' => FormPrivacyPolicy::PRESET_PROTECTED,
        'enable_ip_tracking' => true,
    ]);

    expect(guestViewOf($form))->toBeNull();
    Http::assertNothingSent();
});
