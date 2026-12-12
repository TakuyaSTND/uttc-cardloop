package main

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/mail"
	"os"
	"slices"
	"strings"
	"unicode/utf8"

	"golang.org/x/crypto/scrypt"
)

type app struct {
	db       *sql.DB
	ai       *geminiClient
	firebase *firebaseAuth
}
type account struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Role    string `json:"role"`
	Balance int    `json:"balance"`
	Demo    bool   `json:"demo,omitempty"`
}

// These public demo values only start a temporary, sample-only account.
const demoEmail = "demo@try.cardloop.invalid"
const demoPassword = "cardloop-sample-only"

type problem struct {
	status  int
	message string
}

func (p problem) Error() string                 { return p.message }
func rejected(status int, message string) error { return problem{status, message} }

type endpoint func(http.ResponseWriter, *http.Request) error
type memberEndpoint func(http.ResponseWriter, *http.Request, account) error

func (a *app) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", wrap(a.health))
	mux.HandleFunc("GET /api/config", wrap(a.config))
	mux.HandleFunc("POST /api/register", wrap(a.register))
	mux.HandleFunc("POST /api/login", wrap(a.login))
	mux.HandleFunc("POST /api/logout", a.member(a.logout))
	mux.HandleFunc("POST /api/demo/restart", a.member(a.restartDemo))
	mux.HandleFunc("GET /api/me", a.member(func(w http.ResponseWriter, r *http.Request, u account) error { return jsonResponse(w, 200, u) }))
	mux.HandleFunc("GET /api/listings", wrap(a.listings))
	mux.HandleFunc("GET /api/listings/{id}", wrap(a.listing))
	mux.HandleFunc("GET /api/listings/{id}/image", wrap(a.listingImage))
	mux.HandleFunc("GET /api/listings/{id}/images/{position}", wrap(a.extraListingImage))
	mux.HandleFunc("GET /api/favorites", a.member(a.favorites))
	mux.HandleFunc("POST /api/listings/{id}/favorite", a.member(a.setFavorite))
	mux.HandleFunc("POST /api/listings", a.member(a.createListing))
	mux.HandleFunc("POST /api/listings/{id}/buy", a.member(a.buy))
	mux.HandleFunc("GET /api/demo/listings", a.member(a.demoListings))
	mux.HandleFunc("POST /api/demo/listings", a.member(a.createDemoListing))
	mux.HandleFunc("GET /api/demo/listings/{id}", a.member(a.demoListing))
	mux.HandleFunc("GET /api/demo/listings/{id}/dm", a.member(a.demoMessages))
	mux.HandleFunc("POST /api/demo/listings/{id}/dm", a.member(a.sendDemoMessage))
	mux.HandleFunc("GET /api/listings/{id}/authenticity", a.member(a.authenticityStatus))
	mux.HandleFunc("POST /api/listings/{id}/authenticity", a.member(a.requestAuthenticity))
	mux.HandleFunc("POST /api/demo/authenticity/{id}", a.member(a.reviewDemoAuthenticity))
	mux.HandleFunc("GET /api/operations/authenticity", a.member(a.authenticityQueue))
	mux.HandleFunc("POST /api/operations/authenticity/{id}", a.member(a.reviewAuthenticity))
	mux.HandleFunc("GET /api/orders", a.member(a.orders))
	mux.HandleFunc("GET /api/inbox", a.member(a.inbox))
	mux.HandleFunc("GET /api/listings/{id}/dm/{buyer}", a.member(a.messages))
	mux.HandleFunc("POST /api/listings/{id}/dm/{buyer}", a.member(a.sendMessage))
	mux.HandleFunc("POST /api/description", a.member(a.description))
	mux.HandleFunc("POST /api/estimates", a.member(a.estimate))
	mux.HandleFunc("POST /api/cards/detect", a.member(a.detectCards))
	mux.HandleFunc("GET /api/estimates", a.member(a.savedEstimates))
	mux.HandleFunc("GET /api/estimates/{id}/image", a.member(a.estimateImage))
	mux.HandleFunc("POST /api/estimates/{id}/withdraw", a.member(a.withdrawEstimate))
	mux.HandleFunc("POST /api/trades", a.member(a.requestTrade))
	mux.HandleFunc("GET /api/trades", a.member(a.trades))
	mux.HandleFunc("GET /api/balance/history", a.member(a.balanceHistory))
	mux.HandleFunc("GET /api/operations/trades", a.member(a.operations))
	mux.HandleFunc("GET /api/trades/{id}/image", a.member(a.tradeImage))
	mux.HandleFunc("POST /api/trades/{id}/action", a.member(a.transition))
	mux.HandleFunc("/api/", wrap(func(w http.ResponseWriter, r *http.Request) error {
		return rejected(404, "ページが見つかりません。")
	}))
	if dir := os.Getenv("CARDLOOP_FRONTEND_DIR"); dir != "" {
		mux.Handle("/", http.FileServer(http.Dir(dir)))
	}
	origins := strings.Split(os.Getenv("FRONTEND_ORIGIN"), ",")
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			w.Header().Set("Cache-Control", "no-store")
			origin := r.Header.Get("Origin")
			if origin != "" && slices.Contains(origins, origin) {
				w.Header().Set("Access-Control-Allow-Origin", origin)
				w.Header().Set("Vary", "Origin")
				w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
			}
			if r.Method == "OPTIONS" {
				w.WriteHeader(204)
				return
			}
		}
		mux.ServeHTTP(w, r)
	})
}

func wrap(handler endpoint) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if err := handler(w, r); err != nil {
			var issue problem
			if !errors.As(err, &issue) {
				log.Printf("%s %s: %T %v", r.Method, r.Pattern, err, err)
				issue = problem{500, "処理中にエラーが発生しました。"}
			}
			_ = jsonResponse(w, issue.status, map[string]string{"error": issue.message})
		}
	}
}

func jsonResponse(w http.ResponseWriter, status int, value any) error {
	payload, err := json.Marshal(value)
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write(payload)
	return nil
}

func input(w http.ResponseWriter, r *http.Request, target any) error {
	return inputWithLimit(w, r, target, 3<<20)
}

func inputWithLimit(w http.ResponseWriter, r *http.Request, target any, maxBytes int64) error {
	reader := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBytes))
	if err := reader.Decode(target); err != nil {
		var sizeErr *http.MaxBytesError
		if errors.As(err, &sizeErr) {
			return rejected(413, "画像が大きすぎます。")
		}
		return rejected(400, "入力を読み取れませんでした。")
	}
	if reader.Decode(new(any)) != io.EOF {
		return rejected(400, "入力を読み取れませんでした。")
	}
	return nil
}

func field(value string, max int) string {
	value = strings.TrimSpace(value)
	if utf8.RuneCountInString(value) > max {
		return string([]rune(value)[:max])
	}
	return value
}

func normalizedEmail(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	parsed, err := mail.ParseAddress(value)
	_, domain, hasDomain := strings.Cut(value, "@")
	if err != nil || parsed.Address != value || len(value) > 254 || !hasDomain || !strings.Contains(domain, ".") {
		return ""
	}
	return value
}

func newToken() string {
	value := make([]byte, 32)
	if _, err := rand.Read(value); err != nil {
		panic(err)
	}
	return hex.EncodeToString(value)
}
func tokenHash(token string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(token))) }

func passwordRecord(password string) string {
	salt := newToken()
	key, err := scrypt.Key([]byte(password), []byte(salt), 32768, 8, 1, 32)
	if err != nil {
		panic(err)
	}
	return salt + ":" + hex.EncodeToString(key)
}
func passwordMatches(password, record string) bool {
	salt, digest, ok := strings.Cut(record, ":")
	if !ok {
		return false
	}
	expect, err := hex.DecodeString(digest)
	if err != nil {
		return false
	}
	key, err := scrypt.Key([]byte(password), []byte(salt), 32768, 8, 1, 32)
	return err == nil && subtle.ConstantTimeCompare(key, expect) == 1
}

func (a *app) member(handler memberEndpoint) http.HandlerFunc {
	return wrap(func(w http.ResponseWriter, r *http.Request) error {
		u := account{}
		token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !ok || len(token) != 64 {
			return rejected(401, "ログインしてください。")
		}
		err := a.db.QueryRowContext(r.Context(), `SELECT a.id,a.name,a.role,a.balance,false FROM sessions s
    JOIN accounts a ON a.id=s.account_id WHERE s.hash=$1 AND s.expires_at>now()
		UNION ALL SELECT id,'デモユーザー','member',balance,true FROM demo_accounts WHERE session_hash=$1 AND expires_at>now()`,
			tokenHash(token)).Scan(&u.ID, &u.Name, &u.Role, &u.Balance, &u.Demo)
		if errors.Is(err, sql.ErrNoRows) {
			return rejected(401, "ログインしてください。")
		}
		if err != nil {
			return err
		}
		if u.Demo {
			switch r.Pattern {
			case "GET /api/me", "GET /api/orders", "GET /api/inbox", "GET /api/trades", "GET /api/estimates", "GET /api/balance/history",
				"POST /api/estimates/{id}/withdraw",
				"POST /api/estimates", "POST /api/cards/detect", "POST /api/trades", "POST /api/trades/{id}/action",
				"POST /api/listings/{id}/buy", "GET /api/listings/{id}/authenticity", "POST /api/listings/{id}/authenticity",
				"GET /api/demo/listings", "POST /api/demo/listings", "GET /api/demo/listings/{id}",
				"GET /api/demo/listings/{id}/dm", "POST /api/demo/listings/{id}/dm",
				"POST /api/demo/authenticity/{id}", "POST /api/demo/restart", "POST /api/logout",
				"GET /api/favorites", "POST /api/listings/{id}/favorite":
			default:
				return rejected(403, "デモではサンプル写真の査定を試せます。")
			}
		}
		return handler(w, r, u)
	})
}

func (a *app) issueSession(w http.ResponseWriter, r *http.Request, u account, status int) error {
	token := newToken()
	if _, err := a.db.ExecContext(r.Context(), "INSERT INTO sessions(hash,account_id) VALUES($1,$2)", tokenHash(token), u.ID); err != nil {
		return err
	}
	return writeSession(w, status, u, token)
}

func writeSession(w http.ResponseWriter, status int, u account, token string) error {
	return jsonResponse(w, status, struct {
		User  account `json:"user"`
		Token string  `json:"token"`
	}{u, token})
}

func (a *app) register(w http.ResponseWriter, r *http.Request) error {
	var data struct{ Email, Name, Password string }
	if err := input(w, r, &data); err != nil {
		return err
	}
	email, name := normalizedEmail(data.Email), field(data.Name, 40)
	if email == "" || name == "" || utf8.RuneCountInString(data.Password) < 8 || len(data.Password) > 512 {
		return rejected(400, "表示名、メールアドレス、8文字以上のパスワードを入力してください。")
	}
	if email == demoEmail {
		return rejected(409, "このメールアドレスはデモ専用です。")
	}
	var uid, record string
	if a.firebase == nil {
		record = passwordRecord(data.Password)
	} else {
		var existing bool
		if err := a.db.QueryRowContext(r.Context(), "SELECT EXISTS (SELECT 1 FROM accounts WHERE email=$1)", email).Scan(&existing); err != nil {
			return err
		}
		if existing {
			return rejected(409, "このメールアドレスは登録済みです。")
		}
		var err error
		uid, err = a.firebase.createOrResume(r.Context(), email, data.Password)
		if err != nil {
			return authFailure(err, true)
		}
	}
	var u account
	err := a.db.QueryRowContext(r.Context(), `INSERT INTO accounts(id,email,name,password,firebase_uid) VALUES($1,$2,$3,$4,NULLIF($5,''))
   ON CONFLICT DO NOTHING RETURNING id,name,role,balance`, newToken(), email, name, record, uid).Scan(&u.ID, &u.Name, &u.Role, &u.Balance)
	if errors.Is(err, sql.ErrNoRows) {
		return rejected(409, "このメールアドレスは登録済みです。")
	}
	if err != nil {
		return err
	}
	return a.issueSession(w, r, u, 201)
}

func (a *app) login(w http.ResponseWriter, r *http.Request) error {
	var data struct{ Email, Password string }
	if err := input(w, r, &data); err != nil {
		return err
	}
	email := normalizedEmail(data.Email)
	if email == demoEmail && data.Password == demoPassword {
		return a.startDemo(w, r)
	}
	var u account
	var record string
	var uid sql.NullString
	err := a.db.QueryRowContext(r.Context(), "SELECT id,name,role,balance,password,firebase_uid FROM accounts WHERE email=$1", email).
		Scan(&u.ID, &u.Name, &u.Role, &u.Balance, &record, &uid)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if err != nil || len(data.Password) > 512 {
		return rejected(401, "メールアドレスかパスワードを確認してください。")
	}
	switch {
	case uid.Valid:
		if a.firebase == nil {
			return authFailure(firebaseUnavailable, false)
		}
		verified, err := a.firebase.signIn(r.Context(), email, data.Password)
		if err != nil {
			return authFailure(err, false)
		}
		if verified != uid.String {
			return rejected(401, "メールアドレスかパスワードを確認してください。")
		}
	case !passwordMatches(data.Password, record):
		return rejected(401, "メールアドレスかパスワードを確認してください。")
	case a.firebase != nil:
		if err := a.linkFirebase(r, u.ID, email, data.Password, record); err != nil {
			return err
		}
	}
	return a.issueSession(w, r, u, 200)
}

func (a *app) linkFirebase(r *http.Request, id, email, password, record string) error {
	ctx := r.Context()
	uid, err := a.firebase.createOrResume(ctx, email, password)
	if err != nil {
		return authFailure(err, false)
	}
	changed, err := a.db.ExecContext(ctx, `UPDATE accounts SET firebase_uid=$1,password=''
   WHERE id=$2 AND email=$3 AND password=$4 AND firebase_uid IS NULL`, uid, id, email, record)
	if err != nil {
		return err
	}
	if count, err := changed.RowsAffected(); err != nil || count == 1 {
		return err
	}
	// A concurrent sign-in may already have linked the same Firebase identity.
	var linked bool
	if err := a.db.QueryRowContext(ctx, "SELECT EXISTS (SELECT 1 FROM accounts WHERE id=$1 AND email=$2 AND firebase_uid=$3)", id, email, uid).Scan(&linked); err != nil {
		return err
	}
	if !linked {
		return rejected(409, "アカウントが更新されました。もう一度ログインしてください。")
	}
	return nil
}

func newDemoSession() (account, string) {
	return account{ID: "demo-" + newToken(), Name: "デモユーザー", Role: "member", Demo: true}, newToken()
}

func (a *app) startDemo(w http.ResponseWriter, r *http.Request) error {
	u, token := newDemoSession()
	if _, err := a.db.ExecContext(r.Context(), `WITH expired AS (DELETE FROM demo_accounts WHERE expires_at<=now())
    INSERT INTO demo_accounts(id,session_hash) VALUES ($1,$2)`, u.ID, tokenHash(token)); err != nil {
		return err
	}
	return writeSession(w, 200, u, token)
}

func (a *app) restartDemo(w http.ResponseWriter, r *http.Request, u account) error {
	if !u.Demo {
		return rejected(403, "デモアカウントでログインしてください。")
	}
	next, token := newDemoSession()
	ctx := r.Context()
	_, err := inTransaction(ctx, a.db, func(tx *sql.Tx) (struct{}, error) {
		var discarded string
		err := tx.QueryRowContext(ctx, "DELETE FROM demo_accounts WHERE id=$1 RETURNING id", u.ID).Scan(&discarded)
		if errors.Is(err, sql.ErrNoRows) {
			return struct{}{}, rejected(401, "デモにログインしてください。")
		}
		if err != nil {
			return struct{}{}, err
		}
		_, err = tx.ExecContext(ctx, "INSERT INTO demo_accounts(id,session_hash) VALUES ($1,$2)", next.ID, tokenHash(token))
		return struct{}{}, err
	})
	if err != nil {
		return err
	}
	return writeSession(w, 200, next, token)
}

func (a *app) logout(w http.ResponseWriter, r *http.Request, u account) error {
	token, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	query := "DELETE FROM sessions WHERE hash=$1"
	if u.Demo {
		query = "DELETE FROM demo_accounts WHERE session_hash=$1"
	}
	if _, err := a.db.ExecContext(r.Context(), query, tokenHash(token)); err != nil {
		return err
	}
	w.WriteHeader(204)
	return nil
}

func (a *app) health(w http.ResponseWriter, r *http.Request) error {
	if err := a.db.PingContext(r.Context()); err != nil {
		return err
	}
	provider := "cardloop"
	if a.firebase != nil {
		provider = "firebase"
	}
	return jsonResponse(w, 200, map[string]any{"ok": true, "geminiConfigured": a.ai != nil, "geminiMode": a.geminiMode(), "authProvider": provider})
}
func (a *app) geminiMode() string {
	if a.ai == nil {
		return ""
	}
	return a.ai.mode
}

func (a *app) config(w http.ResponseWriter, r *http.Request) error {
	return jsonResponse(w, 200, map[string]any{
		"catalog": catalog, "conditions": conditions, "limit": paymentLimit, "gemini": a.ai != nil, "geminiMode": a.geminiMode(),
		"demoLogin":       map[string]string{"email": demoEmail, "password": demoPassword},
		"guidedAppraisal": true,
	})
}
