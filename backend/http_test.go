package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestStaticFrontendWithAPIFallback(t *testing.T) {
	directory := t.TempDir()
	if err := os.WriteFile(filepath.Join(directory, "index.html"), []byte("<title>Cardloop</title>"), 0600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("CARDLOOP_FRONTEND_DIR", directory)
	routes := (&app{}).routes()
	page := httptest.NewRecorder()
	routes.ServeHTTP(page, httptest.NewRequest(http.MethodGet, "/", nil))
	if page.Code != 200 || !strings.Contains(page.Body.String(), "<title>Cardloop</title>") {
		t.Fatalf("frontend response: %d %s", page.Code, page.Body.String())
	}
	unknown := httptest.NewRecorder()
	routes.ServeHTTP(unknown, httptest.NewRequest(http.MethodGet, "/api/unknown", nil))
	if unknown.Code != 404 || !strings.HasPrefix(unknown.Header().Get("Content-Type"), "application/json") {
		t.Fatalf("API fallback response: %d %s", unknown.Code, unknown.Body.String())
	}
}
