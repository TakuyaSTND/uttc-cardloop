package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestVertexPhotoObservationContract(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || !strings.HasSuffix(r.URL.Path, ":generateContent") {
			t.Errorf("unexpected request: %s %s", r.Method, r.URL.Path)
		}
		var input struct {
			Contents []struct {
				Parts []struct {
					Text       string
					InlineData *photo
				}
			}
			GenerationConfig struct{ ResponseMimeType string }
		}
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			t.Error(err)
			w.WriteHeader(400)
			return
		}
		if len(input.Contents) != 1 || len(input.Contents[0].Parts) != 3 ||
			input.Contents[0].Parts[1].InlineData == nil ||
			input.Contents[0].Parts[1].InlineData.MIME != "image/webp" ||
			input.GenerationConfig.ResponseMimeType != "application/json" {
			t.Errorf("unexpected generation input: %#v", input)
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"candidates": []any{
			map[string]any{"content": map[string]any{"parts": []any{
				map[string]any{"text": "thought", "thought": true},
				map[string]any{"text": `{"features":"番号が読めます。","condition":"四隅に光が反射しています。","nextPhoto":"","readable":false}`},
			}}},
		}})
	}))
	defer server.Close()
	client := &geminiClient{client: server.Client(), endpoint: server.URL + "/model:generateContent", mode: "gemini-vertex"}
	result, err := observe(context.Background(), client, []photo{{"image/webp", "AAAA"}, {"image/jpeg", "BBBB"}}, false, false)
	if err != nil {
		t.Fatal(err)
	}
	if result.Mode != "gemini-vertex" || result.NextPhoto == "" || result.Readable == nil || *result.Readable {
		t.Fatalf("expected an extra photo prompt from the structured response, got %+v", result)
	}
}

func TestAgentPlatformFailureDoesNotBecomeDemoOutput(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer server.Close()
	client := &geminiClient{client: server.Client(), endpoint: server.URL + "/model:generateContent", mode: "gemini-vertex"}
	if output, err := observe(context.Background(), client, []photo{{"image/webp", "AAAA"}}, false, false); err == nil || output.Mode == "demo" {
		t.Fatalf("expected provider error, got %+v %v", output, err)
	}
}
