<?php

declare(strict_types=1);

namespace Bakery\Catalog;

use Bakery\Http\ApiError;

/**
 * Product photo upload (E-frames): JPG/PNG, at least 1200×900, at most 10 MB, cropped to
 * 4:3 (the admin's crop box, else centred), stored as AVIF + WebP + JPEG at 600 and 1200 px.
 * Decoding with GD drops EXIF/GPS metadata; JPEG orientation is applied first.
 */
final class PhotoProcessor
{
    public const MAX_BYTES = 10 * 1024 * 1024;
    public const MIN_WIDTH = 1200;
    public const MIN_HEIGHT = 900;
    public const WIDTHS = [600, 1200];

    public function __construct(private readonly Media $media) {}

    /**
     * @param array{x: int, y: int, width: int, height: int}|null $crop in source pixels
     * @param 'products'|'categories'|'brand' $folder
     * @return array{path: string, variants: array{widths: list<int>, formats: list<string>}}
     */
    public function process(string $file, int $size, int $productId, ?array $crop, string $folder = 'products'): array
    {
        if ($size <= 0 || $size > self::MAX_BYTES || filesize($file) > self::MAX_BYTES) {
            throw ApiError::validation(['photo' => 'Fotka může mít nejvýš 10 MB.']);
        }
        $info = @getimagesize($file);
        if ($info === false || !in_array($info[2], [IMAGETYPE_JPEG, IMAGETYPE_PNG], true)) {
            throw ApiError::validation(['photo' => 'Nahrajte fotku ve formátu JPG nebo PNG.']);
        }
        $image = $info[2] === IMAGETYPE_JPEG ? @imagecreatefromjpeg($file) : @imagecreatefrompng($file);
        if ($image === false) {
            throw ApiError::validation(['photo' => 'Fotku se nepodařilo přečíst. Zkuste jiný soubor.']);
        }
        if ($info[2] === IMAGETYPE_JPEG) {
            $image = $this->orient($image, $file);
        }
        $w = imagesx($image);
        $h = imagesy($image);
        if ($w < self::MIN_WIDTH || $h < self::MIN_HEIGHT) {
            throw ApiError::validation(['photo' => 'Fotka musí mít aspoň 1200 × 900 px.']);
        }

        [$cx, $cy, $cw, $ch] = $this->cropBox($w, $h, $crop);
        $formats = array_values(array_filter(['avif', 'webp', 'jpg'], static fn(string $f): bool => match ($f) {
            'avif' => function_exists('imageavif') && (imagetypes() & IMG_AVIF) !== 0,
            'webp' => function_exists('imagewebp'),
            default => true,
        }));
        $base = $folder . '/' . $productId . '-' . bin2hex(random_bytes(4));
        $dir = $this->media->dir . '/' . $folder;
        if (!is_dir($dir) && !mkdir($dir, 0775, true) && !is_dir($dir)) {
            throw new \RuntimeException('Cannot create ' . $dir);
        }
        foreach (self::WIDTHS as $targetW) {
            $targetH = intdiv($targetW * 3, 4);
            $out = imagecreatetruecolor($targetW, $targetH);
            imagecopyresampled($out, $image, 0, 0, $cx, $cy, $targetW, $targetH, $cw, $ch);
            foreach ($formats as $format) {
                $target = "{$this->media->dir}/{$base}-{$targetW}.{$format}";
                $ok = match ($format) {
                    'avif' => imageavif($out, $target, 55, 6),
                    'webp' => imagewebp($out, $target, 80),
                    default => imageinterlace($out, true) !== false && imagejpeg($out, $target, 82),
                };
                if (!$ok) {
                    throw new \RuntimeException("Writing {$target} failed");
                }
            }
        }

        return ['path' => $base, 'variants' => ['widths' => self::WIDTHS, 'formats' => $formats]];
    }

    /** Removes the files of an earlier upload (seeded mock photos are left alone). */
    public function remove(?string $path, ?string $variantsJson): void
    {
        if ($path === null || !(str_starts_with($path, 'products/') || str_starts_with($path, 'categories/')) || $variantsJson === null) {
            return;
        }
        $variants = json_decode($variantsJson, true);
        foreach ((array) ($variants['widths'] ?? []) as $w) {
            foreach ((array) ($variants['formats'] ?? []) as $f) {
                $file = $this->media->dir . '/' . $path . '-' . (int) $w . '.' . preg_replace('/[^a-z]/', '', (string) $f);
                if (is_file($file)) {
                    unlink($file);
                }
            }
        }
    }

    /**
     * @param array{x: int, y: int, width: int, height: int}|null $crop
     * @return array{0: int, 1: int, 2: int, 3: int}
     */
    private function cropBox(int $w, int $h, ?array $crop): array
    {
        if ($crop !== null) {
            ['x' => $x, 'y' => $y, 'width' => $cw, 'height' => $ch] = $crop;
            $ratioOk = abs($cw * 3 - $ch * 4) <= max(4, intdiv($cw, 100)) * 3;
            if ($x < 0 || $y < 0 || $cw < self::MIN_WIDTH || $ch < self::MIN_HEIGHT || $x + $cw > $w || $y + $ch > $h || !$ratioOk) {
                throw ApiError::validation(['crop' => 'Výřez musí mít poměr 4 : 3, aspoň 1200 × 900 px a ležet uvnitř fotky.']);
            }

            return [$x, $y, $cw, $ch];
        }
        if ($w * 3 > $h * 4) {
            $cw = intdiv($h * 4, 3);

            return [intdiv($w - $cw, 2), 0, $cw, $h];
        }
        $ch = intdiv($w * 3, 4);

        return [0, intdiv($h - $ch, 2), $w, $ch];
    }

    private function orient(\GdImage $image, string $file): \GdImage
    {
        if (!function_exists('exif_read_data')) {
            return $image;
        }
        $exif = @exif_read_data($file);
        $angle = match (is_array($exif) ? (int) ($exif['Orientation'] ?? 1) : 1) {
            3 => 180,
            6 => -90,
            8 => 90,
            default => 0,
        };
        if ($angle === 0) {
            return $image;
        }
        $rotated = imagerotate($image, $angle, 0);

        return $rotated === false ? $image : $rotated;
    }
}
