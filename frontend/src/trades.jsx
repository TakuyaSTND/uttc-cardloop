import { useEffect, useRef, useState } from "react";
import {
  api,
  useLoad,
  useAction,
  LinkButton,
  Button,
  Note,
  Pending,
  PageTitle,
  Field,
  Art,
  yen,
  tradePaths,
  checkoutPath,
  balanceEntryPath,
  tstamp,
} from "./shared";
import { CardEvidenceHistory } from "./assessment";
import { RealCardLink } from "./appraisal-intake";
import { MarketQuoteDetails } from "./market-price";

const statusNames = {
  review: "発送前の運営確認待ち",
  requested: "発送待ち",
  shipped: "運営への発送済み",
  received: "運営が受取済み",
  offered: "最終額を提示済み",
  completed: "下取り成立",
  cancelled: "取り消し",
  returned: "返送扱い",
};
const returnNames = { requested: "返送受付", shipped: "返送中", completed: "返送完了" };
const memberNext = {
  review: "運営が写真を確認しています。発送の案内をお待ちください。",
  requested: "カードを送る手続きを記録してください。",
  shipped: "運営がカードを受け取るまでお待ちください。",
  received: "運営が検品し、最終額を提示します。",
  offered: "最終額を確認して、同意か返送を選んでください。",
  completed:
    "運営が受取・検品を行い、利用者が同意しました。カードの所有権と購入残高が確定しました。",
  cancelled: "下取りは取り消されました。",
  returned: "取引を終了し、品物を返送扱いにしました。",
};
const operatorNext = {
  review: "申込み写真を確認し、発送を案内するか取り消すかを選んでください。",
  requested: "利用者が発送を記録するまでお待ちください。",
  shipped: "カードが届いたら、受取を記録してください。",
  received: "検品した状態をもとに、利用者へ提示する金額を入力してください。",
  offered: "利用者の同意か返送の選択をお待ちください。",
};
const steps = [
  ["requested", "申込み"],
  ["shipped", "発送"],
  ["received", "受取・検品"],
  ["offered", "最終額の提示"],
  ["completed", "同意・残高付与"],
];

function ProtectedPhoto({ trade, token, extra = false }) {
  const [image, setImage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let disposed = false;
    let url = "";
    api(
      "/trades/" +
        encodeURIComponent(trade.id) +
        "/image" +
        (extra ? "?view=extra" : ""),
      { token, raw: true },
    )
      .then((blob) => {
        if (!disposed) {
          url = URL.createObjectURL(blob);
          setImage(url);
        }
      })
      .catch((issue) => {
        if (!disposed) setError(issue.message);
      });
    return () => {
      disposed = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [trade.id, token, extra]);
  if (error) return <Note error>{error}</Note>;
  const label = extra ? "追加写真" : "申込み写真";
  return image ? (
    <a href={image} target="_blank" rel="noreferrer">
      <img className="photo-preview" src={image} alt={label} />
    </a>
  ) : (
    <small>{label}を読み込み中…</small>
  );
}

function TradeCard({ item, settings, token, refresh, operator, demo, next }) {
  const action = useAction();
  const index = steps.findIndex(([step]) => step === item.status);
  const entry = settings.catalog[item.catalog_code];
  function transition(name, amount, note) {
    action.run(async () => {
      try {
        await api("/trades/" + encodeURIComponent(item.id) + "/action", {
          token,
          method: "POST",
          data: { action: name, amount, note },
        });
      } catch (error) {
        if (error.status === 409) await refresh();
        throw error;
      }
      await refresh();
    });
  }
  const mayCancel = ["review", "requested"].includes(item.status);
  const displayedAmount = item.final_amount != null;
  const market = item.result.market;
  const marketLimit = market?.median ? market.creditLimit : undefined;
  const estimated = !market && item.result.route === "estimate" && entry?.low != null ? [entry.low, entry.high] : null;
  const difference = (marketLimit !== undefined || estimated) && displayedAmount ? item.final_amount - item.amount : null;
  const returnName = returnNames[item.return_phase];
  return (
    <article className="panel stack">
      <div className="line">
        <div>
          <h2>{item.result.identifier || entry?.name || item.catalog_code}</h2>
          <small>
            {operator && item.member + " · "}
            {tstamp(item.created_at)}
          </small>
        </div>
        <span className="pill">{returnName || statusNames[item.status]}</span>
      </div>
      {demo && !operator && (['review', 'shipped', 'received'].includes(item.status) || item.return_phase === "requested") &&
        <LinkButton variant="secondary" href={'/demo-operations/' + encodeURIComponent(item.id) + tradePaths(item.source_listing || next)}>
          {item.return_phase === "requested" ? "デモ運営で返送する" : "デモ運営で検品する"}
        </LinkButton>}
      {!operator && item.status === 'completed' && (item.source_listing || next) &&
        <LinkButton href={checkoutPath(item.source_listing || next) + '?method=balance'}>購入手続きに戻る</LinkButton>}
      {!operator && item.status === "completed" && item.final_amount > 0 &&
        <div><LinkButton variant="ghost" href={balanceEntryPath("grant", item.id)}>付与された残高の明細</LinkButton></div>}
      <div className="next-action">
        <strong>
          {["completed", "returned", "cancelled"].includes(item.status)
            ? "手続き結果"
            : "次にすること"}
        </strong>
        <p>
          {item.return_phase === "requested" ? "返送を受け付けました。デモ運営が発送を記録します。"
            : item.return_phase === "shipped" ? "返送中です。届いたらデモで返送の受取を記録できます。"
            : item.return_phase === "completed" ? "返送の受取を記録しました。購入残高に変更はありません。"
            : (operator ? operatorNext[item.status] : null) || memberNext[item.status]}
        </p>
      </div>
      {index >= 0 && (
        <ol className="step-row" aria-label="下取りの進み具合">
          {steps.map(([step, label], i) => (
            <li
              key={step}
              className={i <= index ? "active" : ""}
              aria-current={i === index ? "step" : undefined}
            >
              {label}
            </li>
          ))}
        </ol>
      )}
      {market && <MarketQuoteDetails quote={market} />}
      {(estimated || marketLimit !== undefined || displayedAmount || item.status === "received") && (
        <section className="trade-price-review stack" aria-label="査定額と検品結果">
          <dl className="appraisal-facts">
            {marketLimit === undefined && <div><dt>写真査定の概算</dt><dd>{estimated ? <>{yen(estimated[0])} 〜 {yen(estimated[1])}<br />比較の基準額 {yen(item.amount)}</> : "価格を提示せず運営確認へ進んだ査定です。"}</dd></div>}
            <div><dt>検品後の最終額</dt><dd><strong>{displayedAmount ? yen(item.final_amount) : "提示待ち"}</strong></dd></div>
            {displayedAmount && <div><dt>{marketLimit === undefined ? "概算基準との差" : "与信枠の目安との差"}</dt><dd>{difference === null ? "概算額なし" : (difference > 0 ? "+" : difference < 0 ? "−" : "") + yen(Math.abs(difference))}</dd></div>}
            {displayedAmount && <div><dt>検品メモ</dt><dd className="inspection-note">{item.inspection_note || "メモの記録がありません。"}</dd></div>}
          </dl>
        </section>
      )}
      <CardEvidenceHistory evidence={item.evidence} item={item} token={token} trade />
      {operator ? (
        <div className="case-columns">
          <section
            className="case-evidence stack"
            aria-label="申込み写真と写真所見"
          >
            <h3>写真と所見</h3>
            <div className="actions">
              {item.has_image && <ProtectedPhoto trade={item} token={token} />}
              {item.has_extra_image && (
                <ProtectedPhoto trade={item} token={token} extra />
              )}
              {item.result.mode === "demo" && !item.has_image && (
                <div className="sample-preview">
                  <Art
                    title="サンプル写真"
                    art={
                      item.catalog_code === "other"
                        ? "grove"
                        : item.catalog_code
                    }
                  />
                </div>
              )}
            </div>
            <p className="muted">{item.result.features}</p>
            {item.result.condition && (
              <p className="muted">{item.result.condition}</p>
            )}
          </section>
          <section className="case-controls stack" aria-label="運営の手続き">
            <h3>運営の手続き</h3>
            {item.status === "review" && (
              <Note>価格の根拠を確認できる場合に、発送を案内します。</Note>
            )}
            {item.status === "received" && (
              <form
                className="inline-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  const fields = new FormData(event.currentTarget);
                  transition(
                    "offer",
                    Number(fields.get("amount")),
                    fields.get("note"),
                  );
                }}
              >
                <Field label="検品後の最終額（円）">
                  <input
                    name="amount"
                    type="number"
                    min="0"
                    max={marketLimit ?? 1000000}
                    step="1"
                    required
                    defaultValue={marketLimit ?? (item.amount || "")}
                  />
                </Field>
                <Field label="検品メモ" hint="利用者にも表示されます。金額の根拠や概算から変わった理由を書いてください。">
                  <textarea name="note" rows={3} maxLength={500} required />
                </Field>
                <Button type="submit" disabled={action.pending}>
                  最終額を提示する
                </Button>
              </form>
            )}
            <div className="actions">
              {item.status === "review" && (
                <Button
                  disabled={action.pending}
                  onClick={() => transition("authorize")}
                >
                  発送を案内する
                </Button>
              )}
              {item.status === "shipped" && (
                <Button
                  disabled={action.pending}
                  onClick={() => transition("receive")}
                >
                  受取を記録する
                </Button>
              )}
              {demo && item.return_phase === "requested" && (
                <Button disabled={action.pending} onClick={() => transition("ship_return")}>
                  デモの返送発送を記録する
                </Button>
              )}
              {(mayCancel || ["received", "offered"].includes(item.status)) && (
                <Button
                  variant="secondary danger"
                  disabled={action.pending}
                  onClick={() => transition("reject")}
                >
                  運営が取り消す
                </Button>
              )}
            </div>
          </section>
        </div>
      ) : (
        <>
          <div className="actions">
            {item.status === "requested" && (
              <Button
                disabled={action.pending}
                onClick={() => transition("ship")}
              >
                発送を記録する
              </Button>
            )}
            {item.status === "offered" && (
              <>
                <Button
                  disabled={action.pending}
                  onClick={() => transition("accept", item.final_amount)}
                >
                  {yen(item.final_amount)}で同意する
                </Button>
                <Button
                  variant="secondary danger"
                  disabled={action.pending}
                  onClick={() => transition("decline")}
                >
                  同意せず返送する
                </Button>
              </>
            )}
            {mayCancel && (
              <Button
                variant="secondary danger"
                disabled={action.pending}
                onClick={() => transition("decline")}
              >
                申込みを取り消す
              </Button>
            )}
            {demo && item.return_phase === "shipped" && (
              <Button disabled={action.pending} onClick={() => transition("receive_return")}>
                デモの返送受取を記録する
              </Button>
            )}
          </div>
        </>
      )}
      <Note error>{action.error}</Note>
    </article>
  );
}

function OperationQueue({ items, settings, demo }) {
  const closed = item => ["completed", "cancelled"].includes(item.status)
    || item.status === "returned" && !["requested", "shipped"].includes(item.return_phase);
  const sorted = [...items].sort(
    (a, b) =>
      Number(closed(a)) - Number(closed(b)),
  );
  return (
    <div className="trade-list">
      {sorted.map((item) => (
        <article className="panel operator-queue-row" key={item.id}>
          <div>
            <span className="pill">{returnNames[item.return_phase] || statusNames[item.status]}</span>
            <h2>
              {item.result.identifier || settings.catalog[item.catalog_code]?.name || item.catalog_code}
            </h2>
            <p className="muted">
              {item.member} · {tstamp(item.created_at)}
            </p>
          </div>
          <LinkButton
            variant="secondary"
            href={(demo ? "/demo-operations/" : "/operations/") + encodeURIComponent(item.id) + tradePaths(item.source_listing)}
          >
            案件を開く
          </LinkButton>
        </article>
      ))}
    </div>
  );
}

export function TradeList({
  token,
  user,
  settings,
  next,
  operator = false,
  selectedId,
  refreshUser,
}) {
  const demo = Boolean(user.demo);
  const path = operator && !demo ? "/operations/trades" : "/trades";
  const load = useLoad(() => api(path, { token }), [path, token]);
  const reload = useAction();
  async function refresh() {
    load.refresh();
    await refreshUser();
  }
  const title = operator && demo ? "デモ運営の下取り確認" : operator
    ? selectedId
      ? "下取り案件の詳細"
      : "運営の下取り確認"
    : selectedId ? "下取り案件の詳細" : "手持ちカードの下取り";
  return (
    <section className={(operator ? "operations-layout" : "narrow") + " stack"}>
      <PageTitle
        title={title}
        back={operator && demo ? "/trades" + tradePaths(next) : operator && selectedId ? "/operations" : selectedId ? "/trades" : undefined}
        backLabel={!operator ? "下取り一覧へ戻る" : demo ? "利用者の下取りへ戻る" : "運営の案件一覧へ"}
      >
        {operator && demo ? "ここでの受取・検品・最終額はこのデモセッションにだけ記録されます。" : operator
          ? selectedId
            ? undefined
            : "写真の確認、受取・検品、最終額の提示を行います。"
          : "いまの状態と次の手続きが分かります。"}
      </PageTitle>
      {!operator && (
        <div className="trade-wallet">
          <div>
            <small>購入に使える下取り残高</small>
            <p>{yen(user.balance)}</p>
            <a href="#/account/balance">残高履歴を見る</a>
          </div>
          <LinkButton href={"/trades/new" + tradePaths(next)} variant="lime">
            写真査定を始める
          </LinkButton>
        </div>
      )}
      <div className="line">
        {operator && !demo && <LinkButton variant="secondary" href="/operations/authenticity">模擬真贋確認の一覧</LinkButton>}
        {!operator && <LinkButton variant="secondary" href={'/trades/saved' + tradePaths(next)}>保存した査定</LinkButton>}
        {!operator && demo && <RealCardLink next={next} />}
        {next && !operator && (
          <LinkButton variant="secondary" href={checkoutPath(next) + '?method=balance'}>
            購入手続きに戻る
          </LinkButton>
        )}
        <Button
          variant="secondary"
          onClick={() => reload.run(refresh)}
          disabled={load.pending || reload.pending}
        >
          再読み込み
        </Button>
      </div>
      <Note error>{reload.error}</Note>
      <Pending load={load}>
        {(items) => {
          if (selectedId) {
            const item = items.find((entry) => entry.id === selectedId);
            return item ? (
              <TradeCard
                key={item.id}
                {...{ item, settings, token, refresh, operator, demo, next }}
              />
            ) : (
              <p className="empty">この下取り案件は表示できません。</p>
            );
          }
          if (items.length === 0)
            return (
              <p className="empty">
                {operator
                  ? "確認する申込みはありません。"
                  : "下取りの申込みはまだありません。"}
              </p>
            );
          if (operator)
            return <OperationQueue items={items} settings={settings} demo={demo} />;
          return (
            <div className="trade-list">
              {items.map((item) => (
                <TradeCard
                  key={item.id}
                  {...{ item, settings, token, refresh, operator, demo, next }}
                />
              ))}
            </div>
          );
        }}
      </Pending>
    </section>
  );
}

function BalanceEvents({ entries, settings, selectedEntry }) {
  const activeEntry = useRef(null);
  const found = entries.some(entry => entry.kind + ":" + entry.ref === selectedEntry);
  useEffect(() => {
    activeEntry.current?.focus();
  }, [selectedEntry, found]);
  return <>
    {selectedEntry && !found && <Note>指定された残高明細は見つかりませんでした。</Note>}
    {entries.length ? <ul className="balance-events">
      {entries.map(entry => {
        const key = entry.kind + ":" + entry.ref;
        const current = key === selectedEntry;
        return <li key={key} className="panel" tabIndex={current ? -1 : undefined} ref={current ? activeEntry : undefined}>
          <div className="line">
            <strong>{entry.kind === "grant" ? "下取りで付与" : "購入に使用"}</strong>
            {current && <span className="pill">この明細</span>}
            <strong className="amount">{entry.amount > 0 ? "+" : "−"}{yen(Math.abs(entry.amount))}</strong>
          </div>
          <div className="line">
            <a href={"#" + (entry.kind === "grant" ? "/trades/" + encodeURIComponent(entry.ref) : checkoutPath(entry.ref))}>
              {settings?.catalog?.[entry.label]?.name || entry.label || "内訳を見る"}
            </a>
            <small>{entry.at ? tstamp(entry.at) : "付与日時の記録なし"}</small>
          </div>
        </li>;
      })}
    </ul> : <p className="empty">残高の付与・利用履歴はありません。</p>}
  </>;
}

export function BalanceHistory({ token, settings, selectedEntry }) {
  const load = useLoad(() => api("/balance/history", { token }), [token]);
  return <section className="narrow stack">
    <PageTitle title="下取り残高の履歴" back="/account" backLabel="アカウントへ戻る" />
    <Pending load={load}>{history => <>
      <div className="panel">
        <small>現在の残高</small>
        <p className="amount">{yen(history.balance)}</p>
      </div>
      <BalanceEvents entries={history.entries} settings={settings} selectedEntry={selectedEntry} />
    </>}</Pending>
  </section>;
}
