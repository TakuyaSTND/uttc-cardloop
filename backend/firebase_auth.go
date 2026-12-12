package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

type firebaseAuth struct {
	client   *http.Client
	endpoint string
	apiKey   string
}

type firebaseError string

func (e firebaseError) Error() string { return string(e) }

const firebaseUnavailable = firebaseError("firebase authentication unavailable")

func newFirebaseAuth() *firebaseAuth {
	key := strings.TrimSpace(os.Getenv("FIREBASE_AUTH_API_KEY"))
	if key == "" {
		return nil
	}
	return &firebaseAuth{
		client:   &http.Client{Timeout: 8 * time.Second, CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }},
		endpoint: "https://identitytoolkit.googleapis.com/v1/accounts:",
		apiKey:   key,
	}
}

func (f *firebaseAuth) password(ctx context.Context, method, email, password string) (string, error) {
	input, err := json.Marshal(struct {
		Email             string `json:"email"`
		Password          string `json:"password"`
		ReturnSecureToken bool   `json:"returnSecureToken"`
	}{email, password, true})
	if err != nil {
		return "", firebaseUnavailable
	}
	endpoint := f.endpoint + method + "?key=" + url.QueryEscape(f.apiKey)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(input))
	if err != nil {
		return "", firebaseUnavailable
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := f.client.Do(req)
	if err != nil {
		return "", firebaseUnavailable
	}
	defer res.Body.Close()
	var result struct {
		UID   string `json:"localId"`
		Email string `json:"email"`
		Error struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if err = json.NewDecoder(io.LimitReader(res.Body, 64<<10)).Decode(&result); err != nil {
		return "", firebaseUnavailable
	}
	if res.StatusCode != http.StatusOK {
		code, _, _ := strings.Cut(result.Error.Message, " : ")
		switch code {
		case "INVALID_LOGIN_CREDENTIALS", "EMAIL_NOT_FOUND", "INVALID_PASSWORD", "USER_DISABLED", "INVALID_EMAIL", "EMAIL_EXISTS", "WEAK_PASSWORD", "PASSWORD_DOES_NOT_MEET_REQUIREMENTS", "TOO_MANY_ATTEMPTS_TRY_LATER":
			return "", firebaseError(code)
		}
		return "", firebaseUnavailable
	}
	if result.UID == "" || len(result.UID) > 128 || normalizedEmail(result.Email) != email {
		return "", firebaseUnavailable
	}
	return result.UID, nil
}

func (f *firebaseAuth) signIn(ctx context.Context, email, password string) (string, error) {
	return f.password(ctx, "signInWithPassword", email, password)
}

func (f *firebaseAuth) createOrResume(ctx context.Context, email, password string) (string, error) {
	uid, err := f.password(ctx, "signUp", email, password)
	if errors.Is(err, firebaseError("EMAIL_EXISTS")) {
		// Recover when Firebase created the account but the local write did not finish.
		// Possession of the email string alone cannot link a Firebase account.
		return f.signIn(ctx, email, password)
	}
	return uid, err
}

func authFailure(err error, registering bool) error {
	switch err {
	case firebaseError("TOO_MANY_ATTEMPTS_TRY_LATER"):
		return rejected(429, "試行回数が多いため、時間をおいてお試しください。")
	case firebaseError("INVALID_EMAIL"):
		return rejected(400, "メールアドレスを確認してください。")
	case firebaseError("WEAK_PASSWORD"), firebaseError("PASSWORD_DOES_NOT_MEET_REQUIREMENTS"):
		return rejected(400, "パスワードを変更してお試しください。")
	case firebaseError("INVALID_LOGIN_CREDENTIALS"), firebaseError("EMAIL_NOT_FOUND"), firebaseError("INVALID_PASSWORD"), firebaseError("USER_DISABLED"):
		if registering {
			return rejected(409, "このメールアドレスでは登録できません。")
		}
		return rejected(401, "メールアドレスかパスワードを確認してください。")
	default:
		return rejected(503, "現在ログインサービスに接続できません。時間をおいてお試しください。")
	}
}
