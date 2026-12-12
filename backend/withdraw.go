package main

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
)

type estimateState struct {
	route, revision, status string
	pending, withdrawn      bool
}

func lockEstimate(ctx context.Context, tx *sql.Tx, u account, id string) (estimateState, error) {
	query := `SELECT COALESCE(result->>'route',''),current_revision,pending_photo,withdrawn_at IS NOT NULL,''
 FROM estimates WHERE id=$1 AND account_id=$2 FOR UPDATE`
	if u.Demo {
		query = `SELECT COALESCE(result->>'route',''),current_revision,pending_photo,withdrawn_at IS NOT NULL,status
 FROM demo_estimates WHERE id=$1 AND account_id=$2 FOR UPDATE`
	}
	var state estimateState
	err := tx.QueryRowContext(ctx, query, id, u.ID).Scan(&state.route, &state.revision, &state.pending, &state.withdrawn, &state.status)
	if errors.Is(err, sql.ErrNoRows) {
		err = rejected(404, "査定結果が見つかりません。")
	}
	return state, err
}

func checkEstimateRevision(expected *string, revision string) error {
	if expected != nil && *expected != revision {
		return rejected(409, "別の撮影結果がすでに保存されています。結果を開き直してください。")
	}
	return nil
}

func (a *app) withdrawEstimate(w http.ResponseWriter, r *http.Request, u account) error {
	var data struct{ Revision *string }
	if err := input(w, r, &data); err != nil {
		return err
	}
	if data.Revision == nil {
		return rejected(400, "取り下げる査定結果を指定してください。")
	}
	id := r.PathValue("id")
	ctx := r.Context()
	_, err := inTransaction(ctx, a.db, func(tx *sql.Tx) (string, error) {
		state, err := lockEstimate(ctx, tx, u, id)
		if err != nil || state.withdrawn {
			return id, err
		}
		if err := checkEstimateRevision(data.Revision, state.revision); err != nil {
			return "", err
		}
		applied := state.status != "saved"
		query := `UPDATE demo_estimates SET withdrawn_at=now(),amount=0,result='{}'::jsonb,evidence_history='[]'::jsonb,
      source_listing='' WHERE id=$1`
		if !u.Demo {
			if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM trades WHERE id=$1)", id).Scan(&applied); err != nil {
				return "", err
			}
			query = `UPDATE estimates SET withdrawn_at=now(),image=NULL,extra_image=NULL,amount=0,result='{}'::jsonb,
      evidence_history='[]'::jsonb,source_listing='' WHERE id=$1`
		}
		if applied {
			return "", rejected(409, "申込み済みの査定は取り下げできません。下取りの進行状況をご確認ください。")
		}
		_, err = tx.ExecContext(ctx, query, id)
		return id, err
	})
	if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}
