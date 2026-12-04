<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A workspace's address book.
 *
 * Retyping the same twelve managers into every signing round is the friction
 * that makes people give up on routing and go back to email attachments. It is
 * also where typos enter: a mistyped address in a signing chain is not a failed
 * send, it is a document sitting unread while everyone believes it was
 * delivered.
 *
 * Deliberately its own table rather than derived from past participants.
 * Participants are immutable evidence — correcting a contact's surname must
 * never rewrite what a signed record says their name was at the time.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('contact_groups', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            $table->timestamps();

            $table->index('workspace_id');
        });

        Schema::create('contacts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();

            // Email is the identity, mirroring the signing chain: it is what a
            // participant record keys on, so a contact without one cannot be
            // routed to and would only ever be a note.
            $table->string('email');
            $table->string('name')->nullable();

            // E.164, normalised on the way in like every other phone in the
            // system, so two spellings of one mobile compare equal.
            $table->string('phone', 32)->nullable();

            $table->string('company')->nullable();
            $table->string('locale', 8)->nullable();
            $table->text('notes')->nullable();

            $table->timestamps();

            // One row per address per workspace. Without this, importing the
            // same CSV twice silently doubles every recipient, and a bulk send
            // then mails each of them twice.
            $table->unique(['workspace_id', 'email']);
        });

        Schema::create('contact_group_members', function (Blueprint $table) {
            $table->id();
            $table->foreignId('contact_group_id')->constrained()->cascadeOnDelete();
            $table->foreignId('contact_id')->constrained()->cascadeOnDelete();
            $table->timestamps();

            $table->unique(['contact_group_id', 'contact_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('contact_group_members');
        Schema::dropIfExists('contacts');
        Schema::dropIfExists('contact_groups');
    }
};
