<?php

namespace App\Services\Evidence\Rendering;

use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Processing\StagedObjectReader;
use App\Services\Pdf\PdfDriver;

final class CompletionCertificateRenderer
{
    public function __construct(private readonly PdfDriver $pdf, private readonly StagedObjectReader $objects)
    {
    }

    public function render(EvidenceRequest $request): string
    {
        if ($request->profile !== EvidenceRequest::PROFILE_PROTECTED || $request->status !== EvidenceRequest::STATUS_COMPLETED) {
            throw new \LogicException('A protected completion certificate requires completed protected evidence.');
        }

        $request->loadMissing('objects');
        $approval = $this->objects->roleObject($request, 'approval_input');
        $consent = $this->objects->roleObject($request, 'consent_event');
        $html = view('evidence.completion-certificate', [
            'request' => $request,
            'approval' => $approval,
            'consent' => $consent,
            'verification' => self::verificationLine(is_array($consent['verification'] ?? null) ? $consent['verification'] : []),
            'levelHe' => 'תיעוד מוגן',
            'levelEn' => 'Protected evidence',
            'descriptionHe' => 'התיעוד נחתם בחותמת הארגונית של Formy במפתחות המוחזקים ברכיבי אבטחת חומרה (HSM) בשירות AWS בישראל, נשמר באחסון לכתיבה בלבד, וניתן לבדוק אותו גם ללא חיבור לרשת.',
            'descriptionEn' => "The evidence was sealed with Formy's organizational keys held in hardware security modules in AWS Israel, stored in write-once storage, and can be checked offline.",
        ])->render();

        return $this->pdf->htmlToPdf($html);
    }

    /**
     * How the certificate words the code check that was recorded, in both
     * languages, with the masked address or number it went to.
     *
     * Every channel a code can travel over gets its own sentence. The old
     * template knew only email and printed the raw word "none" for anything
     * else, so a code confirmed by text message read as no check at all.
     * A missing record is said in words too, rather than as a bare token.
     *
     * @param  array<string, mixed>  $verification  The sealed `verification` object.
     * @return array{he: string, en: string, destination: ?string}
     */
    public static function verificationLine(array $verification): array
    {
        $channel = is_string($verification['channel'] ?? null) ? $verification['channel'] : 'none';
        $destination = null;
        foreach (['email_masked', 'phone_masked', 'destination'] as $key) {
            if (is_string($verification[$key] ?? null) && trim($verification[$key]) !== '') {
                $destination = trim($verification[$key]);
                break;
            }
        }

        return match ($channel) {
            'email_otp' => [
                'he' => 'הגישה לכתובת הדוא״ל אומתה בקוד חד-פעמי',
                'en' => 'email access verified by a one-time code',
                'destination' => $destination,
            ],
            'sms_otp' => [
                'he' => 'הגישה למספר הטלפון אומתה בקוד חד-פעמי שנשלח ב-SMS',
                'en' => 'phone access verified by a one-time code sent by SMS',
                'destination' => $destination,
            ],
            'whatsapp_otp' => [
                'he' => 'הגישה למספר הטלפון אומתה בקוד חד-פעמי שנשלח בוואטסאפ',
                'en' => 'phone access verified by a one-time code sent on WhatsApp',
                'destination' => $destination,
            ],
            default => [
                'he' => 'לא תועד אימות בקוד חד-פעמי',
                'en' => 'no one-time code verification recorded',
                'destination' => null,
            ],
        };
    }
}
