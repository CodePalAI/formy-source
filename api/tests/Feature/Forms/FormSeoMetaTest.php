<?php

use App\Http\Resources\FormResource;

/**
 * `seo_meta` is a free-form JSON column that the public form page renders into
 * `<title>`, `og:*` and `<link rel="icon">`. Before these rules it accepted
 * `nullable|array` and nothing else, so any owner could store unbounded text or
 * a `javascript:` "image" URL on their own form. These tests pin the whitelist,
 * the caps and the URL shape.
 */
describe('Form SEO meta validation', function () {
    it('stores the supported seo fields', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'seo_meta' => [
                'page_title' => 'טופס יצירת קשר - העסק שלי',
                'page_description' => 'השאירו פרטים ונחזור אליכם עוד היום.',
                'page_thumbnail' => 'https://cdn.example.test/og.png',
                'page_favicon' => '/img/favicon.png',
            ],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $response = $this->postJson(route('open.forms.store', $formData))
            ->assertSuccessful();

        $created = \App\Models\Forms\Form::find($response->json('form.id'));
        expect((array) $created->seo_meta)->toBe([
            'page_title' => 'טופס יצירת קשר - העסק שלי',
            'page_description' => 'השאירו פרטים ונחזור אליכם עוד היום.',
            'page_thumbnail' => 'https://cdn.example.test/og.png',
            'page_favicon' => '/img/favicon.png',
        ]);
    });

    it('drops unknown seo keys instead of storing them', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'seo_meta' => [
                'page_title' => 'כותרת',
                'arbitrary_payload' => str_repeat('x', 5000),
            ],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $response = $this->postJson(route('open.forms.store', $formData))
            ->assertSuccessful();

        $created = \App\Models\Forms\Form::find($response->json('form.id'));
        expect((array) $created->seo_meta)->toBe(['page_title' => 'כותרת']);
    });

    // `site_name` has no editor UI but the public form reads it for the logo's
    // alt text (`OpenForm.vue`), so the whitelist has to keep it.
    it('preserves site_name, which the public form still reads', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'seo_meta' => ['page_title' => 'כותרת', 'site_name' => 'העסק שלי'],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $response = $this->postJson(route('open.forms.store', $formData))
            ->assertSuccessful();

        $created = \App\Models\Forms\Form::find($response->json('form.id'));
        expect($created->seo_meta->site_name)->toBe('העסק שלי');
    });

    it('strips markup and caps over-long text instead of failing the save', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'seo_meta' => [
                'page_title' => '<b>שלום</b> <script>alert(1)</script>',
                'page_description' => str_repeat('א', 400),
            ],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $response = $this->postJson(route('open.forms.store', $formData))
            ->assertSuccessful();

        $created = \App\Models\Forms\Form::find($response->json('form.id'));
        expect($created->seo_meta->page_title)->toBe('שלום alert(1)')
            ->and(mb_strlen($created->seo_meta->page_description))->toBe(320);
    });

    it('normalises blank strings to null', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'seo_meta' => [
                'page_title' => '   ',
                'page_thumbnail' => '',
            ],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $response = $this->postJson(route('open.forms.store', $formData))
            ->assertSuccessful();

        $created = \App\Models\Forms\Form::find($response->json('form.id'));
        expect((array) $created->seo_meta)->toBe([
            'page_title' => null,
            'page_thumbnail' => null,
        ]);
    });

    it('rejects a javascript: thumbnail url', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'seo_meta' => ['page_thumbnail' => 'javascript:alert(1)'],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $this->postJson(route('open.forms.store', $formData))
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['seo_meta.page_thumbnail']);
    });

    it('rejects a data: favicon url', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'seo_meta' => ['page_favicon' => 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $this->postJson(route('open.forms.store', $formData))
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['seo_meta.page_favicon']);
    });

    it('accepts a null seo_meta payload', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, ['seo_meta' => null]);
        $formData = (new FormResource($form))->toArray(request());

        $this->postJson(route('open.forms.store', $formData))->assertSuccessful();
    });

    it('can update seo meta on an existing form', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace, [
            'seo_meta' => ['page_title' => 'ישן'],
        ]);

        $form->seo_meta = ['page_title' => 'חדש', 'page_description' => 'תיאור חדש'];
        $formData = (new FormResource($form))->toArray(request());

        $this->putJson(route('open.forms.update', $form->id), $formData, ['If-Match' => $formData['etag']])
            ->assertSuccessful();

        $form->refresh();
        expect($form->seo_meta->page_title)->toBe('חדש')
            ->and($form->seo_meta->page_description)->toBe('תיאור חדש');
    });
});
