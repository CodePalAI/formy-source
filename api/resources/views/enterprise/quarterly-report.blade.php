@php
    $n = static fn ($value) => $value === null ? '—' : \App\Service\Enterprise\EnterpriseAlerts::number($value);
    $ai = $data['ai'];
    $messages = $data['messages'];
    $hours = $data['hours'];
    $studio = $data['studio'];
    $responses = $data['responses'];
    $breakdowns = [
        'by_month' => 'ai_by_month',
        'by_user' => 'ai_by_user',
        'by_workspace' => 'ai_by_workspace',
        'by_operation' => 'ai_by_operation',
    ];
@endphp
{{-- Static and system-fonted, so it is print-ready as parsed. Without the flag, BrowsershotPdfDriver waits out every pagination timeout before printing. --}}
<!doctype html>
<html lang="he" dir="rtl" data-pdf-paginated="ready">
<head>
    <meta charset="utf-8">
    <title>{{ __('enterprise.report_doc.title') }} · {{ $data['customer'] }}</title>
    <style>
        @page { size: A4; margin: 16mm 14mm; }
        body { font-family: DejaVu Sans, Arial, sans-serif; color: #111827; font-size: 12px; line-height: 1.55; margin: 0; }
        h1 { font-size: 22px; margin: 0 0 2px; }
        h2 { font-size: 16px; margin: 24px 0 6px; padding-bottom: 4px; border-bottom: 2px solid #e5e7eb; page-break-after: avoid; }
        h3 { font-size: 13px; margin: 12px 0 4px; page-break-after: avoid; }
        p { margin: 4px 0; }
        .muted { color: #4b5563; }
        table { width: 100%; border-collapse: collapse; margin: 6px 0 10px; }
        tr { page-break-inside: avoid; }
        th, td { border: 1px solid #e5e7eb; padding: 5px 7px; text-align: start; vertical-align: top; overflow-wrap: anywhere; }
        thead th { background: #f3f4f6; }
        .kv th { width: 45%; background: #f9fafb; font-weight: normal; color: #374151; }
        .nowrap { white-space: nowrap; }
        .over { color: #b91c1c; font-weight: bold; }
        tfoot td { font-weight: bold; background: #f9fafb; }
    </style>
</head>
<body>
    <h1>{{ __('enterprise.report_doc.title') }}</h1>
    <p class="muted">
        <bdi>{{ $data['customer'] }}</bdi> ·
        {{ __('enterprise.report_doc.quarter_label', ['year' => $data['year'], 'quarter' => $data['quarter']]) }} ·
        <bdi>{{ $data['period'] }}</bdi>
    </p>
    <p>{{ __('enterprise.report_doc.intro') }}</p>

    <table class="kv">
        <tr><th>{{ __('enterprise.report_doc.customer') }}</th><td><bdi>{{ $data['customer'] }}</bdi></td></tr>
        @if ($data['quote_number'])
            <tr><th>{{ __('enterprise.report_doc.quote') }}</th><td><bdi>{{ $data['quote_number'] }}</bdi></td></tr>
        @endif
        <tr><th>{{ __('enterprise.report_doc.term') }}</th><td><bdi>{{ $data['term'] }}</bdi></td></tr>
        <tr><th>{{ __('enterprise.report_doc.period') }}</th><td><bdi>{{ $data['period'] }}</bdi></td></tr>
        <tr><th>{{ __('enterprise.report_doc.workspaces') }}</th><td>{{ $n($data['workspaces']) }}</td></tr>
        <tr><th>{{ __('enterprise.report_doc.generated_at') }}</th><td><bdi>{{ $data['generated_at'] }}</bdi></td></tr>
        <tr><th>{{ __('enterprise.report_doc.payment_terms') }}</th><td>{{ $data['payment_terms'] }}</td></tr>
    </table>

    @if ($ai)
        <h2>{{ __('enterprise.report_doc.ai_title') }}</h2>
        <table class="kv">
            <tr><th>{{ __('enterprise.report_doc.ai_used_quarter') }}</th><td>{{ $n($ai['used_quarter']) }}</td></tr>
            <tr><th>{{ __('enterprise.report_doc.ai_used_year') }}</th><td>{{ $n($ai['used_year']) }}</td></tr>
            <tr><th>{{ __('enterprise.report_doc.ai_limit') }}</th><td>{{ $n($ai['limit']) }}</td></tr>
            <tr><th>{{ __('enterprise.report_doc.ai_remaining') }}</th><td>{{ $n($ai['remaining']) }}</td></tr>
            @if ($ai['percent'] !== null)
                <tr><th>{{ __('enterprise.report_doc.percent') }}</th><td>{{ $n($ai['percent']) }}%</td></tr>
            @endif
        </table>
        <p class="muted">{{ __('enterprise.report_doc.ai_note', $data['weights']) }}</p>

        @if ($ai['used_quarter'] === 0)
            <p>{{ __('enterprise.report_doc.empty') }}</p>
        @else
            @foreach ($breakdowns as $key => $sheet)
                @if ($ai[$key] !== [])
                    <h3>{{ __('enterprise.report_doc.sheets.' . $sheet) }}</h3>
                    <table>
                        <thead>
                            <tr>
                                <th>{{ __('enterprise.report_doc.columns.' . $key) }}</th>
                                <th>{{ __('enterprise.report_doc.columns.units') }}</th>
                                <th>{{ __('enterprise.report_doc.columns.count') }}</th>
                            </tr>
                        </thead>
                        <tbody>
                            @foreach ($ai[$key] as $row)
                                <tr>
                                    <td><bdi>{{ $row['label'] }}</bdi></td>
                                    <td class="nowrap">{{ $n($row['units']) }}</td>
                                    <td class="nowrap">{{ $n($row['count']) }}</td>
                                </tr>
                            @endforeach
                        </tbody>
                    </table>
                @endif
            @endforeach
        @endif

        @if ($ai['grants'] !== [])
            <h3>{{ __('enterprise.report_doc.grants_title') }}</h3>
            <table>
                <thead>
                    <tr>
                        <th>{{ __('enterprise.report_doc.columns.date') }}</th>
                        <th>{{ __('enterprise.report_doc.columns.kind') }}</th>
                        <th>{{ __('enterprise.report_doc.columns.units') }}</th>
                        <th>{{ __('enterprise.report_doc.columns.price') }}</th>
                        <th>{{ __('enterprise.report_doc.columns.invoice_ref') }}</th>
                        <th>{{ __('enterprise.report_doc.columns.reason') }}</th>
                    </tr>
                </thead>
                <tbody>
                    @foreach ($ai['grants'] as $grant)
                        <tr>
                            <td class="nowrap"><bdi>{{ $grant['date'] }}</bdi></td>
                            <td>{{ $grant['kind'] }}</td>
                            <td class="nowrap"><bdi>{{ $n($grant['units']) }}</bdi></td>
                            <td class="nowrap"><bdi>{{ $grant['price'] ?? '—' }}</bdi></td>
                            <td><bdi>{{ $grant['invoice_ref'] ?? '—' }}</bdi></td>
                            <td>{{ $grant['reason'] ?? '—' }}</td>
                        </tr>
                    @endforeach
                </tbody>
            </table>
        @endif
    @endif

    @if ($messages)
        <h2>{{ __('enterprise.report_doc.messages_title') }}</h2>
        <table class="kv">
            <tr><th>{{ __('enterprise.report_doc.messages_used_quarter') }}</th><td>{{ $n($messages['used_quarter']) }}</td></tr>
            <tr><th>{{ __('enterprise.report_doc.messages_used_year') }}</th><td>{{ $n($messages['used_year']) }}</td></tr>
            <tr><th>{{ __('enterprise.report_doc.messages_limit') }}</th><td>{{ $n($messages['limit']) }}</td></tr>
            <tr><th>{{ __('enterprise.report_doc.messages_remaining') }}</th><td>{{ $n($messages['remaining']) }}</td></tr>
            @if ($messages['percent'] !== null)
                <tr><th>{{ __('enterprise.report_doc.percent') }}</th><td>{{ $n($messages['percent']) }}%</td></tr>
            @endif
        </table>
        @if ($messages['used_quarter'] === 0)
            <p>{{ __('enterprise.report_doc.empty') }}</p>
        @else
            @foreach (['by_channel', 'by_workspace', 'by_month'] as $key)
                @if ($messages[$key] !== [])
                    <table>
                        <thead>
                            <tr>
                                <th>{{ __('enterprise.report_doc.columns.' . $key) }}</th>
                                <th>{{ __('enterprise.report_doc.columns.count') }}</th>
                            </tr>
                        </thead>
                        <tbody>
                            @foreach ($messages[$key] as $row)
                                <tr>
                                    <td><bdi>{{ $row['label'] }}</bdi></td>
                                    <td class="nowrap">{{ $n($row['units']) }}</td>
                                </tr>
                            @endforeach
                        </tbody>
                    </table>
                @endif
            @endforeach
        @endif
    @endif

    <h2>{{ __('enterprise.report_doc.hours_title') }}</h2>
    <table class="kv">
        @if ($hours['bank_hours'] !== null)
            <tr><th>{{ __('enterprise.report_doc.hours_bank') }}</th><td>{{ $n($hours['bank_hours']) }}</td></tr>
        @endif
        <tr><th>{{ __('enterprise.report_doc.hours_used') }}</th><td>{{ $n($hours['used_hours']) }}</td></tr>
        @if ($hours['remaining_hours'] !== null)
            <tr><th>{{ __('enterprise.report_doc.hours_remaining') }}</th><td>{{ $n($hours['remaining_hours']) }}</td></tr>
        @endif
        @if ($hours['support_hours'] !== null)
            <tr><th>{{ __('enterprise.report_doc.support_bank') }}</th><td>{{ $n($hours['support_hours']) }}</td></tr>
            <tr><th>{{ __('enterprise.report_doc.support_used') }}</th><td>{{ $n($hours['support_used_hours']) }}</td></tr>
            <tr><th>{{ __('enterprise.report_doc.support_remaining') }}</th><td>{{ $n($hours['support_remaining_hours']) }}</td></tr>
            <tr><th>{{ __('enterprise.report_doc.support_committed') }}</th><td>{{ $n($hours['support_committed_hours']) }}</td></tr>
        @endif
        <tr><th>{{ __('enterprise.report_doc.hours_free') }}</th><td>{{ $n($hours['free_hours']) }}</td></tr>
        @if ($hours['overage_hours'] > 0)
            <tr><th>{{ __('enterprise.report_doc.hours_overage') }}</th><td>{{ $n($hours['overage_hours']) }}</td></tr>
            <tr><th>{{ __('enterprise.report_doc.hours_overage_amount') }}</th><td><bdi>{{ $hours['overage'] }}</bdi></td></tr>
        @endif
    </table>
    <p class="muted">{{ __('enterprise.report_doc.hours_note') }}</p>
    @if ($hours['by_category'] !== [])
        <h3>{{ __('enterprise.report_doc.hours_categories') }}</h3>
        <table>
            <thead>
                <tr>
                    <th>{{ __('enterprise.report_doc.columns.category') }}</th>
                    <th>{{ __('enterprise.report_doc.support_used') }}</th>
                    <th>{{ __('enterprise.report_doc.hours_used') }}</th>
                    <th>{{ __('enterprise.report_doc.hours_overage') }}</th>
                    <th>{{ __('enterprise.report_doc.hours_free') }}</th>
                </tr>
            </thead>
            <tbody>
                @foreach ($hours['by_category'] as $category => $row)
                    <tr>
                        <td>{{ __('enterprise.hours_categories.' . $category) }}</td>
                        <td>{{ $n($row['included_hours']) }}</td>
                        <td>{{ $n($row['bank_hours']) }}</td>
                        <td>{{ $n($row['overage_hours']) }}</td>
                        <td>{{ $n($row['free_hours']) }}</td>
                    </tr>
                @endforeach
            </tbody>
        </table>
    @endif
    @if ($hours['items'] === [])
        <p>{{ __('enterprise.report_doc.hours_empty') }}</p>
    @else
        <table>
            <thead>
                <tr>
                    <th>{{ __('enterprise.report_doc.columns.title') }}</th>
                    <th>{{ __('enterprise.report_doc.columns.category') }}</th>
                    <th>{{ __('enterprise.report_doc.columns.status') }}</th>
                    <th>{{ __('enterprise.report_doc.columns.estimate') }}</th>
                    <th>{{ __('enterprise.report_doc.columns.actual') }}</th>
                    <th>{{ __('enterprise.report_doc.columns.deducted') }}</th>
                    <th>{{ __('enterprise.report_doc.columns.approved') }}</th>
                    <th>{{ __('enterprise.report_doc.columns.completed') }}</th>
                    <th>{{ __('enterprise.report_doc.columns.approved_hours') }}</th>
                </tr>
            </thead>
            <tbody>
                @foreach ($hours['items'] as $item)
                    <tr>
                        <td>{{ $item['title'] }}</td>
                        <td>{{ $item['category'] }}</td>
                        <td>{{ $item['status'] }}</td>
                        <td class="nowrap">{{ $n($item['estimate']) }}</td>
                        <td class="nowrap">{{ $n($item['actual']) }}</td>
                        <td>{{ $item['deducted'] }}</td>
                        <td><bdi>{{ $item['approved'] !== '' ? $item['approved'] : '—' }}</bdi></td>
                        <td class="nowrap"><bdi>{{ $item['completed'] ?? '—' }}</bdi></td>
                        <td class="nowrap">{{ $n($item['approved_hours']) }}</td>
                    </tr>
                @endforeach
            </tbody>
        </table>
    @endif

    <h2>{{ __('enterprise.report_doc.studio_title') }}</h2>
    @if ($studio['rows'] === [])
        <p>{{ __('enterprise.report_doc.studio_empty') }}</p>
    @else
        <table>
            <thead>
                <tr>
                    <th>{{ __('enterprise.report_doc.columns.by_workspace') }}</th>
                    @foreach ($studioColumns as $column)
                        <th>{{ __('enterprise.report_doc.studio.' . $column) }}</th>
                    @endforeach
                </tr>
            </thead>
            <tbody>
                @foreach ($studio['rows'] as $row)
                    <tr>
                        <td><bdi>{{ $row['workspace'] }}</bdi></td>
                        @foreach ($studioColumns as $column)
                            <td class="nowrap">{{ $n($row[$column]) }}</td>
                        @endforeach
                    </tr>
                @endforeach
            </tbody>
            @if (count($studio['rows']) > 1)
                <tfoot>
                    <tr>
                        <td>{{ __('enterprise.report_doc.studio_total') }}</td>
                        @foreach ($studioColumns as $column)
                            <td class="nowrap">{{ $n($studio['totals'][$column]) }}</td>
                        @endforeach
                    </tr>
                </tfoot>
            @endif
        </table>
    @endif

    <h2>{{ __('enterprise.report_doc.responses_title') }}</h2>
    <table>
        <thead>
            <tr>
                <th>{{ __('enterprise.report_doc.columns.by_month') }}</th>
                <th>{{ __('enterprise.report_doc.columns.count') }}</th>
            </tr>
        </thead>
        <tbody>
            @foreach ($responses['months'] as $month)
                <tr>
                    <td class="nowrap"><bdi>{{ $month['month'] }}</bdi></td>
                    <td class="nowrap {{ $month['over'] ? 'over' : '' }}">{{ $n($month['count']) }}</td>
                </tr>
            @endforeach
        </tbody>
    </table>
    @if ($responses['threshold'] !== null)
        <p class="muted">{{ __('enterprise.report_doc.responses_note', ['threshold' => $n($responses['threshold'])]) }}</p>
    @endif
</body>
</html>
