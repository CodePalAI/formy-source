<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class () extends Migration {
    /**
     * Backfill existing forms still using hCaptcha to reCAPTCHA.
     *
     * The companion migration only changed the `captcha_provider` column
     * default; rows created before it (when `hcaptcha` was the global
     * default) keep serving `js.hcaptcha.com` to respondents. That origin
     * is frequently blocked by Israeli content filters (NetFree/Rimon),
     * silently making captcha-protected forms un-submittable for filtered
     * respondents. Aligning legacy rows to reCAPTCHA — whose Google origin
     * is far more likely to be classified/allowed — closes that gap for our
     * Hebrew-first audience.
     *
     * Scoped to `captcha_provider = 'hcaptcha'` only, so deliberate
     * reCAPTCHA selections are untouched.
     */
    public function up()
    {
        DB::table('forms')
            ->where('captcha_provider', 'hcaptcha')
            ->update(['captcha_provider' => 'recaptcha']);
    }

    public function down()
    {
        // Irreversible by design: the original per-row provider values are
        // not recoverable once flipped, and reverting would re-block
        // filtered respondents. No-op.
    }
};
