package main

import (
	"context"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"
)

const (
	marketWindowDays = 90
	minimumSales     = 3
	maximumSales     = 30
	creditPercent    = 60
)

type marketSale struct {
	Price int       `json:"price"`
	At    time.Time `json:"at"`
}

type marketQuote struct {
	Reference     string       `json:"reference"`
	Condition     string       `json:"condition"`
	Source        string       `json:"source"`
	AsOf          time.Time    `json:"asOf"`
	WindowDays    int          `json:"windowDays"`
	MinimumCount  int          `json:"minimumCount"`
	CreditPercent int          `json:"creditPercent"`
	Sales         []marketSale `json:"sales"`
	Median        int          `json:"median,omitempty"`
	CreditLimit   int          `json:"creditLimit"`
}

func normalizedCardReference(raw string) (string, error) {
	value := strings.TrimSpace(norm.NFKC.String(raw))
	if value == "" {
		return "", nil
	}
	parts := strings.Split(value, ":")
	if len(parts) == 3 && utf8.RuneCountInString(value) <= 96 && !strings.ContainsFunc(value, unicode.IsControl) {
		for i, part := range parts {
			parts[i] = strings.ToUpper(strings.Join(strings.Fields(part), " "))
		}
		if !slices.Contains(parts, "") {
			return strings.Join(parts, ":"), nil
		}
	}
	return "", rejected(400, "カード識別コードはシリーズ:カード番号:版の形式で入力してください。")
}

func (q *marketQuote) calculate() {
	if len(q.Sales) < minimumSales {
		return
	}
	prices := make([]int, 0, len(q.Sales))
	for _, sale := range q.Sales {
		prices = append(prices, sale.Price)
	}
	slices.Sort(prices)
	middle := len(prices) / 2
	q.Median = prices[middle]
	if len(prices)%2 == 0 {
		q.Median = (prices[middle-1] + prices[middle]) / 2
	}
	q.CreditLimit = q.Median * creditPercent / 100
}

func newMarketQuote(reference, condition, source string, now time.Time) *marketQuote {
	return &marketQuote{
		Reference: reference, Condition: condition, Source: source, AsOf: now,
		WindowDays: marketWindowDays, MinimumCount: minimumSales, CreditPercent: creditPercent,
		Sales: []marketSale{},
	}
}

func (a *app) cardMarketQuote(ctx context.Context, u account, sample bool, code, reference, condition string, now time.Time) (*marketQuote, error) {
	if sample {
		if !u.Demo || code == "other" {
			return nil, nil
		}
		return a.demoCardMarketQuote(ctx, code, now)
	}
	if reference == "" {
		return nil, nil
	}
	q := newMarketQuote(reference, condition, "cardloop", now)
	// The order carries the actual amount charged in the app, which can include a
	// balance payment. Listings are immutable, so their card and condition still
	// describe the item sold. Demo orders never enter this query.
	rows, err := a.db.QueryContext(ctx, `SELECT o.payment+o.credit,o.created_at,o.buyer_id,l.seller_id
    FROM listings l JOIN orders o ON o.listing_id=l.id
    WHERE l.category='cards' AND l.card_reference=$1 AND l.condition=$2
      AND o.created_at >= $3 AND o.created_at <= $4 AND l.seller_id <> 'sample-seller'
      AND o.buyer_id <> l.seller_id AND o.buyer_id <> $5 AND l.seller_id <> $5
    ORDER BY o.created_at DESC,o.listing_id LIMIT 150`, reference, condition, now.AddDate(0, 0, -marketWindowDays), now, u.ID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	buyers, sellers := map[string]bool{}, map[string]bool{}
	for len(q.Sales) < maximumSales && rows.Next() {
		var sale marketSale
		var buyer, seller string
		if err := rows.Scan(&sale.Price, &sale.At, &buyer, &seller); err != nil {
			return nil, err
		}
		if buyers[buyer] || sellers[seller] || !validPrice(sale.Price) {
			continue
		}
		buyers[buyer], sellers[seller] = true, true
		q.Sales = append(q.Sales, sale)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	q.calculate()
	return q, nil
}

func (a *app) demoCardMarketQuote(ctx context.Context, code string, now time.Time) (*marketQuote, error) {
	q := newMarketQuote(catalog[code].Name, "サンプルの同一状態", "demo", now)
	rows, err := a.db.QueryContext(ctx, `SELECT price,age_days FROM demo_market_sales WHERE catalog_code=$1 AND age_days <= $2
    ORDER BY age_days,id LIMIT $3`, code, marketWindowDays, maximumSales)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var price, age int
		if err := rows.Scan(&price, &age); err != nil {
			return nil, err
		}
		q.Sales = append(q.Sales, marketSale{Price: price, At: now.AddDate(0, 0, -age)})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	q.calculate()
	if q.Median == 0 {
		return nil, nil
	}
	return q, nil
}
