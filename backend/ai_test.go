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
			GenerationConfig struct {
				ResponseMimeType string
				MaxOutputTokens  int
			}
		}
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			t.Error(err)
			w.WriteHeader(400)
			return
		}
		if len(input.Contents) != 1 || len(input.Contents[0].Parts) != 3 ||
			input.Contents[0].Parts[1].InlineData == nil ||
			input.Contents[0].Parts[1].InlineData.MIME != "image/webp" ||
			input.GenerationConfig.ResponseMimeType != "application/json" || input.GenerationConfig.MaxOutputTokens != 600 {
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
	result := observe(context.Background(), client, []photo{{"image/webp", "AAAA"}, {"image/jpeg", "BBBB"}}, false, false)
	if result.Mode != "gemini-vertex" || result.NextPhoto == "" || result.Readable == nil || *result.Readable {
		t.Fatalf("expected an extra photo prompt from the structured response, got %+v", result)
	}
}

func TestAgentPlatformFailureFallsBackToManualPhotoReview(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer server.Close()
	client := &geminiClient{client: server.Client(), endpoint: server.URL + "/model:generateContent", mode: "gemini-vertex"}
	output := observe(context.Background(), client, []photo{{"image/webp", "AAAA"}}, false, false)
	if output.Mode != "manual" || output.NextPhoto != "" || output.Readable != nil || !strings.Contains(output.Features, "運営が写真を確認") {
		t.Fatalf("expected the submitted photo to go directly to manual review, got %+v", output)
	}
}

func TestCardDetectionReturnsPrintedNumberOnlyForCardCandidates(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"candidates": []any{
			map[string]any{"content": map[string]any{"parts": []any{
				map[string]any{"text": `{"cards":[
					{"kind":"card","identifier":"ピカチュウ","printedNumber":"025/165 sv2a","top":0,"left":0,"bottom":500,"right":500},
					{"kind":"uncertain","printedNumber":"025/165","top":0,"left":500,"bottom":500,"right":1000}
				]}`},
			}}},
		}})
	}))
	defer server.Close()
	client := &geminiClient{client: server.Client(), endpoint: server.URL, mode: "gemini-vertex"}
	cards, mode := detectPhoto(context.Background(), client, photo{"image/webp", "AAAA"})
	if mode != "gemini-vertex" || len(cards) != 2 || cards[0].PrintedNumber != "SV2A-025/165" || cards[1].PrintedNumber != "" {
		t.Fatalf("unexpected detection: mode %q, cards %+v", mode, cards)
	}
}
