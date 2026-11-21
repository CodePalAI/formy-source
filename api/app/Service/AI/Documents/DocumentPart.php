<?php

namespace App\Service\AI\Documents;

/**
 * A run of consecutive units read in one model call.
 *
 * Parts never overlap and, between them, hold every unit of the plan in
 * document order - so concatenating what each part transcribed, in order,
 * gives the whole document.
 */
final class DocumentPart
{
    /**
     * @param  list<DocumentUnit>  $units
     * @param  int  $position  index of the part's first unit in the plan
     * @param  bool  $first  whether the part opens the document, and so owns its title and settings
     */
    public function __construct(
        public readonly array $units,
        public readonly int $position,
        public readonly bool $first,
    ) {
    }

    public function weight(): int
    {
        return array_sum(array_map(static fn (DocumentUnit $unit) => $unit->weight(), $this->units));
    }

    /**
     * The part's units, coalesced into runs of one attachment and one kind.
     *
     * @return list<array{attachment: int, kind: string, from: int, to: int, of: int, reason: ?string}>
     */
    public function spans(): array
    {
        $spans = [];

        foreach ($this->units as $unit) {
            $last = $spans === [] ? null : $spans[count($spans) - 1];

            if (
                $last !== null
                && $unit->isCut()
                && $last['attachment'] === $unit->attachment
                && $last['kind'] === $unit->kind
                && $last['to'] + 1 === $unit->number
            ) {
                $spans[count($spans) - 1]['to'] = $unit->number;

                continue;
            }

            $spans[] = [
                'attachment' => $unit->attachment,
                'kind' => $unit->kind,
                'from' => $unit->number,
                'to' => $unit->number,
                'of' => $unit->of,
                'reason' => $unit->reason,
            ];
        }

        return $spans;
    }

    /**
     * The part cut in two, by weight, for a second attempt at less.
     *
     * @return list<self> empty when the part cannot be made any smaller
     */
    public function halves(): array
    {
        if ($this->weight() < 2) {
            return [];
        }

        $target = intdiv($this->weight(), 2);
        $carried = 0;
        $cut = 0;

        foreach ($this->units as $index => $unit) {
            if ($carried >= $target && $unit->weight() > 0) {
                $cut = $index;

                break;
            }

            $carried += $unit->weight();
        }

        if ($cut === 0) {
            return [];
        }

        return [
            new self(array_slice($this->units, 0, $cut), $this->position, $this->first),
            new self(array_slice($this->units, $cut), $this->position + $cut, false),
        ];
    }
}
