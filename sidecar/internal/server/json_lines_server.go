// Package server reads JSON Lines requests from stdin and answers through a protocol.Writer.
package server

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"sync"

	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
)

// Dispatcher resolves a request into a result or an error.
type Dispatcher interface {
	Dispatch(ctx context.Context, req protocol.Request) (any, error)
}

type JSONLinesServer struct {
	dispatcher Dispatcher
	writer     *protocol.Writer
}

func NewJSONLinesServer(dispatcher Dispatcher, writer *protocol.Writer) *JSONLinesServer {
	return &JSONLinesServer{dispatcher: dispatcher, writer: writer}
}

// Serve handles each line on its own goroutine, because a slow call (connect, login) must not block
// the others. It returns after the input ends and every in-flight request was answered.
func (s *JSONLinesServer) Serve(ctx context.Context, input io.Reader) error {
	reader := bufio.NewReader(input)
	var inFlight sync.WaitGroup
	defer inFlight.Wait()
	for {
		line, err := reader.ReadBytes('\n')
		s.startLine(ctx, &inFlight, line)
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return fmt.Errorf("erro ao ler stdin: %w", err)
		}
	}
}

func (s *JSONLinesServer) startLine(ctx context.Context, inFlight *sync.WaitGroup, line []byte) {
	trimmed := bytes.TrimSpace(line)
	if len(trimmed) == 0 {
		return
	}
	inFlight.Go(func() { s.handleLine(ctx, trimmed) })
}

func (s *JSONLinesServer) handleLine(ctx context.Context, line []byte) {
	req, err := protocol.ParseRequest(line)
	if err != nil {
		s.answerError(req, err)
		return
	}
	result, err := s.dispatcher.Dispatch(ctx, req)
	if err != nil {
		s.answerError(req, err)
		return
	}
	s.writer.WriteResult(req.ID, result)
}

func (s *JSONLinesServer) answerError(req protocol.Request, err error) {
	log.Printf("[HANDLER] %s falhou: %v", req.Method, err)
	s.writer.WriteError(req.ID, protocol.ErrorFrom(err))
}
