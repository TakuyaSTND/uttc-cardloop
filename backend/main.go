package main

import (
	"context"
	"database/sql"
	_ "embed"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
)

//go:embed schema.sql
var schema string

func env(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func openDB(ctx context.Context) (*sql.DB, error) {
	connection := os.Getenv("DATABASE_URL")
	if socket := os.Getenv("INSTANCE_UNIX_SOCKET"); connection == "" && socket != "" {
		uri := url.URL{Scheme: "postgres", User: url.UserPassword(os.Getenv("DB_USER"), os.Getenv("DB_PASS")), Path: "/" + os.Getenv("DB_NAME")}
		uri.RawQuery = url.Values{"host": {socket}, "sslmode": {"disable"}}.Encode()
		connection = uri.String()
	}
	if connection == "" {
		if os.Getenv("K_SERVICE") != "" {
			return nil, errors.New("configure DATABASE_URL or INSTANCE_UNIX_SOCKET")
		}
		connection = "postgres://postgres:postgres@127.0.0.1:54973/postgres?sslmode=disable"
	}
	config, err := pgx.ParseConfig(connection)
	if err != nil {
		return nil, err
	}
	db := stdlib.OpenDB(*config)
	if os.Getenv("CARDLOOP_LOCAL_DB") == "1" || strings.Contains(connection, "127.0.0.1:54973") {
		db.SetMaxOpenConns(1)
	} else {
		db.SetMaxOpenConns(10)
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		db.Close()
		return nil, err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(2273410)"); err != nil {
		db.Close()
		return nil, err
	}
	for _, statement := range strings.Split(schema, ";") {
		if strings.TrimSpace(statement) == "" {
			continue
		}
		if _, err = tx.ExecContext(ctx, statement); err != nil {
			db.Close()
			return nil, err
		}
	}
	if err = tx.Commit(); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func seed(ctx context.Context, db *sql.DB) error {
	email := normalizedEmail(os.Getenv("DEMO_OPERATOR_EMAIL"))
	password := os.Getenv("DEMO_OPERATOR_PASSWORD")
	if email != "" && len(password) >= 8 {
		var role string
		err := db.QueryRowContext(ctx, `INSERT INTO accounts(id,email,name,password,role) VALUES ('demo-operator',$1,'Cardloop 運営',$2,'operator')
   ON CONFLICT (id) DO UPDATE SET email=CASE WHEN accounts.firebase_uid IS NULL THEN EXCLUDED.email ELSE accounts.email END,
       password=CASE WHEN accounts.firebase_uid IS NULL THEN EXCLUDED.password ELSE accounts.password END
   WHERE accounts.role='operator' RETURNING role`,
			email, passwordRecord(password)).Scan(&role)
		if err != nil {
			return fmt.Errorf("operator configuration: %w", err)
		}
	}
	if os.Getenv("CARDLOOP_SEED") == "0" {
		return nil
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `INSERT INTO accounts(id,email,name,password) VALUES ('sample-seller','seller@cardloop.invalid','Cardloop サンプル','') ON CONFLICT DO NOTHING`); err != nil {
		return err
	}
	rows := []struct {
		id, title, condition, description string
		price                             int
		art, category                     string
	}{
		{"sample-aurora", "オーロラの使い", "未使用に近い", "箔押しのサンプルカード。表面のイラストに沿って光が走ります。", 12000, "aurora", "cards"},
		{"sample-tidal", "潮の守護者", "目立った傷なし", "光沢のあるブルーのサンプルカード。", 6800, "tidal", "cards"},
		{"sample-atlas", "星図の旅人", "未使用に近い", "星を題材にした架空シリーズのサンプルカード。", 4200, "atlas", "cards"},
		{"sample-grove", "深緑の庭師", "やや傷あり", "森を題材にした架空シリーズのサンプルカード。", 2800, "grove", "cards"},
		{"sample-pouch", "帆布のミニポーチ", "目立った傷なし", "生成り色の帆布ポーチ。小物入れに使えるサイズのサンプル出品です。", 2600, "plain", "other"},
		{"sample-twist", "ツイストリング", "目立った傷なし", "銀色のロープ模様が一周する細身のリングです。サンプル出品です。", 3200, "twist", "accessories"},
		{"sample-reef", "月灯りのクラゲ", "未使用に近い", "月明かりに浮かぶクラゲを描いた、青緑の架空トレカです。", 3400, "reef", "cards"},
		{"sample-phoenix", "暁の不死鳥", "目立った傷なし", "赤い峡谷から飛び立つ不死鳥を描いた、銅色の枠の架空トレカです。", 5400, "phoenix", "cards"},
		{"sample-moonfox", "白嶺のキツネ", "未使用に近い", "雪山と白いキツネを描いた、深い青の架空トレカです。", 3800, "moonfox", "cards"},
		{"sample-leaf", "葉のヴィンテージ風ブローチ", "やや傷あり", "葉脈を刻んだ真鍮色のブローチです。サンプル出品です。", 2400, "leaf", "accessories"},
		{"sample-greenstone", "若草色のしずくネックレス", "目立った傷なし", "淡い緑のしずく形ペンダントに、金色の細いチェーンを合わせています。サンプル出品です。", 4800, "greenstone", "accessories"},
		{"sample-earrings", "小粒パール風ピアス", "未使用に近い", "アイボリー色の丸いパーツを使ったスタッドピアスです。サンプル出品です。", 1900, "earrings", "accessories"},
		{"sample-glasskoi", "硝子の錦鯉", "目立った傷なし", "透き通った錦鯉が青緑の水流を進む、架空トレカです。", 3100, "glasskoi", "cards"},
		{"sample-moonbrooch", "青い三日月のブローチ", "目立った傷なし", "青いエナメル風の三日月に、細い金色の縁を付けたブローチです。", 2900, "moonbrooch", "accessories"},
		{"sample-volcanogolem", "火口の巨人", "未使用に近い", "溶岩の火口から現れる巨人を、朱と黒で描いた架空トレカです。", 8900, "volcanogolem", "cards"},
		{"sample-hammeredbangle", "槌目の真鍮バングル", "やや傷あり", "打ち跡の凹凸が光を拾う、真鍮色の丸いバングルです。", 3700, "hammeredbangle", "accessories"},
		{"sample-frostowl", "霜空のフクロウ", "やや傷あり", "霜の降りた夜空を飛ぶ白いフクロウを描いた架空トレカです。", 3600, "frostowl", "cards"},
		{"sample-amberpendant", "琥珀色のオーバルペンダント", "未使用に近い", "透ける琥珀色のオーバル型ガラスに、細いチェーンを合わせたペンダントです。", 4900, "amberpendant", "accessories"},
		{"sample-moonarchive", "月影の書庫", "目立った傷なし", "三日月の下に浮かぶ書庫の塔を描いた架空トレカです。", 7200, "moonarchive", "cards"},
		{"sample-ribboncuff", "リボンのイヤーカフ", "目立った傷なし", "リボンのようにひねった、銀色の細身イヤーカフです。", 2100, "ribboncuff", "accessories"},
		{"sample-emberfox", "夕映えの金狐", "未使用に近い", "夕日の草原に立つ金色のキツネを描いた架空トレカです。", 4600, "emberfox", "cards"},
	}
	for _, r := range rows {
		if _, err := tx.ExecContext(ctx, `INSERT INTO listings(id,seller_id,title,condition,description,price,art,category)
    VALUES ($1,'sample-seller',$2,$3,$4,$5,$6,$7)
    ON CONFLICT (id) DO UPDATE SET category=EXCLUDED.category
    WHERE listings.seller_id=EXCLUDED.seller_id AND listings.category=''`, r.id, r.title, r.condition, r.description, r.price, r.art, r.category); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func main() {
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	db, err := openDB(ctx)
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	if err = seed(ctx, db); err != nil {
		log.Fatal(err)
	}
	ai, err := newGemini(ctx)
	if err != nil {
		log.Fatal(err)
	}
	app := (&app{db: db, ai: ai, firebase: newFirebaseAuth()}).routes()
	host := "127.0.0.1"
	if os.Getenv("K_SERVICE") != "" || os.Getenv("CARDLOOP_BIND_ALL") == "1" {
		host = "0.0.0.0"
	}
	addr := net.JoinHostPort(host, env("PORT", "8787"))
	server := &http.Server{Addr: addr, Handler: app, ReadHeaderTimeout: 6 * time.Second, ReadTimeout: 35 * time.Second, WriteTimeout: 45 * time.Second, IdleTimeout: 60 * time.Second}
	log.Print("Cardloop listening on ", addr)
	log.Fatal(server.ListenAndServe())
}
