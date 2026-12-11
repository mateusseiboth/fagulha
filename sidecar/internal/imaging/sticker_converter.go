package imaging

import (
	"bytes"
	"fmt"
	"image"

	"github.com/HugoSmits86/nativewebp"
	"golang.org/x/image/draw"
)

// StickerSize is the side WhatsApp requires for stickers.
const StickerSize = 512

// ConvertToSticker decodes PNG, JPEG, GIF or WebP and returns a 512x512 lossless WebP with the picture
// centered on a transparent canvas. An animated GIF keeps only its first frame.
func ConvertToSticker(data []byte) ([]byte, error) {
	source, err := decodeImage(data)
	if err != nil {
		return nil, err
	}
	canvas := image.NewNRGBA(image.Rect(0, 0, StickerSize, StickerSize))
	draw.CatmullRom.Scale(canvas, FitInto(source.Bounds(), StickerSize), source, source.Bounds(), draw.Over, nil)
	var out bytes.Buffer
	if err := nativewebp.Encode(&out, canvas, &nativewebp.Options{UseExtendedFormat: true}); err != nil {
		return nil, fmt.Errorf("erro ao gerar webp da figurinha: %w", err)
	}
	return out.Bytes(), nil
}

// FitInto is where an image of the given bounds lands inside a size x size square: scaled to touch two
// sides, proportion kept, centered.
func FitInto(source image.Rectangle, size int) image.Rectangle {
	width, height := scaleToFit(source.Dx(), source.Dy(), size)
	left := (size - width) / 2
	top := (size - height) / 2
	return image.Rect(left, top, left+width, top+height)
}

func scaleToFit(width, height, size int) (int, int) {
	if width >= height {
		return size, max(1, roundDiv(height*size, width))
	}
	return max(1, roundDiv(width*size, height)), size
}

func roundDiv(numerator, denominator int) int {
	return (numerator + denominator/2) / denominator
}
