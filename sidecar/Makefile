GO        ?= /usr/local/go/bin/go
GOBIN_DIR ?= $(HOME)/go/bin
BINARY    := fagulha-sidecar
PKG       := ./cmd/fagulha-sidecar
export PATH := $(dir $(GO)):$(GOBIN_DIR):$(PATH)

.PHONY: test lint build-linux build-windows build clean

# -race needs cgo only for the test binary; the shipped binary is always CGO_ENABLED=0.
test:
	CGO_ENABLED=1 $(GO) test -race ./...

lint:
	@test -z "$$(gofmt -l .)" || (gofmt -l . && exit 1)
	$(GO) vet ./...
	golangci-lint run ./...

build-linux:
	CGO_ENABLED=0 GOOS=linux GOARCH=amd64 $(GO) build -trimpath -o dist/linux-amd64/$(BINARY) $(PKG)

build-windows:
	CGO_ENABLED=0 GOOS=windows GOARCH=amd64 $(GO) build -trimpath -o dist/windows-amd64/$(BINARY).exe $(PKG)

build: build-linux build-windows

clean:
	rm -rf dist
