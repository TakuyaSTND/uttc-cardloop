package main

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
)

const demoSessionPhotoLimit = 24
const demoDailyPhotoLimit = 400

func (a *app) bookDemoPhotoCall(ctx context.Context, u account) error {
	if !u.Demo || a.ai == nil {
		return nil
	}
	_, err := inTransaction(ctx, a.db, func(tx *sql.Tx) (int, error) {
		var used int
		err := tx.QueryRowContext(ctx, `UPDATE demo_accounts SET photo_calls=photo_calls+1
      WHERE id=$1 AND expires_at>now() AND photo_calls<$2 RETURNING photo_calls`, u.ID, demoSessionPhotoLimit).Scan(&used)
		if errors.Is(err, sql.ErrNoRows) {
			return 0, rejected(429, "このデモの実物写真査定は上限に達しました。サンプル写真を試せます。")
		}
		if err != nil {
			return 0, err
		}
		err = tx.QueryRowContext(ctx, `INSERT INTO demo_photo_usage(day,calls) VALUES ((now() AT TIME ZONE 'Asia/Tokyo')::date,1)
      ON CONFLICT (day) DO UPDATE SET calls=demo_photo_usage.calls+1 WHERE demo_photo_usage.calls<$1 RETURNING calls`, demoDailyPhotoLimit).Scan(&used)
		if errors.Is(err, sql.ErrNoRows) {
			return 0, rejected(429, "本日の実物写真査定は上限に達しました。サンプル写真を試せます。")
		}
		return used, err
	})
	return err
}

func (a *app) transitionDemo(w http.ResponseWriter, r *http.Request, u account, id string, data tradeAction) error {
	ctx := r.Context()
	result, err := inTransaction(ctx, a.db, func(tx *sql.Tx) (trade, error) {
		var owner string
		if err := tx.QueryRowContext(ctx, "SELECT id FROM demo_accounts WHERE id=$1 FOR UPDATE", u.ID).Scan(&owner); err != nil {
			return trade{}, err
		}
		current, err := readTrade(tx.QueryRowContext(ctx, demoTradeSelect+" WHERE id=$1 AND account_id=$2 AND status<>'saved' FOR UPDATE", id, owner))
		if errors.Is(err, sql.ErrNoRows) {
			return trade{}, rejected(404, "下取りが見つかりません。")
		}
		if err != nil {
			return trade{}, err
		}
		current, changed, err := advanceDemoTrade(current, data)
		if err != nil || !changed {
			return current, err
		}
		if data.Action == "accept" {
			if _, err = tx.ExecContext(ctx, "UPDATE demo_accounts SET balance=balance+$1 WHERE id=$2", *current.FinalAmount, owner); err != nil {
				return trade{}, err
			}
		}
		_, err = tx.ExecContext(ctx, `UPDATE demo_estimates SET status=$1,final_amount=$2,inspection_note=$3,return_phase=$4,
      completed_at=CASE WHEN $1='completed' THEN COALESCE(completed_at,now()) ELSE completed_at END
      WHERE id=$5 AND account_id=$6`, current.Status, current.FinalAmount, current.InspectionNote, current.ReturnPhase, id, owner)
		return current, err
	})
	if err != nil {
		return err
	}
	return jsonResponse(w, 200, result)
}

func advanceDemoTrade(current trade, action tradeAction) (trade, bool, error) {
	switch action.Action {
	case "ship_return", "receive_return":
		from, to := "requested", "shipped"
		if action.Action == "receive_return" {
			from, to = "shipped", "completed"
		}
		if current.Status != "returned" || current.ReturnPhase != from && current.ReturnPhase != to {
			return current, false, rejected(409, "返送の進行状況を確認してください。")
		}
		changed := current.ReturnPhase != to
		current.ReturnPhase = to
		return current, changed, nil
	default:
		result, changed, err := advanceTrade(current, action, true, true)
		if changed && result.Status == "returned" {
			result.ReturnPhase = "requested"
		}
		return result, changed, err
	}
}

func (a *app) buyDemo(w http.ResponseWriter, r *http.Request, u account, id string, data checkoutInput) error {
	ctx := r.Context()
	receipt, err := inTransaction(ctx, a.db, func(tx *sql.Tx) (order, error) {
		var balance, price int
		var title string
		if err := tx.QueryRowContext(ctx, "SELECT balance FROM demo_accounts WHERE id=$1 FOR UPDATE", u.ID).Scan(&balance); err != nil {
			return order{}, err
		}
		const columns = "listing_id,buyer_id,credit,payment,method,created_at,title"
		existing, err := readOrder(tx.QueryRowContext(ctx, "SELECT "+columns+" FROM demo_orders WHERE buyer_id=$1 AND listing_id=$2", u.ID, id))
		if !errors.Is(err, sql.ErrNoRows) {
			return existing, err
		}
		if err := lookupAuthenticity(ctx, tx, u, id); err != nil {
			return order{}, err
		}
		err = tx.QueryRowContext(ctx, "SELECT price,title FROM listings WHERE id=$1", id).Scan(&price, &title)
		if errors.Is(err, sql.ErrNoRows) {
			return order{}, rejected(404, "出品が見つかりません。")
		}
		if err != nil {
			return order{}, err
		}
		credit, payment, err := data.amounts(price, balance)
		if err != nil {
			return order{}, err
		}
		if credit > 0 {
			if _, err = tx.ExecContext(ctx, "UPDATE demo_accounts SET balance=balance-$1 WHERE id=$2", credit, u.ID); err != nil {
				return order{}, err
			}
		}
		return readOrder(tx.QueryRowContext(ctx, `INSERT INTO demo_orders(listing_id,buyer_id,credit,payment,method,title)
    VALUES ($1,$2,$3,$4,$5,$6) RETURNING `+columns, id, u.ID, credit, payment, data.Method, title))
	})
	if err != nil {
		return err
	}
	return jsonResponse(w, 200, receipt)
}
