package main

import (
	"testing"
	"time"
)

func TestMarketCreditUsesMedian(t *testing.T) {
	quote := newMarketQuote("CARD:1:NORMAL", "目立った傷なし", "cardloop", time.Now())
	quote.Sales = []marketSale{{Price: 7000}, {Price: 99000}, {Price: 6400}}
	quote.calculate()
	if quote.Median != 7000 || quote.CreditLimit != 4200 {
		t.Fatalf("median = %d, limit = %d", quote.Median, quote.CreditLimit)
	}

	quote = newMarketQuote("CARD:1:NORMAL", "目立った傷なし", "cardloop", time.Now())
	quote.Sales = []marketSale{{Price: 7000}, {Price: 7100}}
	quote.calculate()
	if quote.Median != 0 || quote.CreditLimit != 0 {
		t.Fatalf("priced only two sales: %+v", quote)
	}
}

func TestMarketReferenceUsesExactSeriesNumberAndVariant(t *testing.T) {
	got, err := normalizedCardReference(" ポケモン：ｓｖ２ａ－０２５/１６５：通常 ")
	if err != nil || got != "ポケモン:SV2A-025/165:通常" {
		t.Fatalf("reference = %q, %v", got, err)
	}
	if _, err := normalizedCardReference("ポケモン:SV2A-025/165"); err == nil {
		t.Fatal("accepted a reference without a variant")
	}
}

func TestInspectionOfferCannotExceedSavedMarketLimit(t *testing.T) {
	quote := &marketQuote{Median: 7000, CreditLimit: 4200}
	current := trade{Status: "received", Result: observation{Market: quote}}
	if _, _, err := advanceTrade(current, tradeAction{Action: "offer", Amount: money(4201)}, false, true); err == nil {
		t.Fatal("operator could offer above the market limit")
	}
	if _, _, err := advanceTrade(current, tradeAction{Action: "offer", Amount: money(4200)}, true, false); err == nil {
		t.Fatal("owner could issue the offer")
	}
	offered, _, err := advanceTrade(current, tradeAction{Action: "offer", Amount: money(4200)}, false, true)
	if err != nil || offered.Status != "offered" {
		t.Fatalf("offer status = %q, %v", offered.Status, err)
	}
	if _, _, err := advanceTrade(offered, tradeAction{Action: "accept", Amount: money(4201)}, true, false); err == nil {
		t.Fatal("owner could accept an amount other than the offered amount")
	}
	if accepted, changed, err := advanceTrade(offered, tradeAction{Action: "accept", Amount: money(4200)}, true, false); err != nil || !changed || accepted.Status != "completed" {
		t.Fatalf("accept status = %q, changed = %t, %v", accepted.Status, changed, err)
	}
}
