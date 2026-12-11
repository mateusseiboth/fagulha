// Package files keeps what a provider writes to disk besides its database: profile photos and media.
// Every name that comes from the network goes through SafeName before it touches a path.
package files

import (
	"path/filepath"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

const (
	fallbackName  = "arquivo"
	maxNameBytes  = 120
	maxExtBytes   = 16
	fallbackExt   = ".bin"
	allowedSymbol = " ._-()+,"
)

// windowsReservedNames cannot be file names on Windows, with or without extension.
var windowsReservedNames = map[string]bool{
	"CON": true, "PRN": true, "AUX": true, "NUL": true,
	"COM1": true, "COM2": true, "COM3": true, "COM4": true, "COM5": true, "COM6": true, "COM7": true, "COM8": true, "COM9": true,
	"LPT1": true, "LPT2": true, "LPT3": true, "LPT4": true, "LPT5": true, "LPT6": true, "LPT7": true, "LPT8": true, "LPT9": true,
}

var extensionsByMime = map[string]string{
	"image/jpeg":              ".jpg",
	"image/png":               ".png",
	"image/webp":              ".webp",
	"image/gif":               ".gif",
	"video/mp4":               ".mp4",
	"video/3gpp":              ".3gp",
	"video/quicktime":         ".mov",
	"video/webm":              ".webm",
	"audio/ogg":               ".ogg",
	"audio/opus":              ".opus",
	"audio/mpeg":              ".mp3",
	"audio/mp4":               ".m4a",
	"audio/aac":               ".aac",
	"audio/wav":               ".wav",
	"application/pdf":         ".pdf",
	"application/zip":         ".zip",
	"text/plain":              ".txt",
	"application/x-tgsticker": ".tgs",
}

// SafeName turns any text into a single path component: no separators, no "..", no control characters,
// no Windows reserved name and at most 120 bytes, keeping the extension.
func SafeName(raw string) string {
	name := collapseUnderscores(removeDoubleDots(strings.Map(replaceUnsafeRune, raw)))
	name = strings.Trim(name, " .")
	if strings.Trim(name, "_ ") == "" {
		return fallbackName
	}
	return limitLength(guardReserved(name))
}

func replaceUnsafeRune(r rune) rune {
	if unicode.IsLetter(r) || unicode.IsDigit(r) || strings.ContainsRune(allowedSymbol, r) {
		return r
	}
	return '_'
}

func removeDoubleDots(name string) string {
	for strings.Contains(name, "..") {
		name = strings.ReplaceAll(name, "..", "_")
	}
	return name
}

func collapseUnderscores(name string) string {
	for strings.Contains(name, "__") {
		name = strings.ReplaceAll(name, "__", "_")
	}
	return name
}

func guardReserved(name string) string {
	base, _, _ := strings.Cut(name, ".")
	if !windowsReservedNames[strings.ToUpper(base)] {
		return name
	}
	return "_" + name
}

func limitLength(name string) string {
	if len(name) <= maxNameBytes {
		return name
	}
	ext := filepath.Ext(name)
	if len(ext) > maxExtBytes {
		ext = ""
	}
	base := strings.TrimSuffix(name, ext)
	return cutAtRune(base, maxNameBytes-len(ext)) + ext
}

func cutAtRune(text string, limit int) string {
	for limit > 0 && !utf8.RuneStart(text[limit]) {
		limit--
	}
	return text[:limit]
}

// BuildFileName names a media file: the name that came with it, or the kind plus an extension taken
// from the mime ("image.jpg"). A name without extension gets the one of the mime.
func BuildFileName(media domain.Media) string {
	name := media.FileName
	if name == "" {
		name = string(media.Kind)
	}
	if filepath.Ext(name) == "" {
		name += ExtensionOf(media.Mime)
	}
	return SafeName(name)
}

// ExtensionOf maps a mime ("audio/ogg; codecs=opus") to an extension, ".bin" when unknown.
func ExtensionOf(mime string) string {
	base, _, _ := strings.Cut(mime, ";")
	ext, found := extensionsByMime[strings.ToLower(strings.TrimSpace(base))]
	if !found {
		return fallbackExt
	}
	return ext
}
