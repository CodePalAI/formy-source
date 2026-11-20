<?php

use App\Models\AdminAuditLog;
use App\Service\Studio\StudioProfile;
use Illuminate\Support\Facades\Artisan;
use Tests\Helpers\StudioFakes;

/**
 * A library's own profile - its request bar's examples, the statutory
 * phrases a change of its names keeps, its emblem - and the generic set a
 * library with none gets: nothing about any one organisation.
 */
beforeEach(function () {
    StudioFakes::configure();
    StudioFakes::engine();
    [$this->user, $this->workspace] = StudioFakes::actingMember();
    $this->btl = json_decode((string) file_get_contents(resource_path('studio/profiles/btl.json')), true);
});

it('offers a library with no profile the generic examples, nothing about any one organisation', function () {
    $response = $this->getJson(route('studio.examples', $this->workspace))->assertOk();

    expect($response->json('source'))->toBe('default')
        ->and(array_column($response->json('examples'), 'text_he'))->toBe([
            'באילו ניסוחים מופיע "מספר זהות"?',
            'אילו קובצי PDF אינם נגישים?',
            'אילו טפסים עודכנו לאחרונה?',
            'כמה טפסים יש בכל תיקייה?',
        ])
        ->and(json_encode($response->json(), JSON_UNESCAPED_UNICODE))->not->toContain('ביטוח')->not->toContain('פקס')->not->toContain('8003');
});

it('sets a library\'s profile from the console, shows it, keeps it once, and takes it back', function () {
    config(['audit.categories.workspace' => true]);
    expect(Artisan::call('studio:profile', ['workspace' => (string) $this->workspace->id, '--file' => 'resources/studio/profiles/btl.json']))->toBe(0);

    $response = $this->getJson(route('studio.examples', $this->workspace))->assertOk();
    expect($response->json('source'))->toBe('workspace')
        ->and(array_column($response->json('examples'), 'text_he'))->toBe($this->btl['examples'])
        ->and(app(StudioProfile::class)->protectedPhrases($this->workspace))->toBe($this->btl['protected_phrases'])
        ->and(app(StudioProfile::class)->logo($this->workspace))->toMatchArray(['alt_he' => 'סמל הביטוח הלאומי'])
        ->and(app(StudioProfile::class)->equivalents($this->workspace))->toBe([
            ['he' => 'המוסד לביטוח לאומי', 'ar' => 'مؤسسة التأمين الوطني'],
            ['he' => 'הביטוח הלאומי', 'ar' => 'التأمين الوطني'],
        ])
        ->and(AdminAuditLog::query()->where('action', 'workspace.studio_profile')->count())->toBe(1);

    // The same file again changes nothing; --show prints it.
    Artisan::call('studio:profile', ['workspace' => (string) $this->workspace->id, '--file' => 'resources/studio/profiles/btl.json']);
    expect(Artisan::output())->toContain('nothing changed')
        ->and(AdminAuditLog::query()->where('action', 'workspace.studio_profile')->count())->toBe(1);
    Artisan::call('studio:profile', ['workspace' => (string) $this->workspace->id, '--show' => true]);
    expect(Artisan::output())->toContain('builtin:btl_emblem');

    // Examples alone, one per line; the rest of the profile stays.
    $file = tempnam(sys_get_temp_dir(), 'examples-');
    file_put_contents($file, "אילו טפסים מזכירים חתימה?\n\nכמה טפסים יש בכל תיקייה?\n");
    Artisan::call('studio:profile', ['workspace' => (string) $this->workspace->id, '--examples-file' => $file]);
    @unlink($file);
    expect(app(StudioProfile::class)->examples($this->workspace)['examples'])->toBe(['אילו טפסים מזכירים חתימה?', 'כמה טפסים יש בכל תיקייה?'])
        ->and(app(StudioProfile::class)->protectedPhrases($this->workspace))->toBe($this->btl['protected_phrases']);

    // --reset: the generic set again, no emblem, phrases derived.
    expect(Artisan::call('studio:profile', ['workspace' => (string) $this->workspace->id, '--reset' => true]))->toBe(0);
    expect($this->getJson(route('studio.examples', $this->workspace))->json('source'))->toBe('default')
        ->and(app(StudioProfile::class)->logo($this->workspace))->toBeNull()
        ->and(app(StudioProfile::class)->protectedPhrases($this->workspace))->toBeNull()
        ->and(app(StudioProfile::class)->equivalents($this->workspace))->toBe([])
        ->and($this->workspace->fresh()->settings)->not->toHaveKey('studio');
});

it('refuses a profile it cannot keep, changing nothing', function () {
    $file = tempnam(sys_get_temp_dir(), 'profile-');
    file_put_contents($file, json_encode(['examples' => ['א', 'ב', 'ג', 'ד', 'ה']]));
    expect(Artisan::call('studio:profile', ['workspace' => (string) $this->workspace->id, '--file' => $file]))->toBe(1);
    file_put_contents($file, json_encode(['logo' => '../../.env']));
    expect(Artisan::call('studio:profile', ['workspace' => (string) $this->workspace->id, '--file' => $file]))->toBe(1);
    file_put_contents($file, json_encode(['colour' => 'red']));
    expect(Artisan::call('studio:profile', ['workspace' => (string) $this->workspace->id, '--file' => $file]))->toBe(1);
    // A pair is a Hebrew name and its Arabic, never two of one language.
    file_put_contents($file, json_encode(['equivalents' => [['he' => 'המוסד לביטוח לאומי', 'ar' => 'הביטוח הלאומי']]]));
    expect(Artisan::call('studio:profile', ['workspace' => (string) $this->workspace->id, '--file' => $file]))->toBe(1);
    file_put_contents($file, json_encode(['equivalents' => ['مؤسسة التأمين الوطني']]));
    expect(Artisan::call('studio:profile', ['workspace' => (string) $this->workspace->id, '--file' => $file]))->toBe(1);
    @unlink($file);

    expect(Artisan::call('studio:profile', ['workspace' => '999999', '--show' => true]))->toBe(1)
        ->and($this->workspace->fresh()->settings['studio'] ?? null)->toBeNull();
});
