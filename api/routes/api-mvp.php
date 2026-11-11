<?php

use App\Http\Controllers\Auth\UserController;
use App\Http\Controllers\Forms\FormController;
use App\Http\Controllers\Forms\FormSubmissionController;
use App\Http\Controllers\Forms\MvpDashboardFormController;
use App\Http\Controllers\Forms\PublicFormController;
use App\Http\Controllers\Forms\TrashedFormsController;
use App\Http\Controllers\HealthCheckController;
use App\Http\Controllers\WorkspaceController;
use App\Service\Storage\SafeFileResponseService;
use Illuminate\Foundation\Http\Middleware\HandlePrecognitiveRequests;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| API Routes (MVP Mode)
|--------------------------------------------------------------------------
|
| Minimal route surface for Formy dashboard/editor MVP.
| Non-MVP routes are intentionally not registered so they return 404.
|
*/

if (config('app.self_hosted')) {
    Route::get('/healthcheck', [HealthCheckController::class, 'apiCheck']);
}

Route::group(['middleware' => 'auth.multi'], function () {
    Route::get('user', [UserController::class, 'current'])
        ->name('user.current')
        ->middleware('resolve.actor');

    Route::prefix('open')->name('open.')->group(function () {
        Route::get('/forms/{form}', [FormController::class, 'show'])
            ->name('forms.show')
            ->middleware('resolve.actor');

        // Formy MVP dashboard endpoints (Phase 4).
        // Workspace is resolved from CurrentActor; no workspace id in URL.
        Route::get('/dashboard/forms', [MvpDashboardFormController::class, 'index'])
            ->name('dashboard.forms.index')
            ->middleware('resolve.actor');
        Route::patch('/dashboard/forms/{form}/visibility', [MvpDashboardFormController::class, 'setVisibility'])
            ->name('dashboard.forms.visibility')
            ->middleware(['resolve.actor', 'throttle:formy.mvp.dashboard.write']);
        Route::patch('/dashboard/forms/{form}/rename', [MvpDashboardFormController::class, 'rename'])
            ->name('dashboard.forms.rename')
            ->middleware(['resolve.actor', 'throttle:formy.mvp.dashboard.write']);

        Route::prefix('workspaces')->name('workspaces.')->group(function () {
            Route::get('/', [WorkspaceController::class, 'index'])
                ->name('index')
                ->middleware('resolve.actor');

            // Phase 5b — workspace creation (parity with `api.php`). Full-product
            // dashboard enablement: the Hebrew dashboard surfaces "צור סביבת
            // עבודה" end-to-end. Policy `WorkspacePolicy@create` is relaxed
            // under MVP mode so the local actor can create additional workspaces.
            Route::post('/create', [WorkspaceController::class, 'create'])
                ->name('create')
                ->middleware(['resolve.actor', 'throttle:formy.mvp.workspaces.create']);

            Route::prefix('/{workspace}')->group(function () {
                Route::get('/forms', [FormController::class, 'index'])
                    ->name('forms.index')
                    ->middleware('resolve.actor');

                // Phase 5d — list soft-deleted forms scoped to creator.
                Route::get('/forms/trashed', [TrashedFormsController::class, 'index'])
                    ->name('forms.trashed')
                    ->middleware('resolve.actor');

                // Bulk trash lifecycle (workspace-scoped; "all" sentinel empties
                // / restores the whole trash). Throttled like single ops.
                Route::post('/forms/trashed/restore', [TrashedFormsController::class, 'bulkRestore'])
                    ->name('forms.trashed.restore-bulk')
                    ->middleware(['resolve.actor', 'throttle:formy.mvp.forms.update']);
                Route::post('/forms/trashed/force-delete', [TrashedFormsController::class, 'bulkForceDelete'])
                    ->name('forms.trashed.force-delete-bulk')
                    ->middleware(['resolve.actor', 'throttle:formy.mvp.forms.delete']);
            });
        });

        Route::prefix('forms')->name('forms.')->group(function () {
            Route::post('/', [FormController::class, 'store'])
                ->name('store')
                ->middleware(['resolve.actor', 'throttle:formy.mvp.forms.create']);

            Route::post('/{form}/workspace/{workspace}', [FormController::class, 'updateWorkspace'])
                ->name('workspace.update')
                ->middleware(['resolve.actor', 'throttle:formy.mvp.forms.workspace.update']);

            Route::put('/{form}', [FormController::class, 'update'])
                ->name('update')
                ->middleware(['resolve.actor', 'throttle:formy.mvp.forms.update']);

            Route::delete('/{form}', [FormController::class, 'destroy'])
                ->name('destroy')
                ->middleware(['resolve.actor', 'throttle:formy.mvp.forms.delete']);

            Route::get('/{form}/mobile-editor-email', [FormController::class, 'mobileEditorEmail'])
                ->name('mobile-editor-email')
                ->middleware(['resolve.actor', 'throttle:formy.forms.mobile-editor-email']);

            Route::prefix('/{form}/submissions')->name('submissions.')->group(function () {
                Route::get('/', [FormSubmissionController::class, 'submissions'])
                    ->name('index')
                    ->middleware('resolve.actor');

                Route::put('/{submission_id}', [FormSubmissionController::class, 'update'])
                    ->name('update')
                    ->middleware('resolve.actor');
                Route::prefix('/{submission_id}')->whereNumber('submission_id')
                    ->middleware(['resolve.actor', 'auth', 'throttle:public-uploads'])->group(function () {
                        Route::post('/upload-file', [\App\Http\Controllers\Content\FileUploadController::class, 'upload'])->name('upload-file');
                        Route::post('/signed-storage-url', [\App\Http\Controllers\Content\SignedStorageUrlController::class, 'store'])->name('signed-storage-url');
                        Route::post('/uploads/complete', [\App\Http\Controllers\Content\FileUploadController::class, 'complete'])->name('uploads.complete');
                    });

                Route::post('/export', [FormSubmissionController::class, 'export'])
                    ->name('export')
                    ->middleware('resolve.actor');

                Route::get('/export/status/{jobId}', [FormSubmissionController::class, 'exportStatus'])
                    ->name('export.status')
                    ->middleware('resolve.actor');

                Route::get('/file/{filename}', [FormSubmissionController::class, 'submissionFile'])
                    ->middleware('signed.public')
                    ->withoutMiddleware(['auth.multi'])
                    ->name('file');

                Route::get('/{submission}/pdf', [FormSubmissionController::class, 'submissionPdf'])
                    ->middleware('signed.public')
                    ->withoutMiddleware(['auth.multi'])
                    ->name('pdf');

                Route::get('/{submission_id}/pdf-link', [FormSubmissionController::class, 'submissionPdfLink'])
                    ->name('pdf-link')
                    ->middleware('resolve.actor');

                Route::delete('/{submission_id}', [FormSubmissionController::class, 'destroy'])
                    ->name('destroy')
                    ->middleware('resolve.actor');

                Route::post('/multi', [FormSubmissionController::class, 'destroyMulti'])
                    ->name('destroy-multi')
                    ->middleware('resolve.actor');
            });

            Route::put('/{form}/regenerate-link/{option}', [FormController::class, 'regenerateLink'])
                ->where('option', '(uuid|slug)')
                ->name('regenerate-link')
                ->middleware('resolve.actor');

            Route::post('/{form}/duplicate', [FormController::class, 'duplicate'])
                ->name('duplicate')
                ->middleware(['resolve.actor', 'throttle:formy.mvp.forms.duplicate']);

            // Phase 5d — trash lifecycle (slug-addressed so it works for
            // soft-deleted rows route-model-binding would skip).
            Route::post('/{slug}/restore', [TrashedFormsController::class, 'restore'])
                ->name('restore')
                ->middleware(['resolve.actor', 'throttle:formy.mvp.forms.update']);
            Route::delete('/{slug}/force', [TrashedFormsController::class, 'forceDelete'])
                ->name('force-delete')
                ->middleware(['resolve.actor', 'throttle:formy.mvp.forms.delete']);

            Route::post('/assets/upload', [FormController::class, 'uploadAsset'])
                ->middleware('throttle:public-uploads')
                ->withoutMiddleware(['auth.multi'])
                ->name('assets.upload');

            Route::get('/{form}/uploaded-file/{filename}', [FormController::class, 'viewFile'])
                ->name('uploaded_file')
                ->middleware('resolve.actor');
        });
    });
});

Route::prefix('forms')->name('forms.')->group(function () {
    Route::middleware('protected-form')->group(function () {
        Route::get('{form}/view', [PublicFormController::class, 'view'])->name('view');
        Route::post('{form}/answer', [PublicFormController::class, 'answer'])
            ->name('answer')
            ->middleware(HandlePrecognitiveRequests::class);
        Route::post('{form}/upload-file', [\App\Http\Controllers\Content\FileUploadController::class, 'upload'])
            ->name('upload-file')->middleware('throttle:public-uploads');
        Route::post('{form}/signed-storage-url', [\App\Http\Controllers\Content\SignedStorageUrlController::class, 'store'])
            ->name('signed-storage-url')->middleware('throttle:public-uploads');
        Route::post('{form}/uploads/complete', [\App\Http\Controllers\Content\FileUploadController::class, 'complete'])
            ->name('uploads.complete')->middleware('throttle:public-uploads');

        Route::get('{form}/users', [PublicFormController::class, 'listUsers'])->name('users.index');
    });

    Route::get('{form}', [PublicFormController::class, 'show'])->name('show');
    Route::get('{form}/submissions/{submission_id}', [PublicFormController::class, 'fetchSubmission'])->name('fetchSubmission');
    Route::get('assets/{assetFileName}', [PublicFormController::class, 'showAsset'])->name('assets.show');
});

Route::prefix('content')->name('content.')->group(function () {
    Route::get('/feature-flags', [\App\Http\Controllers\Content\FeatureFlagsController::class, 'index'])
        ->name('feature-flags');
});

Route::get('/fonts', [\App\Http\Controllers\Content\FontsController::class, 'index'])->name('fonts.index');

Route::post('/vapor/signed-storage-url', [\App\Http\Controllers\Content\SignedStorageUrlController::class, 'store'])
    ->middleware('throttle:public-uploads')
    ->name('vapor.signed-storage-url');
Route::post('/upload-file', [\App\Http\Controllers\Content\FileUploadController::class, 'upload'])
    ->middleware('throttle:public-uploads')
    ->name('upload-file');
Route::post('/uploads/complete', [\App\Http\Controllers\Content\FileUploadController::class, 'complete'])
    ->middleware('throttle:public-uploads')->name('uploads.complete');

// Override Cashier package routes in MVP mode to keep billing disabled.
Route::get('/stripe/payment/{id}', fn () => abort(404))->name('cashier.payment');
Route::post('/stripe/webhook', fn () => abort(404))->name('cashier.webhook');

Route::get('local/temp/{path}', function (Request $request, string $path) {
    // Relative first: the host is not part of what this signature proves, and
    // binding it 401s genuine links behind a proxy. Absolute stays accepted so
    // links already handed out keep resolving.
    if (!$request->hasValidRelativeSignature() && !$request->hasValidSignature()) {
        abort(401);
    }

    return app(SafeFileResponseService::class)->serve($path, basename($path));
})->where('path', '(.*)')->name('local.temp');

Route::get('caddy/ask-certificate/{secret?}', [\App\Http\Controllers\CaddyController::class, 'ask'])
    ->name('caddy.ask')
    ->middleware(\App\Http\Middleware\CaddyRequestMiddleware::class);
