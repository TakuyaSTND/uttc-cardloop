package main

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"time"
)

const authenticityMinimum = 10000
const authenticityFields = "id,listing_id,status,created_at,reviewed_at"

type authenticityReview struct {
	ID         string     `json:"id"`
	ListingID  string     `json:"listing_id"`
	Status     string     `json:"status"`
	Created    time.Time  `json:"created_at"`
	ReviewedAt *time.Time `json:"reviewed_at,omitempty"`
	Title      string     `json:"title,omitempty"`
}

type authenticityListing struct {
	SellerID string
	Category string
	Price    int
	Taken    bool
}

func (l authenticityListing) eligible(u account) bool {
	return l.Category == "cards" && l.Price >= authenticityMinimum && l.SellerID != u.ID && !l.Taken &&
		(!u.Demo || l.SellerID == "sample-seller")
}

func authenticityReviewTable(demo bool) string {
	if demo {
		return "demo_authenticity_reviews"
	}
	return "authenticity_reviews"
}

func readAuthenticity(row scanner) (authenticityReview, error) {
	var review authenticityReview
	var reviewed sql.NullTime
	err := row.Scan(&review.ID, &review.ListingID, &review.Status, &review.Created, &reviewed)
	if reviewed.Valid {
		review.ReviewedAt = &reviewed.Time
	}
	return review, err
}

func lookupAuthenticity(ctx context.Context, tx *sql.Tx, u account, id string) error {
	var status string
	err := tx.QueryRowContext(ctx, "SELECT status FROM "+authenticityReviewTable(u.Demo)+" WHERE buyer_id=$1 AND listing_id=$2", u.ID, id).Scan(&status)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	switch status {
	case "passed":
		return nil
	case "pending":
		return rejected(409, "模擬真贋確認の結果が出るまで購入できません。")
	default:
		return rejected(409, "模擬真贋確認が未通過のため、この購入には進めません。")
	}
}

const authenticityListingSQL = `SELECT seller_id,category,price,
  CASE WHEN $2 THEN EXISTS (SELECT 1 FROM demo_orders WHERE listing_id=l.id AND buyer_id=$3)
       ELSE EXISTS (SELECT 1 FROM orders WHERE listing_id=l.id) END
  FROM listings l WHERE id=$1`

func readAuthenticityListing(row scanner) (authenticityListing, error) {
	var item authenticityListing
	err := row.Scan(&item.SellerID, &item.Category, &item.Price, &item.Taken)
	if errors.Is(err, sql.ErrNoRows) {
		return item, rejected(404, "出品が見つかりません。")
	}
	return item, err
}

func (a *app) authenticityStatus(w http.ResponseWriter, r *http.Request, u account) error {
	id := r.PathValue("id")
	ctx := r.Context()
	item, err := readAuthenticityListing(a.db.QueryRowContext(ctx, authenticityListingSQL, id, u.Demo, u.ID))
	if err != nil {
		return err
	}
	var current *authenticityReview
	if item.Category == "cards" && item.Price >= authenticityMinimum && (!u.Demo || item.SellerID == "sample-seller") {
		review, err := readAuthenticity(a.db.QueryRowContext(ctx, "SELECT "+authenticityFields+" FROM "+authenticityReviewTable(u.Demo)+
			" WHERE buyer_id=$1 AND listing_id=$2", u.ID, id))
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if err == nil {
			current = &review
		}
	}
	return jsonResponse(w, 200, map[string]any{"eligible": item.eligible(u), "simulated": true, "review": current})
}

func (a *app) requestAuthenticity(w http.ResponseWriter, r *http.Request, u account) error {
	id := r.PathValue("id")
	ctx := r.Context()
	review, err := inTransaction(ctx, a.db, func(tx *sql.Tx) (authenticityReview, error) {
		// Match checkout lock order to keep new requests and purchases mutually consistent.
		if u.Demo {
			var owner string
			if err := tx.QueryRowContext(ctx, "SELECT id FROM demo_accounts WHERE id=$1 FOR UPDATE", u.ID).Scan(&owner); err != nil {
				return authenticityReview{}, err
			}
		}
		var lockedID string
		err := tx.QueryRowContext(ctx, "SELECT id FROM listings WHERE id=$1 FOR UPDATE", id).Scan(&lockedID)
		if errors.Is(err, sql.ErrNoRows) {
			return authenticityReview{}, rejected(404, "出品が見つかりません。")
		}
		if err != nil {
			return authenticityReview{}, err
		}
		item, err := readAuthenticityListing(tx.QueryRowContext(ctx, authenticityListingSQL, lockedID, u.Demo, u.ID))
		if err != nil {
			return authenticityReview{}, err
		}
		if !item.eligible(u) {
			return authenticityReview{}, rejected(409, "この商品は模擬真贋確認の受付対象外です。")
		}
		table := authenticityReviewTable(u.Demo)
		_, err = tx.ExecContext(ctx, "INSERT INTO "+table+"(id,buyer_id,listing_id) VALUES($1,$2,$3) ON CONFLICT(buyer_id,listing_id) DO NOTHING",
			newToken(), u.ID, id)
		if err != nil {
			return authenticityReview{}, err
		}
		return readAuthenticity(tx.QueryRowContext(ctx, "SELECT "+authenticityFields+" FROM "+table+" WHERE buyer_id=$1 AND listing_id=$2", u.ID, id))
	})
	if err != nil {
		return err
	}
	return jsonResponse(w, 200, review)
}

func (a *app) authenticityQueue(w http.ResponseWriter, r *http.Request, u account) error {
	if u.Role != "operator" || u.Demo {
		return rejected(403, "運営アカウントでログインしてください。")
	}
	rows, err := a.db.QueryContext(r.Context(), `SELECT r.id,r.listing_id,r.status,r.created_at,r.reviewed_at,l.title
	  FROM authenticity_reviews r JOIN listings l ON l.id=r.listing_id
	  WHERE l.seller_id<>$1 AND r.buyer_id<>$1
	  ORDER BY (r.status='pending') DESC,r.created_at DESC LIMIT 100`, u.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	result := []authenticityReview{}
	for rows.Next() {
		var review authenticityReview
		var reviewed sql.NullTime
		if err = rows.Scan(&review.ID, &review.ListingID, &review.Status, &review.Created, &reviewed, &review.Title); err != nil {
			return err
		}
		if reviewed.Valid {
			review.ReviewedAt = &reviewed.Time
		}
		result = append(result, review)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	return jsonResponse(w, 200, result)
}

func (a *app) reviewAuthenticity(w http.ResponseWriter, r *http.Request, u account) error {
	if u.Role != "operator" || u.Demo {
		return rejected(403, "運営アカウントでログインしてください。")
	}
	return a.setAuthenticityResult(w, r, u,
		"review.buyer_id<>$3 AND EXISTS(SELECT 1 FROM listings l WHERE l.id=review.listing_id AND l.seller_id<>$3)")
}

func (a *app) reviewDemoAuthenticity(w http.ResponseWriter, r *http.Request, u account) error {
	if !u.Demo {
		return rejected(403, "デモアカウントでログインしてください。")
	}
	return a.setAuthenticityResult(w, r, u, "review.buyer_id=$3")
}

func (a *app) setAuthenticityResult(w http.ResponseWriter, r *http.Request, u account, scope string) error {
	var data struct{ Status string }
	if err := input(w, r, &data); err != nil {
		return err
	}
	if data.Status != "passed" && data.Status != "failed" {
		return rejected(400, "模擬確認の結果を選択してください。")
	}
	review, err := readAuthenticity(a.db.QueryRowContext(r.Context(),
		"UPDATE "+authenticityReviewTable(u.Demo)+" review SET status=$1, reviewed_at=COALESCE(reviewed_at,now()) "+
			"WHERE id=$2 AND "+scope+" AND (status='pending' OR status=$1) RETURNING "+authenticityFields,
		data.Status, r.PathValue("id"), u.ID))
	if errors.Is(err, sql.ErrNoRows) {
		return rejected(404, "変更できる模擬確認が見つかりません。")
	}
	if err != nil {
		return err
	}
	return jsonResponse(w, 200, review)
}
