package files

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"time"
)

const avatarTTL = 24 * time.Hour

// AvatarStore caches profile photos for 24 h. A contact without photo is remembered as an empty file,
// so the network is not asked again before the cache expires.
type AvatarStore struct {
	layout Layout
	now    func() time.Time
}

func NewAvatarStore(layout Layout, now func() time.Time) *AvatarStore {
	return &AvatarStore{layout: layout, now: now}
}

// Find returns the cached photo, even an expired one, or "" when there is none.
func (s *AvatarStore) Find(chatID string) string {
	path := s.layout.AvatarPath(chatID)
	info, err := os.Stat(path)
	if err != nil || info.Size() == 0 {
		return ""
	}
	return path
}

// IsFresh tells whether the cache (photo or "no photo") is younger than 24 h.
func (s *AvatarStore) IsFresh(chatID string) bool {
	info, err := os.Stat(s.layout.AvatarPath(chatID))
	if err != nil {
		return false
	}
	return s.now().Sub(info.ModTime()) < avatarTTL
}

// Save stores the photo and returns its path; empty data records "no photo" and returns "".
func (s *AvatarStore) Save(chatID string, data []byte) (string, error) {
	path := s.layout.AvatarPath(chatID)
	err := WriteFile(path, func(w io.Writer) error {
		_, err := io.Copy(w, bytes.NewReader(data))
		return err
	})
	if err != nil {
		return "", fmt.Errorf("erro ao salvar foto de %s: %w", chatID, err)
	}
	return s.Find(chatID), nil
}

// Forget drops the cache so the next request downloads the photo again.
func (s *AvatarStore) Forget(chatID string) error {
	err := os.Remove(s.layout.AvatarPath(chatID))
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("erro ao apagar foto de %s: %w", chatID, err)
	}
	return nil
}
