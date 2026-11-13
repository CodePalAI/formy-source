<?php

use App\Models\Messaging\MessagingSuppression;
use App\Models\Messaging\WhatsappWelcomeRule;
use App\Models\Messaging\WhatsappWelcomeSend;
use App\Models\User;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use App\Services\Messaging\Welcome\WelcomeQuietHours;
use App\Services\Messaging\Welcome\WelcomeRules;
use App\Services\Messaging\Welcome\WelcomeSettings;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Log;
use Tests\Helpers\WhatsappWelcomeFixtures as Welcome;

describe('rule matching', function () {
    it('picks the exact template, then the intent, then the default', function (string $intent, ?string $slug, string $expected) {
        $rule = app(WelcomeRules::class)->match($intent, $slug);

        expect($rule->match_key)->toBe($expected);
    })->with([
        'a template with its own tutorial' => ['template', 'rental-agreement-form-template', 'template:rental-agreement-form-template'],
        'any other template' => ['template', 'price-quote-form-template', 'template:*'],
        'signing' => ['signing', null, 'signing:*'],
        'invited' => ['invited', null, 'invited:*'],
        'a plan, which has no rule of its own' => ['plan', null, 'default:*'],
        'an AI assistant' => ['ai', null, 'default:*'],
        'general' => ['general', null, 'default:*'],
    ]);

    it('skips a switched-off rule for the next most specific', function () {
        WhatsappWelcomeRule::where('match_key', 'template:health-declaration-form-template')->update(['enabled' => false]);
        WhatsappWelcomeRule::where('match_key', 'template:*')->update(['enabled' => false]);

        expect(app(WelcomeRules::class)->match('template', 'health-declaration-form-template')->is_default)->toBeTrue();
    });

    it('refuses to switch off or delete the default rule at the model', function () {
        $default = WhatsappWelcomeRule::where('is_default', true)->sole();

        expect(fn () => $default->forceFill(['enabled' => false])->save())->toThrow(LogicException::class)
            ->and(fn () => $default->delete())->toThrow(LogicException::class);
    });
});

describe('message pieces', function () {
    it('greets by the first word of the name, or with the plural you', function (?string $name, string $expected) {
        expect(WelcomeRules::firstName($name))->toBe($expected);
    })->with([
        ['Noa Levi', 'Noa'],
        ['  רות   כהן ', 'רות'],
        ['"Dana," the planner', 'Dana'],
        ['noa@example.com', 'לכם'],
        ['12345', 'לכם'],
        ['', 'לכם'],
        [null, 'לכם'],
        [str_repeat('א', 40), str_repeat('א', 30)],
    ]);

    it('builds the continue suffix with the template and the campaign tags', function (string $path, ?string $slug, string $expected) {
        expect(WelcomeRules::continueSuffix($path, $slug, 'template'))->toBe($expected);
    })->with([
        ['forms/create?template={template}', 'health-declaration-form-template',
            'forms/create?template=health-declaration-form-template&utm_source=whatsapp&utm_medium=welcome&utm_campaign=template'],
        ['/forms/create?template={template}', null, 'forms/create?utm_source=whatsapp&utm_medium=welcome&utm_campaign=template'],
        ['templates/{template}', 'rental-agreement-form-template',
            'templates/rental-agreement-form-template?utm_source=whatsapp&utm_medium=welcome&utm_campaign=template'],
        ['home', null, 'home?utm_source=whatsapp&utm_medium=welcome&utm_campaign=template'],
    ]);

    it('resolves a site path against the public app URL and keeps an https URL as is', function () {
        config(['app.front_url' => 'https://formy.co.il']);

        expect(WelcomeRules::absoluteUrl('/video/how-to/a.mp4'))->toBe('https://formy.co.il/video/how-to/a.mp4')
            ->and(WelcomeRules::absoluteUrl('https://cdn.example.test/a.mp4'))->toBe('https://cdn.example.test/a.mp4')
            ->and(WelcomeRules::absoluteUrl(null))->toBeNull();
    });
});

describe('quiet hours', function () {
    it('says when a late send may go out', function (string $local, ?string $until) {
        $quiet = WelcomeSettings::DEFAULTS['quiet_hours'];
        $result = WelcomeQuietHours::until(CarbonImmutable::parse($local, 'Asia/Jerusalem'), $quiet);

        expect($result?->setTimezone('Asia/Jerusalem')->format('Y-m-d H:i'))->toBe($until);
    })->with([
        'a Tuesday afternoon' => ['2026-10-13 15:00', null],
        'a Tuesday night' => ['2026-10-13 22:30', '2026-10-14 08:00'],
        'early Wednesday' => ['2026-10-14 06:00', '2026-10-14 08:00'],
        'Friday morning' => ['2026-10-16 10:00', null],
        'Friday before Shabbat' => ['2026-10-16 15:59', null],
        'Friday evening' => ['2026-10-16 17:00', '2026-10-17 20:00'],
        'Friday late night' => ['2026-10-16 23:00', '2026-10-17 20:00'],
        'Saturday noon' => ['2026-10-17 12:00', '2026-10-17 20:00'],
        'Saturday after Shabbat' => ['2026-10-17 20:30', null],
        'Saturday night' => ['2026-10-17 21:30', '2026-10-18 08:00'],
    ]);

    it('can be switched off', function () {
        expect(WelcomeQuietHours::until(
            CarbonImmutable::parse('2026-10-13 23:00', 'Asia/Jerusalem'),
            ['enabled' => false] + WelcomeSettings::DEFAULTS['quiet_hours'],
        ))->toBeNull();
    });
});

describe('the preview the app shows', function () {
    beforeEach(function () {
        Welcome::configureMeta();
        config(['formy.registration_phone' => 'required']);
    });

    it('is null while the welcome is off, and describes the tutorial once it is live', function () {
        $user = User::factory()->create(['name' => 'Noa Levi']);
        $this->actingAs($user, 'api')->getJson('/user')->assertJsonPath('whatsapp_welcome_preview', null);

        Welcome::live();

        $this->actingAs($user, 'api')->getJson('/user')->assertJsonPath('whatsapp_welcome_preview', [
            'first_name' => 'Noa',
            'topic' => 'יוצרים טופס עם AI ומשנים אותו בשיחה',
            'poster_url' => 'https://formy.example.test/video/how-to/create-form-with-ai-portrait.42da57f3.jpg',
        ]);
    });

    it('is null when no welcome will be sent to the number given', function (string $case) {
        Welcome::live();
        $user = Welcome::account(consent: $case !== 'contact notice');

        match ($case) {
            'contact notice' => null,
            'opted out' => MessagingSuppression::create([
                'channel' => 'whatsapp',
                'recipient_hash' => RecipientConsent::fingerprint(PhoneNumber::parse($user->phone)),
                'last_opt_out_at' => now(),
            ]),
            'country' => Welcome::live(['allowed_countries' => ['US']]),
            'skipped' => WhatsappWelcomeSend::create([
                'uuid' => (string) \Illuminate\Support\Str::uuid(), 'user_id' => $user->id,
                'recipient_hash' => RecipientConsent::fingerprint(PhoneNumber::parse($user->phone)),
                'recipient_masked' => '•••78', 'intent' => 'general', 'status' => 'skipped', 'skip_reason' => 'mode_off',
            ]),
        };

        $this->actingAs($user, 'api')->getJson('/user')->assertJsonPath('whatsapp_welcome_preview', null);
    })->with(['contact notice', 'opted out', 'country', 'skipped']);

    it('is null when the lane cannot send, whatever the mode says', function () {
        Welcome::live();
        config(['messaging.meta.welcome_template' => null]);
        $user = User::factory()->create();

        $this->actingAs($user, 'api')->getJson('/user')->assertJsonPath('whatsapp_welcome_preview', null);
    });
});

describe('revamped videos', function () {
    $migration = fn () => require database_path('migrations/2026_10_13_150000_point_whatsapp_welcome_rules_at_revamped_videos.php');

    it('sends every seeded rule as a vertical cut with its poster', function () {
        foreach (WhatsappWelcomeRule::all() as $rule) {
            expect($rule->video_url)->toMatch('#\A/video/how-to/[a-z0-9-]+-portrait\.[0-9a-f]{8}\.mp4\z#')
                ->and($rule->poster_url)->toBe(substr($rule->video_url, 0, -4).'.jpg');
        }
    });

    it('moves rules off the removed clips, keeping any other video an admin chose', function () use ($migration) {
        $default = WhatsappWelcomeRule::where('is_default', true)->sole();
        $default->forceFill([
            'video_url' => '/video/how-to/registration-form-from-scratch.0bd9faba.mp4',
            'poster_url' => '/video/how-to/registration-form-from-scratch.0bd9faba.jpg',
        ])->save();
        $shared = WhatsappWelcomeRule::where('match_key', 'template:*')->sole();
        $shared->forceFill([
            'video_url' => 'https://formy.example.test/video/how-to/publish-and-share-form.ca495ca8.mp4',
            'poster_url' => null,
        ])->save();
        $own = WhatsappWelcomeRule::where('match_key', 'invited:*')->sole();
        $own->forceFill(['video_url' => 'https://cdn.example.org/clip.mp4', 'poster_url' => '/video/how-to/clip.jpg'])->save();

        $migration()->up();

        expect($default->refresh()->only(['video_url', 'poster_url']))->toBe([
            'video_url' => '/video/how-to/registration-form-from-scratch-portrait.2f0fdb8e.mp4',
            'poster_url' => '/video/how-to/registration-form-from-scratch-portrait.2f0fdb8e.jpg',
        ])
            ->and($shared->refresh()->video_url)->toBe('https://formy.example.test/video/how-to/publish-and-share-form.f9d1b0ce.mp4')
            ->and($shared->poster_url)->toBeNull()
            ->and($own->refresh()->only(['video_url', 'poster_url']))->toBe([
                'video_url' => 'https://cdn.example.org/clip.mp4', 'poster_url' => '/video/how-to/clip.jpg',
            ]);

        $migration()->down();

        expect($default->refresh()->video_url)->toBe('/video/how-to/registration-form-from-scratch.0bd9faba.mp4');
    });
});

describe('AI onboarding video', function () {
    $migration = fn () => require database_path('migrations/2026_10_18_120000_point_default_whatsapp_welcome_at_ai_onboarding_video.php');
    $registration = [
        'topic' => 'בונים טופס הרשמה מאפס ומשתפים אותו',
        'video_url' => '/video/how-to/registration-form-from-scratch-portrait.2f0fdb8e.mp4',
        'poster_url' => '/video/how-to/registration-form-from-scratch-portrait.2f0fdb8e.jpg',
    ];
    $aiOnboarding = [
        'topic' => 'יוצרים טופס עם AI ומשנים אותו בשיחה',
        'video_url' => '/video/how-to/create-form-with-ai-portrait.c5b70f58.mp4',
        'poster_url' => '/video/how-to/create-form-with-ai-portrait.c5b70f58.jpg',
    ];
    $columns = ['topic', 'video_url', 'poster_url'];

    it('moves the default rule as a unit, in both directions, leaving the other rules alone', function () use ($migration, $registration, $aiOnboarding, $columns) {
        $others = WhatsappWelcomeRule::where('is_default', false)->orderBy('id')->get(['id', ...$columns])->toArray();
        $default = WhatsappWelcomeRule::where('is_default', true)->sole();
        // Where this migration left it, before the screen-only cut moved it on.
        $default->forceFill($aiOnboarding)->save();
        Log::spy();

        $migration()->down();
        expect($default->refresh()->only($columns))->toBe($registration);

        $migration()->up();
        expect($default->refresh()->only($columns))->toBe($aiOnboarding)
            ->and(WhatsappWelcomeRule::where('is_default', false)->orderBy('id')->get(['id', ...$columns])->toArray())->toBe($others);

        Log::shouldHaveReceived('info')->with("WhatsApp welcome: the default rule now sends {$registration['video_url']}, with its poster and topic")->once();
        Log::shouldHaveReceived('info')->with("WhatsApp welcome: the default rule now sends {$aiOnboarding['video_url']}, with its poster and topic")->once();
    });

    it('keeps a default rule an admin changed, whole, and says so in the deploy log', function (string $column, ?string $value) use ($migration, $registration, $columns) {
        $default = WhatsappWelcomeRule::where('is_default', true)->sole();
        $edited = [...$registration, $column => $value];
        $default->forceFill($edited)->save();
        Log::spy();

        $migration()->up();

        expect($default->refresh()->only($columns))->toBe($edited);
        Log::shouldHaveReceived('info')->with("WhatsApp welcome: the default rule does not hold {$registration['video_url']} with its poster and topic, so it is left as it is")->once();
    })->with([
        'its sentence' => ['topic', 'בונים טופס ראשון ושולחים אותו ללקוחות'],
        'its video' => ['video_url', '/video/how-to/publish-and-share-form.f9d1b0ce.mp4'],
        'its poster' => ['poster_url', null],
    ]);
});

describe('screen-only AI onboarding video', function () {
    $migration = fn () => require database_path('migrations/2026_10_18_220000_point_default_whatsapp_welcome_at_screen_only_ai_onboarding_video.php');
    $aiOnboarding = [
        'topic' => 'יוצרים טופס עם AI ומשנים אותו בשיחה',
        'video_url' => '/video/how-to/create-form-with-ai-portrait.c5b70f58.mp4',
        'poster_url' => '/video/how-to/create-form-with-ai-portrait.c5b70f58.jpg',
    ];
    $screenOnly = [
        'topic' => 'יוצרים טופס עם AI ומשנים אותו בשיחה',
        'video_url' => '/video/how-to/create-form-with-ai-portrait.42da57f3.mp4',
        'poster_url' => '/video/how-to/create-form-with-ai-portrait.42da57f3.jpg',
    ];
    $columns = ['topic', 'video_url', 'poster_url'];

    it('welcomes an account with no more specific rule with the screen-only cut of the AI onboarding video', function () use ($screenOnly, $columns) {
        $default = WhatsappWelcomeRule::where('is_default', true)->sole();

        expect($default->only($columns))->toBe($screenOnly)
            ->and($default->continue_path)->toBe('forms/create')
            ->and(app(WelcomeRules::class)->match('ai', null)->video_url)->toBe($screenOnly['video_url']);
    });

    it('moves the default rule as a unit, in both directions, leaving the other rules alone', function () use ($migration, $aiOnboarding, $screenOnly, $columns) {
        $others = WhatsappWelcomeRule::where('is_default', false)->orderBy('id')->get(['id', ...$columns])->toArray();
        $default = WhatsappWelcomeRule::where('is_default', true)->sole();
        Log::spy();

        $migration()->down();
        expect($default->refresh()->only($columns))->toBe($aiOnboarding);

        $migration()->up();
        expect($default->refresh()->only($columns))->toBe($screenOnly)
            ->and(WhatsappWelcomeRule::where('is_default', false)->orderBy('id')->get(['id', ...$columns])->toArray())->toBe($others);

        Log::shouldHaveReceived('info')->with("WhatsApp welcome: the default rule now sends {$aiOnboarding['video_url']}, with its poster and topic")->once();
        Log::shouldHaveReceived('info')->with("WhatsApp welcome: the default rule now sends {$screenOnly['video_url']}, with its poster and topic")->once();
    });

    it('keeps a default rule an admin changed, whole, and says so in the deploy log', function (string $column, ?string $value) use ($migration, $aiOnboarding, $columns) {
        $default = WhatsappWelcomeRule::where('is_default', true)->sole();
        $edited = [...$aiOnboarding, $column => $value];
        $default->forceFill($edited)->save();
        Log::spy();

        $migration()->up();

        expect($default->refresh()->only($columns))->toBe($edited);
        Log::shouldHaveReceived('info')->with("WhatsApp welcome: the default rule does not hold {$aiOnboarding['video_url']} with its poster and topic, so it is left as it is")->once();
    })->with([
        'its sentence' => ['topic', 'בונים טופס ראשון ושולחים אותו ללקוחות'],
        'its video' => ['video_url', '/video/how-to/registration-form-from-scratch-portrait.2f0fdb8e.mp4'],
        'its poster' => ['poster_url', null],
    ]);
});

describe('screen-only how-to videos', function () {
    $migration = fn () => require database_path('migrations/2026_10_19_170000_point_whatsapp_welcome_rules_at_screen_only_how_to_videos.php');
    // Every seeded rule: the cut it sent before this migration => the cut it sends now.
    $seeded = [
        'default:*' => ['create-form-with-ai-portrait.42da57f3', 'create-form-with-ai-portrait.42da57f3'],
        'template:*' => ['form-with-signature-from-template-portrait.e34ec0b3', 'form-with-signature-from-template-portrait.f9c21ea6'],
        'template:health-declaration-form-template' => ['digital-health-declaration-portrait.a7fb725e', 'digital-health-declaration-portrait.a7fbc589'],
        'template:rental-agreement-form-template' => ['signing-round-rental-agreement-portrait.a4005db5', 'signing-round-rental-agreement-portrait.d6575403'],
        'template:work-completion-confirmation-form-template' => ['form-with-signature-from-template-portrait.e34ec0b3', 'form-with-signature-from-template-portrait.f9c21ea6'],
        'signing:*' => ['send-form-for-signature-whatsapp-portrait.45e799a4', 'send-form-for-signature-whatsapp-portrait.d54ab750'],
        'invited:*' => ['view-responses-download-pdf-portrait.52de5422', 'view-responses-download-pdf-portrait.f14d508b'],
    ];
    $files = static function (int $which) use ($seeded): array {
        $files = array_map(static fn (array $cuts): array => [
            'video_url' => "/video/how-to/{$cuts[$which]}.mp4",
            'poster_url' => "/video/how-to/{$cuts[$which]}.jpg",
        ], $seeded);
        ksort($files);

        return $files;
    };
    $rules = static function (): array {
        $rules = WhatsappWelcomeRule::all()->mapWithKeys(static fn (WhatsappWelcomeRule $rule): array => [
            $rule->match_key => $rule->only(['video_url', 'poster_url']),
        ])->all();
        ksort($rules);

        return $rules;
    };

    it('sends every seeded rule the screen-only cut of its video, with its poster', function () use ($files, $rules) {
        expect($rules())->toBe($files(1))
            ->and(app(WelcomeRules::class)->match('signing', null)->video_url)
            ->toBe('/video/how-to/send-form-for-signature-whatsapp-portrait.d54ab750.mp4');
    });

    it('moves the seeded rules in both directions, with one deploy log line for each', function () use ($migration, $seeded, $files, $rules) {
        Log::spy();

        $migration()->down();
        expect($rules())->toBe($files(0));

        $migration()->up();
        expect($rules())->toBe($files(1));

        foreach ($seeded as $key => [$old, $new]) {
            if ($old === $new) {
                Log::shouldNotHaveReceived('info', [Mockery::pattern('/ the '.preg_quote($key, '/').' rule /')]);

                continue;
            }
            Log::shouldHaveReceived('info')->with("WhatsApp welcome: the {$key} rule now sends /video/how-to/{$old}.mp4, with its poster")->once();
            Log::shouldHaveReceived('info')->with("WhatsApp welcome: the {$key} rule now sends /video/how-to/{$new}.mp4, with its poster")->once();
        }
        Log::shouldHaveReceived('info')->with('WhatsApp welcome: 6 of 7 rules named a replaced how-to cut and were moved; the others are left as they are')->twice();
    });

    it('moves a rule an admin set to a replaced cut to the new cut in the same orientation, column by column', function () use ($migration) {
        $shared = WhatsappWelcomeRule::where('match_key', 'template:*')->sole();
        $shared->forceFill([
            'video_url' => 'https://formy.example.test/video/how-to/publish-and-share-form.f9d1b0ce.mp4',
            'poster_url' => null,
        ])->save();
        $signing = WhatsappWelcomeRule::where('match_key', 'signing:*')->sole();
        $signing->forceFill([
            'video_url' => '/video/how-to/send-form-for-signature-whatsapp-portrait.45e799a4.mp4',
            'poster_url' => 'https://cdn.example.org/signing-poster.jpg',
        ])->save();
        $invited = WhatsappWelcomeRule::where('match_key', 'invited:*')->sole();
        $invited->forceFill([
            'video_url' => 'https://cdn.example.org/clip.mp4',
            'poster_url' => '/video/how-to/view-responses-download-pdf.3ae35aaa.jpg',
        ])->save();
        Log::spy();

        $migration()->up();

        expect($shared->refresh()->only(['video_url', 'poster_url']))->toBe([
            'video_url' => 'https://formy.example.test/video/how-to/publish-and-share-form.c5c043fe.mp4', 'poster_url' => null,
        ])
            ->and($signing->refresh()->only(['video_url', 'poster_url']))->toBe([
                'video_url' => '/video/how-to/send-form-for-signature-whatsapp-portrait.d54ab750.mp4',
                'poster_url' => 'https://cdn.example.org/signing-poster.jpg',
            ])
            ->and($invited->refresh()->only(['video_url', 'poster_url']))->toBe([
                'video_url' => 'https://cdn.example.org/clip.mp4',
                'poster_url' => '/video/how-to/view-responses-download-pdf.62b7a720.jpg',
            ]);
        Log::shouldHaveReceived('info')->with('WhatsApp welcome: the template:* rule now sends https://formy.example.test/video/how-to/publish-and-share-form.c5c043fe.mp4; its poster is left as it is')->once();
        Log::shouldHaveReceived('info')->with('WhatsApp welcome: the signing:* rule now sends /video/how-to/send-form-for-signature-whatsapp-portrait.d54ab750.mp4; its poster is left as it is')->once();
        Log::shouldHaveReceived('info')->with('WhatsApp welcome: the invited:* rule now shows the poster /video/how-to/view-responses-download-pdf.62b7a720.jpg; its video is left as it is')->once();
        Log::shouldHaveReceived('info')->with('WhatsApp welcome: 3 of 7 rules named a replaced how-to cut and were moved; the others are left as they are')->once();
    });

    it('keeps a rule an admin pointed at any other video', function (string $video, ?string $poster) use ($migration, $rules) {
        WhatsappWelcomeRule::where('match_key', 'invited:*')->sole()->forceFill(['video_url' => $video, 'poster_url' => $poster])->save();
        $before = $rules();
        Log::spy();

        $migration()->up();

        expect($rules())->toBe($before);
        Log::shouldHaveReceived('info')->with('WhatsApp welcome: 0 of 7 rules named a replaced how-to cut and were moved; the others are left as they are')->once();
    })->with([
        'another site' => ['https://cdn.example.org/clip.mp4', null],
        'another clip on the site' => ['/video/how-to/create-form-with-ai-portrait.42da57f3.mp4', '/video/how-to/create-form-with-ai-portrait.42da57f3.jpg'],
        'the same name outside the how-to videos' => ['/video/other/publish-and-share-form.f9d1b0ce.mp4', '/video/other/publish-and-share-form.f9d1b0ce.jpg'],
    ]);
});
