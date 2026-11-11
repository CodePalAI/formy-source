<?php

use Illuminate\Support\Facades\Route;

it('registers every protected evidence route name and uri without resolving controllers', function () {
    $expected = [
        'evidence.copies.show' => 'evidence/copies/{token}',
        'evidence.copies.package' => 'evidence/copies/{token}/package',
        'evidence.copies.certificate' => 'evidence/copies/{token}/certificate',
        'evidence.copies.email' => 'evidence/copies/{token}/email',
        'evidence.trust-bundle' => 'evidence/trust-bundle',
        'evidence.roots.show' => 'evidence/roots/{date}',
        'evidence.service-status' => 'evidence/service-status',
        'evidence.admission' => 'open/forms/{form}/evidence-admission',
        'evidence.submissions.show' => 'open/forms/{form}/submissions/{submission}/evidence',
        'evidence.submissions.package' => 'open/forms/{form}/submissions/{submission}/evidence/package',
        'evidence.submissions.certificate' => 'open/forms/{form}/submissions/{submission}/evidence/certificate',
        'evidence.submissions.copy-links' => 'open/forms/{form}/submissions/{submission}/evidence/copy-links',
        'evidence.submissions.cancel' => 'open/forms/{form}/submissions/{submission}/evidence/cancel',
        'admin.signing-service.status' => 'admin/signing-service/status',
        'admin.signing-service.requests.index' => 'admin/signing-service/requests',
        'admin.signing-service.requests.show' => 'admin/signing-service/requests/{id}',
        'admin.signing-service.requests.retry' => 'admin/signing-service/requests/{id}/retry',
        'admin.signing-service.pause' => 'admin/signing-service/pause',
        'admin.signing-service.resume' => 'admin/signing-service/resume',
        'admin.signing-service.changes.index' => 'admin/signing-service/changes',
        'admin.signing-service.changes.store' => 'admin/signing-service/changes',
        'admin.signing-service.changes.approve' => 'admin/signing-service/changes/{id}/approve',
        'admin.signing-service.changes.execute' => 'admin/signing-service/changes/{id}/execute',
        'admin.signing-service.changes.cancel' => 'admin/signing-service/changes/{id}/cancel',
        'admin.signing-service.holds.index' => 'admin/signing-service/holds',
        'admin.signing-service.holds.store' => 'admin/signing-service/holds',
        'admin.signing-service.notices.index' => 'admin/signing-service/notices',
        'admin.signing-service.notices.store' => 'admin/signing-service/notices',
        'admin.signing-service.notices.clear' => 'admin/signing-service/notices/{id}/clear',
        'admin.signing-service.incident-notice.show' => 'admin/signing-service/incident-notice',
        'admin.signing-service.incident-notice.mark-sent' => 'admin/signing-service/incident-notice/mark-sent',
        'admin.signing-service.audit' => 'admin/signing-service/audit',
        'admin.signing-service.security-keys.index' => 'admin/signing-service/security-keys',
        'admin.signing-service.security-keys.options' => 'admin/signing-service/security-keys/options',
        'admin.signing-service.security-keys.store' => 'admin/signing-service/security-keys',
        'admin.signing-service.security-keys.destroy' => 'admin/signing-service/security-keys/{id}',
        'admin.signing-service.step-up.options' => 'admin/signing-service/step-up/options',
        'admin.signing-service.step-up.verify' => 'admin/signing-service/step-up/verify',
    ];

    foreach ($expected as $name => $uri) {
        $route = Route::getRoutes()->getByName($name);
        expect($route)->not()->toBeNull("Missing route [$name]")
            ->and($route->uri())->toBe($uri);
    }

    expect(Route::getRoutes()->getByName('admin.signing-service.status')->gatherMiddleware())
        ->toContain('auth:api', 'evidence.operator', 'evidence.no-impersonation');
});
