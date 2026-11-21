<?php

use App\Mail\Evidence\Admin\EvidenceAdminAlertMail;
use App\Mail\Fireberry\FireberryTrialRecapMail;
use App\Mail\SubmissionFileIntegrityAlert;

/*
| FORMY-PHP-5G: Laravel copies a mailable's public properties over the data
| build() hands its view, so a view key named like a property got the raw
| property. The Fireberry recap's stats array reached `{{ $stats }}` and every
| recap failed to render. OpenFormMail lets the prepared view data win.
*/

dataset('recap stages', FireberryTrialRecapMail::STAGES);

it('renders the trial recap with what Formy sent', function (string $stage) {
    $stats = ['sent' => 3, 'signed' => 2, 'fields' => 14];
    $html = (new FireberryTrialRecapMail($this->createUser(['name' => 'Dana']), $stage, $stats))->render();

    expect($html)->toContain(e(trans('fireberry.recap.stats', $stats, 'he')))
        ->and($html)->toContain(e(trans('fireberry.recap.headline_' . $stage, [], 'he')));
})->with('recap stages');

it('renders the trial recap before anything was sent', function (string $stage) {
    $html = (new FireberryTrialRecapMail($this->createUser(), $stage, ['sent' => 0, 'signed' => 0, 'fields' => 0]))->render();

    expect($html)->toContain(e(trans('fireberry.recap.stats_empty', [], 'he')));
})->with('recap stages');

it('gives an evidence alert with an unknown code the default title', function () {
    $html = (new EvidenceAdminAlertMail('surprise_code', ['request' => 42]))->render();

    expect($html)->toContain(e(trans('evidence_admin.alerts.default.title', ['code' => 'surprise_code'], 'he')))
        ->and($html)->toContain(e(trans('evidence_admin.alerts.default.body', [], 'he')))
        ->and($html)->not->toContain('evidence_admin.alerts.');
});

it('keeps a known evidence alert on its own title', function () {
    $html = (new EvidenceAdminAlertMail('plane_paused', []))->render();

    expect($html)->toContain(e(trans('evidence_admin.alerts.plane_paused.title', [], 'he')));
});

it('lists the first 50 missing files and counts the rest', function () {
    $problems = array_map(fn (int $i) => [
        'state' => 'missing', 'form_id' => 7, 'submission_id' => 1000 + $i, 'name' => "file-{$i}.pdf",
    ], range(1, 60));

    $html = (new SubmissionFileIntegrityAlert('60 file references are missing', $problems, 500))->render();

    expect($html)->toContain('file-50.pdf')
        ->and($html)->not->toContain('file-51.pdf')
        ->and($html)->toContain('and 10 more');
});
