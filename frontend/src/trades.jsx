import { useEffect, useState } from 'react';
import { api, useLoad, useAction, LinkButton, Button, Note, Pending, PageTitle, Field,
  Art, yen, jump, tradePaths, checkoutPath, photoData, fileTypes, tstamp } from './shared';

const modes = {
  demo: 'サンプル写真による再現',
  'gemini-vertex': 'Gemini Enterprise Agent Platform の写真所見',
  'gemini-api': 'Gemini Developer API の写真所見',
  manual: '運営による確認',
};
const statusNames = {
  review: '発送前の運営確認待ち', requested: '発送待ち', shipped: '運営への発送済み',
  received: '運営が受取済み', offered: '最終額を提示済み',
  completed: '下取り成立', cancelled: '取り消し', returned: '返送扱い',
};
const steps = [
  ['requested', '申込み'], ['shipped', '発送'], ['received', '受取・検品'],
  ['offered', '最終額の提示'], ['completed', '同意・残高付与'],
];

export function Estimate({ token, settings, next }) {
  const [code, setCode] = useState('other');
  const [sample, setSample] = useState(false);
  const [photo, setPhoto] = useState('');
  const [extraPhoto, setExtraPhoto] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [estimate, setEstimate] = useState(null);
  const action = useAction();
  const sampleArt = code === 'other' ? 'grove' : code;
  const result = estimate?.result;
  function choosePhoto(file, extra) {
    const update = extra ? setExtraPhoto : setPhoto;
    update('');
    if (!extra) {
      setSample(false);
      setExtraPhoto('');
      setEstimate(null);
    }
    setPhotoBusy(true);
    action.run(async () => {
      try { update(await photoData(file)); }
      finally { setPhotoBusy(false); }
    });
  }
  function selectMode(asSample) {
    setSample(asSample);
    setPhoto('');
    setExtraPhoto('');
    setEstimate(null);
    setCode(asSample ? 'aurora' : 'other');
  }
  function assess(sampleCloseup = false) {
    action.run(async () => {
      const value = await api('/estimates', { token, method: 'POST', data: { code, photo, extraPhoto, sample, sampleCloseup } });
      setEstimate(value);
    });
  }
  function submitTrade() {
    action.run(async () => {
      await api('/trades', { token, method: 'POST', data: { estimateId: estimate.id } });
      jump('/trades' + tradePaths(next));
    });
  }
  return <section className="narrow">
    <PageTitle title="カードを写真査定" back={next ? checkoutPath(next) : '/trades'} backLabel={next ? '購入手続きへ' : '下取り一覧へ'}>
      手持ちのトレカを撮影し、下取りの申込みへ進みます。
    </PageTitle>
    <div className="panel stack">
      <div className="actions">
        <Button variant={sample ? 'secondary' : ''} aria-pressed={!sample} onClick={() => selectMode(false)} disabled={action.pending || photoBusy}>写真を撮る・選ぶ</Button>
        <Button variant={sample ? '' : 'secondary'} aria-pressed={sample} onClick={() => selectMode(true)} disabled={action.pending || photoBusy}>サンプル写真で試す</Button>
      </div>
      {sample ? <>
        <Field label="サンプルカード"><select value={code} disabled={action.pending} onChange={event => { setCode(event.target.value); setEstimate(null); }}>
          {Object.entries(settings.catalog).map(([value, entry]) => <option key={value} value={value}>{entry.name}</option>)}
        </select></Field>
        <div className="sample-preview"><Art art={sampleArt} title="査定用のサンプルカード" /></div>
      </> : <Field label="カードの表面" hint={settings.gemini ? '写真を設定済みのGoogle Geminiへ送信し、写真所見を取得します。' : 'カード名、番号、四隅が見えるように撮影してください。'}>
        <input key="main-photo" type="file" accept={fileTypes} capture="environment" disabled={action.pending || photoBusy}
          onChange={event => choosePhoto(event.target.files[0], false)} />
      </Field>}
      {photo && <img className="photo-preview" src={photo} alt="査定に使用する表面写真" />}
      {!estimate && <Button onClick={() => assess()} disabled={action.pending || photoBusy || (!sample && !photo)}>
        {action.pending ? '写真を確認中…' : '写真を確認する'}
      </Button>}
      {result && <div className="stack" aria-live="polite">
        <div><span className="pill">{modes[result.mode]}</span></div>
        <div><h2>写真の確認結果</h2><p>{result.features}</p>{result.condition && <p>{result.condition}</p>}</div>
        {result.route === 'more_photo' && <>
          <Note>{result.nextPhoto}</Note>
          {sample
            ? <Button onClick={() => assess(true)} disabled={action.pending}>サンプルの追加写真を使う</Button>
            : <>
              <Field label="追加写真"><input type="file" accept={fileTypes} capture="environment" disabled={action.pending || photoBusy}
                onChange={event => choosePhoto(event.target.files[0], true)} /></Field>
              {extraPhoto && <img className="photo-preview" src={extraPhoto} alt="査定に使用する追加写真" />}
              <Button onClick={() => assess()} disabled={!extraPhoto || action.pending || photoBusy}>追加写真を確認する</Button>
            </>}
        </>}
        {result.route === 'estimate' && <>
          <div><h2>概算額（デモ用価格表）</h2><p className="amount">{yen(estimate.range[0])} 〜 {yen(estimate.range[1])}</p></div>
          <Note>発送・検品後に運営が最終額を提示します。同意すると購入残高が付きます。</Note>
          <Button onClick={submitTrade} disabled={action.pending}>下取りを申し込む</Button>
        </>}
        {result.route === 'operator_review' && <>
          <Note>写真だけでは価格の根拠を確かめられないため、発送前に運営が確認します。</Note>
          <Button onClick={submitTrade} disabled={action.pending}>運営確認を申し込む</Button>
        </>}
      </div>}
      <Note error>{action.error}</Note>
    </div>
  </section>;
}

function ProtectedPhoto({ trade, token, extra = false }) {
  const [image, setImage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let disposed = false;
    let url = '';
    api('/trades/' + encodeURIComponent(trade.id) + '/image' + (extra ? '?view=extra' : ''), { token, raw: true })
      .then(blob => {
        if (!disposed) { url = URL.createObjectURL(blob); setImage(url); }
      }).catch(issue => { if (!disposed) setError(issue.message); });
    return () => { disposed = true; if (url) URL.revokeObjectURL(url); };
  }, [trade.id, token, extra]);
  if (error) return <Note error>{error}</Note>;
  const label = extra ? '追加写真' : '申込み写真';
  return image ? <a href={image} target="_blank" rel="noreferrer"><img className="photo-preview" src={image} alt={label} /></a> : <small>{label}を読み込み中…</small>;
}

function TradeCard({ item, settings, token, refresh, operator }) {
  const action = useAction();
  const index = steps.findIndex(([step]) => step === item.status);
  const entry = settings.catalog[item.catalog_code];
  function transition(name, amount) {
    action.run(async () => {
      try { await api('/trades/' + encodeURIComponent(item.id) + '/action', { token, method: 'POST', data: { action: name, amount } }); }
      catch (error) { if (error.status === 409) await refresh(); throw error; }
      await refresh();
    });
  }
  const mayCancel = ['review', 'requested'].includes(item.status);
  const displayedAmount = ['offered', 'completed', 'returned'].includes(item.status) && item.final_amount !== null;
  return <article className="panel stack">
    <div className="line"><div><h2>{entry?.name || item.catalog_code}</h2><small>{operator && item.member + ' · '}{tstamp(item.created_at)}</small></div>
      <span className="pill">{statusNames[item.status]}</span></div>
    {index >= 0 && <ol className="step-row" aria-label="下取りの進み具合">
      {steps.map(([step, label], i) => <li key={step} className={i <= index ? 'active' : ''} aria-current={i === index ? 'step' : undefined}>{label}</li>)}
    </ol>}
    {displayedAmount && <p>最終提示額 <strong className="amount">{yen(item.final_amount)}</strong></p>}
    {item.status === 'completed' && <Note>同意を記録しました。カードの所有権と購入残高が確定しました。</Note>}
    {item.status === 'returned' && <Note>取引を終了し、品物を返送扱いにしました。</Note>}
    {operator ? <>
      <div className="actions">
        {item.has_image && <ProtectedPhoto trade={item} token={token} />}
        {item.has_extra_image && <ProtectedPhoto trade={item} token={token} extra />}
        {item.result.mode === 'demo' && !item.has_image && <div className="sample-preview"><Art title="サンプル写真" art={item.catalog_code === 'other' ? 'grove' : item.catalog_code} /></div>}
      </div>
      <p className="muted">{item.result.features}</p>
      {item.result.condition && <p className="muted">{item.result.condition}</p>}
      {item.status === 'review' && <Note>価格根拠の確認が必要です。写真を確認し、下取りを受け付けるか判断してください。</Note>}
      {item.status === 'received' && <form className="inline-form" onSubmit={event => {
        event.preventDefault();
        transition('offer', Number(new FormData(event.currentTarget).get('amount')));
      }}>
        <Field label="検品後の最終額（円）"><input name="amount" type="number" min="0" max="1000000" step="1" required defaultValue={item.amount || ''} /></Field>
        <Button type="submit" disabled={action.pending}>最終額を提示する</Button>
      </form>}
      <div className="actions">
        {item.status === 'review' && <Button disabled={action.pending} onClick={() => transition('authorize')}>発送を案内する</Button>}
        {item.status === 'shipped' && <Button disabled={action.pending} onClick={() => transition('receive')}>受取を記録する</Button>}
        {(mayCancel || ['received', 'offered'].includes(item.status)) && <Button variant="secondary danger" disabled={action.pending} onClick={() => transition('reject')}>運営が取り消す</Button>}
      </div>
    </> : <>
      {item.status === 'review' && <Note>発送前に運営が写真を確認しています。</Note>}
      <div className="actions">
        {item.status === 'requested' && <Button disabled={action.pending} onClick={() => transition('ship')}>発送を記録する</Button>}
        {item.status === 'offered' && <>
          <Button disabled={action.pending} onClick={() => transition('accept', item.final_amount)}>{yen(item.final_amount)}で同意する</Button>
          <Button variant="secondary danger" disabled={action.pending} onClick={() => transition('decline')}>同意せず返送する</Button>
        </>}
        {mayCancel && <Button variant="secondary danger" disabled={action.pending} onClick={() => transition('decline')}>申込みを取り消す</Button>}
      </div>
    </>}
    <Note error>{action.error}</Note>
  </article>;
}

export function TradeList({ token, user, settings, next, operator = false, refreshUser }) {
  const path = operator ? '/operations/trades' : '/trades';
  const load = useLoad(() => api(path, { token }), [path, token]);
  async function refresh() {
    load.refresh();
    await refreshUser();
  }
  return <section className="narrow stack">
    <PageTitle title={operator ? '運営の下取り確認' : '手持ちカードの下取り'}>
      {operator ? '発送前の写真確認、受取・検品、最終提示額を記録します。' : '申込み、発送の記録、最終額への同意を確認できます。'}
    </PageTitle>
    <div className="line">
      {operator
        ? <LinkButton href="/trades" variant="secondary">利用者の下取り画面へ</LinkButton>
        : <><strong>購入残高 {yen(user.balance)}</strong><LinkButton href={'/trades/new' + tradePaths(next)}>写真査定を始める</LinkButton></>}
      <Button variant="ghost" onClick={refresh} disabled={load.pending}>再読み込み</Button>
    </div>
    {next && !operator && <LinkButton variant="secondary" href={checkoutPath(next)}>購入手続きに戻る</LinkButton>}
    <Pending load={load}>{items => items.length
      ? <div className="trade-list">{items.map(item => <TradeCard key={item.id} {...{ item, settings, token, refresh, operator }} />)}</div>
      : <p className="empty">{operator ? '確認する申込みはありません。' : '下取りの申込みはまだありません。'}</p>}
    </Pending>
  </section>;
}
