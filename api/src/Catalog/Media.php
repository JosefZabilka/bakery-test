<?php

declare(strict_types=1);

namespace Bakery\Catalog;

/** Where product photos live on disk and how clients load them (/media/…, proxied by the Vite dev servers). */
final class Media
{
    public function __construct(public readonly string $dir, private readonly string $url) {}

    public function url(string $relative): string
    {
        return rtrim($this->url, '/') . '/' . ltrim($relative, '/');
    }

    /**
     * Photo object for the API: uploaded photos have AVIF/WebP/JPEG at 600 and 1200 px (4:3);
     * seeded demo photos (mock/v2/…) carry their own widths and `ratio` [w, h]; older seeded
     * stand-ins (mock/*.jpg) are a single JPEG. `thumb` is the smallest width as WebP when it exists, else
     * JPEG (search, gallery thumbnails, cart, profile),
     * `alt` the owner's description of the photo ('' = decorative or not filled in yet).
     *
     * @return array<string, mixed>|null
     */
    public function photo(?string $path, ?string $variantsJson, ?string $alt = null): ?array
    {
        if ($path === null || $path === '') {
            return null;
        }
        $alt = trim((string) $alt);
        $variants = $variantsJson === null ? null : json_decode($variantsJson, true);
        if (!is_array($variants) || !is_array($variants['widths'] ?? null) || !is_array($variants['formats'] ?? null) || $variants['widths'] === []) {
            return ['src' => $this->url($path), 'thumb' => $this->url($path), 'width' => null, 'height' => null, 'sources' => [], 'alt' => $alt];
        }
        $widths = array_map('intval', $variants['widths']);
        sort($widths);
        $largest = (int) end($widths);
        $ratio = $variants['ratio'] ?? [4, 3];
        [$rw, $rh] = is_array($ratio) && count($ratio) === 2 && (int) $ratio[0] > 0 && (int) $ratio[1] > 0 ? [(int) $ratio[0], (int) $ratio[1]] : [4, 3];
        $sources = [];
        foreach ($variants['formats'] as $format) {
            $sources[(string) $format] = implode(', ', array_map(fn(int $w): string => $this->url("{$path}-{$w}.{$format}") . " {$w}w", $widths));
        }

        $thumbFormat = in_array('webp', $variants['formats'], true) ? 'webp' : 'jpg';

        return [
            'src' => $this->url("{$path}-{$largest}.jpg"),
            'thumb' => $this->url("{$path}-{$widths[0]}.{$thumbFormat}"),
            'width' => $largest,
            'height' => (int) round($largest * $rh / $rw),
            'sources' => $sources,
            'alt' => $alt,
        ];
    }

    /**
     * Extra product photos (products.gallery JSON: [{path, variants, alt}]) as API photo objects.
     *
     * @return list<array<string, mixed>>
     */
    public function gallery(?string $json): array
    {
        $items = $json === null ? null : json_decode($json, true);
        if (!is_array($items)) {
            return [];
        }
        $out = [];
        foreach ($items as $item) {
            if (!is_array($item) || !is_string($item['path'] ?? null)) {
                continue;
            }
            $photo = $this->photo($item['path'], isset($item['variants']) ? (json_encode($item['variants']) ?: null) : null, is_string($item['alt'] ?? null) ? $item['alt'] : null);
            if ($photo !== null) {
                $out[] = $photo;
            }
        }

        return $out;
    }
}
