<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Forget the analytics losses that never happened.
 *
 * The editor initialises `analytics` to `['provider' => null, 'tracking_id' =>
 * null]` and posts it on every save. `FormCleaner` compared that against the
 * stripped default `[]` with `!==`, read the difference in shape as a paid
 * value, and recorded `analytics` as a capability the save had removed — on the
 * first save of a blank form, for every author whose plan lacks the feature.
 *
 * The comparison is fixed, but the records it wrote outlive it: they drive a
 * banner that names a feature the author never opened, and it stays until
 * dismissed form by form. So they are cleared here rather than left to be
 * closed by hand.
 *
 * Cleared unconditionally, because a genuine strip is indistinguishable after
 * the fact — both leave `analytics` empty on the form. That is the right trade:
 * configuring a provider needs the analytics tab, which is itself plan-gated,
 * so an author without the feature could not have set one to lose. Rows where
 * something real was also taken keep those codes; only `analytics` is dropped.
 */
return new class () extends Migration {
    public function up(): void
    {
        DB::table('forms')
            ->whereNotNull('plan_stripped_features')
            ->orderBy('id')
            ->chunkById(500, function ($forms) {
                foreach ($forms as $form) {
                    $codes = json_decode($form->plan_stripped_features ?? '[]', true);
                    if (!is_array($codes) || !in_array('analytics', $codes, true)) {
                        continue;
                    }

                    $remaining = array_values(array_filter($codes, fn ($code) => $code !== 'analytics'));

                    DB::table('forms')
                        ->where('id', $form->id)
                        ->update(['plan_stripped_features' => $remaining === [] ? null : json_encode($remaining)]);
                }
            });
    }

    public function down(): void
    {
        // Nothing to restore: the cleared records described a loss that never
        // occurred, and the values they named are still on the forms.
    }
};
