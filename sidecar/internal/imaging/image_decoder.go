// Package imaging converts pictures in pure Go (the sidecar is built without CGO): stickers become
// 512x512 WebP and sent photos get the small JPEG preview WhatsApp shows before the download.
package imaging

import (
	"bytes"
	"errors"
	"fmt"
	"image"
	// Registered decoders: image.Decode picks the format by its header.
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"

	_ "golang.org/x/image/webp"
)

// maxPixels guards against a tiny file that unpacks into gigabytes.
const maxPixels = 50_000_000

// ErrTooLarge is returned for images above maxPixels.
var ErrTooLarge = errors.New("imagem grande demais")

// decodeImage reads PNG, JPEG, GIF (first frame) or WebP.
func decodeImage(data []byte) (image.Image, error) {
	config, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, fmt.Errorf("erro ao ler formato da imagem: %w", err)
	}
	if config.Width*config.Height > maxPixels {
		return nil, fmt.Errorf("%dx%d: %w", config.Width, config.Height, ErrTooLarge)
	}
	img, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, fmt.Errorf("erro ao decodificar imagem: %w", err)
	}
	return img, nil
}
