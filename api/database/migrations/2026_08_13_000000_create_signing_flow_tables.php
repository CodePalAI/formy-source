<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Multi-signer signing flows.
 *
 * Two tables plus columns on `form_submissions` and `forms`. The submission
 * *is* the envelope: there is deliberately no separate document entity,
 * because a submission already carries identity, data, storage, permissions
 * and the signed-submission meter, and a parallel entity would duplicate all
 * of it while creating a second source of truth about the same document.
 *
 * `form_signing_steps` is the template (configured once, on the form),
 * `form_submission_participants` is the instance (one row per person per pass
 * through the chain). Keeping them apart is what lets the owner edit the
 * chain for future submissions without rewriting the record of who was asked
 * to sign an already-executed document.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('form_signing_steps', function (Blueprint $table) {
            $table->id();
            $table->foreignId('form_id')->constrained()->cascadeOnDelete();

            // Position in the chain, 1-based. The respondent is order 0 and is
            // implicit — they are not a configured step. Equal values mean a
            // parallel group: everyone at that order is invited at once and
            // the chain waits for all of them. This is DocuSign's model and is
            // now the cross-vendor standard.
            $table->unsignedSmallInteger('routing_order');

            // sign | approve | acknowledge | cc
            //
            // Only `sign` produces a legal signature and only `sign` is
            // metered against the signed-submission quota. The distinction is
            // commercially load-bearing: a three-party chain of approvals
            // costs one metered event, the same chain of signatures costs
            // three.
            $table->string('action', 20);

            // fixed | from_field
            //
            // `from_field` reads the recipient from an email answer on the
            // form itself, which is what makes HR and procurement flows work
            // without pre-configuring every manager. It is also the documented
            // failure mode of every vendor that offers it — silently routing
            // to a typo'd address — so resolution failures are surfaced loudly
            // rather than dropped.
            $table->string('assignment_mode', 20)->default('fixed');
            $table->string('assigned_email')->nullable();
            $table->string('assigned_name')->nullable();
            $table->string('assigned_field_id')->nullable();

            // Language for this participant's emails and signing page. Without
            // it every recipient inherits the app default (Hebrew), and an
            // external counterparty receives an unreadable legal request.
            $table->string('assigned_locale', 8)->nullable();

            $table->string('label')->nullable();
            $table->boolean('can_request_changes')->default(true);

            // Email-OTP step-up, reusing the existing SignerIdentityVerifier.
            // Possession of the link stops being sufficient: the participant
            // must also control the mailbox.
            $table->boolean('require_identity_verification')->default(false);

            // Field ids withheld from this step. Redaction happens at the
            // resource layer only — never in the stored snapshot — so that a
            // participant's content hash still covers the whole document and
            // a mismatch continues to mean tampering rather than "this signer
            // was shown less".
            $table->json('hidden_field_ids')->nullable();

            $table->unsignedSmallInteger('reminder_after_hours')->nullable();
            $table->unsignedSmallInteger('expires_after_hours')->nullable();

            $table->timestamps();

            $table->index(['form_id', 'routing_order']);
        });

        Schema::create('form_submission_participants', function (Blueprint $table) {
            $table->id();

            // `form_submissions` is a plain auto-increment id, not a uuid.
            $table->foreignId('form_submission_id')
                ->constrained('form_submissions')
                ->cascadeOnDelete();

            // Nulled rather than cascaded when the owner deletes a step: the
            // record of who was asked to sign an executed document must
            // outlive the template it came from.
            $table->foreignId('form_signing_step_id')->nullable()
                ->constrained('form_signing_steps')
                ->nullOnDelete();

            // Which pass through the chain this row belongs to. A
            // changes-requested cycle supersedes the current set and inserts a
            // fresh one at the next revision, rather than resetting rows in
            // place — resetting would destroy the evidence that a signer
            // approved revision 0 and not revision 1, which is precisely the
            // question a dispute turns on.
            $table->unsignedTinyInteger('revision')->default(0);

            $table->unsignedSmallInteger('routing_order');
            $table->string('action', 20);

            // pending | notified | viewed | completed | declined | expired
            // | bounced | superseded
            //
            // `bounced` is a first-class state, not a log line: a chain that
            // silently stalled because a manager's address was wrong is the
            // worst failure mode this feature has.
            $table->string('status', 20)->default('pending');

            $table->string('email');
            $table->string('name')->nullable();
            $table->string('label')->nullable();
            $table->string('locale', 8)->nullable();

            // Only the SHA-256 of the access token is stored. The raw token
            // exists exactly once, in the outbound email — the same reasoning
            // as password reset tokens, so that a database dump does not hand
            // an attacker every open signing link. Nullable because `cc` rows
            // and superseded revisions have no live token.
            $table->string('access_token_hash', 64)->nullable()->unique();
            $table->timestamp('token_expires_at')->nullable();

            $table->timestamp('invited_at')->nullable();
            $table->timestamp('first_viewed_at')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamp('last_reminded_at')->nullable();
            $table->unsignedTinyInteger('reminder_count')->default(0);

            // approved | changes_requested | declined
            $table->string('decision', 20)->nullable();
            $table->text('decision_comment')->nullable();

            // What this participant saw, and its hash. Without a per-step
            // snapshot you can prove the *final* document is intact but not
            // what signer 1 was shown — and "that clause was added after I
            // signed" is the claim a court actually has to resolve.
            $table->char('content_hash', 64)->nullable();
            $table->char('evidence_chain_tip', 64)->nullable();

            // The signature itself: a data URL from the drawing pad, or a
            // typed name for anyone signing with a keyboard or screen reader.
            // A `sign` step that records a decision without this produces a
            // legally worthless row that still reads as "signed" on the
            // dashboard and prints as a signature on the certificate.
            $table->longText('signature')->nullable();
            $table->string('signature_kind', 20)->nullable();

            // The position of this decision in the evidence chain, assigned
            // when it is sealed. Recorded rather than inferred from
            // completed_at: that column has second precision, so two people
            // deciding in the same second would tie, and any tiebreak we
            // guessed at could disagree with the order the links were
            // actually built in — reporting a false "tampered" on a record
            // nobody touched.
            $table->unsignedInteger('evidence_seq')->nullable();
            $table->json('snapshot')->nullable();

            // Consent record, ip, user agent, otp outcome, bounce detail.
            $table->json('meta')->nullable();

            $table->timestamps();

            // Drives every "who is holding this up" read.
            $table->index(
                ['form_submission_id', 'revision', 'routing_order'],
                'fsp_flow_idx'
            );
            // Drives the hourly reminder and expiry sweep.
            $table->index(['status', 'token_expires_at'], 'fsp_sweep_idx');
        });

        Schema::table('form_submissions', function (Blueprint $table) {
            // A separate axis from `status`. A submission is `completed` the
            // moment the respondent finishes, while the chain may still be
            // `in_progress` for days. Folding routing into `status` would
            // break both the signed-submission meter and the existing
            // completed/partial filter on the submissions table.
            //
            // Null means "this submission has no signing flow", which is every
            // row that exists today — so there is nothing to backfill and no
            // behaviour change for anything already shipped.
            $table->string('routing_status', 20)->nullable();
            $table->unsignedSmallInteger('current_routing_order')->nullable();
            $table->unsignedTinyInteger('revision')->default(0);
            $table->timestamp('routing_started_at')->nullable();
            $table->timestamp('routing_completed_at')->nullable();

            // The head of the evidence chain per revision: {"0":{"tip":…,
            // "count":2}}. Without a committed head, deleting the last
            // decision leaves a shorter chain that still re-derives cleanly —
            // and dropping an inconvenient refusal is the cheapest edit an
            // insider can make. Keyed by revision rather than a single pair
            // because a superseded round is evidence in its own right: "she
            // approved revision 0, not revision 1" is exactly what the
            // revision model exists to preserve.
            $table->json('evidence_chain_heads')->nullable();

            // Pins the form structure the chain started against, so that an
            // owner editing the form mid-flight cannot silently change the
            // document downstream signers are shown relative to the one the
            // earlier signers actually saw.
            $table->char('form_structure_hash', 64)->nullable();

            // The dashboard always scopes by form before it filters by state,
            // so the composite is what makes "what is stuck?" cheap; an index
            // on `routing_status` alone would barely be used.
            $table->index(['form_id', 'routing_status'], 'fs_form_routing_idx');
        });

        Schema::table('forms', function (Blueprint $table) {
            $table->boolean('signing_flow_enabled')->default(false);
            // reminder_after_hours, expires_after_hours, max_revision_cycles,
            // notify_owner_each_step, completion_certificate,
            // respondent_email_field_id
            $table->json('signing_flow_settings')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->dropColumn(['signing_flow_enabled', 'signing_flow_settings']);
        });

        Schema::table('form_submissions', function (Blueprint $table) {
            $table->dropIndex('fs_form_routing_idx');
            $table->dropColumn([
                'routing_status',
                'current_routing_order',
                'revision',
                'routing_started_at',
                'routing_completed_at',
                'evidence_chain_heads',
                'form_structure_hash',
            ]);
        });

        Schema::dropIfExists('form_submission_participants');
        Schema::dropIfExists('form_signing_steps');
    }
};
