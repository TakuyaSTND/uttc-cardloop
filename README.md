# Cardloop

UTokyo Tech Club 10期生ハッカソン Webコースのフリマです。アカウントを作ると、商品の出品・購入、出品者とのDMができます。手持ちのトレカは任意で写真査定し、下取り成立後に付く残高を購入に使えます。発送・検品・所有権移転・決済は画面上で模擬します。

## ローカルで起動

Node.js 22以上、Go 1.25以上を使います。以下はリポジトリのルートから、PowerShellを3つ開いて実行します。ローカルDBはPostgreSQL互換のPGliteで、`dev/.cardloop-db` に保存します。

**端末 1 — DB**

```powershell
npm --prefix dev ci
npm --prefix dev run db
```

**端末 2 — Go API**

```powershell
$env:DEMO_OPERATOR_EMAIL = 'operator@cardloop.test'
$env:DEMO_OPERATOR_PASSWORD = 'cardloop-local-demo'
Set-Location backend
go run .
```

**端末 3 — React フロントエンド**

```powershell
npm --prefix frontend ci
npm --prefix frontend run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

[マーケットを開く](http://127.0.0.1:5173/)。PowerShellで `go` が見つからない場合、このPCでは端末2の `go run .` を次のコマンドで実行できます。

```powershell
& "$env:LOCALAPPDATA/CardloopTools/go/bin/go.exe" run .
```

ネイティブPostgreSQLを使う場合は端末2に `DATABASE_URL` を設定し、端末1の代わりに用意したPostgreSQLを起動します。PGliteの接続数は1です。ポートを変更した場合は端末1の `CARDLOOP_DB_PORT` と端末2の `DATABASE_URL` を揃え、PGliteを使うときは端末2で `CARDLOOP_LOCAL_DB=1` を設定します。初回起動時にテーブルと架空の出品が用意されます。

## デモの流れ

- **通常購入** — 商品詳細から「カードで全額支払う」を選ぶと、残高にかかわらず商品価格を模擬カード決済します。「下取り残高を使う」を選んだ場合は、残高充当後の不足額を1回10,000円まで模擬カード決済できます。別の利用者が出品した商品では、通常会員が商品詳細からDMを送れます。
- **公開デモ** — 12,000円の「オーロラの使い」の購入手続きから、入力済みのデモ情報でログインし、「手持ちのトレカを下取り」を開きます。サンプル写真の候補を確認し、「オーロラの使い」の追加写真を選んで査定結果から申し込みます。発送を記録した後に「デモ運営で検品する」を開いて受取を記録し、4,000円を提示します。利用者画面で同意し、元の購入手続きで「下取り残高を使う」を選ぶと、残高4,000円と模擬カード8,000円で購入できます。デモの申込み、残高、注文はログインごとに独立しています。
- **通常会員の下取り** — カメラ撮影やファイル選択から写真を確認し、検出候補を1枚ずつ選びます。追加撮影はカードごとに行い、完了した査定は保存済み一覧から開けます。価格資料や写真所見がないケースは運営確認に進みます。通常会員の下取りは別の運営アカウントが検品して最終額を提示し、利用者が同意したときに残高を付与します。受取済みの品について辞退した場合は返送扱いです。

## Gemini 接続

複数カードの枠の検出、カードごとの写真所見、追加撮影の提案、出品説明の下書きがあります。ライブ設定のないローカル環境では、サンプル写真の固定シナリオか実写真を運営へ渡す経路が動きます。概算はサンプル価格表から表示し、最終額は運営が入力します。

| 経路 | バックエンド環境変数 | Webコース要件 |
| --- | --- | --- |
| Gemini Enterprise Agent Platform | `CARDLOOP_AI_PROVIDER=vertex`、`VERTEX_PROJECT`、任意で `VERTEX_LOCATION` と `VERTEX_MODEL` | 指定の経路。Application Default Credentials（ADC）を使います |
| Gemini Developer API | `CARDLOOP_AI_PROVIDER=gemini-api`、`GEMINI_API_KEY`、任意で `GEMINI_API_MODEL` | 個人契約のキーで使う場合の経路。Agent Platformの達成判定には使いません |

Agent Platformをローカルで使うときは、利用が許可されたGoogle CloudプロジェクトでADCを構成します。Cloud RunではサービスアカウントのADCを使います。Developer APIのキーはバックエンドの環境変数かデプロイ先のSecretに設定します。既定モデルは `gemini-3.5-flash`、Agent Platformの既定ロケーションは `global` です。どちらの経路かは設定時に明示してください。 [Agent Platformのエンドポイント](https://docs.cloud.google.com/gemini/platform/resources/locations)

## 検証コマンド

```powershell
node --test dev/flow.test.mjs
npm --prefix frontend run build
Push-Location backend
go test ./...
go vet ./...
Pop-Location
```

API検証は起動済みのローカルAPIにテスト用アカウントや出品を作ります。別ポートのAPIを使うには `CARDLOOP_TEST_URL` を設定します。ブラウザー検証も同じテストデータを作ります。

```powershell
npx --yes --package @playwright/cli playwright-cli -s=cardloop open http://127.0.0.1:5173/ --browser=msedge
npx --yes --package @playwright/cli playwright-cli -s=cardloop run-code --filename dev/browser-flow.js
```

## 提出環境の設定

- **Cloud SQL / Cloud Run** — PostgreSQLの専用DBと接続用サービスアカウントを用意します。Cloud Runのソースディレクトリは `backend` です。利用を承認されたCloud SQLをマウントし、`INSTANCE_UNIX_SOCKET=/cloudsql/PROJECT:REGION:INSTANCE`、`DB_NAME`、`DB_USER`、`DB_PASS` を設定します。接続用の `DATABASE_URL` でも起動できます。DBパスワードと運営アカウントのパスワードはSecretを使い、ローカルのデモ用パスワードは置き換えます。 [Cloud RunとCloud SQLの接続](https://docs.cloud.google.com/sql/docs/postgres/connect-run)
- **Vercel** — 同じリポジトリのルートディレクトリを `frontend` に設定します。Cloud RunのHTTPSオリジンを `VITE_CARDLOOP_API_ORIGIN` に指定し、VercelのオリジンをCloud Run側の `FRONTEND_ORIGIN` に設定します。複数の許可オリジンはカンマ区切りです。APIのデプロイ前に画面だけを公開する場合は、ビルド時に `VITE_CARDLOOP_API_PENDING=1` を設定すると接続待ちの表示になります。APIの公開後はこの設定を解除し、Cloud Runのオリジンを指定して再デプロイします。 [Vercelの環境変数](https://vercel.com/docs/environment-variables)
- **GitHub** — 1リポジトリ内で `frontend` と `backend` を分離しています。提出時は両パスとブランチを指定し、UTTCの指定レビュアーが閲覧できるようにします。

カードの画像は本作の架空カードです。査定体験の企画は「もちもの与信」を参考にしました。
