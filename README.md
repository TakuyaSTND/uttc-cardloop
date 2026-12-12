# Cardloop

UTokyo Tech Club 10期生ハッカソン Webコースのフリマです。アカウントを作ると、商品の出品・購入、出品者とのDMができます。手持ちのトレカは任意で写真査定し、下取り成立後に付く残高を購入に使えます。発送・検品・所有権移転・決済は画面上で模擬します。

**[公開デモを試す](https://uttc-cardloop.vercel.app/#/listings/sample-aurora/checkout?method=balance)** — 購入手続きからログイン画面へ進み、入力済みのデモ情報でログインすると、登録なしで下取りを試せます。 [商品一覧を開く](https://uttc-cardloop.vercel.app/)

Reactのフロントエンドは [`frontend/`](./frontend)、GoのAPIは [`backend/`](./backend) にあります。公開アプリのソースは `355f1e4` です。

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
- **公開デモ** — 12,000円の「オーロラの使い」の購入手続きで「手持ちのトレカを下取り」を開きます。サンプル写真の候補から「オーロラの使い」を選び、追加写真を確認して査定結果から申し込みます。模擬成約5件の中央値は7,000円で、購入枠の上限は4,200円です。発送を記録し、「デモ運営で検品する」から受取を記録して4,200円を提示します。利用者画面で同意すると、元の購入手続きで下取り残高4,200円を充て、差額7,800円を模擬カード決済できます。デモの申込み、残高、注文はログインごとに独立しています。
- **通常会員の下取り** — カメラ撮影やファイル選択から写真を確認し、検出候補を1枚ずつ選びます。追加撮影はカードごとに行い、完了した査定は保存済み一覧から開けます。価格資料や写真所見がないケースは運営確認に進みます。通常会員の下取りは別の運営アカウントが検品して最終額を提示し、利用者が同意したときに残高を付与します。受取済みの品について辞退した場合は返送扱いです。
- **実物のトレカ** — [実物カードの査定](https://uttc-cardloop.vercel.app/#/login?real=1&next=%2Ftrades%2Fnew)から通常アカウントでログインします。Geminiが写真から読めた番号は入力の候補として表示します。シリーズ・カード番号・版と状態を確認すると、Cardloop内の成約記録を照合します。該当する成約が足りない場合は金額を保留し、運営に確認を依頼できます。

## 成約相場と購入枠

- 同じカードの識別コード・状態で、直近90日の成約が3件以上あれば、取引価格の中央値に60％を掛け、1円未満を切り捨てた額を購入枠の上限とします。3件未満は金額を保留し、運営確認に回します。
- 通常利用では、通常会員がCardloop内で模擬決済を完了した注文の価格（残高充当額と模擬決済額の合計）を使います。デモでは、別に用意した架空カードの模擬成約履歴を使います。
- 写真の査定結果には上限の目安が出ます。運営が現物を検品して最終額を提示し、利用者が同意してから購入に使える残高を付与します。

## Gemini 接続

本番は Gemini Enterprise Agent Platform（Vertex AI経由）の `gemini-3.1-flash-lite` に接続し、複数カードの検出、カードごとの写真所見、追加撮影の提案、出品説明の下書きに使います。未設定のローカル環境でも、サンプル写真のシナリオと、実写真を運営確認に回す経路を試せます。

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

- **公開環境** — [Vercel（React）](https://uttc-cardloop.vercel.app/) · [Cloud Run（Go API）](https://cardloop-api-qa53ne5yua-an.a.run.app) · [APIヘルス](https://cardloop-api-qa53ne5yua-an.a.run.app/api/health)。データは Cloud SQL の PostgreSQL に保存します。
- **Firebase Authentication** — 本番の通常会員の登録・ログインには Firebase Authentication を使います。Go APIに `FIREBASE_AUTH_API_KEY` を設定します。公開デモのデータはログインごとのセッションで管理されます。
- **Cloud SQL / Cloud Run** — PostgreSQLの専用DBと接続用サービスアカウントを用意します。Cloud Runのソースディレクトリは `backend` です。利用を承認されたCloud SQLをマウントし、`INSTANCE_UNIX_SOCKET=/cloudsql/PROJECT:REGION:INSTANCE`、`DB_NAME`、`DB_USER`、`DB_PASS` を設定します。接続用の `DATABASE_URL` でも起動できます。DBパスワードと運営アカウントのパスワードはSecretを使い、ローカルのデモ用パスワードは置き換えます。 [Cloud RunとCloud SQLの接続](https://docs.cloud.google.com/sql/docs/postgres/connect-run)
- **Vercel** — 同じリポジトリのルートディレクトリを `frontend` に設定します。Cloud RunのHTTPSオリジンを `VITE_CARDLOOP_API_ORIGIN` に指定し、VercelのオリジンをCloud Run側の `FRONTEND_ORIGIN` に設定します。複数の許可オリジンはカンマ区切りです。APIのデプロイ前に画面だけを公開する場合は、ビルド時に `VITE_CARDLOOP_API_PENDING=1` を設定すると接続待ちの表示になります。APIの公開後はこの設定を解除し、Cloud Runのオリジンを指定して再デプロイします。 [Vercelの環境変数](https://vercel.com/docs/environment-variables)
- **GitHub** — 1リポジトリ内で `frontend` と `backend` を分離しています。提出時は両パスとブランチを指定し、UTTCの指定レビュアーが閲覧できるようにします。

カードの画像は本作の架空カードです。査定体験の企画は「もちもの与信」を参考にしました。
