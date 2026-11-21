<?php

use App\Http\Resources\FormResource;
use App\Models\Forms\Form;
use App\Service\Forms\FormBrand;
use App\Services\Evidence\Admission\ExternalMedia;
use App\Services\Evidence\Capture\FormDefinitionObject;
use App\Services\Pdf\NullPdfDriver;
use App\Services\Pdf\PdfDriver;
use App\Services\Pdf\SubmissionPdfRenderer;
use App\Services\Signature\SignatureEvidenceIntegrity;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/**
 * The workspace brand (logo, accent, font, page background, PDF letterhead):
 * set once by a workspace admin on a plan with `remove_branding`, inherited by
 * every form that left the setting on Formy's default. See FormBrand.
 */
function brandPayload(array $overrides = []): array
{
    return array_merge([
        'logo_picture' => 'https://cdn.example.test/logo.png',
        'color' => '#0F766E',
        'font_family' => 'David Libre',
        'page_background' => ['type' => 'gradient', 'from' => '#ECFDF5', 'to' => '#E0F2FE', 'angle' => 160],
        'letterhead' => ['mode' => 'composed', 'name' => 'Example Association', 'contact' => 'office@example.test'],
    ], $overrides);
}

describe('saving the workspace brand', function () {
    it('lets an admin on Lite set it, and stores it cleaned', function () {
        $user = $this->actingAsTierUser('lite');
        $workspace = $this->createUserWorkspace($user);

        $this->putJson(route('open.workspaces.save-brand', $workspace), brandPayload())
            ->assertSuccessful()
            ->assertJsonPath('brand.color', '#0f766e')
            ->assertJsonPath('brand.font_family', 'David Libre')
            ->assertJsonPath('brand.letterhead.mode', 'composed')
            ->assertJsonPath('brand.letterhead.rule', true);

        expect($workspace->fresh()->settings['brand'])->toBe([
            'logo_picture' => 'https://cdn.example.test/logo.png',
            'color' => '#0f766e',
            'font_family' => 'David Libre',
            'page_background' => ['type' => 'gradient', 'from' => '#ecfdf5', 'to' => '#e0f2fe', 'angle' => 160],
            'letterhead' => [
                'mode' => 'composed',
                'logo' => true,
                'name' => 'Example Association',
                'contact' => 'office@example.test',
                'rule' => true,
                'align' => 'start',
            ],
        ]);
    });

    it('keeps the other workspace settings', function () {
        $user = $this->actingAsTierUser('lite');
        $workspace = $this->createUserWorkspace($user);
        $workspace->update(['settings' => ['custom_css' => 'body{}']]);

        $this->putJson(route('open.workspaces.save-brand', $workspace), brandPayload())->assertSuccessful();

        expect($workspace->fresh()->settings['custom_css'])->toBe('body{}');
    });

    it('refuses a brand on the free plan, with the upgrade it needs', function () {
        $user = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($user);

        $this->putJson(route('open.workspaces.save-brand', $workspace), brandPayload())
            ->assertStatus(403)
            ->assertJsonPath('code', 'remove_branding')
            ->assertJsonPath('target_plan', 'lite');

        expect($workspace->fresh()->settings['brand'] ?? null)->toBeNull();
    });

    it('lets a workspace that lost the plan clear the brand it kept', function () {
        $user = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($user);
        $workspace->update(['settings' => ['brand' => ['color' => '#0f766e']]]);

        $this->putJson(route('open.workspaces.save-brand', $workspace), [
            'logo_picture' => null,
            'color' => null,
            'font_family' => null,
            'page_background' => null,
            'letterhead' => null,
        ])->assertSuccessful()->assertJsonPath('brand', null);

        expect($workspace->fresh()->settings)->not->toHaveKey('brand');
    });

    it('is for workspace admins only', function () {
        $admin = $this->createUserOnTier('lite');
        $workspace = $this->createUserWorkspace($admin);
        $member = $this->createUserOnTier('lite');
        $workspace->users()->attach($member, ['role' => 'user']);
        $this->actingAsUser($member);

        $this->putJson(route('open.workspaces.save-brand', $workspace), brandPayload())->assertStatus(403);
    });

    it('refuses a background or letterhead it cannot use', function () {
        $user = $this->actingAsTierUser('lite');
        $workspace = $this->createUserWorkspace($user);

        $this->putJson(route('open.workspaces.save-brand', $workspace), brandPayload([
            'page_background' => ['type' => 'image', 'image' => 'javascript:alert(1)'],
            'letterhead' => ['mode' => 'watermark'],
        ]))->assertUnprocessable()->assertJsonValidationErrors(['page_background', 'letterhead']);

        $this->putJson(route('open.workspaces.save-brand', $workspace), brandPayload(['color' => 'teal', 'font_family' => 'Comic Sans MS']))
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['color', 'font_family']);
    });

    it('is reported to members only while the plan includes it', function () {
        $user = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($user);
        $workspace->update(['settings' => ['brand' => ['color' => '#0f766e']]]);

        $listed = collect($this->getJson(route('open.workspaces.index'))->assertSuccessful()->json())
            ->firstWhere('id', $workspace->id);
        expect($listed['brand'])->toBeNull()
            ->and($listed['settings']['brand']['color'])->toBe('#0f766e');
    });
});

describe('forms wearing the brand', function () {
    beforeEach(function () {
        $this->owner = $this->actingAsTierUser('lite');
        $this->workspace = $this->createUserWorkspace($this->owner);
        $this->workspace->update(['settings' => ['brand' => brandPayload()]]);
    });

    it('shows respondents the brand wherever the form kept Formy\'s default', function () {
        $form = $this->createForm($this->owner, $this->workspace, [
            'color' => '#3B82F6',
            'font_family' => null,
            'logo_picture' => null,
        ]);

        $this->getJson(route('forms.show', $form->slug))
            ->assertSuccessful()
            ->assertJsonPath('color', '#0f766e')
            ->assertJsonPath('font_family', 'David Libre')
            ->assertJsonPath('logo_picture', 'https://cdn.example.test/logo.png')
            ->assertJsonPath('settings.page_background.type', 'gradient')
            ->assertJsonPath('pdf_settings.letterhead.name', 'Example Association');

        // Resolved for the response only: the form is still its author's.
        $stored = $form->fresh();
        expect($stored->color)->toBe('#3B82F6')
            ->and($stored->font_family)->toBeNull()
            ->and($stored->logo_picture)->toBeNull();
    });

    it('keeps a form\'s own choices, and the defaults it chose over the brand', function () {
        $form = $this->createForm($this->owner, $this->workspace, [
            'color' => '#BE123C',
            'font_family' => null,
            'logo_picture' => null,
            'settings' => ['brand_opt_out' => ['font_family', 'logo', 'page_background']],
        ]);

        $response = $this->getJson(route('forms.show', $form->slug))->assertSuccessful();

        expect($response->json('color'))->toBe('#BE123C')
            ->and($response->json('font_family'))->toBeNull()
            ->and($response->json('logo_picture'))->toBeNull()
            ->and($response->json('settings.page_background'))->toBeNull()
            ->and($response->json('pdf_settings.letterhead.name'))->toBe('Example Association');
    });

    it('drops the brand and every letterhead when the plan no longer includes them', function () {
        $free = $this->createUser();
        $workspace = $this->createUserWorkspace($free);
        $workspace->update(['settings' => ['brand' => brandPayload()]]);
        $form = $this->createForm($free, $workspace, [
            'color' => '#3B82F6',
            'pdf_settings' => ['enabled' => true, 'letterhead' => ['mode' => 'composed', 'name' => 'Own']],
        ]);

        $response = $this->getJson(route('forms.show', $form->slug))->assertSuccessful();

        expect($response->json('color'))->toBe('#3B82F6')
            ->and($response->json('pdf_settings'))->not->toHaveKey('letterhead')
            ->and($response->json('pdf_settings.enabled'))->toBeTrue()
            // Kept, dormant, for when the plan comes back.
            ->and($form->fresh()->pdf_settings['letterhead']['name'])->toBe('Own');
    });

    it('prints the brand on the PDF', function () {
        app()->instance(PdfDriver::class, new NullPdfDriver());
        config(['pdf.html_render_url' => 'https://render.example.test/pdf']);
        Http::fake(['render.example.test/*' => Http::response('<!doctype html><html><body></body></html>')]);
        $form = $this->createForm($this->owner, $this->workspace, ['color' => '#3B82F6']);

        app(SubmissionPdfRenderer::class)->renderForm($form);

        Http::assertSent(function ($request) {
            $body = $request->data();

            return $request->url() === 'https://render.example.test/pdf'
                && data_get($body, 'form.color') === '#0f766e'
                && data_get($body, 'form.font_family') === 'David Libre'
                && data_get($body, 'form.pdf_settings.letterhead.name') === 'Example Association';
        });
    });
});

describe('a form\'s own letterhead and background', function () {
    it('saves a letterhead on Lite, cleaned', function () {
        $user = $this->actingAsTierUser('lite');
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);
        $payload = (new FormResource($form->fresh()))->toArray(request());
        $payload['pdf_settings'] = [
            'enabled' => true,
            'letterhead' => ['mode' => 'artwork', 'image' => 'https://cdn.example.test/paper.png', 'margin_top' => '44', 'extra' => 1],
            'paper_from_background' => false,
        ];
        $payload['settings'] = array_merge((array) $payload['settings'], [
            'page_background' => ['type' => 'color', 'color' => '#ABC', 'junk' => true],
            'brand_opt_out' => ['color', 'nonsense'],
        ]);

        $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
            ->assertSuccessful();

        $fresh = $form->fresh();
        expect($fresh->pdf_settings['letterhead'])->toBe([
            'mode' => 'artwork',
            'image' => 'https://cdn.example.test/paper.png',
            'source' => 'image',
            'margin_top' => 44,
            'margin_bottom' => 30,
            'margin_side' => 18,
        ])
            ->and($fresh->settings['page_background'])->toBe(['type' => 'color', 'color' => '#aabbcc'])
            ->and($fresh->settings['brand_opt_out'])->toBe(['color']);
    });

    it('keeps a new letterhead off the free plan and says why', function () {
        $user = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace, ['visibility' => 'draft']);
        $payload = (new FormResource($form->fresh()))->toArray(request());
        $payload['pdf_settings'] = ['enabled' => true, 'letterhead' => ['mode' => 'composed', 'name' => 'Example']];
        $payload['settings'] = array_merge((array) $payload['settings'], [
            'page_background' => ['type' => 'color', 'color' => '#F1F5F9'],
        ]);

        $response = $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
            ->assertSuccessful();

        expect(collect($response->json('plan_strip_warnings'))->pluck('code')->all())->toContain('remove_branding');
        $fresh = $form->fresh();
        expect($fresh->pdf_settings)->toBe(['enabled' => true])
            // Backgrounds are on every plan.
            ->and($fresh->settings['page_background'])->toBe(['type' => 'color', 'color' => '#f1f5f9']);
    });

    it('lets a downgraded form keep, or remove, the letterhead it has', function () {
        $user = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($user);
        $letterhead = ['mode' => 'composed', 'logo' => true, 'name' => 'Example', 'contact' => '', 'rule' => true, 'align' => 'start'];
        $form = $this->createForm($user, $workspace, ['visibility' => 'draft', 'pdf_settings' => ['letterhead' => $letterhead]]);

        $payload = (new FormResource($form->fresh()))->toArray(request());
        $response = $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
            ->assertSuccessful();
        expect(collect($response->json('plan_strip_warnings'))->pluck('code')->all())->not->toContain('remove_branding')
            ->and($form->fresh()->pdf_settings['letterhead'])->toBe($letterhead);

        $payload = (new FormResource($form->fresh()))->toArray(request());
        $payload['pdf_settings'] = ['letterhead' => null];
        $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
            ->assertSuccessful();
        expect($form->fresh()->pdf_settings)->toBe([]);
    });

    it('drops a background it cannot draw rather than failing the save', function () {
        $user = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);
        $payload = (new FormResource($form->fresh()))->toArray(request());
        $payload['settings'] = array_merge((array) $payload['settings'], [
            'page_background' => ['type' => 'image', 'image' => 'data:image/png;base64,AAAA'],
        ]);

        $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
            ->assertSuccessful();

        expect($form->fresh()->settings)->not->toHaveKey('page_background');
    });
});

// Plan checks may call Paddle on the side; only the PDF render request counts here.
function renderedByFormy($request): bool
{
    return str_starts_with($request->url(), 'https://render.example.test/');
}

describe('a signature freezes the brand', function () {
    beforeEach(function () {
        $this->owner = $this->actingAsTierUser('lite');
        $this->workspace = $this->createUserWorkspace($this->owner);
        $this->workspace->update(['settings' => ['brand' => brandPayload()]]);
        app()->instance(PdfDriver::class, new NullPdfDriver());
        config(['pdf.html_render_url' => 'https://render.example.test/pdf']);
        Http::fake(['render.example.test/*' => Http::response('<!doctype html><html><body></body></html>')]);
    });

    it('records the brand the signer saw', function () {
        $form = $this->createForm($this->owner, $this->workspace, [
            'color' => '#3B82F6',
            'font_family' => null,
            'logo_picture' => null,
        ]);

        $snapshot = SignatureEvidenceIntegrity::snapshot($form->fresh());

        expect($snapshot['color'])->toBe('#0f766e')
            ->and($snapshot['font_family'])->toBe('David Libre')
            ->and($snapshot['logo_picture'])->toBe('https://cdn.example.test/logo.png')
            ->and($snapshot['pdf_settings']['letterhead']['name'])->toBe('Example Association');
    });

    it('binds a protected form to one definition, whether shown or submitted', function () {
        $form = $this->createForm($this->owner, $this->workspace, ['color' => '#3B82F6']);
        $shown = $form->fresh();
        FormBrand::applyToForm($shown);

        $definitions = app(FormDefinitionObject::class);

        expect($definitions->definitionDigest($form->fresh()))->toBe($definitions->definitionDigest($shown));
    });

    it('leaves the snapshot of a form without a brand as it was', function () {
        $this->workspace->update(['settings' => []]);
        $form = $this->createForm($this->owner, $this->workspace, ['color' => '#3B82F6'])->fresh();

        $snapshot = SignatureEvidenceIntegrity::snapshot($form);

        expect($snapshot['color'])->toBe($form->color)
            ->and($snapshot['font_family'])->toBe($form->font_family)
            ->and($snapshot['logo_picture'])->toBe($form->logo_picture)
            ->and($snapshot['pdf_settings'])->toBe($form->pdf_settings);
    });

    it('prints a signed PDF in the brand it was signed with, not today\'s', function () {
        $this->workspace->update(['settings' => ['brand' => brandPayload(['letterhead' => null])]]);
        $form = $this->createForm($this->owner, $this->workspace, ['color' => '#3B82F6'])->fresh();
        $snapshot = SignatureEvidenceIntegrity::snapshot($form);
        $this->workspace->update(['settings' => ['brand' => brandPayload([
            'letterhead' => ['mode' => 'composed', 'name' => 'A later letterhead'],
        ])]]);
        $renderer = app(SubmissionPdfRenderer::class);

        $renderer->renderForm(FormBrand::freeze((clone $form)->forceFill($snapshot)));
        // The same snapshot, not frozen, would put on today's letterhead.
        $renderer->renderForm((clone $form)->forceFill($snapshot));

        $letterheads = Http::recorded(fn ($request) => renderedByFormy($request))
            ->map(fn (array $pair) => data_get($pair[0]->data(), 'form.pdf_settings.letterhead.name'))
            ->values()
            ->all();
        expect($letterheads)->toBe([null, 'A later letterhead']);
    });

    it('tints a signed PDF with the page background it was signed with', function () {
        $form = $this->createForm($this->owner, $this->workspace, [
            'pdf_settings' => ['enabled' => true, 'paper_from_background' => true, 'letterhead' => null],
            'settings' => ['page_background' => ['type' => 'color', 'color' => '#F1F5F9'], 'brand_opt_out' => ['letterhead']],
        ])->fresh();

        $snapshot = SignatureEvidenceIntegrity::snapshot($form);
        expect($snapshot['pdf_settings'][FormBrand::PAPER_SNAPSHOT_KEY])->toBe(['type' => 'color', 'color' => '#f1f5f9']);

        $render = clone $form;
        $render->settings = ['page_background' => ['type' => 'color', 'color' => '#FEE2E2']];
        app(SubmissionPdfRenderer::class)->renderForm(FormBrand::freeze($render->forceFill($snapshot)));

        Http::assertSent(function ($request) {
            if (! renderedByFormy($request)) {
                return false;
            }
            $form = $request->data()['form'];

            return data_get($form, 'settings.page_background.color') === '#f1f5f9'
                && ! array_key_exists(FormBrand::PAPER_SNAPSHOT_KEY, (array) $form['pdf_settings']);
        });
    });
});

describe('protected signing and the brand\'s pictures', function () {
    it('counts the brand logo, the page background and the letterhead as media the signer sees', function () {
        $owner = $this->actingAsTierUser('lite');
        $workspace = $this->createUserWorkspace($owner);
        $workspace->update(['settings' => ['brand' => brandPayload([
            'page_background' => ['type' => 'image', 'image' => 'https://cdn.example.test/bg.jpg', 'image_small' => 'https://cdn.example.test/bg-small.jpg'],
            'letterhead' => ['mode' => 'artwork', 'image' => 'https://cdn.example.test/paper.png'],
        ])]]);
        $form = $this->createForm($owner, $workspace, ['logo_picture' => null, 'cover_picture' => null]);

        expect(app(ExternalMedia::class)->urls($form->fresh()))->toBe([
            'https://cdn.example.test/logo.png',
            'https://cdn.example.test/bg.jpg',
            'https://cdn.example.test/bg-small.jpg',
            'https://cdn.example.test/paper.png',
        ]);
    });

    it('accepts them once they were uploaded to Formy', function () {
        $asset = fn (string $name) => route('forms.assets.show', ['assetFileName' => $name . '_' . Str::uuid() . '.png']);
        $owner = $this->actingAsTierUser('lite');
        $workspace = $this->createUserWorkspace($owner);
        $workspace->update(['settings' => ['brand' => brandPayload([
            'logo_picture' => $asset('logo'),
            'page_background' => ['type' => 'image', 'image' => $asset('bg'), 'image_small' => $asset('bg-small')],
            'letterhead' => ['mode' => 'artwork', 'image' => $asset('paper')],
        ])]]);
        $form = $this->createForm($owner, $workspace, ['logo_picture' => null, 'cover_picture' => null]);

        expect(app(ExternalMedia::class)->urls($form->fresh()))->toBe([]);
    });
});

it('stays a valid form model', function () {
    expect(Form::FONT_FAMILIES)->toContain('David Libre', 'Noto Serif Hebrew', 'IBM Plex Sans Hebrew', 'Miriam Libre', 'Fredoka');
});
