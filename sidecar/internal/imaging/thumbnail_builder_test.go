package imaging_test

import (
	"bytes"
	"image/color"
	"image/jpeg"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/imaging"
)

func TestBuildPreviewReadsSizeAndShrinksToJPEG(t *testing.T) {
	data := encodePNG(t, solid(800, 400, color.NRGBA{R: 200, A: 255}))

	preview, err := imaging.BuildPreview(data)
	if err != nil {
		t.Fatalf("erro ao gerar miniatura: %v", err)
	}

	if preview.Width != 800 || preview.Height != 400 {
		t.Fatalf("tamanho original inesperado: %dx%d", preview.Width, preview.Height)
	}
	thumb, err := jpeg.Decode(bytes.NewReader(preview.Thumbnail))
	if err != nil {
		t.Fatalf("miniatura precisa ser jpeg: %v", err)
	}
	if thumb.Bounds().Dx() != 100 || thumb.Bounds().Dy() != 50 {
		t.Fatalf("miniatura inesperada: %v", thumb.Bounds())
	}
}

func TestBuildPreviewRejectsWhatIsNotImage(t *testing.T) {
	if _, err := imaging.BuildPreview([]byte("x")); err == nil {
		t.Fatal("arquivo que não é imagem não tem miniatura")
	}
}
