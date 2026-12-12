import { Field, yen } from './shared';

export function CardReferenceField({ value, onChange }) {
  return <Field label="カード識別コード（任意）" hint="シリーズ:カード番号:版 を入力。例 ポケモン:SV2a-025/165:通常">
    <input name="cardReference" maxLength={96} value={value} onChange={onChange} />
  </Field>;
}

export function validCardReference(value) {
  const normalized = value.normalize('NFKC').trim();
  const parts = normalized.split(':');
  return Array.from(normalized).length <= 96 && parts.length === 3 && parts.every(part => part.trim());
}

const marketDate = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'medium', timeZone: 'Asia/Tokyo' });

export function MarketQuoteDetails({ quote }) {
  const source = quote.source === 'demo' ? 'デモ用の模擬成約' : 'Cardloop内の成約記録（模擬決済）';
  return <section className="trade-price-review stack" aria-label="相場と与信枠">
    <dl className="appraisal-facts">
      <div><dt>相場の根拠</dt><dd>{source} · 直近{quote.windowDays}日 · {quote.sales.length}件</dd></div>
      <div><dt>対象カードと状態</dt><dd>{quote.reference} · {quote.condition}</dd></div>
      {quote.median ? <>
        <div><dt>成約価格の中央値</dt><dd>{yen(quote.median)}</dd></div>
        <div><dt>与信枠の目安（デモ）</dt><dd><strong>{yen(quote.creditLimit)}</strong>（中央値の{quote.creditPercent}％）</dd></div>
      </> : <div><dt>価格の判定</dt><dd>同じカードと状態の成約が{quote.minimumCount}件に満たないため、金額は運営確認へ進みます。</dd></div>}
    </dl>
    {quote.sales.length > 0 && <details>
      <summary>参照した成約価格を見る</summary>
      <p className="muted">集計日 {marketDate.format(new Date(quote.asOf))}</p>
      <ul className="market-sale-list">
        {quote.sales.map((sale, index) => <li key={index}>{marketDate.format(new Date(sale.at))} <strong>{yen(sale.price)}</strong></li>)}
      </ul>
    </details>}
  </section>;
}
