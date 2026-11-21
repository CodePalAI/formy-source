<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Admin-created offers for free Pro access. An offer is "pending" until the
 * user accepts it via an emailed token link, at which point a manual Pro
 * subscription is created and the offer becomes "accepted". The table also
 * tracks the lifecycle reminder/ended emails so the daily command never
 * double-sends them.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('pro_grant_offers', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('granted_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->unsignedSmallInteger('number_of_days');
            $table->string('token', 64)->unique();
            // pending | accepted | declined | expired | ended
            $table->string('status')->default('pending')->index();
            $table->timestamp('offer_expires_at');
            $table->timestamp('accepted_at')->nullable();
            $table->timestamp('access_ends_at')->nullable();
            $table->foreignId('subscription_id')->nullable()->constrained('subscriptions')->nullOnDelete();
            $table->timestamp('reminder_sent_at')->nullable();
            $table->timestamp('ended_email_sent_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pro_grant_offers');
    }
};
