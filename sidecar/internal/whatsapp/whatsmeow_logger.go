package whatsapp

import (
	"fmt"
	"log"

	waLog "go.mau.fi/whatsmeow/util/log"
)

// whatsmeow's bundled logger writes to stdout, which would corrupt the protocol stream. This one goes
// to stderr (the standard log output) and drops what is below WARN.
var logLevels = map[string]int{"DEBUG": 0, "INFO": 1, "WARN": 2, "ERROR": 3}

const minLogLevel = 2

type stderrLogger struct {
	module string
}

func newStderrLogger(module string) waLog.Logger {
	return &stderrLogger{module: module}
}

func (l *stderrLogger) Errorf(msg string, args ...any) { l.write("ERROR", msg, args...) }
func (l *stderrLogger) Warnf(msg string, args ...any)  { l.write("WARN", msg, args...) }
func (l *stderrLogger) Infof(msg string, args ...any)  { l.write("INFO", msg, args...) }
func (l *stderrLogger) Debugf(msg string, args ...any) { l.write("DEBUG", msg, args...) }

func (l *stderrLogger) Sub(module string) waLog.Logger {
	return &stderrLogger{module: l.module + "/" + module}
}

func (l *stderrLogger) write(level, msg string, args ...any) {
	if logLevels[level] < minLogLevel {
		return
	}
	log.Printf("[%s] %s %s", l.module, level, fmt.Sprintf(msg, args...))
}
