<?php

declare(strict_types=1);

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Models\Forms\Form;
use App\Service\Storage\ContentDispositionBuilder;
use App\Services\Pdf\DocumentPdfGateway;
use App\Services\Pdf\FormDocumentTemplate;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

final class FormDocumentTemplateController extends Controller
{
    public function store(Request $request, Form $form, DocumentPdfGateway $gateway)
    {
        $this->authorize('update', $form);
        FormDocumentTemplate::assertAvailable();
        $request->validate([
            'source_pdf' => ['required', 'file', 'mimes:pdf', 'max:10240'],
            'revision_hash' => ['nullable', 'string', 'size:64'],
        ]);

        $file = $request->file('source_pdf');
        $bytes = $file->get();
        try {
            $pages = $gateway->inspect((int) $form->id, $bytes);
        } catch (RuntimeException $exception) {
            Log::error('Original PDF inspection failed', ['form_id' => $form->id, 'error' => $exception->getMessage()]);

            return $this->error(['message' => trans('document_signing.unavailable')], 502);
        }

        $saved = DB::transaction(function () use ($form, $request, $file, $bytes, $pages) {
            $locked = Form::lockForUpdate()->findOrFail($form->id);
            $this->authorize('update', $locked);
            if ($locked->document_template !== null) {
                FormDocumentTemplate::assertCurrentHash($locked, $request->input('revision_hash'));
            }
            app(\App\Service\Forms\FormVersionSnapshotter::class)->snapshot($locked, $request->user()?->id);
            $template = FormDocumentTemplate::store($locked, $bytes, $file->getClientOriginalName(), $pages);
            $locked->forceFill([
                'document_template' => $template,
                'presentation_style' => 'classic',
                'pdf_settings' => array_merge($locked->pdf_settings ?? [], ['enabled' => true]),
            ])->save();

            return $locked;
        });

        return $this->success([
            'document_template' => FormDocumentTemplate::descriptor($saved),
            'presentation_style' => $saved->presentation_style,
            'pdf_settings' => $saved->pdf_settings,
        ]);
    }

    public function update(Request $request, Form $form)
    {
        $this->authorize('update', $form);
        $request->validate([
            'revision_hash' => ['required', 'string', 'size:64'],
            'zones' => ['present', 'array', 'max:200'],
        ]);

        $saved = DB::transaction(function () use ($form, $request) {
            $locked = Form::lockForUpdate()->findOrFail($form->id);
            $this->authorize('update', $locked);
            abort_if($locked->document_template === null, 404);
            FormDocumentTemplate::assertCurrentHash($locked, $request->input('revision_hash'));
            $template = $locked->document_template;
            $template['zones'] = FormDocumentTemplate::validateZones(
                $request->input('zones'),
                $locked->properties ?? [],
                $template['pages'],
            );
            app(\App\Service\Forms\FormVersionSnapshotter::class)->snapshot($locked, $request->user()?->id);
            $locked->forceFill(['document_template' => $template])->save();

            return $locked;
        });

        return $this->success(['document_template' => FormDocumentTemplate::descriptor($saved)]);
    }

    public function destroy(Request $request, Form $form)
    {
        $this->authorize('update', $form);
        $request->validate(['revision_hash' => ['required', 'string', 'size:64']]);
        DB::transaction(function () use ($form, $request) {
            $locked = Form::lockForUpdate()->findOrFail($form->id);
            $this->authorize('update', $locked);
            FormDocumentTemplate::assertCurrentHash($locked, $request->input('revision_hash'));
            app(\App\Service\Forms\FormVersionSnapshotter::class)->snapshot($locked, $request->user()?->id);
            // Existing signed snapshots still reference the immutable source.
            $locked->forceFill(['document_template' => null])->save();
        });

        return $this->success(['document_template' => null]);
    }

    public function source(Request $request, Form $form, string $source)
    {
        $validated = $request->validate([
            'digest' => ['required', 'regex:/\A[a-f0-9]{64}\z/'],
            'disk' => ['required', 'string'],
            'filename' => ['required', 'string', 'max:200'],
        ]);
        abort_unless(array_key_exists($validated['disk'], config('filesystems.disks', [])), 404);
        $storage = Storage::disk($validated['disk']);
        $path = FormDocumentTemplate::path((int) $form->id, $source);
        abort_unless($storage->exists($path), 404, trans('document_signing.missing'));
        $bytes = $storage->get($path);
        if (! is_string($bytes) || ! hash_equals($validated['digest'], hash('sha256', $bytes))) {
            Log::error('Original PDF integrity failure', ['form_id' => $form->id, 'source_id' => $source]);
            abort(409, trans('document_signing.integrity_failed'));
        }

        return response($bytes, 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => ContentDispositionBuilder::attachment($validated['filename']),
            'Cache-Control' => 'private, max-age=0, no-store',
            'X-Content-Type-Options' => 'nosniff',
            'Referrer-Policy' => 'no-referrer',
        ]);
    }
}
