import { useEffect, useRef, useState } from 'react';
import sampleTable from '../art/cards-on-desk.webp';
import auroraCorner from '../art/corner-aurora.webp';
import tidalCorner from '../art/corner-tidal.webp';
import atlasCorner from '../art/corner-atlas.webp';
import groveCorner from '../art/corner-grove.webp';
import { api, Art, Button, checkoutPath, jump, LinkButton, listingPath, Note, PageTitle, Pending, photoData, tradePaths, tstamp, useAction, useLoad, yen } from './shared';
import './appraisal.css';

// Coordinates on the demo tabletop photo, in the same 0–1000 units as the detection API.
const sampleTableBounds = {
  aurora: { top: 32, left: 149, bottom: 475, right: 487 },
  tidal: { top: 21, left: 510, bottom: 466, right: 857 },
  atlas: { top: 488, left: 149, bottom: 937, right: 491 },
  other: { top: 481, left: 518, bottom: 926, right: 857 },
};
const sampleCorners = { aurora: auroraCorner, tidal: tidalCorner, atlas: atlasCorner, other: groveCorner };
const evidenceParts = { front: '表面', back: '裏面', corner: '角', surface: '表面の状態', other: '追加写真' };
const evidencePart = guide => guide?.includes('裏面') && !guide.includes('角') ? 'back'
  : guide?.includes('角') ? 'corner' : guide?.includes('表面') ? 'surface' : 'other';

function PurchaseSource({ next, compact }) {
  if (!next) return null;
  return <PurchaseSourceDetails id={next} compact={compact} />;
}

function PurchaseSourceDetails({ id, compact }) {
  const load = useLoad(() => api(listingPath(id)), [id]);
  return <aside className={'purchase-source' + (compact ? ' in-camera' : '')} aria-label="査定のきっかけになった商品">
    <div>
      <small>購入元の商品</small>
      <p>{load.value?.title || (load.pending ? '商品を確認中…' : '元の商品')}</p>
      {load.value && <strong>{yen(load.value.price)}</strong>}
    </div>
    <LinkButton variant="secondary" href={checkoutPath(id) + '?method=card'}>通常の購入に戻る</LinkButton>
  </aside>;
}

const emptyDraft = () => ({ original: '', sample: false, cards: [] });
let database;
function draftStorage(key, value) {
  database ??= new Promise((resolve, reject) => {
    const open = indexedDB.open('cardloop-appraisals', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('drafts');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return database.then(db => new Promise((resolve, reject) => {
    const tx = db.transaction('drafts', value ? 'readwrite' : 'readonly');
    const store = tx.objectStore('drafts');
    const request = value ? store.put(value, key) : store.get(key);
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
    tx.onerror = () => reject(tx.error);
  }));
}

async function cropPhoto(source, { left, right, top, bottom }) {
  const img = new Image();
  img.src = source;
  await img.decode();
  const x = img.naturalWidth * left / 1000;
  const y = img.naturalHeight * top / 1000;
  const width = img.naturalWidth * (right - left) / 1000;
  const height = img.naturalHeight * (bottom - top) / 1000;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  canvas.getContext('2d').drawImage(img, x, y, width, height, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', .83);
}

function Capture({ onPhoto, onSample, busy }) {
  const video = useRef(null);
  const [camera, setCamera] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!camera) return;
    let current = true;
    let stream;
    async function open() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (!current) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        video.current.srcObject = stream;
      } catch {
        if (current) {
          setError('カメラを開けませんでした。写真ファイルを選んで続けられます。');
          setCamera(false);
        }
      }
    }
    open();
    return () => { current = false; stream?.getTracks().forEach(track => track.stop()); };
  }, [camera]);

  function takePhoto() {
    const source = video.current;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1250 / Math.max(source.videoWidth, source.videoHeight));
    canvas.width = Math.round(source.videoWidth * scale);
    canvas.height = Math.round(source.videoHeight * scale);
    canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(file => { if (file) onPhoto(file); }, 'image/jpeg', .85);
  }

  return <section className="panel stack appraisal-capture">
    {camera ? <div className="camera-preview">
      <video ref={video} playsInline autoPlay muted onLoadedMetadata={() => setReady(true)} />
      <span aria-hidden="true" />
    </div> : <div className="camera-placeholder"><span className="ui-icon i-camera" aria-hidden="true" /><span>カード番号と四隅が写るように撮ってください</span></div>}
    <Note error>{error}</Note>
    {camera
      ? <Button onClick={takePhoto} disabled={!ready || busy}>写真を撮る</Button>
      : <Button disabled={busy} onClick={() => { setError(''); setReady(false); setCamera(true); }}>カメラを開く</Button>}
    <label className="field"><span>写真ファイルを選ぶ</span>
      <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={event => {
        const file = event.target.files[0];
        if (file) onPhoto(file);
        event.target.value = '';
      }} />
    </label>
    {onSample && <Button variant="secondary" onClick={onSample} disabled={busy}>サンプルカメラを開く</Button>}
  </section>;
}

function SampleCamera({ title, subject, instruction, photo, photoAlt = '4枚のサンプルカード', children, onCancel, onUse, source }) {
  const [captured, setCaptured] = useState(false);
  const [photoState, setPhotoState] = useState(photo ? 'loading' : 'ready');
  const shutter = useRef(null);
  const heading = useRef(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);

  function capture() {
    setCaptured(true);
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  }

  function retake() {
    setCaptured(false);
    requestAnimationFrame(() => shutter.current?.focus({ preventScroll: true }));
  }

  return <section className="sample-camera" aria-labelledby="sample-camera-title">
    <header className="sample-camera-header">
      <button className="sample-camera-back" type="button" onClick={onCancel} aria-label="撮影をやめる">← 戻る</button>
      <div>
        <h1 id="sample-camera-title" ref={heading} tabIndex={-1}>{captured ? '撮影結果' : title}</h1>
        {subject && <p>{subject}</p>}
      </div>
      <span className="sample-camera-tag">サンプル</span>
    </header>
    {source}
    <div className="sample-camera-scene">
      <p className="sample-camera-instruction">{captured ? 'この写真を使うか、撮り直してください。' : instruction}</p>
      <div className="sample-camera-image">
        {photo ? <img src={photo} alt={photoAlt} fetchPriority="high"
          onLoad={() => setPhotoState('ready')} onError={() => setPhotoState('error')} /> : children}
        {photoState !== 'ready' && <span className="sample-camera-loading" role="status">
          {photoState === 'error' ? '写真を読み込めませんでした。撮影へ入り直してください。' : '写真を読み込み中…'}
        </span>}
        {!captured && <span className="sample-camera-frame" aria-hidden="true" />}
      </div>
    </div>
    {captured ? <div className="sample-camera-actions">
      <Button variant="sample-retake" onClick={retake}>撮り直す</Button>
      <Button variant="lime" onClick={onUse}>この写真を使う</Button>
    </div> : <div className="sample-camera-controls">
      <button ref={shutter} className="sample-shutter" type="button" onClick={capture} aria-label="シャッターを押す" disabled={photoState !== 'ready'} />
      <span aria-hidden="true">シャッター</span>
    </div>}
  </section>;
}

function CandidatePhoto({ original, cards, selected }) {
  return <div className="candidate-photo">
    <img src={original} alt="撮影したカードの全体写真" />
    {cards.map((card, index) => <span key={card.id} aria-hidden="true"
      className={'candidate-box' + (index === selected ? ' current' : '') + (card.excluded ? ' excluded' : '')}
      style={{ top: card.top / 10 + '%', left: card.left / 10 + '%', width: (card.right - card.left) / 10 + '%', height: (card.bottom - card.top) / 10 + '%' }}
    >{index + 1}</span>)}
  </div>;
}

function CardPicture({ card, extra = false }) {
  if (card.sample && !extra) return <div className="appraisal-card-art">
    {card.front
      ? <img className="sample-card-crop" src={card.front} alt="サンプルの表面写真" />
      : <Art art={card.code === 'other' ? 'grove' : card.code} title="サンプルの表面写真" />}
  </div>;
  const photo = extra ? card.extra : card.front;
  return photo && <img className="appraisal-evidence" src={photo} alt={extra && card.sample ? 'サンプルの追加写真' : extra ? 'このカードの追加写真' : 'このカードの表面写真'} />;
}

const routeTitle = { more_photo: '追加撮影が必要', estimate: '写真による概算', operator_review: '運営確認へ' };
const modeTitle = { demo: 'サンプル写真', 'gemini-vertex': 'Geminiの写真所見', 'gemini-api': 'Geminiの写真所見', manual: '運営による確認' };

function ResultText({ result, range, identifier }) {
  if (!result) return null;
  return <div className="stack">
    <div className="line"><h3>{routeTitle[result.route]}</h3><span className="pill gray">{modeTitle[result.mode]}</span></div>
    <dl className="appraisal-facts">
      <div><dt>識別候補</dt><dd>{result.identifier || identifier || '写真から特定できませんでした'}</dd></div>
      {result.features && <div><dt>写真で確認できた特徴</dt><dd>{result.features}</dd></div>}
      {result.condition && <div><dt>写真で確認できた状態</dt><dd>{result.condition}</dd></div>}
      <div><dt>価格の根拠</dt><dd>{range ?
        <><strong>{yen(range[0])} 〜 {yen(range[1])}</strong><br />サンプル価格表の範囲です。成約例の照会は行っていません。</> :
        '確認済みの成約例がないため、写真だけでは金額を提示していません。'}</dd></div>
      {result.nextPhoto && <div><dt>保留理由と次にすること</dt><dd className="capture-guide">写真の情報が不足しています。{result.nextPhoto}</dd></div>}
      {result.route === 'operator_review' && <div><dt>保留理由と次にすること</dt><dd>写真だけでは価格を確定できません。保存した写真を使って下取りを申し込むと、運営が確認します。</dd></div>}
      {range && <div><dt>次にすること</dt><dd>このカードで下取りを申し込めます。購入残高は検品後の最終額に同意すると確定します。</dd></div>}
    </dl>
  </div>;
}

export function Appraisal({ user, token, next }) {
  const key = user.id + ':' + next;
  const draft = useRef(emptyDraft());
  const [view, setView] = useState(draft.current);
  const [step, setStep] = useState('loading');
  const [index, setIndex] = useState(0);
  const [target, setTarget] = useState(null);
  const [picked, setPicked] = useState('');
  const [working, setWorking] = useState('');
  const [storageError, setStorageError] = useState('');
  const action = useAction();
  useEffect(() => {
    let active = true;
    draftStorage(key).then(saved => {
      if (!active) return;
      draft.current = saved || emptyDraft();
      setView(draft.current);
      setIndex(Math.max(0, draft.current.cards.findIndex(card => !card.confirmed)));
      setStep(draft.current.cards.length ? draft.current.reviewed ? 'results' : 'review' : draft.current.original ? 'confirm' : 'capture');
    }).catch(() => {
      if (!active) return;
      setStorageError('このブラウザーでは撮影途中の状態を保存できません。完了した査定は保存済み一覧から開けます。');
      setStep('capture');
    });
    return () => { active = false; };
  }, [key]);
  function update(data) {
    draft.current = { ...draft.current, ...data };
    setView(draft.current);
    draftStorage(key, draft.current).catch(() => setStorageError('撮影途中の状態をこのブラウザーに保存できませんでした。'));
  }
  function patchCard(id, change) {
    update({ cards: draft.current.cards.map(card => card.id === id ? { ...card, ...change } : card) });
  }
  async function assess(card) {
    const revision = card.revision;
    setWorking(card.id);
    try {
      const data = {
        code: card.code, sample: card.sample, sampleCloseup: card.closeup,
        photo: card.sample ? '' : card.front, extraPhoto: card.sample ? '' : card.extra,
        manual: card.manual, sourceListing: next, saveKey: revision, replaceID: card.replaceID, identifier: card.identifier,
        expectedRevision: card.savedRevision, photoSlot: card.replaceID ? card.photoSlot : card.extra ? 'both' : 'front',
        photoPart: card.photoPart,
      };
      const result = await api('/estimates', { token, method: 'POST', data });
      if (draft.current.cards.some(item => item.id === card.id && item.revision === revision)) {
        patchCard(card.id, {
          estimate: result, error: '', replaceID: result.id || card.replaceID, savedRevision: result.revision || card.savedRevision,
          history: (card.history || []).map(shot => shot.revision === revision ? { ...shot, result: result.result, range: result.range } : shot),
        });
      }
    } catch (error) {
      if (draft.current.cards.some(item => item.id === card.id && item.revision === revision)) {
        patchCard(card.id, { error: error.message });
      }
    } finally { setWorking(''); }
  }
  function startReview() {
    if (draft.current.cards.length) {
      setStep('review');
      return;
    }
    action.run(async () => {
      const original = draft.current.original;
      const sample = draft.current.sample;
      const found = await api('/cards/detect', { token, method: 'POST', data: { sample, photo: sample ? '' : original } });
      const tabletop = sample && original === sampleTable;
      const cards = await Promise.all(found.cards.map(async (candidate, i) => {
        const card = tabletop ? { ...candidate, ...sampleTableBounds[candidate.code] } : candidate;
        const revision = crypto.randomUUID();
        const front = !sample || tabletop ? await cropPhoto(original, card) : '';
        return {
          ...card, id: crypto.randomUUID(), revision, sample, closeup: sample && i > 0,
          front, extra: '', manual: found.mode === 'manual',
          history: [{ id: revision + '-front', revision, part: 'front', code: card.code, sample, image: front, at: new Date().toISOString() }],
        };
      }));
      update({ cards, reviewed: false });
      setIndex(0);
      setStep('review');
    });
  }
  function confirmCard(excluded) {
    const card = draft.current.cards[index];
    patchCard(card.id, { excluded, confirmed: true });
    if (index + 1 < draft.current.cards.length) {
      setIndex(index + 1);
      return;
    }
    update({ reviewed: true });
    setStep('results');
    action.run(async () => {
      for (const item of draft.current.cards) if (!item.excluded && !item.estimate) await assess(item);
    });
  }
  function selectCapture(kind, card) {
    setTarget({ kind, id: card.id });
    setPicked('');
    setStep(card.sample ? 'sample-evidence' : 'evidence');
  }
  function applyEvidence(photo) {
    const card = draft.current.cards.find(item => item.id === target.id);
    if (!card) return;
    const change = target.kind === 'extra'
      ? { extra: photo, closeup: card.sample || card.closeup }
      : { front: card.sample ? card.front : photo, extra: '', closeup: false, manual: false };
    const revision = crypto.randomUUID();
    const part = target.kind === 'extra' ? evidencePart(card.estimate?.result.nextPhoto) : 'front';
    const shot = {
      id: revision + '-' + target.kind, revision, part, code: card.code, sample: card.sample,
      image: photo || (target.kind === 'front' && card.sample ? card.front : ''), at: new Date().toISOString(),
    };
    const revised = {
      ...card, ...change, revision, error: '', estimate: null, photoSlot: target.kind, photoPart: part,
      history: [...(card.history || []), shot],
    };
    patchCard(card.id, revised);
    setStep('results');
    action.run(() => assess(revised));
  }
  function chooseOriginal(photo, sample) {
    if (draft.current.cards.length && !window.confirm('現在の候補一覧を新しい写真に切り替えますか？ 保存済みの査定は一覧から開けます。')) return;
    update({ original: photo, sample, cards: [], reviewed: false });
    setStep('confirm');
  }
  function submit(estimate) {
    return action.run(async () => {
      await api('/trades', { token, method: 'POST', data: { estimateId: estimate.id } });
      const card = draft.current.cards.find(item => item.estimate?.id === estimate.id);
      if (card) patchCard(card.id, { applied: true });
      jump('/trades' + tradePaths(next));
    });
  }
  const back = next ? checkoutPath(next) + '?method=balance' : '/trades';
  const titles = { loading: 'カードを写真査定', capture: 'カードを撮る', confirm: '写真を確認', review: '写っているカードを確認', results: 'カードごとの査定結果', evidence: 'このカードを撮る', 'confirm-evidence': 'このカードの写真を確認' };
  const selectedCard = view.cards[index];
  const evidenceCard = view.cards.find(card => card.id === target?.id);
  const sampleCorner = target?.kind === 'extra' && evidenceCard?.sample ? sampleCorners[evidenceCard.code] : undefined;
  const done = view.cards.filter(card => !card.excluded && card.estimate).length;
  const total = view.cards.filter(card => !card.excluded).length;
  const sampleCapture = step === 'sample-camera' || (user.demo && step === 'capture');
  function cancelSample() {
    if (!user.demo) setStep('capture');
    else if (view.original) setStep(view.reviewed ? 'results' : 'confirm');
    else jump(back);
  }

  return <section className="narrow stack appraisal">
    {!sampleCapture && step !== 'sample-evidence' &&
      <PageTitle title={titles[step]} back={back} backLabel={next ? '購入手続きへ戻る' : '下取り一覧へ'} />}
    {!sampleCapture && step !== 'sample-evidence' && <PurchaseSource next={next} />}
    <Note error>{storageError}</Note>
    {step === 'loading' && <p role="status">撮影と査定の状態を読み込んでいます…</p>}
    {sampleCapture && <SampleCamera key="sample-overview" title="カードを撮る"
      source={<PurchaseSource next={next} compact />}
      instruction="カードが重ならず、四隅が枠に入るように撮ります。" photo={sampleTable} onCancel={cancelSample}
      onUse={() => chooseOriginal(sampleTable, true)} />}
    {step === 'capture' && !user.demo && <>
      <p>複数のカードを撮るときは、重ならないように並べてください。</p>
      <Capture onPhoto={file => action.run(async () => chooseOriginal(await photoData(file), false))}
        onSample={() => setStep('sample-camera')} busy={action.pending} />
      {view.original && <Button variant="secondary" onClick={() => setStep(view.reviewed ? 'results' : 'confirm')}>撮影済みの写真へ戻る</Button>}
    </>}
    {step === 'confirm' && <section className="panel stack">
      <CandidatePhoto original={view.original} cards={[]} />
      <p>{view.sample ? 'サンプル写真の中からカードを確認します。' : 'カードの表面と四隅が写っているか確認してください。'}</p>
      <div className="actions">
        <Button variant="secondary" disabled={action.pending} onClick={() => setStep('capture')}>撮影へ戻る</Button>
        <Button disabled={action.pending} onClick={startReview}>{action.pending ? 'カードを検出中…' : 'この写真でカードを検出'}</Button>
      </div>
    </section>}
    {step === 'review' && selectedCard && <section className="panel stack">
      <div className="line"><h2>候補 {index + 1} / {view.cards.length}</h2><span className="pill gray">{view.sample ? 'サンプル' : selectedCard.manual ? '運営確認候補' : '検出候補'}</span></div>
      <CandidatePhoto original={view.original} cards={view.cards} selected={index} />
      <h3>{selectedCard.identifier || 'カード ' + (index + 1)}</h3>
      {selectedCard.kind !== 'card' && <Note>{selectedCard.kind === 'other' ? 'トレカ対象外の可能性があります。' : '写真だけでは種類を確認できません。'}</Note>}
      <p>{selectedCard.features} {selectedCard.condition}</p>
      <div className="actions">
        <Button variant="secondary" onClick={() => index > 0 ? setIndex(index - 1) : setStep('confirm')}>前へ戻る</Button>
        <Button variant="secondary" onClick={() => confirmCard(true)}>この候補を除外</Button>
        <Button onClick={() => confirmCard(false)}>このカードを確認</Button>
      </div>
    </section>}
    {step === 'results' && <>
      <div className="line"><p role="status">写真の確認 {done} / {total}件</p><Button variant="secondary" disabled={action.pending} onClick={() => { setIndex(0); setStep('review'); }}>候補一覧に戻る</Button></div>
      <p className="muted">写真で確認できる特徴を記録します。概算はサンプル価格表にあるカードで表示します。</p>
      {view.cards.map((card, i) => <article key={card.id} className="panel stack appraisal-result">
        <div className="line">
          <h2>{card.identifier || 'カード ' + (i + 1)}</h2>
          <span className="pill">{card.excluded ? '除外済み' : working === card.id ? '確認中…' : card.applied ? '申込み済み' : card.estimate?.id ? '保存済み' : '確認中の候補'}</span>
        </div>
        {!card.excluded && <>
          <div className="appraisal-photos"><CardPicture card={card} />{card.extra && <CardPicture card={card} extra />}</div>
          {card.estimate && <ResultText result={card.estimate.result} range={card.estimate.range} identifier={card.identifier} />}
          <CardEvidenceHistory evidence={card.history} />
          <Note error>{card.error}</Note>
          {!card.applied && <div className="actions">
            {!card.estimate?.id && (card.error || !card.estimate) && <Button disabled={action.pending} onClick={() => action.run(() => assess(card))}>このカードを査定</Button>}
            {card.estimate?.result.route === 'more_photo' && <Button disabled={action.pending} onClick={() => selectCapture('extra', card)}>指定箇所を撮る</Button>}
            <Button variant="secondary" disabled={action.pending} onClick={() => selectCapture('front', card)}>このカードを撮り直す</Button>
            {card.estimate?.id && <Button disabled={action.pending} onClick={() => submit(card.estimate)}>下取りを申し込む</Button>}
          </div>}
        </>}
      </article>)}
      <LinkButton variant="secondary" href={'/trades/saved' + tradePaths(next)}>保存した査定を開く</LinkButton>
    </>}
    {step === 'sample-evidence' && evidenceCard && <SampleCamera key={evidenceCard.id + target.kind}
      source={<PurchaseSource next={next} compact />}
      title={target.kind === 'extra' ? '指定箇所を撮る' : 'このカードを撮り直す'}
      subject={evidenceCard.identifier || '選択したカード'}
      instruction={target.kind === 'extra' ? evidenceCard.estimate?.result.nextPhoto : 'このカードの表面と四隅を枠に入れてください。'}
      photo={sampleCorner} photoAlt="このカードの右上の角を撮ったサンプル写真"
      onCancel={() => setStep('results')} onUse={() => applyEvidence(sampleCorner || '')}>
      {!sampleCorner && <CardPicture card={evidenceCard} />}
    </SampleCamera>}
    {step === 'evidence' && evidenceCard && <>
      <section className="panel stack">
        <h2>{evidenceCard.identifier || '選択したカード'}</h2>
        {target.kind === 'extra' && <p className="capture-guide">{evidenceCard.estimate?.result.nextPhoto}</p>}
        <CardPicture card={evidenceCard} />
      </section>
      <Capture busy={action.pending}
        onPhoto={file => action.run(async () => { setPicked(await photoData(file)); setStep('confirm-evidence'); })} />
      <Button variant="secondary" onClick={() => setStep('results')}>結果へ戻る</Button>
    </>}
    {step === 'confirm-evidence' && evidenceCard && <section className="panel stack">
      <img className="appraisal-evidence" src={picked} alt="確認する撮影写真" />
      <div className="actions">
        <Button variant="secondary" onClick={() => setStep('evidence')}>撮影へ戻る</Button>
        <Button onClick={() => applyEvidence(picked)} disabled={action.pending}>このカードの写真を確認する</Button>
      </div>
    </section>}
    <Note error>{action.error}</Note>
  </section>;
}

function SavedPhoto({ item, token, extra, evidence, trade = false }) {
  const [image, setImage] = useState('');
  useEffect(() => {
    let current = true;
    let url;
    const path = (trade ? '/trades/' : '/estimates/') + encodeURIComponent(item.id) + '/image';
    const query = evidence ? '?evidence=' + encodeURIComponent(evidence.id) : extra ? '?view=extra' : '';
    api(path + query, { token, raw: true }).then(blob => {
      if (current) { url = URL.createObjectURL(blob); setImage(url); }
    }).catch(() => {});
    return () => { current = false; if (url) URL.revokeObjectURL(url); };
  }, [item.id, token, extra, evidence?.id, trade]);
  return image && <img className="appraisal-evidence" src={image} alt={evidence ? evidenceParts[evidence.part] : extra ? '保存された追加写真' : '保存された表面写真'} loading="lazy" />;
}

export function CardEvidenceHistory({ evidence, item, token, trade }) {
  const [open, setOpen] = useState(false);
  if (!evidence?.length) return null;
  const latestByPart = new Map(evidence.map(shot => [shot.part, shot.id]));
  return <details className="evidence-history" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>このカードの撮影履歴（{evidence.length}枚）</summary>
    {open && <ul className="evidence-history-list">
      {[...evidence].reverse().map(shot => <li key={shot.id}>
        <div className="line">
          <strong>{evidenceParts[shot.part] || '追加写真'}</strong>
          <small>{latestByPart.get(shot.part) === shot.id ? 'この部位の最新' : '過去の撮影'} · {tstamp(shot.at)}</small>
        </div>
        {shot.image ? <img className="appraisal-evidence" src={shot.image} alt={evidenceParts[shot.part]} loading="lazy" />
          : shot.sample ? shot.part !== 'front' && sampleCorners[shot.code] ?
            <img className="appraisal-evidence" src={sampleCorners[shot.code]} alt="サンプルの追加写真" loading="lazy" />
            : <CardPicture card={{ code: shot.code, sample: true }} />
          : item && <SavedPhoto item={item} token={token} evidence={shot} trade={trade} />}
        {shot.result && <p>{routeTitle[shot.result.route]}{shot.result.condition && ' · ' + shot.result.condition}</p>}
      </li>)}
    </ul>}
  </details>;
}

export function SavedAppraisals({ token, settings, next }) {
  const load = useLoad(() => api('/estimates', { token }), [token]);
  const action = useAction();
  return <section className="narrow stack">
    <PageTitle title="保存した査定" back={'/trades' + tradePaths(next)} backLabel="下取り一覧へ" />
    <PurchaseSource next={next} />
    <Pending load={load}>{items => items.length ? items.map(item => {
      const entry = settings.catalog[item.catalog_code];
      return <article className="panel stack" key={item.id}>
        <h2>{item.result.identifier || entry?.name || item.catalog_code}</h2>
        <div className="appraisal-photos">
          {item.has_image && <SavedPhoto item={item} token={token} />}
          {item.has_extra_image && <SavedPhoto item={item} token={token} extra />}
          {item.result.mode === 'demo' && <CardPicture card={{ code: item.catalog_code, sample: true }} />}
        </div>
        <ResultText result={item.result} range={item.result.route === 'estimate' && entry?.low != null && [entry.low, entry.high]} />
        <CardEvidenceHistory evidence={item.evidence} item={item} token={token} />
        <Button disabled={action.pending} onClick={() => action.run(async () => {
          await api('/trades', { token, method: 'POST', data: { estimateId: item.id } });
          jump('/trades' + tradePaths(item.source_listing || next));
        })}>下取りを申し込む</Button>
      </article>;
    }) : <p className="empty">保存中の査定はありません。</p>}</Pending>
    <Note error>{action.error}</Note>
  </section>;
}
