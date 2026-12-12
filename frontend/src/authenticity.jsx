import { api, Button, LinkButton, Note, PageTitle, Pending, tstamp, useAction, useLoad } from './shared';

const reviewLabels = {
  pending: '模擬確認の結果待ち',
  passed: '模擬確認を通過',
  failed: '模擬確認は未通過',
};

function ReviewActions({ onDecision, busy }) {
  return <div className="actions">
    <Button variant="secondary" disabled={busy} onClick={() => onDecision('passed')}>模擬で通過にする</Button>
    <Button variant="secondary" disabled={busy} onClick={() => onDecision('failed')}>模擬で未通過にする</Button>
  </div>;
}

export function AuthenticityCheckout({ gate, action, requested, inactive, demo, onRequest, onDecision }) {
  const review = gate.value?.review;
  if (!gate.value?.eligible && !review && !requested) return null;
  return <section className="panel stack" aria-labelledby="mock-authenticity">
    <div className="line">
      <h2 id="mock-authenticity">トレカの真贋確認</h2>
      <span className="pill gray">模擬</span>
    </div>
    <p className="muted">対象のトレカで任意の確認を選べます。この操作で実物の真贋は判定しません。</p>
    <p className="muted">判定の操作を担当するのは{demo ? 'このデモ内の運営役' : 'Cardloopの運営アカウント'}です。</p>
    {!inactive && !review && !requested && <div><Button variant="secondary" disabled={action.pending || gate.pending} onClick={onRequest}>模擬真贋確認を申し込む</Button></div>}
    {requested && !review && <p role="status">模擬確認の状態を取得しています。</p>}
    {review && <p role="status"><strong>{reviewLabels[review.status]}</strong></p>}
    {review?.status === 'pending' && <>
      <Note>結果が出るまで購入へ進めません。</Note>
      {demo && <ReviewActions onDecision={onDecision} busy={action.pending || gate.pending} />}
    </>}
    {review?.status === 'failed' && <Note error>この購入には進めません。ほかの商品を探すにはマーケットへ戻ってください。</Note>}
    {review?.status === 'passed' && <Note>模擬購入に進めます。実際の鑑定済みを示すものではありません。</Note>}
    {(requested || review?.status === 'pending') && <div><Button variant="ghost" disabled={gate.pending || action.pending} onClick={gate.refresh}>確認状況を更新</Button></div>}
    <Note error>{action.error || gate.error}</Note>
  </section>;
}

export function AuthenticityOperations({ token }) {
  const load = useLoad(() => api('/operations/authenticity', { token }), [token]);
  const action = useAction();
  function decide(id, status) {
    action.run(async () => {
      await api('/operations/authenticity/' + encodeURIComponent(id), { token, method: 'POST', data: { status } });
      load.refresh();
    });
  }
  return <section className="narrow stack">
    <PageTitle title="模擬真贋確認の運営画面" back="/operations" backLabel="下取りの運営画面へ">
      購入希望者によるトレカの模擬確認を扱います。ここで実物の真贋は判定しません。
    </PageTitle>
    <Note error>{action.error}</Note>
    <Pending load={load}>{items => items.length ? <div className="stack">
      {items.map(item => <article className="panel stack" key={item.id}>
        <div className="line"><h2>{item.title}</h2><span className="pill gray">{reviewLabels[item.status]}</span></div>
        <p className="muted">申込み {tstamp(item.created_at)}{item.reviewed_at ? ' · 操作 ' + tstamp(item.reviewed_at) : ''}</p>
        <div><LinkButton variant="ghost" href={'/listings/' + encodeURIComponent(item.listing_id)}>対象の商品詳細へ</LinkButton></div>
        {item.status === 'pending' && <ReviewActions onDecision={status => decide(item.id, status)} busy={action.pending || load.pending} />}
      </article>)}
    </div> : <p className="empty">模擬真贋確認の申込みはありません。</p>}</Pending>
    <div><Button variant="secondary" disabled={load.pending} onClick={load.refresh}>更新</Button></div>
  </section>;
}
