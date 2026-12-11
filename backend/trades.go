package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"time"
)

func (a *app) estimate(w http.ResponseWriter, r *http.Request, u account) error {
	var data struct {
		Code, Photo, ExtraPhoto, SourceListing, SaveKey, ReplaceID, Identifier string
		Sample, SampleCloseup, Manual                                          bool
	}
	if err := input(w, r, &data); err != nil {
		return err
	}
	if u.Demo && (!data.Sample || data.Photo != "" || data.ExtraPhoto != "") {
		return rejected(403, "デモではサンプル写真を使用してください。")
	}
	card, ok := catalog[data.Code]
	if !ok {
		return rejected(400, "カードを選んでください。")
	}
	if !data.Sample && data.Photo == "" {
		return rejected(400, "カード写真を撮影するか、サンプル写真を選んでください。")
	}
	images := []photo{}
	for _, value := range []string{data.Photo, data.ExtraPhoto} {
		if value == "" {
			continue
		}
		image, err := decodePhoto(value)
		if err != nil {
			return err
		}
		images = append(images, image)
	}
	result := observation{Mode: "manual", Features: "写真を受け付けました。運営がカードと状態を確認します。"}
	if !data.Manual || data.Sample {
		result = observe(r.Context(), a.ai, images, data.Sample, data.SampleCloseup)
	}
	result.Identifier = field(data.Identifier, 80)
	var priceRange []int
	switch {
	case result.NextPhoto != "":
		result.Route = "more_photo"
	case data.Sample && card.Low != nil:
		result.Route = "estimate"
		priceRange = []int{*card.Low, *card.High}
	default:
		result.Route = "operator_review"
	}
	id := ""
	if result.Route != "more_photo" {
		id = newToken()
		if data.SaveKey != "" && len(data.SaveKey) <= 80 {
			id = tokenHash(u.ID + ":" + data.SaveKey)
		}
		amount := 0
		if len(priceRange) > 0 {
			amount = (priceRange[0] + priceRange[1] + 1) / 2
		}
		serialized, err := json.Marshal(result)
		if err != nil {
			return err
		}
		if data.ReplaceID != "" {
			id = data.ReplaceID
			err = a.replaceEstimate(r.Context(), u, id, data.Code, data.Photo, data.ExtraPhoto, amount, string(serialized))
		} else if u.Demo {
			_, err = a.db.ExecContext(r.Context(), `INSERT INTO demo_estimates(id,account_id,catalog_code,amount,result,source_listing)
    VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`, id, u.ID, data.Code, amount, string(serialized), field(data.SourceListing, 80))
		} else {
			_, err = a.db.ExecContext(r.Context(), `INSERT INTO estimates(id,account_id,catalog_code,image,extra_image,amount,result,source_listing)
    VALUES ($1,$2,$3,NULLIF($4,''),NULLIF($5,''),$6,$7,$8) ON CONFLICT (id) DO NOTHING`, id, u.ID, data.Code, data.Photo, data.ExtraPhoto, amount, string(serialized), field(data.SourceListing, 80))
		}
		if err != nil {
			return err
		}
	}
	return jsonResponse(w, 201, map[string]any{"id": id, "result": result, "range": priceRange})
}

func (a *app) replaceEstimate(ctx context.Context, u account, id, code, front, extra string, amount int, result string) error {
	if u.Demo {
		changed, err := a.db.ExecContext(ctx, `UPDATE demo_estimates SET catalog_code=$3,amount=$4,result=$5
    WHERE id=$1 AND account_id=$2 AND status='saved'`, id, u.ID, code, amount, result)
		if err != nil {
			return err
		}
		if rows, err := changed.RowsAffected(); err != nil || rows != 1 {
			return rejected(409, "受付済みの査定は撮り直せません。")
		}
		return nil
	}
	_, err := inTransaction(ctx, a.db, func(tx *sql.Tx) (string, error) {
		var owner string
		err := tx.QueryRowContext(ctx, "SELECT account_id FROM estimates WHERE id=$1 AND account_id=$2 FOR UPDATE", id, u.ID).Scan(&owner)
		if errors.Is(err, sql.ErrNoRows) {
			return "", rejected(404, "査定結果が見つかりません。")
		}
		if err != nil {
			return "", err
		}
		var applied bool
		if err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM trades WHERE id=$1)", id).Scan(&applied); err != nil {
			return "", err
		}
		if applied {
			return "", rejected(409, "受付済みの査定は撮り直せません。")
		}
		_, err = tx.ExecContext(ctx, `UPDATE estimates SET catalog_code=$2,image=NULLIF($3,''),extra_image=NULLIF($4,''),amount=$5,result=$6 WHERE id=$1`,
			id, code, front, extra, amount, result)
		return id, err
	})
	return err
}

type trade struct {
	ID            string      `json:"id"`
	Status        string      `json:"status"`
	FinalAmount   *int        `json:"final_amount"`
	Created       time.Time   `json:"created_at"`
	AccountID     string      `json:"account_id"`
	CatalogCode   string      `json:"catalog_code"`
	Amount        int         `json:"amount"`
	Result        observation `json:"result"`
	Name          string      `json:"member"`
	HasImage      bool        `json:"has_image"`
	HasExtraImage bool        `json:"has_extra_image"`
	SourceListing string      `json:"source_listing"`
}

const tradeJoin = ` FROM trades t JOIN estimates e ON e.id=t.id JOIN accounts a ON a.id=e.account_id`
const tradeSelect = `SELECT t.id,t.status,t.final_amount,t.created_at,e.account_id,e.catalog_code,e.amount,e.result,a.name,e.image IS NOT NULL,e.extra_image IS NOT NULL,e.source_listing` + tradeJoin
const demoTradeSelect = `SELECT id,status,final_amount,created_at,account_id,catalog_code,amount,result,'デモユーザー',false,false,source_listing FROM demo_estimates`

func readTrade(row scanner) (trade, error) {
	var t trade
	var result []byte
	err := row.Scan(&t.ID, &t.Status, &t.FinalAmount, &t.Created, &t.AccountID, &t.CatalogCode, &t.Amount, &result, &t.Name, &t.HasImage, &t.HasExtraImage, &t.SourceListing)
	if err == nil {
		err = json.Unmarshal(result, &t.Result)
	}
	return t, err
}

func (a *app) requestTrade(w http.ResponseWriter, r *http.Request, u account) error {
	var data struct{ EstimateID string }
	if err := input(w, r, &data); err != nil {
		return err
	}
	if u.Demo {
		return a.requestDemoTrade(w, r, u, data.EstimateID)
	}
	ctx := r.Context()
	_, err := inTransaction(ctx, a.db, func(tx *sql.Tx) (string, error) {
		var route string
		err := tx.QueryRowContext(ctx, "SELECT result->>'route' FROM estimates WHERE id=$1 AND account_id=$2 FOR UPDATE", data.EstimateID, u.ID).Scan(&route)
		if errors.Is(err, sql.ErrNoRows) {
			return "", rejected(404, "査定結果が見つかりません。")
		}
		if err != nil {
			return "", err
		}
		status := "requested"
		if route == "operator_review" {
			status = "review"
		}
		_, err = tx.ExecContext(ctx, "INSERT INTO trades(id,status) VALUES($1,$2) ON CONFLICT DO NOTHING", data.EstimateID, status)
		return status, err
	})
	if err != nil {
		return err
	}
	return jsonResponse(w, 201, map[string]string{"id": data.EstimateID})
}

func (a *app) listTrades(w http.ResponseWriter, r *http.Request, query, userID string) error {
	rows, err := a.db.QueryContext(r.Context(), query, userID)
	if err != nil {
		return err
	}
	defer rows.Close()
	result := []trade{}
	for rows.Next() {
		t, e := readTrade(rows)
		if e != nil {
			return e
		}
		result = append(result, t)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	return jsonResponse(w, 200, result)
}
func (a *app) trades(w http.ResponseWriter, r *http.Request, u account) error {
	if u.Demo {
		return a.listTrades(w, r, demoTradeSelect+" WHERE account_id=$1 AND status<>'saved' ORDER BY created_at DESC", u.ID)
	}
	return a.listTrades(w, r, tradeSelect+" WHERE e.account_id=$1 ORDER BY t.created_at DESC", u.ID)
}
func (a *app) operations(w http.ResponseWriter, r *http.Request, u account) error {
	if u.Role != "operator" {
		return rejected(403, "運営アカウントでログインしてください。")
	}
	return a.listTrades(w, r, tradeSelect+" WHERE e.account_id<>$1 ORDER BY t.created_at DESC", u.ID)
}

func (a *app) savedEstimates(w http.ResponseWriter, r *http.Request, u account) error {
	if u.Demo {
		return a.listTrades(w, r, demoTradeSelect+" WHERE account_id=$1 AND status='saved' ORDER BY created_at DESC", u.ID)
	}
	return a.listTrades(w, r, `SELECT e.id,'saved',NULL::integer,e.created_at,e.account_id,e.catalog_code,e.amount,e.result,'',e.image IS NOT NULL,e.extra_image IS NOT NULL,e.source_listing
 FROM estimates e LEFT JOIN trades t ON t.id=e.id WHERE e.account_id=$1 AND t.id IS NULL ORDER BY e.created_at DESC`, u.ID)
}

func (a *app) estimateImage(w http.ResponseWriter, r *http.Request, u account) error {
	var image sql.NullString
	err := a.db.QueryRowContext(r.Context(), `SELECT CASE WHEN $3 THEN extra_image ELSE image END FROM estimates WHERE id=$1 AND account_id=$2`,
		r.PathValue("id"), u.ID, r.URL.Query().Get("view") == "extra").Scan(&image)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	return sendPhoto(w, image)
}
func (a *app) tradeImage(w http.ResponseWriter, r *http.Request, u account) error {
	var image sql.NullString
	err := a.db.QueryRowContext(r.Context(), `SELECT CASE WHEN $4 THEN e.extra_image ELSE e.image END`+tradeJoin+
		" WHERE t.id=$1 AND (e.account_id=$2 OR $3='operator')", r.PathValue("id"), u.ID, u.Role, r.URL.Query().Get("view") == "extra").Scan(&image)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	return sendPhoto(w, image)
}

type transitionRule struct {
	allowed bool
	from    []string
	to      string
}

func tradeRule(current, action string, owner, operator bool) transitionRule {
	returned := "cancelled"
	if slices.Contains([]string{"received", "offered", "returned"}, current) {
		returned = "returned"
	}
	rules := map[string]transitionRule{
		"authorize": {operator, []string{"review"}, "requested"},
		"ship":      {owner, []string{"requested"}, "shipped"},
		"receive":   {operator, []string{"shipped"}, "received"},
		"offer":     {operator, []string{"received"}, "offered"},
		"accept":    {owner, []string{"offered"}, "completed"},
		"decline":   {owner, []string{"review", "requested", "offered"}, returned},
		"reject":    {operator, []string{"review", "requested", "received", "offered"}, returned},
	}
	return rules[action]
}

type tradeAction struct {
	Action string
	Amount *int
}

func advanceTrade(current trade, data tradeAction, owner, operator bool) (trade, bool, error) {
	rule := tradeRule(current.Status, data.Action, owner, operator)
	if !rule.allowed {
		return current, false, rejected(403, "この下取りを変更する権限がありません。")
	}
	sameAmount := data.Amount != nil && current.FinalAmount != nil && *data.Amount == *current.FinalAmount
	if current.Status == rule.to && (data.Action != "offer" && data.Action != "accept" || sameAmount) {
		return current, false, nil
	}
	if !slices.Contains(rule.from, current.Status) {
		return current, false, rejected(409, "下取りの進行状況が更新されています。")
	}
	if data.Action == "offer" {
		if data.Amount == nil || (*data.Amount != 0 && !validPrice(*data.Amount)) {
			return current, false, rejected(400, "最終金額を0円以上の整数で入力してください。")
		}
		current.FinalAmount = data.Amount
	}
	if data.Action == "accept" && !sameAmount {
		return current, false, rejected(409, "提示された最終金額を確認してください。")
	}
	current.Status = rule.to
	return current, true, nil
}

func (a *app) transition(w http.ResponseWriter, r *http.Request, u account) error {
	var data tradeAction
	if err := input(w, r, &data); err != nil {
		return err
	}
	ctx, id := r.Context(), r.PathValue("id")
	if u.Demo {
		return a.transitionDemo(w, r, u, id, data)
	}
	result, err := inTransaction(ctx, a.db, func(tx *sql.Tx) (trade, error) {
		current, err := readTrade(tx.QueryRowContext(ctx, tradeSelect+" WHERE t.id=$1 FOR UPDATE OF t", id))
		if errors.Is(err, sql.ErrNoRows) {
			return trade{}, rejected(404, "下取りが見つかりません。")
		}
		if err != nil {
			return trade{}, err
		}
		owner := u.ID == current.AccountID
		current, changed, err := advanceTrade(current, data, owner, u.Role == "operator" && !owner)
		if err != nil || !changed {
			return current, err
		}
		if data.Action == "accept" {
			if _, err = tx.ExecContext(ctx, "UPDATE accounts SET balance=balance+$1 WHERE id=$2", *current.FinalAmount, current.AccountID); err != nil {
				return trade{}, err
			}
		}
		if _, err = tx.ExecContext(ctx, "UPDATE trades SET status=$1,final_amount=$2 WHERE id=$3", current.Status, current.FinalAmount, id); err != nil {
			return trade{}, err
		}
		return current, nil
	})
	if err != nil {
		return err
	}
	return jsonResponse(w, 200, result)
}
