import { Button, Field, yen } from './shared';

const referenceFields = [
  { label: 'シリーズ', example: 'ポケモン' },
  { label: 'カード番号', example: 'SV2a-025/165' },
  { label: '版', example: '通常、ミラー、プロモなど' },
];

export function CardReferenceField({ value, onChange, suggestedNumber }) {
  const parts = (value || '').split(':');
  function changePart(index, next) {
    const nextParts = referenceFields.map((_, position) => position === index ? next.replace(/[:：]/g, '') : parts[position] || '');
    onChange(nextParts.some(part => part.trim()) ? nextParts.join(':') : '');
  }
  return <fieldset className="stack">
    <legend>相場を調べるカード情報（任意）</legend>
    <p className="muted">同じシリーズ・カード番号・版の成約を探します。セット記号があればカード番号に含めてください。</p>
    {suggestedNumber && <div className="stack">
      <p>写真で読めた番号の候補 <strong>{suggestedNumber}</strong></p>
      <div><Button variant="secondary" onClick={() => changePart(1, suggestedNumber)}>この番号を入力する</Button></div>
    </div>}
    {referenceFields.map(({ label, example }, position) => <Field key={label} label={label}>
      <input value={parts[position] || ''} onChange={event => changePart(position, event.target.value)} placeholder={example} maxLength={96} />
    </Field>)}
    <input type="hidden" name="cardReference" value={value || ''} />
  </fieldset>;
}

export function validCardReference(value) {
  const normalized = value.normalize('NFKC').trim();
  const parts = normalized.split(':');
  return Array.from(normalized).length <= 96 && parts.length === 3 && parts.every(part => part.trim());
}

const marketDate = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'medium', timeZone: 'Asia/Tokyo' });

export function MarketQuoteDetails({ quote, preview = false }) {
  const source = quote.source === 'demo' ? 'デモ用の模擬成約' : 'Cardloop内の成約記録（模擬決済）';
  return <section className="trade-price-review stack" aria-label="相場と与信枠">
    <dl className="appraisal-facts">
      <div><dt>相場の根拠</dt><dd>{source} · 直近{quote.windowDays}日 · {quote.sales.length}件</dd></div>
      <div><dt>対象カードと状態</dt><dd>{quote.reference} · {quote.condition}</dd></div>
      {quote.median ? <>
        <div><dt>成約価格の中央値</dt><dd>{yen(quote.median)}</dd></div>
        <div><dt>与信枠の目安（デモ）</dt><dd><strong>{yen(quote.creditLimit)}</strong>（中央値の{quote.creditPercent}％）</dd></div>
      </> : <div><dt>価格の判定</dt><dd>同じカードと状態の成約が{quote.minimumCount}件に満たないため、{preview ? '金額は保留です。' : '金額は運営確認へ進みます。'}</dd></div>}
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
