<?php

namespace App\Service\AI;

/**
 * Formy — read the text out of a legacy binary Word document (.doc).
 *
 * Written because organisations migrating a form library rarely have one clean
 * format. A registry built up over two decades is part PDF, part .docx, and a
 * stubborn remainder of .doc — and telling somebody to open several hundred
 * files and press "Save As" is not an answer, it is the work we were asked to
 * remove.
 *
 * Only text is recovered, which is all the document reader needs: the AI is
 * shown the prose of the form and infers the fields from it. Layout, styling,
 * tables and images are deliberately dropped.
 *
 * Two formats live behind the same extension and both are handled:
 *
 *  - Word 97 and later store text in *pieces* listed by a piece table, held in
 *    a second stream alongside the document. Pieces are either UTF-16 or a
 *    byte-packed Latin-1; the flag that distinguishes them is folded into the
 *    file offset, which is why the offset is masked before it is used.
 *  - Word 6 and 95 store one contiguous run of byte-packed text, which is read
 *    directly when no piece table is present.
 *
 * Hebrew arrives intact because it cannot be byte-packed: anything outside
 * Latin-1 is stored as UTF-16 by the writer, so the text of an Israeli
 * government form takes the wide path and survives unchanged.
 */
class DocTextExtractor
{
    public const MIME = 'application/msword';

    /** Matches {@see DocxTextExtractor} so one document cannot cost more than another. */
    public const MAX_CHARACTERS = 120_000;

    /** Compound File Binary signature — the same container Excel .xls uses. */
    private const SIGNATURE = "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1";

    /** Sector chain terminators. */
    private const END_OF_CHAIN = 0xFFFFFFFE;

    private const FREE_SECTOR = 0xFFFFFFFF;

    /** Directory entry types. */
    private const TYPE_STREAM = 2;

    private const TYPE_ROOT = 5;

    /** Word's magic number, at the head of the document stream. */
    private const WORD_IDENT = 0xA5EC;

    /** Set in the FIB flags when the piece table lives in `1Table` rather than `0Table`. */
    private const FLAG_WHICH_TABLE_STREAM = 0x0200;

    /** Set in a piece offset when its text is byte-packed rather than UTF-16. */
    private const PIECE_COMPRESSED = 0x40000000;

    public static function handles(?string $mimeType, ?string $fileName = null): bool
    {
        if (is_string($fileName) && preg_match('/\.doc$/i', $fileName) === 1) {
            return true;
        }

        return in_array($mimeType, [self::MIME, 'application/vnd.ms-office'], true);
    }

    /**
     * Is this really a Word document?
     *
     * Asked by opening the container and looking for the document stream, for
     * the same reason .docx is checked by opening the archive: the extension is
     * a claim, and `.doc` is a container format shared with other Office
     * applications, so an Excel workbook renamed to .doc would otherwise get as
     * far as the extractor before anyone noticed.
     */
    public static function isWordDocument(string $path): bool
    {
        try {
            $contents = @file_get_contents($path);

            if ($contents === false) {
                return false;
            }

            return (new self())->documentStream($contents) !== null;
        } catch (\Throwable) {
            return false;
        }
    }

    /**
     * Plain text of the document, or null when it cannot be read.
     *
     * Null rather than an exception: an unreadable legacy file is an ordinary
     * outcome the caller turns into a message, not an error worth a stack trace.
     */
    public function extract(string $contents): ?string
    {
        try {
            $document = $this->documentStream($contents);

            if ($document === null) {
                return null;
            }

            $text = $this->textFromDocument($contents, $document);

            if ($text === null) {
                return null;
            }

            $text = $this->tidy($text);

            return $text === '' ? null : $text;
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * The WordDocument stream, with the directory kept alongside it so the
     * table stream can be found afterwards without re-parsing the container.
     *
     * @return array{contents:string, directory:array<string, array{start:int,size:int,type:int}>, header:array}|null
     */
    private function documentStream(string $contents): ?array
    {
        if (strlen($contents) < 512 || ! str_starts_with($contents, self::SIGNATURE)) {
            return null;
        }

        $header = $this->header($contents);

        if ($header === null) {
            return null;
        }

        $directory = $this->directory($contents, $header);

        if (! isset($directory['worddocument'])) {
            return null;
        }

        $stream = $this->streamContents($contents, $header, $directory, 'worddocument');

        if ($stream === null || strlen($stream) < 512) {
            return null;
        }

        // The magic number is checked last. A file can carry a stream by that
        // name and still not be a Word document — an Office container written
        // by something else entirely — and the FIB is what settles it.
        if ($this->uint16($stream, 0) !== self::WORD_IDENT) {
            return null;
        }

        return ['contents' => $stream, 'directory' => $directory, 'header' => $header];
    }

    /** @return array|null */
    private function header(string $contents): ?array
    {
        $sectorShift = $this->uint16($contents, 0x1E);
        $miniSectorShift = $this->uint16($contents, 0x20);

        // Only the two shifts the format actually uses are accepted. A file
        // claiming anything else is malformed, and guessing at it would mean
        // computing sector offsets from a number an attacker chose.
        if (! in_array($sectorShift, [9, 12], true) || $miniSectorShift !== 6) {
            return null;
        }

        return [
            'sector_size' => 1 << $sectorShift,
            'mini_sector_size' => 1 << $miniSectorShift,
            'directory_start' => $this->uint32($contents, 0x30),
            'mini_cutoff' => $this->uint32($contents, 0x38),
            'mini_fat_start' => $this->uint32($contents, 0x3C),
            'difat_start' => $this->uint32($contents, 0x44),
            'fat_sector_count' => $this->uint32($contents, 0x2C),
        ];
    }

    /**
     * The file allocation table: for each sector, the sector that follows it.
     *
     * @return array<int, int>
     */
    private function fat(string $contents, array $header): array
    {
        $sectorSize = $header['sector_size'];
        $entriesPerSector = intdiv($sectorSize, 4);

        // The first 109 FAT sector numbers are in the header itself; the rest
        // are chained through DIFAT sectors.
        $fatSectors = [];

        for ($i = 0; $i < 109; $i++) {
            $sector = $this->uint32($contents, 0x4C + ($i * 4));

            if ($sector === self::FREE_SECTOR || $sector >= self::END_OF_CHAIN) {
                break;
            }

            $fatSectors[] = $sector;
        }

        $difat = $header['difat_start'];
        $guard = 0;

        while ($difat !== self::FREE_SECTOR && $difat < self::END_OF_CHAIN && $guard++ < 4096) {
            $offset = $this->sectorOffset($difat, $sectorSize);

            if ($offset + $sectorSize > strlen($contents)) {
                break;
            }

            for ($i = 0; $i < $entriesPerSector - 1; $i++) {
                $sector = $this->uint32($contents, $offset + ($i * 4));

                if ($sector === self::FREE_SECTOR || $sector >= self::END_OF_CHAIN) {
                    continue;
                }

                $fatSectors[] = $sector;
            }

            $difat = $this->uint32($contents, $offset + (($entriesPerSector - 1) * 4));
        }

        $fat = [];

        foreach ($fatSectors as $sector) {
            $offset = $this->sectorOffset($sector, $sectorSize);

            if ($offset + $sectorSize > strlen($contents)) {
                continue;
            }

            for ($i = 0; $i < $entriesPerSector; $i++) {
                $fat[] = $this->uint32($contents, $offset + ($i * 4));
            }
        }

        return $fat;
    }

    /**
     * Directory entries, keyed by lowercased name.
     *
     * @return array<string, array{start:int,size:int,type:int}>
     */
    private function directory(string $contents, array $header): array
    {
        $sectorSize = $header['sector_size'];
        $fat = $this->fat($contents, $header);
        $sectors = $this->chain($fat, $header['directory_start']);

        $entries = [];
        $perSector = intdiv($sectorSize, 128);

        foreach ($sectors as $sector) {
            $base = $this->sectorOffset($sector, $sectorSize);

            for ($i = 0; $i < $perSector; $i++) {
                $offset = $base + ($i * 128);

                if ($offset + 128 > strlen($contents)) {
                    break 2;
                }

                $type = ord($contents[$offset + 0x42]);

                if ($type !== self::TYPE_STREAM && $type !== self::TYPE_ROOT) {
                    continue;
                }

                $nameLength = $this->uint16($contents, $offset + 0x40);

                if ($nameLength < 2 || $nameLength > 64) {
                    continue;
                }

                // Names are UTF-16LE and include a terminating null, which the
                // declared length counts.
                $name = substr($contents, $offset, $nameLength - 2);
                $name = (string) mb_convert_encoding($name, 'UTF-8', 'UTF-16LE');
                $key = mb_strtolower(trim($name), 'UTF-8');

                if ($key === '') {
                    continue;
                }

                $entries[$key] = [
                    'start' => $this->uint32($contents, $offset + 0x74),
                    'size' => $this->uint32($contents, $offset + 0x78),
                    'type' => $type,
                ];

                if ($type === self::TYPE_ROOT) {
                    $entries['__root__'] = $entries[$key];
                }
            }
        }

        return $entries;
    }

    /**
     * Follow a sector chain, refusing to loop.
     *
     * @return array<int, int>
     */
    private function chain(array $fat, int $start): array
    {
        $sectors = [];
        $seen = [];
        $sector = $start;

        while ($sector < self::END_OF_CHAIN && isset($fat[$sector])) {
            if (isset($seen[$sector])) {
                break;
            }

            $seen[$sector] = true;
            $sectors[] = $sector;
            $sector = $fat[$sector];
        }

        return $sectors;
    }

    /**
     * Assemble one named stream.
     *
     * Small streams are not stored in sectors of their own but packed into the
     * root entry's stream and indexed by a second, finer allocation table —
     * which is why a short table stream needs the mini path or it reads as
     * whatever happened to be nearby on disk.
     */
    private function streamContents(string $contents, array $header, array $directory, string $name): ?string
    {
        if (! isset($directory[$name])) {
            return null;
        }

        $entry = $directory[$name];
        $size = $entry['size'];

        if ($size <= 0) {
            return '';
        }

        if ($size >= $header['mini_cutoff']) {
            $fat = $this->fat($contents, $header);

            return $this->assemble($contents, $this->chain($fat, $entry['start']), $header['sector_size'], $size);
        }

        $root = $directory['__root__'] ?? null;

        if ($root === null) {
            return null;
        }

        $fat = $this->fat($contents, $header);
        $miniStream = $this->assemble(
            $contents,
            $this->chain($fat, $root['start']),
            $header['sector_size'],
            $root['size']
        );

        $miniFat = $this->miniFat($contents, $header, $fat);
        $sectors = $this->chain($miniFat, $entry['start']);

        return $this->assemble($miniStream, $sectors, $header['mini_sector_size'], $size, withHeader: false);
    }

    /** @return array<int, int> */
    private function miniFat(string $contents, array $header, array $fat): array
    {
        $sectorSize = $header['sector_size'];
        $entriesPerSector = intdiv($sectorSize, 4);
        $miniFat = [];

        foreach ($this->chain($fat, $header['mini_fat_start']) as $sector) {
            $offset = $this->sectorOffset($sector, $sectorSize);

            if ($offset + $sectorSize > strlen($contents)) {
                break;
            }

            for ($i = 0; $i < $entriesPerSector; $i++) {
                $miniFat[] = $this->uint32($contents, $offset + ($i * 4));
            }
        }

        return $miniFat;
    }

    private function assemble(
        string $contents,
        array $sectors,
        int $sectorSize,
        int $size,
        bool $withHeader = true
    ): string {
        $out = '';

        foreach ($sectors as $sector) {
            $offset = $withHeader ? $this->sectorOffset($sector, $sectorSize) : $sector * $sectorSize;

            if ($offset < 0 || $offset >= strlen($contents)) {
                break;
            }

            $out .= substr($contents, $offset, $sectorSize);

            if (strlen($out) >= $size) {
                break;
            }
        }

        return substr($out, 0, $size);
    }

    private function sectorOffset(int $sector, int $sectorSize): int
    {
        return 512 + ($sector * $sectorSize);
    }

    /**
     * Walk the piece table and concatenate the text it points at.
     */
    private function textFromDocument(string $contents, array $document): ?string
    {
        $stream = $document['contents'];

        $flags = $this->uint16($stream, 0x0A);
        $tableName = ($flags & self::FLAG_WHICH_TABLE_STREAM) ? '1table' : '0table';

        $fcClx = $this->uint32($stream, 0x01A2);
        $lcbClx = $this->uint32($stream, 0x01A6);

        $table = $this->streamContents($contents, $document['header'], $document['directory'], $tableName);

        if ($table === null || $lcbClx === 0 || $fcClx + $lcbClx > strlen($table)) {
            // Word 6/95, or a file whose piece table is unusable. The text is
            // one contiguous byte-packed run bounded by fcMin and fcMac.
            return $this->contiguousText($stream);
        }

        $clx = substr($table, $fcClx, $lcbClx);
        $pieceTable = $this->pieceTable($clx);

        if ($pieceTable === null) {
            return $this->contiguousText($stream);
        }

        return $this->textFromPieces($stream, $pieceTable);
    }

    /**
     * Find the piece table inside the CLX.
     *
     * The CLX is a sequence of entries: formatting runs, which are skipped, and
     * exactly one piece table, which is what we are after.
     */
    private function pieceTable(string $clx): ?string
    {
        $offset = 0;
        $length = strlen($clx);

        while ($offset < $length) {
            $kind = ord($clx[$offset]);

            if ($kind === 0x01) {
                // A formatting run: two bytes of length, then that many bytes.
                if ($offset + 3 > $length) {
                    return null;
                }

                $size = $this->uint16($clx, $offset + 1);
                $offset += 3 + $size;

                continue;
            }

            if ($kind === 0x02) {
                if ($offset + 5 > $length) {
                    return null;
                }

                $size = $this->uint32($clx, $offset + 1);
                $table = substr($clx, $offset + 5, $size);

                return strlen($table) === $size ? $table : null;
            }

            return null;
        }

        return null;
    }

    /**
     * Concatenate the text of every piece.
     *
     * The table is a run of character positions followed by a run of piece
     * descriptors, one fewer than the positions — the positions are the
     * boundaries, so n pieces need n+1 of them.
     */
    private function textFromPieces(string $stream, string $table): ?string
    {
        $pieceCount = intdiv(strlen($table) - 4, 12);

        if ($pieceCount < 1) {
            return null;
        }

        $positions = [];

        for ($i = 0; $i <= $pieceCount; $i++) {
            $positions[] = $this->uint32($table, $i * 4);
        }

        $descriptorBase = ($pieceCount + 1) * 4;
        $text = '';

        for ($i = 0; $i < $pieceCount; $i++) {
            $descriptor = $descriptorBase + ($i * 8);
            $fc = $this->uint32($table, $descriptor + 2);

            $characters = $positions[$i + 1] - $positions[$i];

            if ($characters <= 0) {
                continue;
            }

            if ($fc & self::PIECE_COMPRESSED) {
                // Byte-packed: the flag is cleared and the offset halved, which
                // is how the format squeezes a byte offset into a field that
                // otherwise counts UTF-16 code units.
                $offset = intdiv($fc & ~self::PIECE_COMPRESSED, 2);
                $raw = substr($stream, $offset, $characters);
                $piece = $this->fromLatin1($raw);
            } else {
                $raw = substr($stream, $fc, $characters * 2);
                $piece = (string) mb_convert_encoding($raw, 'UTF-8', 'UTF-16LE');
            }

            $text .= $piece;

            if (mb_strlen($text, 'UTF-8') > self::MAX_CHARACTERS) {
                break;
            }
        }

        return $text;
    }

    /**
     * Word 6/95 fallback: one byte-packed run between fcMin and fcMac.
     */
    private function contiguousText(string $stream): ?string
    {
        $fcMin = $this->uint32($stream, 0x18);
        $fcMac = $this->uint32($stream, 0x1C);

        if ($fcMac <= $fcMin || $fcMin >= strlen($stream)) {
            return null;
        }

        $raw = substr($stream, $fcMin, min($fcMac - $fcMin, self::MAX_CHARACTERS));

        return $this->fromLatin1($raw);
    }

    /**
     * Byte-packed Word text is Latin-1 with a handful of typographic characters
     * mapped into the 0x80-0x9F range, exactly as in Windows-1252.
     */
    private function fromLatin1(string $raw): string
    {
        $converted = @mb_convert_encoding($raw, 'UTF-8', 'Windows-1252');

        return is_string($converted) ? $converted : '';
    }

    /**
     * Turn Word's control characters into whitespace and collapse the result.
     *
     * Field instructions are dropped and field results kept: a document that
     * prints a page number should contribute the number, not the codes that
     * produced it.
     */
    private function tidy(string $text): string
    {
        // Between "field begin" and "field separator" is the instruction.
        $text = (string) preg_replace('/\x13[^\x14\x15]*\x14?/u', '', $text);

        $text = strtr($text, [
            "\x07" => "\t",   // end of a table cell
            "\x0B" => "\n",   // line break
            "\x0C" => "\n\n", // page break
            "\x0D" => "\n",   // end of a paragraph
            "\x1E" => '-',    // non-breaking hyphen
            "\x1F" => '',     // optional hyphen
            "\x15" => '',     // field end
            "\x01" => '',     // embedded object
            "\x08" => '',     // drawn object
            "\xC2\xA0" => ' ', // non-breaking space
        ]);

        // Anything else below space is structure we have no use for.
        $text = (string) preg_replace('/[\x00-\x08\x0E-\x1F]/u', '', $text);

        // Spaces and tabs are collapsed separately: a tab here is a table cell
        // boundary recovered from a cell mark, and folding it into a space
        // would turn a two-column row of labels into one run-on line.
        $text = (string) preg_replace('/ {2,}/u', ' ', $text);
        $text = (string) preg_replace('/\t{2,}/u', "\t", $text);
        $text = (string) preg_replace('/\n{3,}/u', "\n\n", $text);
        $text = (string) preg_replace('/^[ \t]+|[ \t]+$/mu', '', $text);

        $text = trim($text);

        if (mb_strlen($text, 'UTF-8') > self::MAX_CHARACTERS) {
            $text = mb_substr($text, 0, self::MAX_CHARACTERS, 'UTF-8');
        }

        return $text;
    }

    private function uint16(string $data, int $offset): int
    {
        if ($offset + 2 > strlen($data) || $offset < 0) {
            return 0;
        }

        return unpack('v', substr($data, $offset, 2))[1];
    }

    private function uint32(string $data, int $offset): int
    {
        if ($offset + 4 > strlen($data) || $offset < 0) {
            return 0;
        }

        return unpack('V', substr($data, $offset, 4))[1];
    }
}
