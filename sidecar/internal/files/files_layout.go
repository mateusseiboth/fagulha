package files

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
)

const (
	avatarsFolder = "avatars"
	mediaFolder   = "media"
	stickerFolder = "stickers"
	avatarExt     = ".jpg"
)

// Layout is the folder of one provider (<data-dir>/<provider>).
type Layout struct {
	root string
}

func NewLayout(root string) Layout {
	return Layout{root: root}
}

func (l Layout) AvatarPath(chatID string) string {
	return filepath.Join(l.root, avatarsFolder, SafeName(chatID)+avatarExt)
}

// MediaPath is <root>/media/<chat>/<messageId>-<fileName>, every part sanitized.
func (l Layout) MediaPath(chatID, messageID, fileName string) string {
	return filepath.Join(l.root, mediaFolder, SafeName(chatID), SafeName(messageID)+"-"+SafeName(fileName))
}

// StickerPath is <root>/stickers/<id><ext>, for the stickers of the account.
func (l Layout) StickerPath(id, mime string) string {
	return filepath.Join(l.root, stickerFolder, SafeName(id)+ExtensionOf(mime))
}

// Clear removes the photos and media of the account; the database is left to its own store.
func (l Layout) Clear() error {
	for _, folder := range []string{avatarsFolder, mediaFolder, stickerFolder} {
		if err := os.RemoveAll(filepath.Join(l.root, folder)); err != nil {
			return fmt.Errorf("erro ao apagar pasta %s: %w", folder, err)
		}
	}
	return nil
}

// Move renames a finished file to its final name, replacing an older copy.
func Move(from, to string) error {
	if from == to {
		return nil
	}
	if err := os.Rename(from, to); err != nil {
		return fmt.Errorf("erro ao mover %s: %w", from, err)
	}
	return nil
}

// WriteFile writes through a temporary file in the same folder and renames it at the end, so a failed
// download never leaves half a file where the history points.
func WriteFile(path string, write func(io.Writer) error) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return fmt.Errorf("erro ao criar pasta de %s: %w", path, err)
	}
	temp, err := os.CreateTemp(filepath.Dir(path), ".parcial-*")
	if err != nil {
		return fmt.Errorf("erro ao criar arquivo temporário para %s: %w", path, err)
	}
	if err := fillTemp(temp, write); err != nil {
		_ = os.Remove(temp.Name())
		return err
	}
	if err := os.Rename(temp.Name(), path); err != nil {
		_ = os.Remove(temp.Name())
		return fmt.Errorf("erro ao gravar %s: %w", path, err)
	}
	return nil
}

func fillTemp(temp *os.File, write func(io.Writer) error) error {
	writeErr := write(temp)
	closeErr := temp.Close()
	if writeErr != nil {
		return fmt.Errorf("erro ao escrever arquivo: %w", writeErr)
	}
	if closeErr != nil {
		return fmt.Errorf("erro ao fechar arquivo: %w", closeErr)
	}
	return nil
}
