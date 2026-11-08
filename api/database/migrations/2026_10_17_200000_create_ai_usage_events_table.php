<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * One row for every request sent to the AI provider, so what the AI costs can
 * be measured rather than estimated.
 *
 * Token counts, model, outcome, latency and who the request was for - and
 * nothing else. There is no column a prompt, an answer, a file name or a form's
 * wording could be written to; see App\Service\AI\Usage\AiUsageMeter.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('ai_usage_events', function (Blueprint $table) {
            $table->id();

            // Not a foreign key: a completion and the cost of its calls are kept
            // on their own schedules (a guest's unclaimed record is deleted
            // after formy.guest_ai.record_retention_days, these rows after
            // ai_usage.retention_days). The id is an opaque grouping key here,
            // not a reference to read through.
            $table->unsignedBigInteger('ai_form_completion_id')->nullable()->index();
            $table->string('operation', 48);
            $table->string('step', 96)->nullable();
            // Null once the person or the workspace is deleted: the cost stays
            // in the totals, the link to them does not.
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('workspace_id')->nullable()->constrained()->nullOnDelete();
            $table->string('plan_tier', 24)->nullable();
            $table->boolean('is_guest')->default(false);
            $table->unsignedSmallInteger('document_units')->nullable();

            $table->string('model', 64);
            $table->string('model_version', 96)->nullable();
            $table->string('service_tier', 24)->nullable();
            $table->string('reasoning_effort', 16)->nullable();
            $table->unsignedInteger('max_completion_tokens')->nullable();

            $table->unsignedTinyInteger('attempt')->default(1);
            $table->string('outcome', 24);

            $table->unsignedInteger('prompt_tokens')->nullable();
            $table->unsignedInteger('cached_tokens')->nullable();
            $table->unsignedInteger('cache_write_tokens')->nullable();
            $table->unsignedInteger('completion_tokens')->nullable();
            $table->unsignedInteger('reasoning_tokens')->nullable();

            // USD millionths, priced when the row is written. Null when the
            // model, tier or context length has no price, or the provider
            // reported no usage.
            $table->unsignedBigInteger('cost_micros')->nullable();
            $table->string('price_version', 24)->nullable();

            $table->unsignedInteger('request_bytes')->nullable();
            $table->unsignedInteger('duration_ms');
            $table->string('provider_request_id', 96)->nullable();
            $table->timestamp('created_at')->useCurrent()->index();

            $table->index(['operation', 'created_at']);
            $table->index(['is_guest', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_usage_events');
    }
};
