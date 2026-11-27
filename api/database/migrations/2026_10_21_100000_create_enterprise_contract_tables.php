<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Enterprise contracts: an organisation that buys Formy on a signed quote and
 * an annual invoice rather than through Paddle.
 *
 * A customer owns its workspaces (linked here, not by membership) and a chain
 * of contracts. The contract is what the product enforces: the tier and
 * features of every linked workspace, the pooled AI and SMS/WhatsApp quotas
 * of a contract year, and the hours bank. Usage is written to a ledger that is
 * never pruned, because it is what the customer is invoiced and reported on.
 *
 * Money is integer agorot and VAT is basis points (1800 = 18%), so a total is
 * never a float. Hours are integer half-hours: the quote bills in 0.5h units.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('enterprise_customers', function (Blueprint $table) {
            $table->id();
            $table->string('slug', 64)->unique();
            $table->string('name', 191);
            $table->string('legal_name', 191)->nullable();
            // ח.פ., ע.ר. or a government body's institution number.
            $table->string('tax_id', 32)->nullable();
            // prospect | active | churned
            $table->string('status', 16)->default('active');
            // The organisation's primary Formy account.
            $table->foreignId('owner_user_id')->nullable()->constrained('users')->nullOnDelete();
            // The Formy staff member who runs the account.
            $table->foreignId('account_manager_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('billing_email', 191)->nullable();
            $table->text('billing_address')->nullable();
            $table->timestamps();

            $table->index('status');
        });

        Schema::create('enterprise_contracts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('enterprise_customer_id')->constrained('enterprise_customers')->cascadeOnDelete();
            $table->foreignId('renewed_from_id')->nullable()->constrained('enterprise_contracts')->nullOnDelete();
            $table->string('quote_number', 64)->nullable();
            // draft | active | cancelled. Whether an active contract is running,
            // in grace, export-only or over is read from its dates.
            $table->string('status', 16)->default('draft');
            $table->timestamp('starts_at')->nullable();
            $table->timestamp('ends_at')->nullable();
            $table->timestamp('activated_at')->nullable();
            $table->timestamp('cancelled_at')->nullable();
            $table->boolean('auto_renew')->default(false);
            $table->unsignedSmallInteger('renewal_notice_days')->default(60);
            $table->unsignedSmallInteger('grace_days')->default(14);
            $table->unsignedSmallInteger('export_days')->default(30);

            $table->string('currency', 3)->default('ILS');
            $table->unsignedBigInteger('price_agorot')->default(0);
            $table->unsignedInteger('vat_bp')->default(1800);
            $table->string('payment_terms', 32)->default('net_30');
            $table->string('po_number', 64)->nullable();
            $table->string('invoice_number', 64)->nullable();
            $table->timestamp('invoiced_at')->nullable();
            $table->timestamp('paid_at')->nullable();

            $table->string('tier', 32)->default('enterprise');
            $table->json('features')->nullable();
            $table->json('quotas')->nullable();
            $table->json('ai_weights')->nullable();
            // pause | allow: what happens to AI once the year's requests are used.
            $table->string('ai_overage_policy', 16)->default('pause');
            $table->timestamp('ai_paused_at')->nullable();
            $table->string('ai_pause_reason', 255)->nullable();
            $table->unsignedInteger('ai_pack_units')->default(1000);
            $table->unsignedBigInteger('ai_pack_price_agorot')->default(100000);
            $table->unsignedBigInteger('hour_rate_agorot')->default(35000);
            // New workspaces a customer admin creates join the contract.
            $table->boolean('auto_link_new_workspaces')->default(true);
            $table->unsignedInteger('revision')->default(1);
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index(['enterprise_customer_id', 'status']);
            $table->index(['status', 'ends_at']);
        });

        Schema::create('enterprise_customer_workspaces', function (Blueprint $table) {
            $table->id();
            $table->foreignId('enterprise_customer_id')->constrained('enterprise_customers')->cascadeOnDelete();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->timestamp('linked_at');
            $table->foreignId('linked_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('unlinked_at')->nullable();
            $table->foreignId('unlinked_by_id')->nullable()->constrained('users')->nullOnDelete();
            // admin | auto | cli
            $table->string('source', 16)->default('admin');
            $table->timestamps();

            $table->index(['enterprise_customer_id', 'unlinked_at']);
            $table->index(['workspace_id', 'unlinked_at']);
        });

        Schema::create('enterprise_customer_users', function (Blueprint $table) {
            $table->id();
            $table->foreignId('enterprise_customer_id')->constrained('enterprise_customers')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            // customer_admin | viewer
            $table->string('role', 16)->default('customer_admin');
            $table->boolean('receives_alerts')->default(true);
            $table->boolean('receives_reports')->default(true);
            $table->timestamps();

            $table->unique(['enterprise_customer_id', 'user_id']);
            $table->index('user_id');
        });

        Schema::create('enterprise_contacts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('enterprise_customer_id')->constrained('enterprise_customers')->cascadeOnDelete();
            $table->string('name', 191);
            $table->string('role_title', 191)->nullable();
            $table->string('email', 191)->nullable();
            $table->string('phone', 32)->nullable();
            $table->boolean('is_primary')->default(false);
            $table->boolean('receives_alerts')->default(false);
            $table->boolean('receives_reports')->default(false);
            $table->boolean('receives_invoices')->default(false);
            $table->text('notes')->nullable();
            $table->timestamps();
        });

        Schema::create('enterprise_contract_documents', function (Blueprint $table) {
            $table->id();
            $table->foreignId('enterprise_customer_id')->constrained('enterprise_customers')->cascadeOnDelete();
            $table->foreignId('enterprise_contract_id')->nullable()->constrained('enterprise_contracts')->nullOnDelete();
            // quote | po | invoice | receipt | approval | other
            $table->string('kind', 24);
            $table->string('title', 191);
            $table->string('disk', 32);
            $table->string('path');
            $table->string('mime', 100)->nullable();
            $table->unsignedBigInteger('size')->nullable();
            $table->char('sha256', 64)->nullable();
            $table->foreignId('uploaded_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['enterprise_customer_id', 'kind']);
        });

        Schema::create('enterprise_usage_counters', function (Blueprint $table) {
            $table->id();
            $table->foreignId('enterprise_contract_id')->constrained('enterprise_contracts')->restrictOnDelete();
            // ai_units | messages
            $table->string('metric', 24);
            $table->timestamp('period_start');
            $table->timestamp('period_end');
            $table->unsignedBigInteger('quota')->default(0);
            // Packs and adjustments; an adjustment may be negative.
            $table->bigInteger('granted')->default(0);
            $table->unsignedBigInteger('used')->default(0);
            $table->timestamps();

            $table->unique(['enterprise_contract_id', 'metric', 'period_start'], 'enterprise_usage_counters_period');
        });

        // Never pruned: this is what the customer is reported and invoiced on.
        Schema::create('enterprise_usage_ledger', function (Blueprint $table) {
            $table->id();
            $table->foreignId('enterprise_contract_id')->constrained('enterprise_contracts')->restrictOnDelete();
            $table->foreignId('enterprise_usage_counter_id')->constrained('enterprise_usage_counters')->restrictOnDelete();
            $table->string('metric', 24);
            $table->timestamp('period_start');
            $table->foreignId('workspace_id')->nullable()->constrained('workspaces')->nullOnDelete();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('operation', 48);
            $table->unsignedInteger('units');
            // charged | refunded
            $table->string('status', 16)->default('charged');
            $table->string('idempotency_key', 191)->unique();
            // A top-up names the charge it extends; refunding that one refunds both.
            $table->string('parent_key', 191)->nullable()->index();
            $table->string('source_type', 64)->nullable();
            $table->string('source_id', 64)->nullable();
            $table->json('meta')->nullable();
            $table->timestamp('refunded_at')->nullable();
            $table->string('refund_reason', 64)->nullable();
            $table->timestamps();

            $table->index(['enterprise_contract_id', 'metric', 'period_start', 'created_at'], 'enterprise_usage_ledger_period');
            $table->index(['workspace_id', 'created_at']);
            $table->index(['user_id', 'created_at']);
            $table->index(['source_type', 'source_id']);
        });

        Schema::create('enterprise_quota_grants', function (Blueprint $table) {
            $table->id();
            $table->foreignId('enterprise_contract_id')->constrained('enterprise_contracts')->restrictOnDelete();
            $table->string('metric', 24);
            $table->timestamp('period_start');
            // pack | adjustment
            $table->string('kind', 16);
            $table->bigInteger('units');
            $table->unsignedInteger('packs')->nullable();
            // Before VAT.
            $table->unsignedBigInteger('price_agorot')->nullable();
            $table->string('invoice_ref', 64)->nullable();
            $table->string('reason', 500)->nullable();
            $table->foreignId('created_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['enterprise_contract_id', 'metric', 'period_start'], 'enterprise_quota_grants_period');
        });

        Schema::create('enterprise_hours_entries', function (Blueprint $table) {
            $table->id();
            $table->foreignId('enterprise_contract_id')->constrained('enterprise_contracts')->restrictOnDelete();
            $table->foreignId('workspace_id')->nullable()->constrained('workspaces')->nullOnDelete();
            $table->string('title', 191);
            $table->text('description')->nullable();
            // feature | customization | integration | bugfix | support | onboarding | training
            $table->string('category', 24);
            // estimate | approved | in_progress | done | cancelled
            $table->string('status', 16)->default('estimate');
            $table->unsignedInteger('estimate_half_hours')->nullable();
            $table->unsignedInteger('actual_half_hours')->nullable();
            // bank | overage | none
            $table->string('deduct_from', 16)->default('bank');
            $table->timestamp('estimated_at')->nullable();
            $table->timestamp('approved_at')->nullable();
            $table->string('approved_by_name', 191)->nullable();
            $table->string('approval_ref', 191)->nullable();
            $table->foreignId('approval_document_id')->nullable()->constrained('enterprise_contract_documents')->nullOnDelete();
            $table->timestamp('started_at')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->string('link', 500)->nullable();
            $table->foreignId('created_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['enterprise_contract_id', 'status']);
        });

        Schema::create('enterprise_alerts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('enterprise_contract_id')->constrained('enterprise_contracts')->cascadeOnDelete();
            // ai_units | messages | hours | responses | renewal
            $table->string('metric', 24);
            // A percentage for usage, days before the end for a renewal.
            $table->unsignedSmallInteger('threshold');
            // The period the alert belongs to, and for pooled quotas the limit
            // it was raised against, so a pack re-arms it.
            $table->string('period_key', 64);
            // info | warning | critical
            $table->string('level', 16);
            $table->json('payload')->nullable();
            $table->timestamp('notified_at')->nullable();
            $table->unsignedInteger('recipients_count')->default(0);
            $table->unsignedBigInteger('admin_alert_id')->nullable();
            $table->timestamps();

            $table->unique(['enterprise_contract_id', 'metric', 'threshold', 'period_key'], 'enterprise_alerts_once');
            $table->index(['metric', 'created_at']);
        });

        Schema::create('enterprise_reports', function (Blueprint $table) {
            $table->id();
            $table->foreignId('enterprise_contract_id')->constrained('enterprise_contracts')->restrictOnDelete();
            $table->unsignedSmallInteger('contract_year')->default(1);
            $table->unsignedTinyInteger('quarter');
            $table->timestamp('period_start');
            $table->timestamp('period_end');
            // pending | ready | failed
            $table->string('status', 16)->default('pending');
            $table->string('disk', 32)->nullable();
            $table->string('pdf_path')->nullable();
            $table->string('xlsx_path')->nullable();
            $table->json('summary')->nullable();
            $table->timestamp('generated_at')->nullable();
            $table->timestamp('sent_at')->nullable();
            $table->unsignedInteger('sent_count')->default(0);
            $table->foreignId('generated_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->text('error')->nullable();
            $table->timestamps();

            $table->unique(['enterprise_contract_id', 'period_start', 'period_end'], 'enterprise_reports_period');
        });

        Schema::create('enterprise_notes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('enterprise_customer_id')->constrained('enterprise_customers')->cascadeOnDelete();
            $table->foreignId('author_id')->nullable()->constrained('users')->nullOnDelete();
            $table->text('body');
            $table->boolean('pinned')->default(false);
            $table->timestamps();

            $table->index(['enterprise_customer_id', 'created_at']);
        });

        // A workspace belongs to one customer at a time. EnterpriseContracts
        // links under a workspace lock; this holds even if that is bypassed.
        // Partial indexes exist on PostgreSQL and SQLite; MySQL deployments are
        // self-hosted with pricing off and have no enterprise customers.
        if (in_array(DB::getDriverName(), ['pgsql', 'sqlite'], true)) {
            DB::statement('CREATE UNIQUE INDEX enterprise_customer_workspaces_one_live_link ON enterprise_customer_workspaces (workspace_id) WHERE unlinked_at IS NULL');
        }
    }

    public function down(): void
    {
        if (in_array(DB::getDriverName(), ['pgsql', 'sqlite'], true)) {
            DB::statement('DROP INDEX IF EXISTS enterprise_customer_workspaces_one_live_link');
        }

        Schema::dropIfExists('enterprise_notes');
        Schema::dropIfExists('enterprise_reports');
        Schema::dropIfExists('enterprise_alerts');
        Schema::dropIfExists('enterprise_hours_entries');
        Schema::dropIfExists('enterprise_quota_grants');
        Schema::dropIfExists('enterprise_usage_ledger');
        Schema::dropIfExists('enterprise_usage_counters');
        Schema::dropIfExists('enterprise_contract_documents');
        Schema::dropIfExists('enterprise_contacts');
        Schema::dropIfExists('enterprise_customer_users');
        Schema::dropIfExists('enterprise_customer_workspaces');
        Schema::dropIfExists('enterprise_contracts');
        Schema::dropIfExists('enterprise_customers');
    }
};
