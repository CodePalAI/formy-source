<?php

use App\Models\User;
use App\Rules\ValidReCaptcha;
use App\Service\Acquisition\AcquisitionAttributionService;
use App\Service\Acquisition\AcquisitionChannel;
use App\Service\Acquisition\AiAssistantSources;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;

beforeEach(function () {
    Cache::flush();
    Notification::fake();
    Http::preventStrayRequests();
    Http::fake([ValidReCaptcha::RECAPTCHA_VERIFY_URL => Http::response(['success' => true])]);
    Carbon::setTestNow('2026-10-10T09:00:00Z');
});

afterEach(fn () => Carbon::setTestNow());

function aiChannelAdmin(): User
{
    config(['opnform.admin_emails' => ['ai-channel-admin@example.com']]);

    return User::factory()->create(['email' => 'ai-channel-admin@example.com', 'hear_about_us' => null]);
}

/** The factory answers "how did you hear about us" with `google`; these fixtures answer only when told to. */
function aiChannelUser(array $attributes): User
{
    return User::factory()->create($attributes + ['email' => Str::uuid().'@ai-channel.test', 'hear_about_us' => null]);
}

it('classifies AI-assistant first touches before the search and social rules', function (array $payload, string $channel, string $basis) {
    $result = app(AcquisitionAttributionService::class)->normalize(['landing_page' => '/', ...$payload]);

    expect($result['acquisition_channel'])->toBe($channel)
        ->and($result['acquisition_data']['classification_basis'])->toBe($basis)
        ->and($result['acquisition_data']['normalizer_version'])->toBe(3);

    // The read-time rule reaches the same verdict from the stored columns, so
    // an older row with the same evidence is reported exactly like a new one.
    $legacyLabel = $channel === 'paid' ? 'paid' : 'referral';
    expect(AcquisitionChannel::reported(
        $legacyLabel,
        $result['first_utm_source'],
        $result['first_utm_medium'],
        $result['first_referrer_domain'],
    ))->toBe($channel === 'ai_assistant' ? 'ai_assistant' : $legacyLabel)
        ->and(AcquisitionChannel::reported(
            $channel,
            $result['first_utm_source'],
            $result['first_utm_medium'],
            $result['first_referrer_domain'],
        ))->toBe($channel);
})->with([
    'ChatGPT campaign tag' => [['utm_source' => 'chatgpt.com'], 'ai_assistant', 'ai_source_alias'],
    'tag beats a search referrer' => [['utm_source' => 'ChatGPT.com', 'referrer' => 'https://www.google.com/'], 'ai_assistant', 'ai_source_alias'],
    'bare alias' => [['utm_source' => 'perplexity'], 'ai_assistant', 'ai_source_alias'],
    'subdomain tag' => [['utm_source' => 'www.perplexity.ai'], 'ai_assistant', 'ai_source_alias'],
    'Perplexity referrer' => [['referrer' => 'https://perplexity.ai/'], 'ai_assistant', 'ai_host'],
    'Perplexity www referrer' => [['referrer' => 'https://www.perplexity.ai/search/form-builder'], 'ai_assistant', 'ai_host'],
    'Gemini referrer' => [['referrer' => 'https://gemini.google.com/app'], 'ai_assistant', 'ai_host'],
    'legacy ChatGPT host' => [['referrer' => 'https://chat.openai.com/'], 'ai_assistant', 'ai_host'],
    'Claude referrer' => [['referrer' => 'https://claude.ai/'], 'ai_assistant', 'ai_host'],
    'Copilot referrer' => [['referrer' => 'https://copilot.microsoft.com/'], 'ai_assistant', 'ai_host'],
    'ChatGPT Android app' => [['referrer' => 'android-app://com.openai.chatgpt/'], 'ai_assistant', 'ai_app_referrer'],
    'Perplexity Android app' => [['referrer' => 'android-app://ai.perplexity.app.android/'], 'ai_assistant', 'ai_app_referrer'],
    'declared assistant medium' => [['utm_medium' => 'ai-assistant', 'utm_source' => 'newsletter'], 'ai_assistant', 'explicit_medium'],
    'paid medium wins' => [['utm_medium' => 'cpc', 'utm_source' => 'chatgpt.com'], 'paid', 'explicit_medium'],
    'paid medium wins over a referrer' => [['utm_medium' => 'paid_social', 'referrer' => 'https://chatgpt.com/'], 'paid', 'explicit_medium'],
    'explicit medium decides' => [['utm_medium' => 'email', 'utm_source' => 'chatgpt.com'], 'email', 'explicit_medium'],
    'explicit referral medium decides' => [['utm_medium' => 'referral', 'utm_source' => 'chatgpt.com'], 'referral', 'explicit_medium'],
    'a campaign source beats a referrer' => [['utm_source' => 'newsletter', 'referrer' => 'https://chatgpt.com/'], 'email', 'source_alias'],
    'label boundary, not substring' => [['referrer' => 'https://notchatgpt.com/'], 'referral', 'external_referrer'],
    'lookalike suffix' => [['referrer' => 'https://chatgpt.com.example/'], 'referral', 'external_referrer'],
    'company site is not the assistant' => [['referrer' => 'https://openai.com/'], 'referral', 'external_referrer'],
    'Bing stays search' => [['referrer' => 'https://www.bing.com/'], 'organic', 'web_search_host'],
    'Google AI Overviews stay search' => [['referrer' => 'https://www.google.com/'], 'organic', 'web_search_host'],
    'Google app stays a proxy' => [['referrer' => 'android-app://com.google.android.googlequicksearchbox/'], 'organic', 'google_app_proxy'],
    'unknown app package' => [['referrer' => 'android-app://com.openai.chatgpt.beta/'], 'referral', 'app_referrer'],
    'unknown tag' => [['utm_source' => 'gpt'], 'referral', 'unclassified_campaign'],
    'x.com path is social' => [['referrer' => 'https://x.com/i/grok'], 'social', 'social_host'],
]);

it('stores a new ChatGPT or Perplexity signup as an AI-assistant signup', function (array $acquisition) {
    $email = Str::uuid().'@ai-channel.test';
    $this->postJson('/register', [
        'name' => 'Assistant Visitor',
        'email' => $email,
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
        'g-recaptcha-response' => 'synthetic',
        'acquisition' => ['landing_page' => '/features/send-for-signature', ...$acquisition],
    ])->assertSuccessful();

    $user = User::whereEmail($email)->firstOrFail();
    expect($user->acquisition_channel)->toBe('ai_assistant')
        ->and($user->acquisition_data['normalizer_version'])->toBe(3)
        ->and(AcquisitionChannel::forUser($user))->toBe('ai_assistant');
})->with([
    'utm_source=chatgpt.com' => [['utm_source' => 'chatgpt.com']],
    'referrer perplexity.ai' => [['referrer' => 'https://perplexity.ai/']],
]);

it('reads stored rows the same way in PHP and in SQL, without rewriting them', function () {
    $cases = [
        // [stored channel, utm_source, utm_medium, referrer domain, reported]
        'legacy t.co substring' => ['social', 'chatgpt.com', null, null, 'ai_assistant'],
        'legacy tag and referrer' => ['social', 'chatgpt.com', null, 'chatgpt.com', 'ai_assistant'],
        'normalizer 2 campaign' => ['referral', 'chatgpt.com', null, null, 'ai_assistant'],
        'legacy referrer only' => ['social', null, null, 'chatgpt.com', 'ai_assistant'],
        'legacy google token' => ['organic', null, null, 'gemini.google.com', 'ai_assistant'],
        'normalizer 2 referrer' => ['referral', null, null, 'perplexity.ai', 'ai_assistant'],
        'app package' => ['referral', null, null, 'com.openai.chatgpt', 'ai_assistant'],
        'mixed-case tag' => ['referral', 'ChatGPT.com', null, null, 'ai_assistant'],
        'subdomain tag' => ['referral', 'www.perplexity.ai', null, null, 'ai_assistant'],
        'alias tag' => ['referral', 'chatgpt', null, null, 'ai_assistant'],
        'declared medium' => ['referral', 'perplexity', 'ai-assistant', null, 'ai_assistant'],
        'blank tag falls through to the referrer' => ['referral', '   ', null, 'claude.ai', 'ai_assistant'],
        // PHP folds ASCII only; the SQL must not fold İ into i (Postgres would by locale).
        'non-ASCII capitals stay unmatched' => ['referral', 'GEMİNİ', null, null, 'referral'],
        'already stored' => ['ai_assistant', 'chatgpt.com', null, null, 'ai_assistant'],
        'paid stands' => ['paid', 'chatgpt.com', 'cpc', null, 'paid'],
        'explicit medium stands' => ['email', 'chatgpt.com', 'email', null, 'email'],
        'source beats referrer' => ['referral', 'partner-site', null, 'chatgpt.com', 'referral'],
        'search stays search' => ['organic', null, null, 'google.com', 'organic'],
        'Bing stays search' => ['organic', null, null, 'bing.com', 'organic'],
        'label boundary' => ['referral', null, null, 'notchatgpt.com', 'referral'],
        'lookalike suffix' => ['referral', null, null, 'chatgpt.com.example', 'referral'],
        'company site' => ['referral', null, null, 'openai.com', 'referral'],
        'untracked stays untracked' => [null, 'chatgpt.com', null, null, null],
        'blank stays blank' => ['', null, null, 'chatgpt.com', ''],
        'direct' => ['direct', null, null, null, 'direct'],
    ];
    $users = [];
    foreach ($cases as $name => [$stored, $source, $medium, $referrer]) {
        $users[$name] = aiChannelUser([
            'acquisition_channel' => $stored, 'first_utm_source' => $source,
            'first_utm_medium' => $medium, 'first_referrer_domain' => $referrer,
        ]);
    }

    $sql = User::query()->selectRaw('id, ' . AcquisitionChannel::sql() . ' as reported')->pluck('reported', 'id');
    foreach ($cases as $name => [$stored, , , , $expected]) {
        $user = $users[$name]->fresh();
        expect(AcquisitionChannel::forUser($user))->toBe($expected, "PHP: {$name}")
            ->and($sql[$user->id])->toBe($expected, "SQL: {$name}")
            ->and($user->acquisition_channel)->toBe($stored, "stored: {$name}");
    }
});

it('reports historical assistant signups as their own channel on the analytics panel', function () {
    $admin = aiChannelAdmin();
    aiChannelUser(['acquisition_channel' => 'social', 'first_utm_source' => 'chatgpt.com', 'email' => 'legacy-social@ai-channel.test']);
    aiChannelUser(['acquisition_channel' => 'referral', 'first_utm_source' => 'chatgpt.com', 'hear_about_us' => 'ai_assistant']);
    aiChannelUser(['acquisition_channel' => 'organic', 'first_referrer_domain' => 'gemini.google.com', 'hear_about_us' => 'ai_assistant']);
    aiChannelUser(['acquisition_channel' => 'organic', 'first_referrer_domain' => 'google.com', 'hear_about_us' => 'ai_assistant']);
    aiChannelUser(['acquisition_channel' => 'organic', 'first_referrer_domain' => 'google.com', 'hear_about_us' => 'ai_assistant']);
    aiChannelUser(['acquisition_channel' => 'social', 'first_referrer_domain' => 'l.facebook.com']);
    aiChannelUser(['acquisition_channel' => 'paid', 'first_utm_source' => 'chatgpt.com', 'first_utm_medium' => 'cpc']);
    aiChannelUser(['acquisition_channel' => null]);

    $acquisition = $this->actingAs($admin)
        ->getJson('/admin/analytics/summary?range=30d')
        ->assertSuccessful()
        ->json('acquisition');

    expect($acquisition['by_channel'])->toBe([
        ['key' => 'ai_assistant', 'count' => 3],
        ['key' => 'organic', 'count' => 2],
        ['key' => 'paid', 'count' => 1],
        ['key' => 'social', 'count' => 1],
    ])
        // The admin and the untracked fixture.
        ->and($acquisition['untracked'])->toBe(2)
        ->and(array_sum(array_column($acquisition['by_channel'], 'count')) + $acquisition['untracked'])
        ->toBe($acquisition['coverage']['total'])
        ->and($acquisition['coverage']['total'])->toBe(9)
        // Two instruments, one cohort denominator; the larger is the planning number.
        ->and($acquisition['ai_share'])->toBe([
            'first_touch' => ['count' => 3, 'total' => 9, 'rate' => 0.3333],
            'self_reported' => ['count' => 4, 'answered' => 4, 'total' => 9, 'rate' => 0.4444],
            'planning' => ['basis' => 'self_reported', 'count' => 4, 'total' => 9, 'rate' => 0.4444],
        ]);

    $listed = fn (string $channel) => collect($this->actingAs($admin)
        ->getJson("/admin/users?channel={$channel}&per_page=50")
        ->assertSuccessful()
        ->json('data'))->pluck('acquisition.channel', 'email');

    // The analytics row links to exactly this cohort.
    expect($listed('ai_assistant'))->toHaveCount(3)->each->toBe('ai_assistant')
        ->and($listed('social')->keys()->all())->not->toContain('legacy-social@ai-channel.test')
        ->and($listed('social'))->toHaveCount(1)
        ->and($listed('organic'))->toHaveCount(2);

    $row = $this->actingAs($admin)
        ->getJson('/admin/users?q=legacy-social@ai-channel.test')
        ->assertSuccessful()
        ->json('data.0.acquisition');
    expect($row['channel'])->toBe('ai_assistant')
        ->and($row['recorded_channel'])->toBe('social')
        ->and($row['source'])->toBe('chatgpt.com');

    $this->actingAs($admin)->getJson('/admin/users?channel=carrier-pigeon')->assertStatus(422);
});

it('plans with first touch when it is the larger or equal measurement', function () {
    $admin = aiChannelAdmin();
    aiChannelUser(['acquisition_channel' => 'referral', 'first_utm_source' => 'chatgpt.com', 'hear_about_us' => 'ai_assistant']);
    aiChannelUser(['acquisition_channel' => 'referral', 'first_referrer_domain' => 'perplexity.ai']);

    $share = $this->actingAs($admin)
        ->getJson('/admin/analytics/summary?range=30d')
        ->assertSuccessful()
        ->json('acquisition.ai_share');

    expect($share['first_touch'])->toBe(['count' => 2, 'total' => 3, 'rate' => 0.6667])
        ->and($share['self_reported'])->toBe(['count' => 1, 'answered' => 1, 'total' => 3, 'rate' => 0.3333])
        ->and($share['planning'])->toBe(['basis' => 'first_touch', 'count' => 2, 'total' => 3, 'rate' => 0.6667]);
});

it('keeps the overview channel mix and the channel sort on the reported channel', function () {
    $admin = aiChannelAdmin();
    aiChannelUser(['acquisition_channel' => 'social', 'first_utm_source' => 'chatgpt.com']);
    aiChannelUser(['acquisition_channel' => 'organic', 'first_referrer_domain' => 'gemini.google.com']);
    aiChannelUser(['acquisition_channel' => 'organic', 'first_referrer_domain' => 'google.com']);
    aiChannelUser(['acquisition_channel' => 'direct']);

    $overview = $this->actingAs($admin)->getJson('/admin/overview')->assertSuccessful()->json('acquisition');
    expect($overview['by_channel'])->toBe([
        ['key' => 'ai_assistant', 'count' => 2],
        ['key' => 'direct', 'count' => 1],
        ['key' => 'organic', 'count' => 1],
    ])->and($overview['untracked'])->toBe(1);

    $sorted = collect($this->actingAs($admin)
        ->getJson('/admin/users?sort=channel&per_page=50')
        ->assertSuccessful()
        ->json('data'))->pluck('acquisition.channel')->all();
    expect($sorted)->toBe(['ai_assistant', 'ai_assistant', 'direct', 'organic', null]);
});

it('keeps the assistant list safe to inline and matched on label boundaries', function () {
    foreach ([AiAssistantSources::HOSTS, AiAssistantSources::SOURCE_ALIASES, AiAssistantSources::APP_PACKAGES, AiAssistantSources::MEDIUMS] as $list) {
        expect($list)->toBe(array_values(array_unique($list)));
        foreach ($list as $entry) {
            expect($entry)->toMatch('/^[a-z0-9._-]+$/');
        }
    }
    foreach (AiAssistantSources::HOSTS as $host) {
        expect($host)->toMatch('/^[a-z0-9-]+(\.[a-z0-9-]+)+$/')
            ->and(AcquisitionChannel::sql())->toContain("'%.{$host}'");
    }
    foreach (AiAssistantSources::SOURCE_ALIASES as $alias) {
        expect($alias)->not->toContain('.');
    }

    expect(AiAssistantSources::isReferrer('labs.perplexity.ai'))->toBeTrue()
        ->and(AiAssistantSources::isReferrer('perplexity.ai.example'))->toBeFalse()
        ->and(AiAssistantSources::isReferrer('google.com'))->toBeFalse()
        ->and(AiAssistantSources::isSource('chatgpt'))->toBeTrue()
        ->and(AiAssistantSources::isSource('GEMİNİ'))->toBeFalse()
        ->and(AiAssistantSources::isReferrer('chatgpt'))->toBeFalse()
        ->and(AiAssistantSources::isMedium('AI-Assistant'))->toBeTrue()
        ->and(AcquisitionChannel::ALL)->toContain('ai_assistant')
        ->and(AcquisitionChannel::ALL)->toHaveCount(7)
        // Postgres lowercases by locale; ASCII-only folding needs the C collation there.
        ->and(AcquisitionChannel::sql('users', 'pgsql'))->toContain('LOWER(TRIM(users.first_utm_source) COLLATE "C")')
        ->and(AcquisitionChannel::sql('users', 'sqlite'))->not->toContain('COLLATE');
});
