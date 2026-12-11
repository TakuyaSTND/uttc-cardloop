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
  jump,
  tradePaths,
  checkoutPath,
  photoData,
  PhotoChoice,
  tstamp,
} from "./shared";

const modes = {
  demo: "サンプル写真による再現",
  "gemini-vertex": "Gemini Enterprise Agent Platform の写真所見",
  "gemini-api": "Gemini Developer API の写真所見",
  manual: "運営による確認",
};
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

function CapturePreview({ photo, sampleArt, targetCorner = false }) {
  return (
    <div
      className={
        "capture-preview" + (!photo && !sampleArt ? " empty-capture" : "")
      }
    >
      {photo ? (
        <img src={photo} alt="査定に使用する表面写真" />
      ) : sampleArt ? (
        <Art art={sampleArt} title="査定用のサンプルカード" />
      ) : (
        <div className="capture-outline" aria-hidden="true">
          <span className="ui-icon i-camera" />
        </div>
      )}
      {targetCorner && <span className="capture-target" aria-hidden="true" />}
    </div>
  );
}

export function Estimate({ token, settings, next, demo = false }) {
  const [code, setCode] = useState(demo ? "aurora" : "other");
  const [sample, setSample] = useState(demo);
  const [photo, setPhoto] = useState("");
  const [extraPhoto, setExtraPhoto] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [estimate, setEstimate] = useState(null);
  const resultRef = useRef(null);
  const action = useAction();
  const sampleArt = code === "other" ? "grove" : code;
  const result = estimate?.result;
  const step = !result ? 0 : result.route === "more_photo" ? 1 : 2;
  const steps = demo ? ["サンプル写真", "写真を確認", "査定結果"] : ["表面を撮る", "写真を確認", "申込み"];

  useEffect(() => {
    if (!estimate) return;
    resultRef.current?.focus({ preventScroll: true });
    resultRef.current?.scrollIntoView({ block: "nearest" });
  }, [estimate]);

  function choosePhoto(file, extra) {
    if (!file) return;
    setPhotoBusy(true);
    action.run(async () => {
      try {
        const data = await photoData(file);
        if (extra) setExtraPhoto(data);
        else {
          setSample(false);
          setPhoto(data);
          setExtraPhoto("");
          setEstimate(null);
        }
      } finally {
        setPhotoBusy(false);
      }
    });
  }
  function selectMode(asSample) {
    if (asSample === sample) return;
    setSample(asSample);
    setPhoto("");
    setExtraPhoto("");
    setEstimate(null);
    setCode(asSample ? "aurora" : "other");
  }
  function assess(sampleCloseup = false) {
    action.run(async () => {
      setEstimate(
        await api("/estimates", {
          token,
          method: "POST",
          data: { code, photo, extraPhoto, sample, sampleCloseup },
        }),
      );
    });
  }
  function submitTrade() {
    action.run(async () => {
      await api("/trades", {
        token,
        method: "POST",
        data: { estimateId: estimate.id },
      });
      jump("/trades" + tradePaths(next));
    });
  }
  const blocked = action.pending || photoBusy;
  return (
    <section className="narrow stack trade-flow">
      <PageTitle
        title="カードを写真査定"
        back={next ? checkoutPath(next) : "/trades"}
        backLabel={next ? "購入手続きへ" : "下取り一覧へ"}
      />
      <ol className="capture-progress" aria-label="写真査定の進み具合">
        {steps.map((label, index) => (
          <li
            key={label}
            className={index <= step ? "reached" : ""}
            aria-current={step === index ? "step" : undefined}
          >
            <span>{index + 1}</span>
            {label}
          </li>
        ))}
      </ol>
      <section className="panel stack trade-capture">
        <div className="line">
          <h2>カードの写真</h2>
          {sample && <span className="pill">サンプル</span>}
        </div>
        {demo ? <Note>デモではサンプル写真の査定を試せます。</Note> : <div className="capture-switch" aria-label="写真の選び方">
          <Button
            variant={sample ? "secondary" : ""}
            aria-pressed={!sample}
            onClick={() => selectMode(false)}
            disabled={blocked}
          >
            写真を撮る・選ぶ
          </Button>
          <Button
            variant={sample ? "" : "secondary"}
            aria-pressed={sample}
            onClick={() => selectMode(true)}
            disabled={blocked}
          >
            サンプル写真で試す
          </Button>
        </div>}
        {sample ? (
          <Field label="サンプルカード">
            <select
              value={code}
              disabled={blocked}
              onChange={(event) => {
                setCode(event.target.value);
                setEstimate(null);
              }}
            >
              {Object.entries(settings.catalog).map(([value, entry]) => (
                <option key={value} value={value}>
                  {entry.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <CapturePreview
          photo={photo}
          sampleArt={sample ? sampleArt : ""}
          targetCorner={sample && result?.route === "more_photo"}
        />
        {!sample && (
          <PhotoChoice
            label="カードの表面"
            hint="カード名・番号と四隅が、反射せず写るように撮影してください。"
            disabled={blocked}
            onChoose={(file) => choosePhoto(file, false)}
          />
        )}
        {!sample && settings.gemini && (
          <small>
            写真を設定済みのGoogle Geminiへ送信し、所見を取得します。
          </small>
        )}
        {photoBusy && <p role="status">プレビューを準備中…</p>}
        {!result && (
          <Button
            onClick={() => assess()}
            disabled={blocked || (!sample && !photo)}
          >
            {action.pending ? "写真を確認中…" : "写真を確認する"}
          </Button>
        )}
      </section>
      {result && (
        <section
          className="panel stack trade-result"
          ref={resultRef}
          tabIndex={-1}
          aria-live="polite"
        >
          <div className="line">
            <h2>
              {result.route === "more_photo"
                ? "次に撮る写真"
                : result.route === "estimate"
                  ? "写真による概算"
                  : "発送前の運営確認"}
            </h2>
            <span className="pill">{modes[result.mode]}</span>
          </div>
          {result.route === "more_photo" && (
            <>
              <p className="capture-guide">{result.nextPhoto}</p>
              {sample ? (
                <Button onClick={() => assess(true)} disabled={blocked}>
                  サンプルの追加写真を使う
                </Button>
              ) : (
                <>
                  <PhotoChoice
                    label="追加写真"
                    disabled={blocked}
                    onChoose={(file) => choosePhoto(file, true)}
                  />
                  {extraPhoto && (
                    <img
                      className="photo-preview"
                      src={extraPhoto}
                      alt="査定に使用する追加写真"
                    />
                  )}
                  <Button
                    onClick={() => assess()}
                    disabled={!extraPhoto || blocked}
                  >
                    {action.pending ? "写真を確認中…" : "追加写真を確認する"}
                  </Button>
                </>
              )}
            </>
          )}
          {result.route === "estimate" && (
            <>
              <div className="estimate-amount">
                <small>概算額・デモ用価格表</small>
                <p className="amount">
                  {yen(estimate.range[0])} 〜 {yen(estimate.range[1])}
                </p>
              </div>
              {!demo && <><Note>
                発送・検品後に運営が最終額を提示します。同意すると購入残高が付きます。
              </Note>
              <Button onClick={submitTrade} disabled={action.pending}>
                下取りを申し込む
              </Button></>}
            </>
          )}
          {result.route === "operator_review" && (
            <>
              <Note>{demo
                ? "このサンプルは価格の根拠が足りず、通常の下取りでは運営確認に進むケースです。"
                : <>
                写真だけでは価格の根拠を確かめられないため、発送前に運営が確認します。
                </>}
              </Note>
              {!demo && <Button onClick={submitTrade} disabled={action.pending}>
                運営確認を申し込む
              </Button>}
            </>
          )}
          {result.route !== "more_photo" && extraPhoto && (
            <figure className="assessment-evidence">
              <img className="photo-preview" src={extraPhoto} alt="確認に使った追加写真" />
              <figcaption>確認に使った追加写真</figcaption>
            </figure>
          )}
          <div className="photo-findings">
            <h3>写真で確認できたこと</h3>
            <p>{result.features}</p>
            {result.condition && <p>{result.condition}</p>}
          </div>
        </section>
      )}
      <Note error>{action.error}</Note>
    </section>
  );
}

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

function TradeCard({ item, settings, token, refresh, operator }) {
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
          <h2>{entry?.name || item.catalog_code}</h2>
          <small>
            {operator && item.member + " · "}
            {tstamp(item.created_at)}
          </small>
        </div>
        <span className="pill">{statusNames[item.status]}</span>
      </div>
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

function OperationQueue({ items, settings }) {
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
              {settings.catalog[item.catalog_code]?.name || item.catalog_code}
            </h2>
            <p className="muted">
              {item.member} · {tstamp(item.created_at)}
            </p>
          </div>
          <LinkButton
            variant="secondary"
            href={"/operations/" + encodeURIComponent(item.id)}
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
  const path = operator ? "/operations/trades" : "/trades";
  const load = useLoad(() => api(path, { token }), [path, token]);
  const reload = useAction();
  async function refresh() {
    load.refresh();
    await refreshUser();
  }
  const title = operator
    ? selectedId
      ? "下取り案件の詳細"
      : "運営の下取り確認"
    : "手持ちカードの下取り";
  return (
    <section className={(operator ? "operations-layout" : "narrow") + " stack"}>
      <PageTitle
        title={title}
        back={operator && selectedId ? "/operations" : undefined}
        backLabel="運営の案件一覧へ"
      >
        {operator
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
        {next && !operator && (
          <LinkButton variant="secondary" href={checkoutPath(next)}>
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
                {...{ item, settings, token, refresh, operator }}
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
            return <OperationQueue items={items} settings={settings} />;
          return (
            <div className="trade-list">
              {items.map((item) => (
                <TradeCard
                  key={item.id}
                  {...{ item, settings, token, refresh, operator }}
                />
              ))}
            </div>
          );
        }}
      </Pending>
    </section>
  );
}
