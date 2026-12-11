package chat

import (
	"slices"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

// MessageChange edits a stored message in place and reports whether anything changed. Providers build
// one per network event (receipt, reaction, edit, deletion) and the service applies it.
type MessageChange func(msg *domain.Message) bool

// ChangeStatus moves one of my messages forward (sent, delivered, read); it never goes back.
func ChangeStatus(status domain.MessageStatus) MessageChange {
	return func(msg *domain.Message) bool {
		if !msg.FromMe || msg.Deleted || !status.IsAfter(msg.Status) {
			return false
		}
		msg.Status = status
		return true
	}
}

// ChangeReaction puts the reaction of one person in place of the previous one; an empty emoji removes
// it. My reactions are matched by FromMe because my id differs between devices (number or LID).
func ChangeReaction(reaction domain.Reaction) MessageChange {
	return func(msg *domain.Message) bool {
		kept := slices.DeleteFunc(slices.Clone(msg.Reactions), func(r domain.Reaction) bool {
			return isSameReactor(r, reaction)
		})
		if reaction.Emoji != "" {
			kept = append(kept, reaction)
		}
		return replaceReactions(msg, kept)
	}
}

func isSameReactor(a, b domain.Reaction) bool {
	if a.FromMe || b.FromMe {
		return a.FromMe == b.FromMe
	}
	return a.SenderID == b.SenderID
}

// ChangeReactions replaces every reaction, for networks that send the whole list each time.
func ChangeReactions(reactions []domain.Reaction) MessageChange {
	return func(msg *domain.Message) bool {
		return replaceReactions(msg, reactions)
	}
}

func replaceReactions(msg *domain.Message, reactions []domain.Reaction) bool {
	if len(reactions) == 0 {
		reactions = nil
	}
	if msg.Deleted || slices.Equal(msg.Reactions, reactions) {
		return false
	}
	msg.Reactions = reactions
	return true
}

// ChangeText applies an edit: the text of a text message or the caption of a file.
func ChangeText(text string) MessageChange {
	return func(msg *domain.Message) bool {
		if msg.Deleted || text == "" {
			return false
		}
		editTarget(msg)(text)
		msg.Edited = true
		return true
	}
}

func editTarget(msg *domain.Message) func(string) {
	if msg.Media != nil {
		return func(text string) { msg.Media.Caption = text }
	}
	return func(text string) { msg.Text = text }
}

// ChangeContent copies what a network sends again whole on an edit: text, caption, marks and, when
// the network sent them, the reactions.
func ChangeContent(updated domain.Message) MessageChange {
	return func(msg *domain.Message) bool {
		if msg.Deleted {
			return false
		}
		before := *msg
		msg.Text = updated.Text
		msg.Edited = msg.Edited || updated.Edited
		msg.Forwarded = msg.Forwarded || updated.Forwarded
		copyCaption(msg, updated)
		if updated.Reactions != nil {
			msg.Reactions = updated.Reactions
		}
		return !isSameContent(before, *msg)
	}
}

func copyCaption(msg *domain.Message, updated domain.Message) {
	if msg.Media == nil || updated.Media == nil {
		return
	}
	media := *msg.Media
	media.Caption = updated.Media.Caption
	msg.Media = &media
}

func isSameContent(a, b domain.Message) bool {
	return a.Text == b.Text && a.Edited == b.Edited && a.Forwarded == b.Forwarded &&
		captionOf(a) == captionOf(b) && slices.Equal(a.Reactions, b.Reactions)
}

func captionOf(msg domain.Message) string {
	if msg.Media == nil {
		return ""
	}
	return msg.Media.Caption
}

// ChangeDeleted applies a deletion for everyone: the content goes away and the notice stays.
func ChangeDeleted() MessageChange {
	return func(msg *domain.Message) bool {
		if msg.Deleted {
			return false
		}
		msg.Deleted = true
		msg.Text = ""
		msg.Media = nil
		msg.ReplyTo = nil
		msg.Reactions = nil
		msg.Edited = false
		return true
	}
}
