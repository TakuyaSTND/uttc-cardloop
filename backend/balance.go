package main

import (
	"encoding/json"
	"net/http"
)

const memberBalanceHistory = `
SELECT balance, COALESCE((
  SELECT jsonb_agg(jsonb_build_object('kind', kind, 'amount', amount, 'ref', ref, 'label', label, 'at', event_at)
                   ORDER BY sort_at DESC, kind, ref)
  FROM (
    SELECT 'use' AS kind, -o.credit AS amount, o.listing_id AS ref, l.title AS label,
           o.created_at AS event_at, o.created_at AS sort_at
    FROM orders o JOIN listings l ON l.id=o.listing_id
    WHERE o.buyer_id=accounts.id AND o.credit>0
    UNION ALL
    SELECT 'grant', t.final_amount, t.id, COALESCE(NULLIF(e.result->>'identifier',''), e.catalog_code),
           t.completed_at, COALESCE(t.completed_at, t.created_at)
    FROM trades t JOIN estimates e ON e.id=t.id
    WHERE e.account_id=accounts.id AND t.status='completed' AND t.final_amount>0
  ) events
), '[]'::jsonb) FROM accounts WHERE id=$1`

const demoBalanceHistory = `
SELECT balance, COALESCE((
  SELECT jsonb_agg(jsonb_build_object('kind', kind, 'amount', amount, 'ref', ref, 'label', label, 'at', event_at)
                   ORDER BY sort_at DESC, kind, ref)
  FROM (
    SELECT 'use' AS kind, -credit AS amount, listing_id AS ref, title AS label,
           created_at AS event_at, created_at AS sort_at
    FROM demo_orders WHERE buyer_id=demo_accounts.id AND credit>0
    UNION ALL
    SELECT 'grant', final_amount, id, COALESCE(NULLIF(result->>'identifier',''), catalog_code),
           completed_at, COALESCE(completed_at, created_at)
    FROM demo_estimates WHERE account_id=demo_accounts.id AND status='completed' AND final_amount>0
  ) events
), '[]'::jsonb) FROM demo_accounts WHERE id=$1`

func (a *app) balanceHistory(w http.ResponseWriter, r *http.Request, u account) error {
	query := memberBalanceHistory
	if u.Demo {
		query = demoBalanceHistory
	}
	var balance int
	var entries json.RawMessage
	if err := a.db.QueryRowContext(r.Context(), query, u.ID).Scan(&balance, &entries); err != nil {
		return err
	}
	return jsonResponse(w, http.StatusOK, map[string]any{"balance": balance, "entries": entries})
}
