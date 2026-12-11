package files_test

import (
	"strings"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/files"
)

func TestSafeNameRemovesTraversalAndSeparators(t *testing.T) {
	cases := map[string]string{
		"foto.jpg":                "foto.jpg",
		"relatório final.pdf":     "relatório final.pdf",
		"../../etc/passwd":        "_etc_passwd",
		`..\..\Windows\win.ini`:   "_Windows_win.ini",
		"a/b\\c:d*e?f\"g<h>i|j":   "a_b_c_d_e_f_g_h_i_j",
		"5511999@s.whatsapp.net":  "5511999_s.whatsapp.net",
		"user:42":                 "user_42",
		"..":                      "arquivo",
		"":                        "arquivo",
		" .oculto. ":              "oculto",
		"nome\x00com\x1fcontrole": "nome_com_controle",
		"CON":                     "_CON",
		"nul.txt":                 "_nul.txt",
		"a....b":                  "a_b",
	}
	for raw, want := range cases {
		if got := files.SafeName(raw); got != want {
			t.Errorf("SafeName(%q) = %q, esperava %q", raw, got, want)
		}
	}
}

func TestSafeNameNeverContainsDoubleDotOrSeparator(t *testing.T) {
	for _, raw := range []string{"...", "a/../b", "....//....", `x\..\y`, ".. ..", "a..b..c"} {
		got := files.SafeName(raw)
		if strings.Contains(got, "..") || strings.ContainsAny(got, `/\`) || got == "" {
			t.Errorf("SafeName(%q) = %q não é seguro", raw, got)
		}
	}
}

func TestSafeNameLimitsLengthKeepingExtension(t *testing.T) {
	got := files.SafeName(strings.Repeat("a", 300) + ".pdf")

	if len(got) > 120 || !strings.HasSuffix(got, ".pdf") {
		t.Fatalf("nome longo mal cortado: %q (%d)", got, len(got))
	}
}

func TestBuildFileNameUsesNameOrKindAndMime(t *testing.T) {
	cases := []struct {
		media domain.Media
		want  string
	}{
		{domain.Media{Kind: domain.MediaKindDocument, Mime: "application/pdf", FileName: "../nota.pdf"}, "_nota.pdf"},
		{domain.Media{Kind: domain.MediaKindDocument, Mime: "application/pdf", FileName: "nota"}, "nota.pdf"},
		{domain.Media{Kind: domain.MediaKindImage, Mime: "image/jpeg"}, "image.jpg"},
		{domain.Media{Kind: domain.MediaKindVoice, Mime: "audio/ogg; codecs=opus"}, "voice.ogg"},
		{domain.Media{Kind: domain.MediaKindSticker, Mime: "image/webp"}, "sticker.webp"},
		{domain.Media{Kind: domain.MediaKindVideo, Mime: "video/x-desconhecido"}, "video.bin"},
	}
	for _, c := range cases {
		if got := files.BuildFileName(c.media); got != c.want {
			t.Errorf("BuildFileName(%+v) = %q, esperava %q", c.media, got, c.want)
		}
	}
}
