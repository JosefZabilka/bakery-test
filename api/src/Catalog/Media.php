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
     * Photo object for the API: uploaded photos have AVIF/WebP/JPEG at 600 and 1200 px;
     * seeded stand-ins (mock/…) are a single JPEG.
     *
     * @return array<string, mixed>|null
     */
    public function photo(?string $path, ?string $variantsJson): ?array
    {
        if ($path === null || $path === '') {
            return null;
        }
        $variants = $variantsJson === null ? null : json_decode($variantsJson, true);
        if (!is_array($variants) || !is_array($variants['widths'] ?? null) || !is_array($variants['formats'] ?? null)) {
            return ['src' => $this->url($path), 'width' => null, 'height' => null, 'sources' => []];
        }
        $widths = array_map('intval', $variants['widths']);
        sort($widths);
        $largest = (int) end($widths);
        $sources = [];
        foreach ($variants['formats'] as $format) {
            $sources[(string) $format] = implode(', ', array_map(fn(int $w): string => $this->url("{$path}-{$w}.{$format}") . " {$w}w", $widths));
        }

        return [
            'src' => $this->url("{$path}-{$largest}.jpg"),
            'width' => $largest,
            'height' => intdiv($largest * 3, 4),
            'sources' => $sources,
        ];
    }
}
