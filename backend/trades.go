package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"slices"
	"time"
)

func (a *app) estimate(w http.ResponseWriter, r *http.Request, u account) error {
	var data struct {
		Code, Photo, ExtraPhoto string
		Sample, SampleCloseup   bool
	}
	if err := input(w, r, &data); err != nil {
		return err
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
	result, err := observe(r.Context(), a.ai, images, data.Sample, data.SampleCloseup)
	if err != nil {
		log.Printf("Gemini image observation: %v", err)
		return rejected(502, "Geminiの写真所見を取得できませんでした。時間をおいて再試行してください。")
	}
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
		amount := 0
		if len(priceRange) > 0 {
			amount = (priceRange[0] + priceRange[1] + 1) / 2
		}
		serialized, err := json.Marshal(result)
		if err != nil {
			return err
		}
		if _, err = a.db.ExecContext(r.Context(), `INSERT INTO estimates(id,account_id,catalog_code,image,extra_image,amount,result)
    VALUES($1,$2,$3,NULLIF($4,''),NULLIF($5,''),$6,$7)`, id, u.ID, data.Code, data.Photo, data.ExtraPhoto, amount, string(serialized)); err != nil {
			return err
		}
	}
	return jsonResponse(w, 201, map[string]any{"id": id, "result": result, "range": priceRange})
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
}

const tradeJoin = ` FROM trades t JOIN estimates e ON e.id=t.id JOIN accounts a ON a.id=e.account_id`
const tradeSelect = `SELECT t.id,t.status,t.final_amount,t.created_at,e.account_id,e.catalog_code,e.amount,e.result,a.name,e.image IS NOT NULL,e.extra_image IS NOT NULL` + tradeJoin

func readTrade(row scanner) (trade, error) {
	var t trade
	var result []byte
	err := row.Scan(&t.ID, &t.Status, &t.FinalAmount, &t.Created, &t.AccountID, &t.CatalogCode, &t.Amount, &result, &t.Name, &t.HasImage, &t.HasExtraImage)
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
	var result []byte
	err := a.db.QueryRowContext(r.Context(), "SELECT result FROM estimates WHERE id=$1 AND account_id=$2", data.EstimateID, u.ID).Scan(&result)
	if errors.Is(err, sql.ErrNoRows) {
		return rejected(404, "査定結果が見つかりません。")
	}
	if err != nil {
		return err
	}
	var observation observation
	if err = json.Unmarshal(result, &observation); err != nil {
		return err
	}
	status := "requested"
	if observation.Route == "operator_review" {
		status = "review"
	}
	if _, err = a.db.ExecContext(r.Context(), "INSERT INTO trades(id,status) VALUES($1,$2) ON CONFLICT DO NOTHING", data.EstimateID, status); err != nil {
		return err
	}
	return jsonResponse(w, 201, map[string]string{"id": data.EstimateID})
}

func (a *app) listTrades(w http.ResponseWriter, r *http.Request, query, userID string) error {
	rows, err := a.db.QueryContext(r.Context(), tradeSelect+query+" ORDER BY t.created_at DESC", userID)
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
	return a.listTrades(w, r, " WHERE e.account_id=$1", u.ID)
}
func (a *app) operations(w http.ResponseWriter, r *http.Request, u account) error {
	if u.Role != "operator" {
		return rejected(403, "運営アカウントでログインしてください。")
	}
	return a.listTrades(w, r, " WHERE e.account_id<>$1", u.ID)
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
func (a *app) transition(w http.ResponseWriter, r *http.Request, u account) error {
	var data struct {
		Action string
		Amount *int
	}
	if err := input(w, r, &data); err != nil {
		return err
	}
	ctx, id := r.Context(), r.PathValue("id")
	result, err := inTransaction(ctx, a.db, func(tx *sql.Tx) (trade, error) {
		current, err := readTrade(tx.QueryRowContext(ctx, tradeSelect+" WHERE t.id=$1 FOR UPDATE OF t", id))
		if errors.Is(err, sql.ErrNoRows) {
			return trade{}, rejected(404, "下取りが見つかりません。")
		}
		if err != nil {
			return trade{}, err
		}
		owner := u.ID == current.AccountID
		rule := tradeRule(current.Status, data.Action, owner, u.Role == "operator" && !owner)
		if !rule.allowed {
			return trade{}, rejected(403, "この下取りを変更する権限がありません。")
		}
		sameAmount := data.Amount != nil && current.FinalAmount != nil && *data.Amount == *current.FinalAmount
		if current.Status == rule.to && (data.Action != "offer" && data.Action != "accept" || sameAmount) {
			return current, nil
		}
		if !slices.Contains(rule.from, current.Status) {
			return trade{}, rejected(409, "下取りの進行状況が更新されています。")
		}
		if data.Action == "offer" {
			if data.Amount == nil || (*data.Amount != 0 && !validPrice(*data.Amount)) {
				return trade{}, rejected(400, "最終金額を0円以上の整数で入力してください。")
			}
			current.FinalAmount = data.Amount
		}
		if data.Action == "accept" {
			if !sameAmount {
				return trade{}, rejected(409, "提示された最終金額を確認してください。")
			}
			if _, err = tx.ExecContext(ctx, "UPDATE accounts SET balance=balance+$1 WHERE id=$2", *current.FinalAmount, current.AccountID); err != nil {
				return trade{}, err
			}
		}
		if _, err = tx.ExecContext(ctx, "UPDATE trades SET status=$1,final_amount=$2 WHERE id=$3", rule.to, current.FinalAmount, id); err != nil {
			return trade{}, err
		}
		current.Status = rule.to
		return current, nil
	})
	if err != nil {
		return err
	}
	return jsonResponse(w, 200, result)
}
