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
		ExpectedRevision, PhotoSlot, PhotoPart                                 string
		CardReference, CardCondition                                           string
		Sample, SampleCloseup, Manual, RetainPending                           bool
	}
	if err := input(w, r, &data); err != nil {
		return err
	}
	if u.Demo && data.Sample && (data.Photo != "" || data.ExtraPhoto != "") {
		return rejected(403, "サンプル査定にはアプリのサンプル写真を使用してください。")
	}
	card, ok := catalog[data.Code]
	if !ok {
		return rejected(400, "カードを選んでください。")
	}
	if !data.Sample && data.Photo == "" {
		return rejected(400, "カード写真を撮影するか、サンプル写真を選んでください。")
	}
	reference := ""
	if !data.Sample {
		var err error
		reference, err = normalizedCardReference(data.CardReference)
		if err != nil {
			return err
		}
		if reference != "" && !slices.Contains(conditions, data.CardCondition) {
			return rejected(400, "相場を確認するカードの状態を選んでください。")
		}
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
		if !data.Sample {
			if err := a.bookDemoPhotoCall(r.Context(), u); err != nil {
				return err
			}
		}
		result = observe(r.Context(), a.ai, images, data.Sample, data.SampleCloseup)
	}
	result.Identifier = field(data.Identifier, 80)
	now := time.Now().UTC()
	if result.NextPhoto == "" && (data.Sample || (result.Readable != nil && *result.Readable)) {
		var err error
		result.Market, err = a.cardMarketQuote(r.Context(), u, data.Sample, data.Code, reference, data.CardCondition, now)
		if err != nil {
			return err
		}
	}
	var priceRange []int
	switch {
	case result.NextPhoto != "":
		result.Route = "more_photo"
	case data.Sample && card.Low != nil:
		result.Route = "estimate"
		priceRange = []int{*card.Low, *card.High}
	case result.Market != nil && result.Market.CreditLimit > 0:
		result.Route = "estimate"
	default:
		result.Route = "operator_review"
	}
	if u.Demo && !data.Sample {
		if result.Mode == "manual" {
			result.Features = "写真から自動所見を取得できませんでした。"
		}
		return jsonResponse(w, 201, map[string]any{"result": result})
	}
	id := ""
	revision := ""
	pending := result.Route == "more_photo"
	if !pending || data.RetainPending {
		id = newToken()
		revision = field(data.SaveKey, 80)
		if revision == "" {
			revision = newToken()
		}
		if data.SaveKey != "" && len(data.SaveKey) <= 80 {
			id = tokenHash(u.ID + ":" + data.SaveKey)
		}
		amount := 0
		if result.Market != nil && result.Market.Median > 0 {
			amount = result.Market.CreditLimit
		} else if len(priceRange) > 0 {
			amount = (priceRange[0] + priceRange[1] + 1) / 2
		}
		serialized, err := json.Marshal(result)
		if err != nil {
			return err
		}
		history, err := json.Marshal(makeEvidence(revision, data.Code, data.PhotoSlot, data.PhotoPart, data.Photo, data.ExtraPhoto, data.Sample, result, priceRange, now))
		if err != nil {
			return err
		}
		if data.ReplaceID != "" {
			id = data.ReplaceID
			err = a.replaceEstimate(r.Context(), u, id, estimateRevision{
				code: data.Code, front: data.Photo, extra: data.ExtraPhoto, amount: amount, result: string(serialized),
				revision: revision, expected: data.ExpectedRevision, evidence: string(history), pending: pending,
			})
		} else if u.Demo {
			_, err = a.db.ExecContext(r.Context(), `INSERT INTO demo_estimates(id,account_id,catalog_code,amount,result,source_listing,current_revision,evidence_history,pending_photo)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (id) DO NOTHING`, id, u.ID, data.Code, amount, string(serialized), field(data.SourceListing, 80), revision, string(history), pending)
		} else {
			_, err = a.db.ExecContext(r.Context(), `INSERT INTO estimates(id,account_id,catalog_code,image,extra_image,amount,result,source_listing,current_revision,evidence_history,pending_photo)
    VALUES ($1,$2,$3,NULLIF($4,''),NULLIF($5,''),$6,$7,$8,$9,$10,$11) ON CONFLICT (id) DO NOTHING`, id, u.ID, data.Code, data.Photo, data.ExtraPhoto, amount, string(serialized), field(data.SourceListing, 80), revision, string(history), pending)
		}
		if err != nil {
			return err
		}
		// Retries with the same revision use the saved observation and amount range.
		estimateQuery := "SELECT result,catalog_code,current_revision,pending_photo,withdrawn_at FROM estimates WHERE id=$1 AND account_id=$2"
		if u.Demo {
			estimateQuery = "SELECT result,catalog_code,current_revision,pending_photo,withdrawn_at FROM demo_estimates WHERE id=$1 AND account_id=$2"
		}
		var code, savedRevision string
		var withdrawnAt sql.NullTime
		if err := a.db.QueryRowContext(r.Context(), estimateQuery, id, u.ID).Scan(&serialized, &code, &savedRevision, &pending, &withdrawnAt); err != nil {
			return err
		}
		if withdrawnAt.Valid {
			return rejected(410, "この査定は取り下げ済みです。")
		}
		if savedRevision != "" && savedRevision != revision {
			return rejected(409, "別の撮影結果がすでに保存されています。結果を開き直してください。")
		}
		if err := json.Unmarshal(serialized, &result); err != nil {
			return err
		}
		priceRange = nil
		if saved := catalog[code]; result.Mode == "demo" && result.Route == "estimate" && saved.Low != nil {
			priceRange = []int{*saved.Low, *saved.High}
		}
		revision = savedRevision
	}
	draftID := ""
	if pending {
		draftID, id = id, ""
	}
	return jsonResponse(w, 201, map[string]any{"id": id, "draftId": draftID, "revision": revision, "result": result, "range": priceRange})
}

type estimateRevision struct {
	code, front, extra, result, revision, expected, evidence string
	amount                                                   int
	pending                                                  bool
}

func (a *app) replaceEstimate(ctx context.Context, u account, id string, photo estimateRevision) error {
	if u.Demo {
		changed, err := a.db.ExecContext(ctx, `UPDATE demo_estimates SET
    catalog_code=CASE WHEN current_revision=$6 THEN catalog_code ELSE $3 END,
    amount=CASE WHEN current_revision=$6 THEN amount ELSE $4 END,
    result=CASE WHEN current_revision=$6 THEN result ELSE $5::jsonb END,
    evidence_history=CASE WHEN current_revision=$6 THEN evidence_history
      WHEN current_revision='' AND jsonb_array_length(evidence_history)=0 THEN
      jsonb_build_array(jsonb_build_object('id','legacy-front','part','front','code',catalog_code,'sample',true,'at',created_at,'result',result)) || $8::jsonb
      ELSE evidence_history || $8::jsonb END,
    pending_photo=CASE WHEN current_revision=$6 THEN pending_photo ELSE $9 END,
    current_revision=$6
    WHERE id=$1 AND account_id=$2 AND withdrawn_at IS NULL AND status='saved' AND ($7='' OR current_revision IN ('',$6,$7))`,
			id, u.ID, photo.code, photo.amount, photo.result, photo.revision, photo.expected, photo.evidence, photo.pending)
		if err != nil {
			return err
		}
		if rows, err := changed.RowsAffected(); err != nil || rows != 1 {
			var withdrawnAt sql.NullTime
			if err := a.db.QueryRowContext(ctx, "SELECT withdrawn_at FROM demo_estimates WHERE id=$1 AND account_id=$2", id, u.ID).Scan(&withdrawnAt); err == nil && withdrawnAt.Valid {
				return rejected(410, "この査定は取り下げ済みです。")
			}
			return rejected(409, "査定がすでに更新または申込みされています。結果を開き直してください。")
		}
		return nil
	}
	_, err := inTransaction(ctx, a.db, func(tx *sql.Tx) (string, error) {
		var latest, code string
		var previousFront, previousExtra sql.NullString
		var previousResult []byte
		var created time.Time
		var withdrawnAt sql.NullTime
		err := tx.QueryRowContext(ctx, `SELECT current_revision,catalog_code,
      CASE WHEN current_revision='' THEN image END,CASE WHEN current_revision='' THEN extra_image END,
      CASE WHEN current_revision='' THEN result END,created_at,withdrawn_at
      FROM estimates WHERE id=$1 AND account_id=$2 FOR UPDATE`, id, u.ID).
			Scan(&latest, &code, &previousFront, &previousExtra, &previousResult, &created, &withdrawnAt)
		if errors.Is(err, sql.ErrNoRows) {
			return "", rejected(404, "査定結果が見つかりません。")
		}
		if err != nil {
			return "", err
		}
		if withdrawnAt.Valid {
			return "", rejected(410, "この査定は取り下げ済みです。")
		}
		var applied bool
		if err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM trades WHERE id=$1)", id).Scan(&applied); err != nil {
			return "", err
		}
		if applied {
			return "", rejected(409, "受付済みの査定は撮り直せません。")
		}
		if latest == photo.revision {
			return id, nil
		}
		if photo.expected != "" && latest != "" && latest != photo.expected {
			return "", rejected(409, "別の撮影結果がすでに保存されています。結果を開き直してください。")
		}
		var baseline []byte
		if latest == "" {
			var observation observation
			if err := json.Unmarshal(previousResult, &observation); err != nil {
				return "", err
			}
			baseline, err = json.Marshal(makeEvidence("legacy", code, "", "", previousFront.String, previousExtra.String, observation.Mode == "demo", observation, nil, created))
			if err != nil {
				return "", err
			}
		} else {
			baseline = []byte("[]")
		}
		_, err = tx.ExecContext(ctx, `UPDATE estimates SET catalog_code=$2,image=NULLIF($3,''),extra_image=NULLIF($4,''),amount=$5,result=$6,
     evidence_history=evidence_history || $8::jsonb || $9::jsonb,current_revision=$7,pending_photo=$10 WHERE id=$1`,
			id, photo.code, photo.front, photo.extra, photo.amount, photo.result, photo.revision, string(baseline), photo.evidence, photo.pending)
		return id, err
	})
	return err
}

type trade struct {
	ID             string          `json:"id"`
	Status         string          `json:"status"`
	FinalAmount    *int            `json:"final_amount"`
	Created        time.Time       `json:"created_at"`
	AccountID      string          `json:"account_id"`
	CatalogCode    string          `json:"catalog_code"`
	Amount         int             `json:"amount"`
	Result         observation     `json:"result"`
	Name           string          `json:"member"`
	HasImage       bool            `json:"has_image"`
	HasExtraImage  bool            `json:"has_extra_image"`
	SourceListing  string          `json:"source_listing"`
	InspectionNote string          `json:"inspection_note"`
	ReturnPhase    string          `json:"return_phase"`
	Evidence       json.RawMessage `json:"evidence"`
	Revision       string          `json:"revision"`
}

const tradeJoin = ` FROM trades t JOIN estimates e ON e.id=t.id JOIN accounts a ON a.id=e.account_id`
const estimateHistory = `COALESCE((SELECT jsonb_agg(photo.value - 'image' ORDER BY photo.ordinality)
 FROM jsonb_array_elements(e.evidence_history) WITH ORDINALITY AS photo(value, ordinality)), '[]'::jsonb)`
const demoEstimateHistory = `COALESCE((SELECT jsonb_agg(photo.value - 'image' ORDER BY photo.ordinality)
 FROM jsonb_array_elements(evidence_history) WITH ORDINALITY AS photo(value, ordinality)), '[]'::jsonb)`
const tradeSelect = `SELECT t.id,t.status,t.final_amount,t.created_at,e.account_id,e.catalog_code,e.amount,e.result,a.name,e.image IS NOT NULL,e.extra_image IS NOT NULL,e.source_listing,
 t.inspection_note,''::text,` + estimateHistory + `,e.current_revision` + tradeJoin
const demoTradeSelect = `SELECT id,status,final_amount,created_at,account_id,catalog_code,amount,result,'デモユーザー',false,false,source_listing,
 inspection_note,return_phase,` + demoEstimateHistory + `,current_revision FROM demo_estimates`

func readTrade(row scanner) (trade, error) {
	var t trade
	var result []byte
	err := row.Scan(&t.ID, &t.Status, &t.FinalAmount, &t.Created, &t.AccountID, &t.CatalogCode, &t.Amount, &result, &t.Name, &t.HasImage, &t.HasExtraImage, &t.SourceListing, &t.InspectionNote, &t.ReturnPhase, &t.Evidence, &t.Revision)
	if err == nil {
		err = json.Unmarshal(result, &t.Result)
	}
	return t, err
}

func (a *app) requestTrade(w http.ResponseWriter, r *http.Request, u account) error {
	var data struct {
		EstimateID string
		Revision   *string
	}
	if err := input(w, r, &data); err != nil {
		return err
	}
	ctx := r.Context()
	_, err := inTransaction(ctx, a.db, func(tx *sql.Tx) (string, error) {
		state, err := lockEstimate(ctx, tx, u, data.EstimateID)
		if err != nil {
			return "", err
		}
		if state.withdrawn {
			return "", rejected(410, "この査定は取り下げ済みです。")
		}
		if err := checkEstimateRevision(data.Revision, state.revision); err != nil {
			return "", err
		}
		if state.pending {
			return "", rejected(409, "追加撮影が完了してから申し込んでください。")
		}
		status := "requested"
		if state.route == "operator_review" {
			status = "review"
		}
		if u.Demo {
			_, err = tx.ExecContext(ctx, "UPDATE demo_estimates SET status=$1 WHERE id=$2 AND account_id=$3 AND status='saved'", status, data.EstimateID, u.ID)
			return status, err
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
		return a.listTrades(w, r, demoTradeSelect+" WHERE account_id=$1 AND status='saved' AND withdrawn_at IS NULL AND NOT pending_photo ORDER BY created_at DESC", u.ID)
	}
	return a.listTrades(w, r, `SELECT e.id,'saved',NULL::integer,e.created_at,e.account_id,e.catalog_code,e.amount,e.result,'',e.image IS NOT NULL,e.extra_image IS NOT NULL,e.source_listing,
 '', '', `+estimateHistory+`, e.current_revision
 FROM estimates e LEFT JOIN trades t ON t.id=e.id WHERE e.account_id=$1 AND t.id IS NULL AND e.withdrawn_at IS NULL AND NOT e.pending_photo ORDER BY e.created_at DESC`, u.ID)
}

func (a *app) estimateImage(w http.ResponseWriter, r *http.Request, u account) error {
	var image sql.NullString
	err := a.db.QueryRowContext(r.Context(), `SELECT CASE WHEN $4<>'' THEN
      (SELECT p->>'image' FROM jsonb_array_elements(evidence_history) AS p WHERE p->>'id'=$4 LIMIT 1)
      WHEN $3 THEN extra_image ELSE image END FROM estimates WHERE id=$1 AND account_id=$2 AND withdrawn_at IS NULL`,
		r.PathValue("id"), u.ID, r.URL.Query().Get("view") == "extra", r.URL.Query().Get("evidence")).Scan(&image)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	return sendPhoto(w, image)
}
func (a *app) tradeImage(w http.ResponseWriter, r *http.Request, u account) error {
	var image sql.NullString
	err := a.db.QueryRowContext(r.Context(), `SELECT CASE WHEN $5<>'' THEN
      (SELECT p->>'image' FROM jsonb_array_elements(e.evidence_history) AS p WHERE p->>'id'=$5 LIMIT 1)
      WHEN $4 THEN e.extra_image ELSE e.image END`+tradeJoin+
		" WHERE t.id=$1 AND (e.account_id=$2 OR $3='operator')", r.PathValue("id"), u.ID, u.Role, r.URL.Query().Get("view") == "extra", r.URL.Query().Get("evidence")).Scan(&image)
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
	Note   string
}

func advanceTrade(current trade, data tradeAction, owner, operator bool) (trade, bool, error) {
	rule := tradeRule(current.Status, data.Action, owner, operator)
	if !rule.allowed {
		return current, false, rejected(403, "この下取りを変更する権限がありません。")
	}
	sameAmount := data.Amount != nil && current.FinalAmount != nil && *data.Amount == *current.FinalAmount
	sameOffer := sameAmount && (data.Note == "" || field(data.Note, 500) == current.InspectionNote)
	if current.Status == rule.to && (data.Action != "offer" && data.Action != "accept" || data.Action == "offer" && sameOffer || data.Action == "accept" && sameAmount) {
		return current, false, nil
	}
	if !slices.Contains(rule.from, current.Status) {
		return current, false, rejected(409, "下取りの進行状況が更新されています。")
	}
	if data.Action == "offer" {
		if data.Amount == nil || (*data.Amount != 0 && !validPrice(*data.Amount)) {
			return current, false, rejected(400, "最終金額を0円以上の整数で入力してください。")
		}
		if q := current.Result.Market; q != nil && q.Median > 0 && *data.Amount > q.CreditLimit {
			return current, false, rejected(400, "最終金額は査定で算出した与信枠の上限以内で入力してください。")
		}
		current.FinalAmount = data.Amount
		current.InspectionNote = field(data.Note, 500)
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
		if _, err = tx.ExecContext(ctx, `UPDATE trades SET status=$1,final_amount=$2,inspection_note=$3,
      completed_at=CASE WHEN $1='completed' THEN COALESCE(completed_at,now()) ELSE completed_at END WHERE id=$4`,
			current.Status, current.FinalAmount, current.InspectionNote, id); err != nil {
			return trade{}, err
		}
		return current, nil
	})
	if err != nil {
		return err
	}
	return jsonResponse(w, 200, result)
}
