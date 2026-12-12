package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
)

type privateDemoListing struct {
	listing
	ImageCount int      `json:"image_count"`
	DemoImages []string `json:"demo_images,omitempty"`
}

const demoListingFields = "id,account_id,title,condition,description,price,category,created_at,jsonb_array_length(images)"
const demoListingLimit = 10

func readDemoListing(l *privateDemoListing) []any {
	l.Art = "plain"
	l.Seller = "デモユーザー"
	return []any{&l.ID, &l.SellerID, &l.Title, &l.Condition, &l.Description, &l.Price, &l.Category, &l.Created, &l.ImageCount}
}

func (a *app) demoListings(w http.ResponseWriter, r *http.Request, u account) error {
	if !u.Demo {
		return rejected(403, "デモアカウントでログインしてください。")
	}
	rows, err := a.db.QueryContext(r.Context(), "SELECT "+demoListingFields+" FROM demo_listings WHERE account_id=$1 ORDER BY created_at DESC,id DESC", u.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	result := []privateDemoListing{}
	for rows.Next() {
		var item privateDemoListing
		if err = rows.Scan(readDemoListing(&item)...); err != nil {
			return err
		}
		result = append(result, item)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	return jsonResponse(w, 200, result)
}

func (a *app) demoListing(w http.ResponseWriter, r *http.Request, u account) error {
	if !u.Demo {
		return rejected(403, "デモアカウントでログインしてください。")
	}
	var item privateDemoListing
	var images []byte
	err := a.db.QueryRowContext(r.Context(), "SELECT "+demoListingFields+",images FROM demo_listings WHERE account_id=$1 AND id=$2",
		u.ID, r.PathValue("id")).Scan(append(readDemoListing(&item), &images)...)
	if errors.Is(err, sql.ErrNoRows) {
		return rejected(404, "出品が見つかりません。")
	}
	if err != nil {
		return err
	}
	if err = json.Unmarshal(images, &item.DemoImages); err != nil {
		return err
	}
	return jsonResponse(w, 200, item)
}

func (a *app) createDemoListing(w http.ResponseWriter, r *http.Request, u account) error {
	if !u.Demo {
		return rejected(403, "デモアカウントでログインしてください。")
	}
	var data struct {
		Title, Condition, Description, Category, Image string
		Images                                         []string
		Price                                          int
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
	images, err := normalizedListingImages(data.Image, data.Images)
	if err != nil {
		return err
	}
	if images == nil {
		images = []string{}
	}
	imageJSON, err := json.Marshal(images)
	if err != nil {
		return err
	}
	ctx := r.Context()
	id, err := inTransaction(ctx, a.db, func(tx *sql.Tx) (string, error) {
		var owner string
		if err := tx.QueryRowContext(ctx, "SELECT id FROM demo_accounts WHERE id=$1 FOR UPDATE", u.ID).Scan(&owner); err != nil {
			return "", err
		}
		var count int
		if err := tx.QueryRowContext(ctx, "SELECT count(*) FROM demo_listings WHERE account_id=$1", owner).Scan(&count); err != nil {
			return "", err
		}
		if count >= demoListingLimit {
			return "", rejected(409, "デモで出品できるのは1回のログインにつき10件までです。")
		}
		id := "demo-listing-" + newToken()
		if _, err := tx.ExecContext(ctx, `INSERT INTO demo_listings(id,account_id,title,condition,description,price,category,images)
		  VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, id, owner, title, data.Condition, description, data.Price, data.Category, string(imageJSON)); err != nil {
			return "", err
		}
		_, err := tx.ExecContext(ctx, `INSERT INTO demo_messages(account_id,listing_id,mine,peer,body)
		  VALUES($1,$2,false,'サンプル購入者','商品を見ました。商品の状態を教えてもらえますか？')`, owner, id)
		return id, err
	})
	if err != nil {
		return err
	}
	return jsonResponse(w, 201, map[string]string{"id": id})
}

func (a *app) demoThreadPeer(ctx context.Context, u account, id string) (string, error) {
	if !u.Demo {
		return "", rejected(403, "デモアカウントでログインしてください。")
	}
	var peer string
	err := a.db.QueryRowContext(ctx, `SELECT 'サンプル購入者' FROM demo_listings WHERE account_id=$1 AND id=$2
	  UNION ALL SELECT 'サンプル出品者' FROM listings WHERE seller_id='sample-seller' AND id=$2`, u.ID, id).Scan(&peer)
	if errors.Is(err, sql.ErrNoRows) {
		return "", rejected(404, "デモで扱える出品が見つかりません。")
	}
	return peer, err
}

func (a *app) demoInbox(w http.ResponseWriter, r *http.Request, u account) error {
	rows, err := a.db.QueryContext(r.Context(), `SELECT t.listing_id,COALESCE(d.title,l.title),t.peer,t.body,t.created_at
	  FROM (SELECT DISTINCT ON (listing_id) listing_id,peer,body,created_at,id FROM demo_messages
	    WHERE account_id=$1 ORDER BY listing_id,id DESC) t
	  LEFT JOIN demo_listings d ON d.account_id=$1 AND d.id=t.listing_id
	  LEFT JOIN listings l ON l.seller_id='sample-seller' AND l.id=t.listing_id
	  WHERE d.id IS NOT NULL OR l.id IS NOT NULL ORDER BY t.id DESC`, u.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	result := []conversation{}
	for rows.Next() {
		c := conversation{BuyerID: u.ID}
		if err = rows.Scan(&c.ListingID, &c.Title, &c.Partner, &c.Body, &c.Created); err != nil {
			return err
		}
		result = append(result, c)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	return jsonResponse(w, 200, result)
}

func (a *app) demoMessages(w http.ResponseWriter, r *http.Request, u account) error {
	id := r.PathValue("id")
	if _, err := a.demoThreadPeer(r.Context(), u, id); err != nil {
		return err
	}
	rows, err := a.db.QueryContext(r.Context(), `SELECT id::text,body,
	  CASE WHEN mine THEN account_id ELSE 'demo-peer' END,
	  CASE WHEN mine THEN 'デモユーザー' ELSE peer END,created_at
	  FROM demo_messages WHERE account_id=$1 AND listing_id=$2 ORDER BY demo_messages.id`, u.ID, id)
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

func (a *app) sendDemoMessage(w http.ResponseWriter, r *http.Request, u account) error {
	id := r.PathValue("id")
	ctx := r.Context()
	peer, err := a.demoThreadPeer(ctx, u, id)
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
	reply := "デモ用の自動返信です。メッセージありがとうございます。商品説明に記載の内容を参考にしてください。"
	if peer == "サンプル購入者" {
		reply = "デモ用の自動返信です。ご回答ありがとうございます。検討します。"
	}
	_, err = inTransaction(ctx, a.db, func(tx *sql.Tx) (bool, error) {
		var owner string
		if err := tx.QueryRowContext(ctx, "SELECT id FROM demo_accounts WHERE id=$1 FOR UPDATE", u.ID).Scan(&owner); err != nil {
			return false, err
		}
		var count int
		if err := tx.QueryRowContext(ctx, "SELECT count(*) FROM demo_messages WHERE account_id=$1", owner).Scan(&count); err != nil {
			return false, err
		}
		if count >= 200 {
			return false, rejected(409, "このデモのメッセージ上限に達しました。")
		}
		_, err := tx.ExecContext(ctx, `INSERT INTO demo_messages(account_id,listing_id,mine,peer,body)
		  VALUES($1,$2,true,$3,$4),($1,$2,false,$3,$5)`, owner, id, peer, body, reply)
		return err == nil, err
	})
	if err != nil {
		return err
	}
	w.WriteHeader(204)
	return nil
}
