package imaging

import (
	"bytes"
	"fmt"
	"image"
	"image/jpeg"

	"golang.org/x/image/draw"
)

const (
	previewSide    = 100
	previewQuality = 60
)

// Preview is what a sent photo carries besides the file: its size and a small JPEG.
type Preview struct {
	Width     int
	Height    int
	Thumbnail []byte
}

// BuildPreview reads the size of the picture and shrinks it so the longest side has 100 px.
func BuildPreview(data []byte) (Preview, error) {
	source, err := decodeImage(data)
	if err != nil {
		return Preview{}, err
	}
	bounds := source.Bounds()
	width, height := scaleToFit(bounds.Dx(), bounds.Dy(), previewSide)
	thumb := image.NewRGBA(image.Rect(0, 0, width, height))
	draw.ApproxBiLinear.Scale(thumb, thumb.Bounds(), source, bounds, draw.Src, nil)
	var out bytes.Buffer
	if err := jpeg.Encode(&out, thumb, &jpeg.Options{Quality: previewQuality}); err != nil {
		return Preview{}, fmt.Errorf("erro ao gerar miniatura: %w", err)
	}
	return Preview{Width: bounds.Dx(), Height: bounds.Dy(), Thumbnail: out.Bytes()}, nil
}
