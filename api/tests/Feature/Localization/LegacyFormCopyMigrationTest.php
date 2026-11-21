<?php


it('backfills only exact legacy English form defaults to Hebrew', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    $legacy = $this->createForm($user, $workspace, [
        'max_submissions_reached_text' => 'This form has now reached the maximum number of allowed submissions and is now closed.',
        'editable_submissions_button_text' => 'Edit submission',
    ]);
    $custom = $this->createForm($user, $workspace, [
        'max_submissions_reached_text' => 'Custom closure copy',
        'editable_submissions_button_text' => 'Custom edit copy',
    ]);

    $migration = require database_path('migrations/2026_07_22_000000_localize_legacy_form_copy_defaults.php');
    $migration->up();

    expect($legacy->fresh()->max_submissions_reached_text)
        ->toBe('הטופס הזה הגיע למספר התגובות המרבי ולכן נסגר.')
        ->and($legacy->fresh()->editable_submissions_button_text)
        ->toBe('עריכת תגובה')
        ->and($custom->fresh()->max_submissions_reached_text)
        ->toBe('Custom closure copy')
        ->and($custom->fresh()->editable_submissions_button_text)
        ->toBe('Custom edit copy');
});
