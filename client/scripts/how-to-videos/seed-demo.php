<?php

// Local-only demo data for template showcase captures (README.md, "Template
// showcase captures"). seed.mjs runs it through `php artisan tinker`; it
// refuses any stack whose APP_URL is not on 127.0.0.1 or localhost.
//
// SEED_MODE=prepare      upsert one public catalog template (SEED_TEMPLATE_JSON,
//                        the row https://formy.co.il/api/templates/{slug}
//                        returns), ensure the demo account (HOW_TO_EMAIL,
//                        HOW_TO_PASSWORD, named SEED_NAME) with a verified
//                        email, finished guided tours and a workspace (named
//                        SEED_WORKSPACE), apply SEED_PLAN when pricing is on,
//                        and with SEED_RESET=1 delete the workspace's forms.
// SEED_MODE=submissions  add the responses in SEED_PAYLOAD to one form of the
//                        demo workspace, after its edits: `ops` (seed.customise,
//                        by property id: `set` replaces keys, `remove` drops
//                        the property) and the title when the payload has one.
//                        Signatures and files arrive as data URLs; they and
//                        phone answers are stored the way a real submission
//                        stores them.
//
// Prints one line, `SEED_JSON {...}`, for seed.mjs to read.

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Template;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Forms\PhoneInputValue;
use App\Service\Plans\PlanPolicy;
use App\Service\Storage\FileUploadPathService;
use App\Service\Storage\S3KeyCleaner;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

if (app()->environment('production') || !in_array(parse_url((string) config('app.url'), PHP_URL_HOST), ['127.0.0.1', 'localhost'], true)) {
    throw new RuntimeException('seed-demo.php only runs against a local stack');
}

$mode = getenv('SEED_MODE') ?: 'prepare';
$email = getenv('HOW_TO_EMAIL') ?: 'noa@example.com';
$out = ['mode' => $mode, 'email' => $email];

$user = User::query()->where('email', $email)->first();

if ($mode === 'prepare') {
    $templateFile = getenv('SEED_TEMPLATE_JSON');
    if ($templateFile) {
        $row = json_decode((string) file_get_contents($templateFile), true, 512, JSON_THROW_ON_ERROR);
        if (empty($row['slug']) || empty($row['structure']['properties'])) {
            throw new RuntimeException("{$templateFile} is not a catalog template row");
        }
        $template = Template::query()->updateOrCreate(['slug' => $row['slug']], [
            'name' => $row['name'],
            'description' => $row['description'] ?? '',
            'short_description' => $row['short_description'] ?? null,
            'image_url' => $row['image_url'] ?? null,
            'structure' => $row['structure'],
            'questions' => $row['questions'] ?? [],
            'publicly_listed' => true,
            'industries' => $row['industries'] ?? [],
            'types' => $row['types'] ?? [],
            'related_templates' => array_values(array_filter($row['related_templates'] ?? [], 'is_string')),
        ]);
        $out['template'] = ['id' => $template->id, 'slug' => $template->slug, 'created' => $template->wasRecentlyCreated];
    }

    if (!$user) {
        $user = User::query()->create([
            'name' => getenv('SEED_NAME') ?: 'נועה כהן',
            'email' => $email,
            'password' => Hash::make(getenv('HOW_TO_PASSWORD') ?: 'Abcd@1234'),
            'hear_about_us' => 'demo',
            'email_verified_at' => now(),
        ]);
        $out['user_created'] = true;
    }
    // Tours and the creation welcome would cover the screen mid-capture.
    $user->forceFill(array_merge(
        ['email_verified_at' => $user->email_verified_at ?? now(), 'creation_welcome_seen_at' => now()],
        getenv('SEED_NAME') ? ['name' => getenv('SEED_NAME')] : [],
        array_fill_keys([
            'dashboard_tour_completed_at',
            'form_builder_tour_completed_at',
            'submissions_tour_completed_at',
            'bulk_send_tour_completed_at',
            'contacts_tour_completed_at',
        ], now()),
    ))->save();

    $workspace = $user->workspaces()->first();
    if (!$workspace) {
        $workspace = Workspace::query()->create(['name' => getenv('SEED_WORKSPACE') ?: 'העסק של נועה', 'icon' => '🗂️']);
        $user->workspaces()->sync([$workspace->id => ['role' => User::ROLE_ADMIN]]);
    } elseif (getenv('SEED_WORKSPACE')) {
        $workspace->forceFill(['name' => getenv('SEED_WORKSPACE')])->save();
    }
    $out['user_id'] = $user->id;
    $out['owner'] = $user->name;
    $out['workspace'] = ['id' => $workspace->id, 'name' => $workspace->name];

    // The plan the capture shows. Without pricing every workspace resolves to
    // Unlimited (ללא הגבלה), a tier no video shows, so a plan needs pricing on.
    $plan = getenv('SEED_PLAN') ?: '';
    $out['pricing'] = (bool) pricing_enabled();
    if ($plan !== '') {
        if (!in_array($plan, ['free', 'lite', 'basic', 'pro'], true)) {
            throw new RuntimeException("SEED_PLAN={$plan}: captures run on a public plan (free, lite, basic, pro)");
        }
        if (!pricing_enabled()) {
            throw new RuntimeException('pricing is off on this stack, so every workspace is Unlimited; set PRICING_ENABLED=true in api/.env.codex (seed.mjs does) and clear any cached config');
        }
        if (in_array($user->email, (array) config('opnform.extra_pro_users_emails', []), true)) {
            throw new RuntimeException("{$user->email} is in opnform.extra_pro_users_emails, which makes it Unlimited; use another demo account");
        }
        $subscriptions = app(AdminSubscriptionService::class);
        if ($plan === 'free') {
            $out['plan_revoked'] = $subscriptions->revokeManualGrants($user);
        } else {
            // Replaces an earlier capture's grant.
            $subscriptions->grantTier($user, $plan, 30);
        }
        // No trial offer over the owner's screens.
        $meta = is_array($user->meta) ? $user->meta : [];
        if (!data_get($meta, 'plan_trial.offer_dismissed_at')) {
            data_set($meta, 'plan_trial.offer_dismissed_at', now()->toIso8601String());
            $user->forceFill(['meta' => $meta])->save();
        }
        $user->flushCache();
    }
    $user = $user->fresh();
    $workspace = $workspace->fresh();
    $out['plan'] = pricing_enabled() ? ($plan ?: 'unchanged') : 'all-features (pricing off)';
    $out['tier'] = PlanPolicy::resolveWorkspaceTier($workspace);
    $out['user_tier'] = PlanPolicy::resolveUserTier($user);
    if ($plan !== '' && $out['tier'] !== $plan) {
        $out['tier_note'] = $user->hasActiveEnterpriseSubscription() ? 'an enterprise subscription'
            : (!is_null($user->activeLicense()) ? 'a lifetime license'
                : ($workspace->owners()->count() > 1 ? 'another admin of the workspace' : 'a paid subscription outranks the grant'));
    }

    if (getenv('SEED_RESET') === '1') {
        $deleted = 0;
        foreach (Form::withTrashed()->where('workspace_id', $workspace->id)->get() as $form) {
            $form->forceDelete();
            $deleted++;
        }
        $out['deleted_forms'] = $deleted;
    }
} elseif ($mode === 'submissions') {
    if (!$user) {
        throw new RuntimeException("no demo account {$email}; run SEED_MODE=prepare first");
    }
    $payload = json_decode((string) file_get_contents((string) getenv('SEED_PAYLOAD')), true, 512, JSON_THROW_ON_ERROR);
    $form = Form::query()->whereKey($payload['form_id'])
        ->whereIn('workspace_id', $user->workspaces()->pluck('workspaces.id'))
        ->firstOrFail();

    $store = function (string $dataUrl, string $name) use ($form): string {
        [$meta, $body] = explode(',', $dataUrl, 2) + [1 => ''];
        $decoded = base64_decode($body, true);
        if ($decoded === false || !str_starts_with($meta, 'data:')) {
            throw new RuntimeException("{$name} is not a base64 data URL");
        }
        if (!Storage::put(FileUploadPathService::getFileUploadPath($form->id, $name), $decoded)) {
            throw new RuntimeException("could not store {$name}");
        }

        return $name;
    };

    if (!empty($payload['ops'])) {
        $ops = [];
        foreach ($payload['ops'] as $op) {
            $ops[(string) ($op['id'] ?? '')][] = $op;
        }
        $properties = [];
        $applied = 0;
        foreach ($form->properties as $property) {
            $id = (string) ($property['id'] ?? '');
            $removed = false;
            foreach ($ops[$id] ?? [] as $op) {
                if (!empty($op['remove'])) {
                    $removed = true;
                }
                if (!empty($op['set']) && is_array($op['set'])) {
                    $property = array_merge($property, array_diff_key($op['set'], ['id' => true, 'type' => true]));
                }
                $applied++;
            }
            unset($ops[$id]);
            if (!$removed) {
                $properties[] = $property;
            }
        }
        if ($ops) {
            throw new RuntimeException('customise: the form has no property ' . implode(', ', array_keys($ops)));
        }
        $form->properties = $properties;
        $form->save();
        $out['customised'] = $applied;
    }

    if (!empty($payload['title'])) {
        $form->forceFill(['title' => $payload['title']])->save();
        $out['title'] = $form->title;
    }

    // Form settings the scenes need (steps.mjs FORM_SETTINGS); objects merge.
    $allowed = ['pdf_settings', 'submitted_text', 'submit_button_text', 're_fillable', 're_fill_button_text',
        'editable_submissions', 'editable_submissions_button_text', 'confetti_on_submission',
        'show_progress_bar', 'success_cta_text', 'success_cta_url'];
    $settings = array_intersect_key((array) ($payload['settings'] ?? []), array_flip($allowed));
    if ($settings) {
        foreach ($settings as $key => $value) {
            if (is_array($value)) {
                $settings[$key] = array_replace((array) ($form->{$key} ?? []), $value);
            }
        }
        $form->forceFill($settings)->save();
        $out['settings'] = array_keys($settings);
        $out['pdf_settings'] = $form->pdf_settings;
    }

    $created = [];
    foreach ($payload['submissions'] ?? [] as $index => $submission) {
        $data = $submission['data'];
        foreach ($submission['signatures'] ?? [] as $fieldId => $dataUrl) {
            $data[$fieldId] = $store($dataUrl, 'sign_' . Str::uuid() . '.png');
        }
        foreach ($submission['files'] ?? [] as $fieldId => $files) {
            // The name a real upload gets (StorageFileNameParser::getMovedFileName).
            $data[$fieldId] = array_map(
                fn (array $file) => $store($file['data'], S3KeyCleaner::sanitize(
                    mb_substr(pathinfo($file['name'], PATHINFO_FILENAME), 0, 50) . '_' . Str::uuid() . '.' . pathinfo($file['name'], PATHINFO_EXTENSION),
                )),
                $files,
            );
        }
        // Stored as a real submission stores it (StoreFormSubmissionJob): a phone answer without the
        // picker's country code ("+972…", not "IL+972…"), unless its field is a simple text input.
        foreach ($form->properties as $property) {
            $id = (string) ($property['id'] ?? '');
            if ($id !== '' && array_key_exists($id, $data)) {
                $data[$id] = PhoneInputValue::normalize($property, $data[$id]);
            }
        }
        $at = Carbon::now()->subMinutes((int) ($submission['minutes_ago'] ?? ($index + 1) * 97));
        // A response's creation time is part of its identity: it is set once, on insert.
        $row = $form->submissions()->make();
        $row->forceFill([
            'data' => $data,
            'completion_time' => 60 + ($index * 23) % 180,
            'status' => FormSubmission::STATUS_COMPLETED,
            'meta' => ['source' => 'template-video-seed'],
            // Counted against the plan's signed documents, like a real one.
            'is_signed' => FormSubmission::dataContainsSignature($form, $data),
            'public_id' => Str::uuid()->toString(),
            'created_at' => $at,
            'updated_at' => $at,
            'completed_at' => $at,
        ])->save();
        $created[] = $row->id;
    }
    $out['form_id'] = $form->id;
    $out['submissions'] = $created;
} else {
    throw new RuntimeException("unknown SEED_MODE {$mode}");
}

echo 'SEED_JSON ' . json_encode($out, JSON_UNESCAPED_UNICODE) . "\n";
