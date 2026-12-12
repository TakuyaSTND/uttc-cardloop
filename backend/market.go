package main

import (
	"context"
	"database/sql"
	"encoding/base64"
	"errors"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
)

const paymentLimit = 10000

var conditions = []string{"未使用に近い", "目立った傷なし", "やや傷あり", "傷あり"}

func validPrice(value int) bool { return value > 0 && value <= 1000000 }

type photo struct {
	MIME string `json:"mimeType"`
	Data string `json:"data"`
}

func decodePhoto(value string) (photo, error) {
	prefix, data, ok := strings.Cut(value, ",")
	mime, hasType := strings.CutPrefix(prefix, "data:")
	mime, hasEncoding := strings.CutSuffix(mime, ";base64")
	if !ok || !hasType || !hasEncoding || len(data) > 1_400_000 {
		return photo{}, rejected(400, "JPEG・PNG・WebP（約1MBまで）の写真を選んでください。")
	}
	bytes, err := base64.StdEncoding.DecodeString(data)
	if err != nil || len(bytes) < 12 || !slices.Contains([]string{"image/jpeg", "image/png", "image/webp"}, mime) || http.DetectContentType(bytes) != mime {
		return photo{}, rejected(400, "画像の形式を読み取れませんでした。")
	}
	return photo{mime, data}, nil
}

func sendPhoto(w http.ResponseWriter, image sql.NullString) error {
	if !image.Valid {
		return rejected(404, "写真が見つかりません。")
	}
	parsed, err := decodePhoto(image.String)
	if err != nil {
		return err
	}
	data, _ := base64.StdEncoding.DecodeString(parsed.Data)
	w.Header().Set("Content-Type", parsed.MIME)
	_, _ = w.Write(data)
	return nil
}

type scanner interface{ Scan(...any) error }
type listing struct {
	ID            string    `json:"id"`
	SellerID      string    `json:"seller_id"`
	Title         string    `json:"title"`
	Condition     string    `json:"condition"`
	Description   string    `json:"description"`
	Price         int       `json:"price"`
	Art           string    `json:"art"`
	Category      string    `json:"category"`
	CardReference string    `json:"card_reference,omitempty"`
	HasImage      bool      `json:"has_image"`
	ImageCount    int       `json:"image_count"`
	Created       time.Time `json:"created_at"`
	Seller        string    `json:"seller"`
	Sold          bool      `json:"sold"`
}

const listingSelect = `SELECT l.id,l.seller_id,l.title,l.condition,l.description,l.price,l.art,l.category,l.image IS NOT NULL,l.created_at,a.name,o.listing_id IS NOT NULL,
 (CASE WHEN l.image IS NULL THEN 0 ELSE 1 END)+(SELECT count(*) FROM listing_extra_images p WHERE p.listing_id=l.id),l.card_reference
 FROM listings l JOIN accounts a ON a.id=l.seller_id LEFT JOIN orders o ON o.listing_id=l.id`

func readListing(row scanner) (listing, error) {
	var l listing
	err := row.Scan(&l.ID, &l.SellerID, &l.Title, &l.Condition, &l.Description, &l.Price, &l.Art, &l.Category, &l.HasImage, &l.Created, &l.Seller, &l.Sold, &l.ImageCount, &l.CardReference)
	return l, err
}
func (a *app) listings(w http.ResponseWriter, r *http.Request) error {
	return a.writeListings(w, r, listingSelect+" ORDER BY l.created_at DESC,l.id DESC LIMIT 100")
}
func (a *app) writeListings(w http.ResponseWriter, r *http.Request, query string, args ...any) error {
	rows, err := a.db.QueryContext(r.Context(), query, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	result := []listing{}
	for rows.Next() {
		l, e := readListing(rows)
		if e != nil {
			return e
		}
		result = append(result, l)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	return jsonResponse(w, 200, result)
}
func (a *app) listing(w http.ResponseWriter, r *http.Request) error {
	l, err := readListing(a.db.QueryRowContext(r.Context(), listingSelect+" WHERE l.id=$1", r.PathValue("id")))
	if errors.Is(err, sql.ErrNoRows) {
		return rejected(404, "出品が見つかりません。")
	}
	if err != nil {
		return err
	}
	return jsonResponse(w, 200, l)
}
func (a *app) listingImage(w http.ResponseWriter, r *http.Request) error {
	var image sql.NullString
	err := a.db.QueryRowContext(r.Context(), "SELECT image FROM listings WHERE id=$1", r.PathValue("id")).Scan(&image)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	return sendPhoto(w, image)
}
func (a *app) extraListingImage(w http.ResponseWriter, r *http.Request) error {
	position, err := strconv.Atoi(r.PathValue("position"))
	if err != nil || position < 2 || position > maxListingImages {
		return rejected(404, "写真が見つかりません。")
	}
	var image sql.NullString
	err = a.db.QueryRowContext(r.Context(), "SELECT image FROM listing_extra_images WHERE listing_id=$1 AND position=$2", r.PathValue("id"), position).Scan(&image)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	return sendPhoto(w, image)
}

const maxListingImages = 3
const listingBodyLimit = 5 << 20

func normalizedListingImages(legacy string, images []string) ([]string, error) {
	if len(images) == 0 && legacy != "" {
		images = []string{legacy}
	}
	if len(images) > maxListingImages {
		return nil, rejected(400, "出品写真は3枚までです。")
	}
	for _, image := range images {
		if _, err := decodePhoto(image); err != nil {
			return nil, err
		}
	}
	return images, nil
}

func (a *app) createListing(w http.ResponseWriter, r *http.Request, u account) error {
	var data struct {
		Title, Description, Condition, Image, Category, CardReference string
		Price                                                         int
		Images                                                        []string
	}
	if err := inputWithLimit(w, r, &data, listingBodyLimit); err != nil {
		return err
	}
	title, description := field(data.Title, 80), field(data.Description, 1500)
	if title == "" || description == "" || !slices.Contains(conditions, data.Condition) || !validPrice(data.Price) {
		return rejected(400, "商品名、状態、説明、1円以上の整数価格を入力してください。")
	}
	if !slices.Contains([]string{"", "cards", "accessories", "other"}, data.Category) {
		return rejected(400, "選択できるカテゴリを指定してください。")
	}
	reference := ""
	if data.Category == "cards" {
		var err error
		reference, err = normalizedCardReference(data.CardReference)
		if err != nil {
			return err
		}
	}
	images, err := normalizedListingImages(data.Image, data.Images)
	if err != nil {
		return err
	}
	id := newToken()
	ctx := r.Context()
	_, err = inTransaction(ctx, a.db, func(tx *sql.Tx) (string, error) {
		var first string
		if len(images) > 0 {
			first = images[0]
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO listings(id,seller_id,title,condition,description,price,image,category,card_reference)
	VALUES($1,$2,$3,$4,$5,$6,NULLIF($7,''),$8,$9)`, id, u.ID, title, data.Condition, description, data.Price, first, data.Category, reference); err != nil {
			return "", err
		}
		for position, image := range images {
			if position == 0 {
				continue
			}
			if _, err := tx.ExecContext(ctx, "INSERT INTO listing_extra_images(listing_id,position,image) VALUES ($1,$2,$3)", id, position+1, image); err != nil {
				return "", err
			}
		}
		return id, nil
	})
	if err != nil {
		return err
	}
	return jsonResponse(w, 201, map[string]string{"id": id})
}

func favoritesTable(u account) string {
	if u.Demo {
		return "demo_listing_favorites"
	}
	return "listing_favorites"
}

func (a *app) favorites(w http.ResponseWriter, r *http.Request, u account) error {
	return a.writeListings(w, r, listingSelect+" JOIN "+favoritesTable(u)+" f ON f.listing_id=l.id WHERE f.account_id=$1 ORDER BY f.created_at DESC,f.listing_id", u.ID)
}

func (a *app) setFavorite(w http.ResponseWriter, r *http.Request, u account) error {
	var data struct{ Saved *bool }
	if err := input(w, r, &data); err != nil {
		return err
	}
	if data.Saved == nil {
		return rejected(400, "お気に入りの状態を指定してください。")
	}
	ctx, id := r.Context(), r.PathValue("id")
	table := favoritesTable(u)
	if *data.Saved {
		var stored string
		err := a.db.QueryRowContext(ctx, "INSERT INTO "+table+"(account_id,listing_id) SELECT $1,id FROM listings WHERE id=$2 "+
			"ON CONFLICT (account_id,listing_id) DO UPDATE SET created_at="+table+".created_at RETURNING listing_id", u.ID, id).Scan(&stored)
		if errors.Is(err, sql.ErrNoRows) {
			return rejected(404, "出品が見つかりません。")
		}
		if err != nil {
			return err
		}
	} else if _, err := a.db.ExecContext(ctx, "DELETE FROM "+table+" WHERE account_id=$1 AND listing_id=$2", u.ID, id); err != nil {
		return err
	}
	w.WriteHeader(204)
	return nil
}

type order struct {
	ListingID string    `json:"listing_id"`
	BuyerID   string    `json:"buyer_id"`
	Credit    int       `json:"credit"`
	Payment   int       `json:"payment"`
	Method    string    `json:"method"`
	Created   time.Time `json:"created_at"`
	Title     string    `json:"title,omitempty"`
}

func readOrder(row scanner) (order, error) {
	var o order
	err := row.Scan(&o.ListingID, &o.BuyerID, &o.Credit, &o.Payment, &o.Method, &o.Created, &o.Title)
	return o, err
}
func inTransaction[T any](ctx context.Context, db *sql.DB, work func(*sql.Tx) (T, error)) (T, error) {
	var zero T
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return zero, err
	}
	defer tx.Rollback()
	value, err := work(tx)
	if err != nil {
		return zero, err
	}
	if err = tx.Commit(); err != nil {
		return zero, err
	}
	return value, nil
}

type checkoutInput struct {
	Credit, Payment *int
	Method          string
}

func (data checkoutInput) amounts(price, balance int) (int, int, error) {
	credit := 0
	if data.Method == "balance" {
		credit = min(balance, price)
		if price-credit > paymentLimit {
			return 0, 0, rejected(409, "残高を充当した後の不足額が10,000円を超えています。")
		}
	}
	payment := price - credit
	if data.Credit == nil || data.Payment == nil || *data.Credit != credit || *data.Payment != payment {
		return 0, 0, rejected(409, "購入内訳が更新されました。金額を確認してから購入してください。")
	}
	return credit, payment, nil
}

func (a *app) buy(w http.ResponseWriter, r *http.Request, u account) error {
	var data checkoutInput
	if err := input(w, r, &data); err != nil {
		return err
	}
	if data.Method == "" {
		data.Method = "balance"
	}
	if data.Method != "card" && data.Method != "balance" {
		return rejected(400, "支払い方法を選んでください。")
	}
	ctx, id := r.Context(), r.PathValue("id")
	if u.Demo {
		return a.buyDemo(w, r, u, id, data)
	}
	receipt, err := inTransaction(ctx, a.db, func(tx *sql.Tx) (order, error) {
		var price int
		var seller, title string
		err := tx.QueryRowContext(ctx, "SELECT seller_id,price,title FROM listings WHERE id=$1 FOR UPDATE", id).Scan(&seller, &price, &title)
		if errors.Is(err, sql.ErrNoRows) {
			return order{}, rejected(404, "出品が見つかりません。")
		}
		if err != nil {
			return order{}, err
		}
		if seller == u.ID {
			return order{}, rejected(403, "自分の出品は購入できません。")
		}
		receipt, err := readOrder(tx.QueryRowContext(ctx, "SELECT listing_id,buyer_id,credit,payment,method,created_at,$2::text FROM orders WHERE listing_id=$1", id, title))
		if err == nil {
			if receipt.BuyerID != u.ID {
				return order{}, rejected(409, "この商品は売り切れました。")
			}
			return receipt, nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return order{}, err
		}
		if err := lookupAuthenticity(ctx, tx, u, id); err != nil {
			return order{}, err
		}
		var balance int
		if err = tx.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id=$1 FOR UPDATE", u.ID).Scan(&balance); err != nil {
			return order{}, err
		}
		credit, payment, err := data.amounts(price, balance)
		if err != nil {
			return order{}, err
		}
		if credit > 0 {
			if _, err = tx.ExecContext(ctx, "UPDATE accounts SET balance=balance-$1 WHERE id=$2", credit, u.ID); err != nil {
				return order{}, err
			}
		}
		return readOrder(tx.QueryRowContext(ctx, `INSERT INTO orders(listing_id,buyer_id,credit,payment,method) VALUES($1,$2,$3,$4,$5)
    RETURNING listing_id,buyer_id,credit,payment,method,created_at,$6::text`, id, u.ID, credit, payment, data.Method, title))
	})
	if err != nil {
		return err
	}
	return jsonResponse(w, 200, receipt)
}

func (a *app) orders(w http.ResponseWriter, r *http.Request, u account) error {
	query := `SELECT o.listing_id,o.buyer_id,o.credit,o.payment,o.method,o.created_at,l.title
 FROM orders o JOIN listings l ON l.id=o.listing_id WHERE o.buyer_id=$1 ORDER BY o.created_at DESC`
	if u.Demo {
		query = `SELECT listing_id,buyer_id,credit,payment,method,created_at,title FROM demo_orders WHERE buyer_id=$1 ORDER BY created_at DESC`
	}
	rows, err := a.db.QueryContext(r.Context(), query, u.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	result := []order{}
	for rows.Next() {
		o, e := readOrder(rows)
		if e != nil {
			return e
		}
		result = append(result, o)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	return jsonResponse(w, 200, result)
}

type message struct {
	ID       string    `json:"id"`
	Body     string    `json:"body"`
	SenderID string    `json:"sender_id"`
	Name     string    `json:"name"`
	Created  time.Time `json:"created_at"`
}
type conversation struct {
	ListingID string    `json:"listing_id"`
	BuyerID   string    `json:"buyer_id"`
	Title     string    `json:"title"`
	Partner   string    `json:"partner"`
	Body      string    `json:"body"`
	Created   time.Time `json:"created_at"`
}

func (a *app) thread(r *http.Request, u account) (string, string, error) {
	id, buyer := r.PathValue("id"), r.PathValue("buyer")
	var seller string
	var buyerExists, hasMessage bool
	err := a.db.QueryRowContext(r.Context(), `SELECT seller_id,EXISTS(SELECT 1 FROM accounts WHERE id=$2),
  EXISTS(SELECT 1 FROM messages WHERE listing_id=$1 AND buyer_id=$2) FROM listings WHERE id=$1`, id, buyer).Scan(&seller, &buyerExists, &hasMessage)
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", rejected(404, "出品が見つかりません。")
	}
	if err != nil {
		return "", "", err
	}
	if buyer == seller || (u.ID != buyer && u.ID != seller) {
		return "", "", rejected(403, "このDMは表示できません。")
	}
	if !buyerExists || (u.ID == seller && !hasMessage) {
		return "", "", rejected(404, "購入希望者からDMが届くと返信できます。")
	}
	return id, buyer, nil
}
func (a *app) inbox(w http.ResponseWriter, r *http.Request, u account) error {
	if u.Demo {
		return a.demoInbox(w, r, u)
	}
	rows, err := a.db.QueryContext(r.Context(), `SELECT * FROM (
  SELECT DISTINCT ON (m.listing_id,m.buyer_id) m.listing_id,m.buyer_id,l.title,a.name,m.body,m.created_at
  FROM messages m JOIN listings l ON l.id=m.listing_id JOIN accounts a ON a.id=CASE WHEN m.buyer_id=$1 THEN l.seller_id ELSE m.buyer_id END
  WHERE m.buyer_id=$1 OR l.seller_id=$1 ORDER BY m.listing_id,m.buyer_id,m.created_at DESC,m.id DESC
 ) threads ORDER BY created_at DESC`, u.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	result := []conversation{}
	for rows.Next() {
		var c conversation
		if err = rows.Scan(&c.ListingID, &c.BuyerID, &c.Title, &c.Partner, &c.Body, &c.Created); err != nil {
			return err
		}
		result = append(result, c)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	return jsonResponse(w, 200, result)
}
func (a *app) messages(w http.ResponseWriter, r *http.Request, u account) error {
	id, buyer, err := a.thread(r, u)
	if err != nil {
		return err
	}
	rows, err := a.db.QueryContext(r.Context(), `SELECT m.id,m.body,m.sender_id,a.name,m.created_at FROM messages m JOIN accounts a ON a.id=m.sender_id
   WHERE m.listing_id=$1 AND m.buyer_id=$2 ORDER BY created_at,m.id`, id, buyer)
	if err != nil {
		return err
	}
	defer rows.Close()
	result := []message{}
	for rows.Next() {
		var m message
		if err = rows.Scan(&m.ID, &m.Body, &m.SenderID, &m.Name, &m.Created); err != nil {
			return err
		}
		result = append(result, m)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	return jsonResponse(w, 200, result)
}
func (a *app) sendMessage(w http.ResponseWriter, r *http.Request, u account) error {
	id, buyer, err := a.thread(r, u)
	if err != nil {
		return err
	}
	var data struct{ Message string }
	if err = input(w, r, &data); err != nil {
		return err
	}
	body := field(data.Message, 1500)
	if body == "" {
		return rejected(400, "メッセージを入力してください。")
	}
	if _, err = a.db.ExecContext(r.Context(), "INSERT INTO messages(id,listing_id,buyer_id,sender_id,body) VALUES($1,$2,$3,$4,$5)", newToken(), id, buyer, u.ID, body); err != nil {
		return err
	}
	w.WriteHeader(204)
	return nil
}
