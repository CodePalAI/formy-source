<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Where an author's refusal of a suggested answer is recorded.
 *
 * Deliberately not on the form. Suggested answers are derived from submissions
 * and never written into `properties`, precisely so that a public endpoint
 * never mutates form configuration and an open editor can never clobber it —
 * and putting the refusals there would have reintroduced both problems on the
 * way out, plus one of its own: `properties` is served to every respondent, so
 * an answer "removed" for being too personal would have stayed permanently
 * readable in the public payload.
 *
 * The value itself is not stored either. A refusal only has to answer "is this
 * one of the ones they said no to?", and a hash answers that without keeping a
 * second copy of a respondent's words — so erasing the submission erases the
 * text everywhere, and this table holds nothing to leak.
 *
 * Deliberately additive and nothing more. An index over `form_submissions`
 * would speed the suggestion scan, but that table is hot and a plain index
 * build locks it against writes for as long as it takes — on a deploy where
 * new API tasks boot while one of them migrates, that is submissions failing
 * for everyone to make a cached read on one opt-in feature faster. It belongs
 * in a `CREATE INDEX CONCURRENTLY` run by hand, not in a release.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('form_suggestion_dismissals', function (Blueprint $table) {
            $table->id();
            $table->foreignId('form_id')->constrained()->cascadeOnDelete();
            $table->string('field_id');
            // sha256 of the normalised answer.
            $table->string('value_hash', 64);
            $table->timestamps();

            $table->unique(['form_id', 'field_id', 'value_hash']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('form_suggestion_dismissals');
    }
};
