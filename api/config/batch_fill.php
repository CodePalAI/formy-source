<?php

/*
| Batch fill (מילוי מרוכז).
|
| A saved list per form, from which the owner creates one ordinary response
| per ticked row. Each response goes through the same pipeline as a real
| submission, so its number, PDF, emails and integrations are the ones a
| respondent's answer would have produced.
*/

return [

    /*
    | Kill switch. Off hides the tab and refuses the API with a plan payload
    | whose reason is `feature_unavailable`, which the client reads as "this
    | installation cannot provide it" and never answers with a checkout.
    */
    'enabled' => (bool) env('FORMY_BATCH_FILL_ENABLED', true),

    /*
    | The roster is personal data the owner keeps on purpose, so it is capped
    | at what one form plausibly needs: a building, a kindergarten, a club or a
    | course, not a mailing list.
    */
    'max_list_rows' => (int) env('FORMY_BATCH_FILL_MAX_LIST_ROWS', 1000),

    'max_list_columns' => 30,

    /*
    | One run creates at most this many responses. Matches the PDF archive
    | export's cap, so "download all PDFs" always covers the whole run.
    */
    'max_run_rows' => (int) env('FORMY_BATCH_FILL_MAX_RUN_ROWS', 500),

    'max_cell_length' => 2000,

    /*
    | The runner works through a run in slices, then hands the rest to a
    | fresh job. A slice must finish well inside the worker's 60-second
    | timeout, because a killed slice is retried and only an idempotent
    | runner survives that.
    */
    'slice_rows' => (int) env('FORMY_BATCH_FILL_SLICE_ROWS', 25),

    'slice_seconds' => (int) env('FORMY_BATCH_FILL_SLICE_SECONDS', 40),

    /*
    | How long a run may claim to be running with nothing advancing before a
    | new slice may take it over: a worker killed mid-slice leaves no PHP to
    | release it.
    */
    'stale_after_minutes' => (int) env('FORMY_BATCH_FILL_STALE_AFTER_MINUTES', 10),

    /*
    | Personal data kept no longer than it is useful. A row's answers are
    | dropped from the run the moment its response exists (the response is
    | the record). Answers of rows that never became a response are kept this
    | long after the run ends, for a retry, then dropped. A whole run, which
    | is what a row's "last response" is read from, is kept for the longer
    | window.
    */
    'failed_row_retention_days' => (int) env('FORMY_BATCH_FILL_FAILED_ROW_RETENTION_DAYS', 30),

    'run_retention_days' => (int) env('FORMY_BATCH_FILL_RUN_RETENTION_DAYS', 400),

    /*
    | The assistant may propose at most this many rows in one reply. A longer
    | list belongs in the paste box on the tab, which handles a thousand.
    */
    'ai_max_rows' => 200,

];
