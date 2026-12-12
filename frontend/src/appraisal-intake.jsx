import { api, checkoutPath, LinkButton, listingPath, purchaseAmounts, tradePaths, useLoad, yen } from './shared';
import './appraisal-intake.css';

export function RealCardLink({ next }) {
  const appraisal = '/trades/new' + (next ? tradePaths(next) : '');
  return <LinkButton variant="secondary" href={'/login?real=1&next=' + encodeURIComponent(appraisal)}>実物のカードを査定する</LinkButton>;
}

export function AppraisalIntake({ demo, gemini }) {
  return <section className="appraisal-intake" aria-label="撮影前の案内">
    <ol className="appraisal-steps" aria-label="下取りの流れ">
      <li>撮影</li>
      <li>検品・同意</li>
      <li>残高を使う</li>
    </ol>
    <details>
      <summary>対象品・写真の取扱い・返送</summary>
      <dl>
        <div>
          <dt>対象品</dt>
          <dd>お持ちのトレーディングカードが対象です。カード番号が読めて、表面と四隅が写るように撮ってください。</dd>
        </div>
        {demo ? <div>
          <dt>デモで使う写真</dt>
          <dd>画面に用意されたサンプルで撮影と査定を試せます。デモの記録はこのログイン内で確認でき、デモの終了や期限切れで利用できなくなります。</dd>
        </div> : <div>
          <dt>写真の利用と保存</dt>
          <dd>選んだ写真は、カードの検出、状態の確認、申込み後の運営確認に使います。
            {gemini && '検出や状態の確認で、写真をGeminiに送信します。'}
            撮影途中はこの端末のブラウザーに保存され、完了して保存した査定はアカウントから見返せます。住所や氏名が写り込まないようにしてください。</dd>
        </div>}
        <div>
          <dt>提示額に同意しないとき</dt>
          <dd>提示額への同意前に返送を選べます。残高は検品後の金額に同意すると付きます。発送・返送・決済は模擬操作です。</dd>
        </div>
      </dl>
    </details>
  </section>;
}

export function PurchaseSource({ next, balance }) {
  if (!next) return null;
  return <PurchaseSourceDetails id={next} balance={balance} />;
}

function PurchaseSourceDetails({ id, balance }) {
  const load = useLoad(() => api(listingPath(id)), [id]);
  const item = load.value;
  const shortfall = item && Number.isFinite(balance) ? purchaseAmounts(item.price, balance).payment : null;
  return <aside className="purchase-source purchase-source-persistent" aria-label="査定のきっかけになった商品">
    <div>
      <small>購入元の商品</small>
      <p>{item?.title || (load.pending ? '商品を確認中…' : '元の商品')}</p>
      {item && <div className="purchase-source-amounts">
        <strong>{yen(item.price)}</strong>
        {shortfall !== null && <small>確定残高 {yen(balance)} ／ 残高併用時の不足 {yen(shortfall)}</small>}
      </div>}
    </div>
    <LinkButton variant="secondary" href={checkoutPath(id) + '?method=card'}>通常の購入に戻る</LinkButton>
  </aside>;
}
