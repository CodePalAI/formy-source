<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioChatMessage;
use App\Models\Studio\StudioDocument;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Str;
use InvalidArgumentException;
use PhpOffice\PhpSpreadsheet\Cell\DataType;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;

/**
 * An answer's forms as an Excel sheet ("ייצוא רשימה ל-Excel"): one row per
 * form, in the answer's order, with what the library knows of each and the
 * passage where the answer's words are. Code only: no model reads or writes
 * anything here.
 *
 * The forms come from an answer's turn (its forms, its query, its question as
 * the title), or from forms and a query the client sends for an answer it
 * worked out again without the model. Every cell is text, so nothing in a
 * title or a form can run as a formula.
 */
class StudioListExport
{
    /** The sheet's columns, in order (right to left). */
    public const COLUMNS = ['form_code', 'title', 'folder', 'format', 'version_label', 'language', 'snippet', 'link'];

    private const WIDTHS = ['form_code' => 12, 'title' => 48, 'folder' => 30, 'format' => 9, 'version_label' => 12, 'language' => 14, 'snippet' => 70, 'link' => 16];

    public function __construct(private StudioQuery $query, private StudioStorage $storage)
    {
    }

    /**
     * @param  array{turn_id?: ?string, document_ids?: ?list<string>, query?: ?array<string, mixed>, title_he?: ?string}  $input
     * @return array{url: string, expires_at: string, filename: string, count: int}
     */
    public function export(Workspace $workspace, ?User $user, array $input): array
    {
        [$ids, $dsl, $title] = $this->source($workspace, $input);

        $max = (int) config('studio.exports.max_documents', 2000);
        abort_if(count($ids) > $max, 422, trans('studio.export.too_many', ['count' => $max]));

        $documents = StudioDocument::forWorkspace($workspace)->whereIn('id', $ids)->whereNotNull('current_version_id')
            ->get(['id', 'title', 'form_code', 'folder', 'format', 'version_label', 'language'])
            ->keyBy(static fn (StudioDocument $document) => (string) $document->id);
        $rows = array_values(array_filter(array_map(static fn (string $id) => $documents[$id] ?? null, $ids)));
        abort_if($rows === [], 422, trans('studio.export.empty'));

        $snippets = [];
        if ($dsl !== null) {
            $found = $this->query->run($workspace->id, StudioDsl::toQuery($dsl), array_map(static fn (StudioDocument $document) => (string) $document->id, $rows), count($rows));
            foreach ($found['documents'] as $id => $document) {
                $snippets[(string) $id] = (string) ($document['snippets'][0]['text'] ?? '');
            }
        }

        $title = Str::limit(trim($title) !== '' ? trim($title) : trans('studio.export.list.title', [], 'he'), 300, '');
        $filename = self::filename($title);
        $path = $this->storage->listExportPath($workspace->id, (string) Str::uuid());
        $this->write($path, $title, $rows, $snippets, $workspace->id);

        StudioAudit::record(StudioAudit::EXPORTED, $workspace->id, $user, null, [
            'kind' => 'list',
            'count' => count($rows),
            'turn_id' => $input['turn_id'] ?? null,
        ]);

        return $this->storage->temporaryUrl($path, $filename, (int) config('studio.exports.link_ttl_minutes', 360)) + ['filename' => $filename, 'count' => count($rows)];
    }

    /**
     * The forms to list, the query whose passages they show, and the title.
     *
     * @return array{0: list<string>, 1: ?array<string, mixed>, 2: string}
     */
    private function source(Workspace $workspace, array $input): array
    {
        $title = (string) ($input['title_he'] ?? '');

        if (is_string($input['turn_id'] ?? null)) {
            $turn = StudioChatMessage::query()
                ->where('workspace_id', $workspace->id)
                ->where('role', StudioChatMessage::ROLE_ASSISTANT)
                ->where('status', 'done')
                ->whereKey($input['turn_id'])
                ->first();
            $payload = (array) ($turn?->payload ?? []);
            $ids = $payload['document_ids'] ?? array_column((array) ($payload['documents'] ?? []), 'id');
            abort_if($turn === null || ! is_array($ids), 404, trans('studio.export.list.turn_not_found'));

            return [
                self::ids($ids),
                is_array($payload['query'] ?? null) ? self::dsl($payload['query']) : null,
                $title !== '' ? $title : (string) ($payload['request'] ?? ''),
            ];
        }

        $dsl = is_array($input['query'] ?? null) ? self::dsl($input['query']) : null;
        if (is_array($input['document_ids'] ?? null)) {
            return [self::ids($input['document_ids']), $dsl, $title !== '' ? $title : ($dsl !== null ? StudioQuerySentence::interpretation($dsl) : '')];
        }
        abort_if($dsl === null, 422, trans('studio.export.empty'));

        $max = (int) config('studio.exports.max_documents', 2000);
        $found = $this->query->run($workspace->id, StudioDsl::toQuery($dsl));

        return [array_slice($found['ids'], 0, $max + 1), $dsl, $title !== '' ? $title : StudioQuerySentence::interpretation($dsl)];
    }

    /**
     * @param  list<StudioDocument>  $rows
     * @param  array<string, string>  $snippets
     */
    private function write(string $path, string $title, array $rows, array $snippets, int $workspaceId): void
    {
        $he = static fn (string $key, array $replace = []) => trans('studio.export.list.' . $key, $replace, 'he');
        $last = chr(ord('A') + count(self::COLUMNS) - 1);
        $spreadsheet = new Spreadsheet();
        $file = tempnam(sys_get_temp_dir(), 'studio-list-');

        try {
            $sheet = $spreadsheet->getActiveSheet();
            $sheet->setTitle($he('sheet'));
            $sheet->setRightToLeft(true);

            $sheet->setCellValueExplicit('A1', $title, DataType::TYPE_STRING);
            $sheet->mergeCells("A1:{$last}1");
            $sheet->getStyle('A1')->getFont()->setBold(true)->setSize(13);
            $sheet->setCellValueExplicit('A2', trans_choice('studio.export.list.count', count($rows), ['count' => count($rows), 'date' => now((string) config('studio.timezone', 'Asia/Jerusalem'))->format('d.m.Y')], 'he'), DataType::TYPE_STRING);
            $sheet->mergeCells("A2:{$last}2");
            $sheet->getStyle('A2')->getFont()->getColor()->setRGB('5B6472');

            foreach (self::COLUMNS as $index => $column) {
                $letter = chr(ord('A') + $index);
                $sheet->setCellValueExplicit("{$letter}3", $he('columns.' . $column), DataType::TYPE_STRING);
                $sheet->getColumnDimension($letter)->setWidth(self::WIDTHS[$column]);
            }
            $sheet->getStyle("A3:{$last}3")->getFont()->setBold(true);
            $sheet->getStyle("A3:{$last}3")->getFill()->setFillType('solid')->getStartColor()->setRGB('E8EEF5');

            foreach ($rows as $offset => $document) {
                $row = $offset + 4;
                $id = (string) $document->id;
                $values = [
                    'form_code' => (string) $document->form_code,
                    'title' => (string) $document->title,
                    'folder' => (string) $document->folder,
                    'format' => strtoupper((string) $document->format),
                    'version_label' => (string) $document->version_label,
                    'language' => $document->language !== null ? $he('languages.' . $document->language) : '',
                    'snippet' => $snippets[$id] ?? '',
                    'link' => $he('open'),
                ];
                foreach (self::COLUMNS as $index => $column) {
                    $sheet->setCellValueExplicit([$index + 1, $row], $values[$column], DataType::TYPE_STRING);
                }
                $link = $sheet->getCell([count(self::COLUMNS), $row]);
                $link->getHyperlink()->setUrl(front_url('/studio/documents/' . $id . '?workspace_id=' . $workspaceId));
                $link->getStyle()->getFont()->setUnderline(true)->getColor()->setRGB('1D4ED8');
            }

            $end = count($rows) + 3;
            $sheet->setAutoFilter("A3:{$last}{$end}");
            $sheet->freezePane('A4');
            $sheet->getStyle("A4:{$last}{$end}")->getAlignment()->setWrapText(true)->setVertical('top');

            $writer = new Xlsx($spreadsheet);
            $writer->setPreCalculateFormulas(false);
            $writer->save($file);

            $stream = fopen($file, 'rb');
            try {
                $this->storage->put($path, $stream);
            } finally {
                if (is_resource($stream)) {
                    fclose($stream);
                }
            }
        } finally {
            $spreadsheet->disconnectWorksheets();
            @unlink($file);
        }
    }

    /** The file's name, from the question: its words joined by "-", and the date. */
    public static function filename(string $title): string
    {
        $words = static fn (string $text) => trim(mb_substr(trim((string) preg_replace('/[^\p{L}\p{N}]+/u', '-', $text), '-'), 0, 60), '-');
        $base = $words($title);

        return ($base !== '' ? $base : $words(trans('studio.export.list.title', [], 'he'))) . '-' . now((string) config('studio.timezone', 'Asia/Jerusalem'))->format('Y-m-d') . '.xlsx';
    }

    /** @return list<string> */
    private static function ids(array $ids): array
    {
        return array_values(array_unique(array_filter(array_map('strval', $ids), static fn (string $id) => Str::isUuid($id))));
    }

    /** @return array<string, mixed> */
    private static function dsl(array $query): array
    {
        try {
            return StudioDsl::normalize($query);
        } catch (InvalidArgumentException $exception) {
            abort(422, trans('studio.chat.invalid_query'));
        }
    }
}
