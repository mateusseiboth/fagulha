package imaging_test

import (
	"bytes"
	"image"
	"image/color"
	"image/color/palette"
	"image/gif"
	"image/jpeg"
	"image/png"
	"testing"

	"golang.org/x/image/webp"

	"github.com/mateusseiboth/fagulha/sidecar/internal/imaging"
)

func solid(width, height int, fill color.Color) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, width, height))
	for y := range height {
		for x := range width {
			img.Set(x, y, fill)
		}
	}
	return img
}

func encodePNG(t *testing.T, img image.Image) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("erro ao gerar png: %v", err)
	}
	return buf.Bytes()
}

func decodeSticker(t *testing.T, data []byte) image.Image {
	t.Helper()
	img, err := webp.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatalf("figurinha não é um webp válido: %v", err)
	}
	return img
}

func alphaAt(img image.Image, x, y int) uint32 {
	_, _, _, a := img.At(x, y).RGBA()
	return a
}

func TestWideImageFitsWidthCenteredOnTransparentCanvas(t *testing.T) {
	data := encodePNG(t, solid(1024, 512, color.NRGBA{R: 255, A: 255}))

	sticker, err := imaging.ConvertToSticker(data)
	if err != nil {
		t.Fatalf("erro ao converter: %v", err)
	}

	img := decodeSticker(t, sticker)
	if img.Bounds() != image.Rect(0, 0, 512, 512) {
		t.Fatalf("figurinha precisa ter 512x512, veio %v", img.Bounds())
	}
	if alphaAt(img, 256, 10) != 0 || alphaAt(img, 256, 500) != 0 {
		t.Fatal("faixas de cima e de baixo precisam ser transparentes")
	}
	if alphaAt(img, 5, 256) != 0xffff || alphaAt(img, 506, 256) != 0xffff {
		t.Fatal("a imagem precisa ocupar toda a largura")
	}
}

func TestSmallTallJPEGGrowsToFillHeight(t *testing.T) {
	var buf bytes.Buffer
	_ = jpeg.Encode(&buf, solid(100, 200, color.NRGBA{G: 255, A: 255}), nil)

	sticker, err := imaging.ConvertToSticker(buf.Bytes())
	if err != nil {
		t.Fatalf("erro ao converter: %v", err)
	}

	img := decodeSticker(t, sticker)
	if alphaAt(img, 256, 5) != 0xffff || alphaAt(img, 256, 506) != 0xffff {
		t.Fatal("a imagem alta precisa ocupar toda a altura")
	}
	if alphaAt(img, 10, 256) != 0 || alphaAt(img, 501, 256) != 0 {
		t.Fatal("as laterais precisam ser transparentes")
	}
}

func TestAnimatedGIFBecomesFirstFrame(t *testing.T) {
	first := image.NewPaletted(image.Rect(0, 0, 64, 64), palette.Plan9)
	second := image.NewPaletted(image.Rect(0, 0, 64, 64), palette.Plan9)
	for i := range first.Pix {
		first.Pix[i] = 1
	}
	var buf bytes.Buffer
	_ = gif.EncodeAll(&buf, &gif.GIF{Image: []*image.Paletted{first, second}, Delay: []int{10, 10}})

	sticker, err := imaging.ConvertToSticker(buf.Bytes())
	if err != nil {
		t.Fatalf("erro ao converter gif: %v", err)
	}

	if decodeSticker(t, sticker).Bounds().Dx() != 512 {
		t.Fatal("gif precisa virar figurinha 512x512")
	}
}

func TestWebPInputIsAccepted(t *testing.T) {
	once, _ := imaging.ConvertToSticker(encodePNG(t, solid(30, 30, color.NRGBA{B: 255, A: 128})))

	again, err := imaging.ConvertToSticker(once)

	if err != nil || decodeSticker(t, again).Bounds().Dx() != 512 {
		t.Fatalf("webp de entrada precisa ser aceito: %v", err)
	}
}

func TestUnknownFormatIsRejected(t *testing.T) {
	_, err := imaging.ConvertToSticker([]byte("não é imagem"))

	if err == nil {
		t.Fatal("arquivo que não é imagem precisa ser recusado")
	}
}

func TestFitIntoKeepsProportion(t *testing.T) {
	cases := map[image.Rectangle]image.Rectangle{
		image.Rect(0, 0, 1024, 512): image.Rect(0, 128, 512, 384),
		image.Rect(0, 0, 100, 200):  image.Rect(128, 0, 384, 512),
		image.Rect(0, 0, 512, 512):  image.Rect(0, 0, 512, 512),
		image.Rect(0, 0, 3000, 1):   image.Rect(0, 255, 512, 256),
	}
	for source, want := range cases {
		if got := imaging.FitInto(source, 512); got != want {
			t.Errorf("FitInto(%v) = %v, esperava %v", source, got, want)
		}
	}
}
