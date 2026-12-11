import { useEffect, useState } from "react";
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
  tstamp,
} from "./shared";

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
  function transition(name, amount) {
    action.run(async () => {
      try {
        await api("/trades/" + encodeURIComponent(item.id) + "/action", {
          token,
          method: "POST",
          data: { action: name, amount },
        });
      } catch (error) {
        if (error.status === 409) await refresh();
        throw error;
      }
      await refresh();
    });
  }
  const mayCancel = ["review", "requested"].includes(item.status);
  const displayedAmount =
    ["offered", "completed", "returned"].includes(item.status) &&
    item.final_amount !== null;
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
        <span className="pill">{statusNames[item.status]}</span>
      </div>
      {demo && !operator && ['review', 'shipped', 'received'].includes(item.status) &&
        <LinkButton variant="secondary" href={'/demo-operations/' + encodeURIComponent(item.id) + tradePaths(item.source_listing || next)}>デモ運営で検品する</LinkButton>}
      {!operator && item.status === 'completed' && (item.source_listing || next) &&
        <LinkButton href={checkoutPath(item.source_listing || next) + '?method=balance'}>購入手続きに戻る</LinkButton>}
      <div className="next-action">
        <strong>
          {["completed", "returned", "cancelled"].includes(item.status)
            ? "手続き結果"
            : "次にすること"}
        </strong>
        <p>
          {(operator ? operatorNext[item.status] : null) ||
            memberNext[item.status]}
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
      {displayedAmount && (
        <p>
          最終提示額{" "}
          <strong className="amount">{yen(item.final_amount)}</strong>
        </p>
      )}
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
                  transition(
                    "offer",
                    Number(new FormData(event.currentTarget).get("amount")),
                  );
                }}
              >
                <Field label="検品後の最終額（円）">
                  <input
                    name="amount"
                    type="number"
                    min="0"
                    max="1000000"
                    step="1"
                    required
                    defaultValue={item.amount || ""}
                  />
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
          </div>
        </>
      )}
      <Note error>{action.error}</Note>
    </article>
  );
}

function OperationQueue({ items, settings, demo }) {
  const closed = ["completed", "returned", "cancelled"];
  const sorted = [...items].sort(
    (a, b) =>
      Number(closed.includes(a.status)) - Number(closed.includes(b.status)),
  );
  return (
    <div className="trade-list">
      {sorted.map((item) => (
        <article className="panel operator-queue-row" key={item.id}>
          <div>
            <span className="pill">{statusNames[item.status]}</span>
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
    : "手持ちカードの下取り";
  return (
    <section className={(operator ? "operations-layout" : "narrow") + " stack"}>
      <PageTitle
        title={title}
        back={operator && demo ? "/trades" + tradePaths(next) : operator && selectedId ? "/operations" : undefined}
        backLabel={demo ? "利用者の下取りへ戻る" : "運営の案件一覧へ"}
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
          </div>
          <LinkButton href={"/trades/new" + tradePaths(next)} variant="lime">
            写真査定を始める
          </LinkButton>
        </div>
      )}
      <div className="line">
        {!operator && <LinkButton variant="secondary" href={'/trades/saved' + tradePaths(next)}>保存した査定</LinkButton>}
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
          if (operator && selectedId) {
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
