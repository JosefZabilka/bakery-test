<?php

declare(strict_types=1);

namespace Bakery\Settings;

use Bakery\Catalog\Media;
use Bakery\Catalog\PhotoProcessor;
use Bakery\Http\ApiError;

/**
 * Files of «Vzhled» (NS06/NS07): the logo (PNG re-encoded with GD, or SVG checked for active
 * content) and the storefront photo (the product photo pipeline, 4:3, AVIF/WebP/JPEG).
 * Returns the media path stored in the settings key; removes the files of a replaced upload.
 */
final class BrandMedia
{
    public const LOGO_MAX_BYTES = 2 * 1024 * 1024;
    public const LOGO_MIN_WIDTH = 512;
    public const LOGO_MAX_WIDTH = 1024;
    /** NS07 copy; the admin puts the file name after «Soubor». */
    public const UNSAFE_SVG = 'Soubor obsahuje skript nebo odkaz na jiný soubor, takže ho z bezpečnostních důvodů nelze použít. Uložte ho znovu jako čisté SVG, nebo nahrajte PNG.';

    /** Elements that run code or pull in other documents. */
    private const BLOCKED_ELEMENTS = ['script', 'foreignobject', 'iframe', 'embed', 'object', 'audio', 'video', 'handler', 'listener', 'set', 'animate'];

    public function __construct(private readonly Media $media, private readonly PhotoProcessor $photos) {}

    /** @return string media path, e.g. "brand/logo-1a2b3c4d.svg" */
    public function logo(string $file, int $size): string
    {
        if ($size <= 0 || $size > self::LOGO_MAX_BYTES || filesize($file) > self::LOGO_MAX_BYTES) {
            throw ApiError::validation(['logo' => 'Logo může mít nejvýš 2 MB.']);
        }
        $info = @getimagesize($file);
        if ($info !== false && $info[2] === IMAGETYPE_PNG) {
            return $this->png($file, $info[0]);
        }
        $raw = (string) file_get_contents($file);
        if ($info === false && preg_match('/<svg[\s>]/i', $raw) === 1) {
            self::assertSafeSvg($raw);
            $path = $this->target('logo', 'svg');
            if (file_put_contents($this->media->dir . '/' . $path, $raw) === false) {
                throw new \RuntimeException('Writing the logo failed');
            }

            return $path;
        }
        throw ApiError::validation(['logo' => 'Nahrajte logo ve formátu SVG nebo PNG.']);
    }

    /** @return string media path of the 1200 px JPEG; the 600 px and AVIF/WebP files sit next to it */
    public function storefront(string $file, int $size): string
    {
        try {
            $result = $this->photos->process($file, $size, 0, null, 'brand');
        } catch (ApiError $e) {
            throw ApiError::validation(['storefront_photo' => $e->fields['photo'] ?? $e->getMessage()]);
        }

        return $result['path'] . '-' . max(PhotoProcessor::WIDTHS) . '.jpg';
    }

    /** Deletes the files of an earlier upload (paths outside brand/ are left alone). */
    public function remove(string $path): void
    {
        if (!str_starts_with($path, 'brand/') || str_contains($path, '..')) {
            return;
        }
        $base = preg_replace('/-\d+\.jpg$/', '', $path);
        $files = $base === $path ? [$path] : array_merge(...array_map(
            static fn(int $w): array => array_map(static fn(string $f): string => "{$base}-{$w}.{$f}", ['avif', 'webp', 'jpg']),
            PhotoProcessor::WIDTHS,
        ));
        foreach ($files as $file) {
            if (is_file($this->media->dir . '/' . $file)) {
                unlink($this->media->dir . '/' . $file);
            }
        }
    }

    /**
     * Rejects SVG with scripts, event handlers, embedded documents, external references or a
     * DOCTYPE (entities). The file is stored as uploaded once it passes.
     */
    public static function assertSafeSvg(string $raw): void
    {
        if (preg_match('/<!DOCTYPE|<!ENTITY/i', $raw) === 1) {
            throw ApiError::validation(['logo' => self::UNSAFE_SVG]);
        }
        $doc = new \DOMDocument();
        $previous = libxml_use_internal_errors(true);
        $ok = $doc->loadXML($raw, LIBXML_NONET);
        libxml_clear_errors();
        libxml_use_internal_errors($previous);
        if (!$ok || $doc->documentElement === null || strtolower((string) $doc->documentElement->localName) !== 'svg') {
            throw ApiError::validation(['logo' => 'Soubor není platné SVG. Uložte logo z grafického programu znovu, nebo nahrajte PNG.']);
        }
        foreach ($doc->getElementsByTagName('*') as $el) {
            $name = strtolower((string) $el->localName);
            if (in_array($name, self::BLOCKED_ELEMENTS, true) || ($name === 'style' && self::unsafeCss($el->textContent))) {
                throw ApiError::validation(['logo' => self::UNSAFE_SVG]);
            }
            foreach ($el->attributes ?? [] as $attr) {
                $attrName = strtolower((string) $attr->localName);
                $value = trim($attr->value);
                $unsafe = str_starts_with($attrName, 'on')
                    || (($attrName === 'href' || $attrName === 'src') && !str_starts_with($value, '#') && preg_match('#^data:image/(png|jpeg|gif|webp);base64,#i', $value) !== 1)
                    || self::unsafeCss($value);
                if ($unsafe) {
                    throw ApiError::validation(['logo' => self::UNSAFE_SVG]);
                }
            }
        }
    }

    private static function unsafeCss(string $css): bool
    {
        return preg_match('/@import|javascript:|expression\s*\(|url\(\s*[\'"]?\s*(?!#)/i', $css) === 1;
    }

    private function png(string $file, int $width): string
    {
        if ($width < self::LOGO_MIN_WIDTH) {
            throw ApiError::validation(['logo' => 'Logo musí mít aspoň 512 px na šířku.']);
        }
        $image = @imagecreatefrompng($file);
        if ($image === false) {
            throw ApiError::validation(['logo' => 'Logo se nepodařilo přečíst. Zkuste jiný soubor.']);
        }
        if ($width > self::LOGO_MAX_WIDTH) {
            $height = max(1, intdiv(imagesy($image) * self::LOGO_MAX_WIDTH, imagesx($image)));
            $scaled = imagecreatetruecolor(self::LOGO_MAX_WIDTH, $height);
            imagealphablending($scaled, false);
            imagefill($scaled, 0, 0, (int) imagecolorallocatealpha($scaled, 0, 0, 0, 127));
            imagecopyresampled($scaled, $image, 0, 0, 0, 0, self::LOGO_MAX_WIDTH, $height, imagesx($image), imagesy($image));
            $image = $scaled;
        }
        // Re-encoding drops metadata and anything appended after the image data.
        imagealphablending($image, false);
        imagesavealpha($image, true);
        $path = $this->target('logo', 'png');
        if (!imagepng($image, $this->media->dir . '/' . $path, 9)) {
            throw new \RuntimeException('Writing the logo failed');
        }

        return $path;
    }

    private function target(string $name, string $ext): string
    {
        $dir = $this->media->dir . '/brand';
        if (!is_dir($dir) && !mkdir($dir, 0775, true) && !is_dir($dir)) {
            throw new \RuntimeException('Cannot create ' . $dir);
        }

        return "brand/{$name}-" . bin2hex(random_bytes(4)) . ".{$ext}";
    }
}
