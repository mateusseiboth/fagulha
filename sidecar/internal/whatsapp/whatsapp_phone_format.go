package whatsapp

import "strings"

// phoneFormatters by country code. A number that does not fit its country stays as "+<digits>".
var phoneFormatters = map[string]func(national string) (string, bool){
	"55": formatBrazilianPhone,
}

// formatPhone turns the digits of a JID ("5567999998888") into what people read ("+55 67 99999-8888").
func formatPhone(digits string) string {
	if digits == "" {
		return ""
	}
	for code, format := range phoneFormatters {
		national, found := strings.CutPrefix(digits, code)
		if !found {
			continue
		}
		if formatted, ok := format(national); ok {
			return "+" + code + " " + formatted
		}
	}
	return "+" + digits
}

// formatBrazilianPhone: two-digit area code plus 8 (landline) or 9 (mobile) digits.
func formatBrazilianPhone(national string) (string, bool) {
	if len(national) != 10 && len(national) != 11 {
		return "", false
	}
	area, local := national[:2], national[2:]
	split := len(local) - 4
	return area + " " + local[:split] + "-" + local[split:], true
}
