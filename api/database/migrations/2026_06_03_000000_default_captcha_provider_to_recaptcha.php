<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    /**
     * Switch the default captcha provider from hCaptcha to reCAPTCHA.
     *
     * `js.hcaptcha.com` is frequently blocked by Israeli content filters
     * (NetFree/Rimon) by default, which silently makes captcha-protected
     * forms un-submittable for filtered respondents. Google's reCAPTCHA
     * origin is far more likely to be already classified/allowed, so it is
     * the safer default for our Hebrew-first audience. The client already
     * defaults new forms to `recaptcha`; this aligns the database column
     * default for any form created without an explicit provider.
     */
    public function up()
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->string('captcha_provider')->default('recaptcha')->change();
        });
    }

    public function down()
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->string('captcha_provider')->default('hcaptcha')->change();
        });
    }
};
