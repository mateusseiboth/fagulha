// Command fagulha-sidecar talks to the Fagulha UI over JSON Lines on stdin/stdout.
// See docs/sidecar-protocol.md for the contract.
package main

import (
	"context"
	"log"
	"os"
	"os/signal"
	"syscall"

	"github.com/mateusseiboth/fagulha/sidecar/internal/app"
)

func main() {
	os.Exit(run())
}

// run returns the exit code: 2 for invalid arguments, 1 for a failure while serving.
func run() int {
	log.SetOutput(os.Stderr)
	log.SetFlags(log.LstdFlags | log.Lmicroseconds)
	cfg, err := app.ParseConfig(os.Args[1:], os.Getenv)
	if err != nil {
		log.Printf("[ERROR] %v", err)
		log.Printf("[ERROR] uso: fagulha-sidecar --data-dir <pasta> [--whatsapp] [--telegram]")
		return 2
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := app.Run(ctx, cfg, os.Stdin, os.Stdout); err != nil {
		log.Printf("[ERROR] %v", err)
		return 1
	}
	return 0
}
