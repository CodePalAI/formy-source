<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Models\AnnualReport\AnnualReportRequest;
use App\Models\Forms\Form;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * An annual report's form is reachable only through its signing link.
 *
 * The form is public (that is what lets the ordinary response pipeline accept
 * the signature), so without this its slug would serve the report's field
 * definitions and a signed link to the PDF to anyone — before any code was
 * entered. Every public `forms/{form}/…` endpoint therefore answers 404 for
 * it, exactly as for a form that does not exist; the signer's own endpoints
 * (AnnualReportSigningController) release the document only after
 * verification.
 */
final class SealAnnualReportForms
{
    public function handle(Request $request, Closure $next): Response
    {
        $form = $request->route('form');
        $formId = match (true) {
            $form instanceof Form => (int) $form->id,
            is_numeric($form) => (int) $form,
            is_string($form) && $form !== '' => (int) Form::query()->where('slug', $form)->value('id'),
            default => 0,
        };

        if ($formId > 0 && AnnualReportRequest::query()->where('form_id', $formId)->exists()) {
            abort(404, trans('messages.public_form.not_found'));
        }

        return $next($request);
    }
}
