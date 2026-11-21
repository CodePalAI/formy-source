<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Who uses Formy from inside a Fireberry organization, and how they proved it.
 *
 * Fireberry tells an app its user's id, name and organization id but signs
 * none of it, so a Fireberry identity exists only once its email was proven
 * (a code, or approval in a first-party Formy popup). Senders — Fireberry
 * users who only send forms from a card — are identities, not workspace
 * members, so they never take a Formy seat.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('fireberry_identities', function (Blueprint $table) {
            $table->id();
            $table->foreignId('partner_connection_id')->constrained()->cascadeOnDelete();
            $table->string('fireberry_user_id', 64);
            $table->string('email');
            $table->string('full_name')->nullable();

            // owner | editor | sender
            $table->string('role', 16)->default('sender');
            // pending_approval | active | revoked
            $table->string('status', 20)->default('active');

            // The Formy account behind an owner or editor. Senders have none.
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('approved_by_identity_id')->nullable();

            $table->timestamp('verified_at')->nullable();
            $table->timestamp('approved_at')->nullable();
            $table->timestamp('revoked_at')->nullable();
            $table->timestamp('last_seen_at')->nullable();
            $table->unsignedInteger('session_version')->default(1);
            $table->timestamps();

            $table->unique(['partner_connection_id', 'fireberry_user_id']);
            $table->index('user_id');
        });

        // Refresh credentials. Only a SHA-256 of each token is kept; a reused
        // (already rotated) token revokes its whole family.
        Schema::create('fireberry_refresh_tokens', function (Blueprint $table) {
            $table->id();
            $table->foreignId('fireberry_identity_id')->constrained()->cascadeOnDelete();
            $table->uuid('family_id');
            $table->string('token_hash', 64)->unique();
            $table->timestamp('expires_at');
            $table->timestamp('rotated_at')->nullable();
            $table->timestamp('revoked_at')->nullable();
            $table->timestamp('last_used_at')->nullable();
            $table->timestamps();

            $table->index(['fireberry_identity_id', 'family_id']);
        });

        // A sign-in in progress: an emailed code or a popup approval.
        Schema::create('fireberry_connect_attempts', function (Blueprint $table) {
            $table->uuid('id')->primary();
            // code | popup
            $table->string('method', 8);
            // Popup attempts carry a state; only its SHA-256 is stored.
            $table->string('state_hash', 64)->nullable()->unique();
            $table->string('fireberry_org_id', 64);
            $table->string('fireberry_user_id', 64);
            $table->string('email')->nullable();
            $table->string('full_name')->nullable();
            // The component origin that asked, so the popup answers that
            // window and no other.
            $table->string('opener_origin')->nullable();
            // A popup approval answers with a one-time code the popup posts
            // only to that window; the exchange needs it besides the state.
            $table->string('exchange_hash', 64)->nullable();
            // pending | approved | consumed | cancelled | expired
            $table->string('status', 16)->default('pending');
            $table->timestamp('expires_at');
            $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('workspace_id')->nullable()->constrained()->nullOnDelete();
            $table->timestamp('approved_at')->nullable();
            $table->timestamps();

            $table->index(['fireberry_org_id', 'status']);
        });

        // The background-sync token. A table of its own so the credential
        // never travels with a connection row; encrypted at rest.
        Schema::create('fireberry_credentials', function (Blueprint $table) {
            $table->id();
            $table->foreignId('partner_connection_id')->unique()->constrained()->cascadeOnDelete();
            $table->text('token')->nullable();
            $table->string('token_fingerprint', 64)->nullable();
            $table->string('owner_fireberry_user_id', 64)->nullable();
            $table->string('owner_name')->nullable();
            $table->foreignId('connected_by_identity_id')->nullable();
            $table->unsignedInteger('credential_version')->default(1);
            // pending | valid | invalid | revoked
            $table->string('status', 16)->default('pending');
            $table->timestamp('verified_at')->nullable();
            $table->timestamp('last_used_at')->nullable();
            $table->timestamp('last_error_at')->nullable();
            $table->string('last_error_code', 64)->nullable();
            $table->timestamp('revoked_at')->nullable();
            $table->timestamps();
        });

        // One-time sign-in from a component to formy.co.il.
        Schema::create('fireberry_handoffs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('fireberry_identity_id')->constrained()->cascadeOnDelete();
            $table->string('token_hash', 64)->unique();
            $table->string('next_path', 255);
            $table->timestamp('expires_at');
            $table->timestamp('used_at')->nullable();
            $table->timestamps();
        });

        // A Formy form offered on a Fireberry object, and how its fields map
        // to the object's fields.
        Schema::create('fireberry_templates', function (Blueprint $table) {
            $table->id();
            $table->foreignId('partner_connection_id')->constrained()->cascadeOnDelete();
            $table->foreignId('form_id')->constrained()->cascadeOnDelete();
            $table->unsignedInteger('object_type');
            // details_consent | onboarding | agreement | custom
            $table->string('starter_key', 32)->default('custom');
            $table->boolean('enabled')->default(true);
            $table->unsignedSmallInteger('position')->default(0);
            $table->json('mapping');
            $table->json('recommend')->nullable();
            // unknown | ok | warning | broken
            $table->string('mapping_health', 16)->default('unknown');
            $table->json('mapping_issues')->nullable();
            $table->string('metadata_fingerprint', 64)->nullable();
            $table->timestamp('checked_at')->nullable();
            $table->timestamp('last_used_at')->nullable();
            $table->timestamps();

            $table->unique(['partner_connection_id', 'form_id', 'object_type']);
            $table->index(['partner_connection_id', 'object_type', 'enabled']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('fireberry_templates');
        Schema::dropIfExists('fireberry_handoffs');
        Schema::dropIfExists('fireberry_credentials');
        Schema::dropIfExists('fireberry_connect_attempts');
        Schema::dropIfExists('fireberry_refresh_tokens');
        Schema::dropIfExists('fireberry_identities');
    }
};
