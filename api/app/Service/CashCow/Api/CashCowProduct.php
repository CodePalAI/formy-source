<?php

namespace App\Service\CashCow\Api;

/** A product as the pickers show it: CashCow's id, its name, and where it lives. */
final class CashCowProduct
{
    public function __construct(
        public readonly string $id,
        public readonly string $name,
        public readonly ?string $sku,
        public readonly ?string $url,
        public readonly ?string $image,
    ) {}

    /** @param array<string,mixed> $row */
    public static function fromResponse(array $row): ?self
    {
        $id = $row['id'] ?? $row['Id'] ?? null;
        $name = $row['title'] ?? $row['Title'] ?? $row['name'] ?? $row['Name'] ?? null;

        if ((! is_int($id) && ! is_string($id)) || preg_match('/^\d{1,12}$/', (string) $id) !== 1 || ! is_string($name) || trim($name) === '') {
            return null;
        }

        $image = $row['images']['primary'] ?? $row['image'] ?? null;
        $url = $row['url'] ?? null;

        return new self(
            id: (string) $id,
            name: mb_substr(trim(strip_tags($name)), 0, 190),
            sku: is_string($row['sku'] ?? null) ? mb_substr($row['sku'], 0, 64) : null,
            url: is_string($url) && preg_match('#^https?://#i', $url) ? $url : null,
            image: is_string($image) && preg_match('#^https://#i', $image) ? $image : null,
        );
    }

    /** @return array{id:string,name:string,sku:?string,url:?string,image:?string} */
    public function toArray(): array
    {
        return ['id' => $this->id, 'name' => $this->name, 'sku' => $this->sku, 'url' => $this->url, 'image' => $this->image];
    }
}
