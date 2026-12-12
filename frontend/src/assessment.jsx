import { useEffect, useId, useRef, useState } from 'react';
import sampleTable from '../art/cards-on-desk.webp';
import auroraCorner from '../art/corner-aurora.webp';
import tidalCorner from '../art/corner-tidal.webp';
import atlasCorner from '../art/corner-atlas.webp';
import groveCorner from '../art/corner-grove.webp';
import { api, Art, Button, checkoutPath, jump, LinkButton, Note, PageTitle, Pending, photoData, tradePaths, tstamp, useAction, useLoad, yen } from './shared';
import { AppraisalIntake, PurchaseSource } from './appraisal-intake';
import { CardReferenceField, MarketQuoteDetails, validCardReference } from './market-price';
import { compareCard, compareWarnings, demoSampleDraft, emptyDraft, restoreDraft, resultState } from './appraisal-flow.mjs';
import './appraisal.css';
import './appraisal-flow.css';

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

let database;
const clearedDrafts = new Set();
function openDraftDatabase() {
  database ??= new Promise((resolve, reject) => {
    const open = indexedDB.open('cardloop-appraisals', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('drafts');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return database;
}
function draftStorage(key, value) {
  return openDraftDatabase().then(db => new Promise((resolve, reject) => {
    if (clearedDrafts.has(key.split(':')[0])) {
      resolve(undefined);
      return;
    }
    const tx = db.transaction('drafts', value ? 'readwrite' : 'readonly');
    const store = tx.objectStore('drafts');
    const mutate = typeof value === 'function';
    const request = value && !mutate ? store.put(value, key) : store.get(key);
    if (mutate) request.onsuccess = () => {
      const revised = value(request.result);
      if (revised) store.put(revised, key);
    };
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
    tx.onerror = () => reject(tx.error);
  }));
}

export async function clearAppraisalDrafts(userId) {
  const prefix = userId + ':';
  clearedDrafts.add(userId);
  const db = await openDraftDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('drafts', 'readwrite');
    const keys = IDBKeyRange.bound(prefix, prefix + '\uffff');
    tx.objectStore('drafts').delete(keys);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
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

function CameraSurface({ title, subject, instruction, sample = false, onCancel, children, controls }) {
  const modal = useRef(null);
  const heading = useRef(null);
  const headingID = useId();

  useEffect(() => {
    const dialog = modal.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [title]);

  return <dialog className="sample-camera" ref={modal} aria-labelledby={headingID} onCancel={event => {
    event.preventDefault();
    onCancel();
  }}>
    <header className="sample-camera-header">
      <button className="sample-camera-back" type="button" onClick={onCancel} aria-label="撮影をやめる">← 戻る</button>
      <div>
        <h1 id={headingID} ref={heading} tabIndex={-1}>{title}</h1>
        {subject && <p>{subject}</p>}
      </div>
      {sample && <span className="sample-camera-tag">サンプル</span>}
    </header>
    <div className="sample-camera-scene">
      <p className="sample-camera-instruction">{instruction}</p>
      <div className="sample-camera-viewport">{children}</div>
    </div>
    {controls}
  </dialog>;
}

function Shutter({ onPress, disabled, shutterRef }) {
  return <div className="sample-camera-controls">
    <button ref={shutterRef} className="sample-shutter" type="button" onClick={onPress} aria-label="シャッターを押す" disabled={disabled} />
    <span aria-hidden="true">シャッター</span>
  </div>;
}

function Capture({ onPhoto, onSample, busy, subject, instruction = 'カード番号と四隅が写るように撮ってください。' }) {
  const video = useRef(null);
  const [camera, setCamera] = useState(false);
  const [ready, setReady] = useState(false);
  const [aspect, setAspect] = useState(undefined);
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
    if (!source?.videoWidth || !source.videoHeight) return;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1250 / Math.max(source.videoWidth, source.videoHeight));
    canvas.width = Math.round(source.videoWidth * scale);
    canvas.height = Math.round(source.videoHeight * scale);
    canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
    setReady(false);
    canvas.toBlob(file => {
      if (video.current !== source) return;
      setCamera(false);
      if (file) onPhoto(file);
      else setError('写真を保存できませんでした。もう一度撮影してください。');
    }, 'image/jpeg', .85);
  }

  return <section className="panel stack appraisal-capture">
    <div className="camera-placeholder"><span className="ui-icon i-camera" aria-hidden="true" /><span>{instruction}</span></div>
    <Note error>{error}</Note>
    <Button disabled={busy} onClick={() => { setError(''); setReady(false); setCamera(true); }}>カメラを開く</Button>
    <label className="field"><span>写真ファイルを選ぶ</span>
      <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={event => {
        const file = event.target.files[0];
        if (file) onPhoto(file);
        event.target.value = '';
      }} />
    </label>
    {onSample && <Button variant="secondary" onClick={onSample} disabled={busy}>サンプルカメラを開く</Button>}
    {camera && <CameraSurface title="カードを撮る" subject={subject} instruction={instruction} onCancel={() => setCamera(false)}
      controls={<Shutter onPress={takePhoto} disabled={!ready || busy} />}>
      <div className="live-camera-image" style={{ '--camera-photo-ratio': aspect }}>
        <video aria-label="カメラのプレビュー" ref={video} playsInline autoPlay muted onLoadedMetadata={event => {
          const { videoWidth, videoHeight } = event.currentTarget;
          if (!videoWidth || !videoHeight) return;
          setAspect(videoWidth / videoHeight);
        }} onLoadedData={() => setReady(true)} />
        {!ready && <span className="sample-camera-loading" role="status">カメラを準備中…</span>}
        <span className="sample-camera-frame" aria-hidden="true" />
      </div>
    </CameraSurface>}
  </section>;
}

function SampleCamera({ title, subject, instruction, photo, photoAlt = '4枚のサンプルカード', children, onCancel, onUse }) {
  const [captured, setCaptured] = useState(false);
  const [photoState, setPhotoState] = useState(photo ? 'loading' : 'ready');
  const shutter = useRef(null);
  function retake() {
    setCaptured(false);
    requestAnimationFrame(() => shutter.current?.focus({ preventScroll: true }));
  }

  return <CameraSurface title={captured ? '撮影結果' : title} subject={subject} sample onCancel={onCancel}
    instruction={captured ? 'この写真を使うか、撮り直してください。' : instruction}
    controls={captured ? <div className="sample-camera-actions">
      <Button variant="sample-retake" onClick={retake}>撮り直す</Button>
      <Button variant="lime" onClick={onUse}>この写真を使う</Button>
    </div> : <Shutter shutterRef={shutter} onPress={() => setCaptured(true)} disabled={photoState !== 'ready'} />}>
    <div className="sample-camera-image">
      {photo ? <img src={photo} alt={photoAlt} fetchPriority="high"
        onLoad={() => setPhotoState('ready')} onError={() => setPhotoState('error')} /> : children}
      {photoState !== 'ready' && <span className="sample-camera-loading" role="status">
        {photoState === 'error' ? '写真を読み込めませんでした。撮影へ入り直してください。' : '写真を読み込み中…'}
      </span>}
      {!captured && <span className="sample-camera-frame" aria-hidden="true" />}
    </div>
  </CameraSurface>;
}

function CandidatePhoto({ original, cards, selected }) {
  return <div className="candidate-photo">
    <img src={original} alt="撮影したカードの全体写真" />
    {cards.map((card, index) => <span key={card.id} aria-hidden="true"
      className={'candidate-box' + (index === selected ? ' current' : '') + (card.excluded ? ' excluded' : '') + (card.status ? ' progress-box' : '')}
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

const routeTitle = { more_photo: '追加撮影が必要', estimate: '査定の目安', operator_review: '運営確認へ' };
const modeTitle = { demo: 'サンプル写真', 'gemini-vertex': 'Geminiの写真所見', 'gemini-api': 'Geminiの写真所見', manual: '運営による確認' };

const findingFields = [['features', '写真で確認できた特徴'], ['condition', '写真で確認できた状態'], ['nextPhoto', '次に撮る箇所']];

function ChangesFromPrevious({ result, range, previousEvidence }) {
  if (!previousEvidence?.result) return null;
  const previous = previousEvidence.result;
  const changes = findingFields
    .filter(([id]) => (previous[id] || '') !== (result[id] || ''))
    .map(([id, label]) => ({ label, before: previous[id] || '記録なし', after: result[id] || '案内なし' }));
  if (previous.route !== result.route) {
    changes.push({ label: '次の進み方', before: routeTitle[previous.route], after: routeTitle[result.route] });
  }
  const valueText = values => values?.length === 2 ? yen(values[0]) + ' 〜 ' + yen(values[1]) : '提示なし';
  const market = previous.market || result.market;
  const previousAmount = previous.market?.median ? yen(previous.market.creditLimit) : valueText(market ? null : previousEvidence.range);
  const currentAmount = result.market?.median ? yen(result.market.creditLimit) : valueText(market ? null : range);
  if (previousAmount !== currentAmount) changes.push({ label: market ? '与信枠の目安' : '概算（サンプル）', before: previousAmount, after: currentAmount });
  return <section className="appraisal-changes" aria-label="前回の査定との違い">
    <h4>前回から変わった所見</h4>
    {changes.length ? <ul>{changes.map(change => <li key={change.label}>
      <strong>{change.label}</strong>
      <p><small>前回</small> {change.before}</p>
      <p><small>今回</small> <span className="appraisal-new-value">{change.after}</span></p>
    </li>)}</ul> : <p>前回の確認から所見に変化はありません。</p>}
  </section>;
}

function ResultText({ result, range, identifier, previousEvidence, preview = false }) {
  if (!result) return null;
  const title = preview && result.route === 'operator_review' ? '価格の目安は保留' : routeTitle[result.route];
  const mode = preview && result.mode === 'manual' ? '読み取り結果なし' : modeTitle[result.mode];
  return <div className="stack">
    <div className="line"><h3>{title}</h3><span className="pill gray">{mode}</span></div>
    <dl className="appraisal-facts">
      <div><dt>識別候補</dt><dd>{result.identifier || identifier || '写真から特定できませんでした'}</dd></div>
      {result.features && <div><dt>写真で確認できた特徴</dt><dd>{result.features}</dd></div>}
      {result.condition && <div><dt>写真で確認できた状態</dt><dd>{result.condition}</dd></div>}
      {!result.market && <>
        <div><dt>相場の根拠</dt><dd>{range ? '架空カードのサンプル価格表を参照しています。' : '価格を確認できる成約例の参照はありません。'}</dd></div>
        <div><dt>概算額</dt><dd>{range ? <strong>{yen(range[0])} 〜 {yen(range[1])}（サンプル）</strong> : '金額は保留しています。'}</dd></div>
      </>}
      {result.nextPhoto && <div><dt>保留理由と次にすること</dt><dd className="capture-guide">写真の情報が不足しています。{result.nextPhoto}</dd></div>}
      {!preview && result.route === 'operator_review' && <div><dt>次にすること</dt><dd>下取りを申し込むと、運営がカードと写真を確認します。</dd></div>}
    </dl>
    {result.market && <MarketQuoteDetails quote={result.market} preview={preview} />}
    {preview ? <p className="muted">実物写真のデモは査定結果の確認まで試せます。</p>
      : (result.market?.median || range) && <p className="muted">検品後の最終額に同意すると、購入に使える残高が確定します。</p>}
    <ChangesFromPrevious result={result} range={range} previousEvidence={previousEvidence} />
  </div>;
}

const resultGroups = [
  ['action', '対応が必要'],
  ['progress', '査定の進み具合'],
  ['review', '運営に確認を依頼できるカード'],
  ['ready', '査定結果を確認できるカード'],
  ['closed', '申込み・除外済み'],
];

function cardName(card, fallback = '選択したカード') {
  return card.identifier || card.estimate?.result?.identifier || fallback;
}

function newCard(candidate, batchId, excluded) {
  const { choice, legacyCard, cardId, ...detected } = candidate;
  const revision = legacyCard?.revision || crypto.randomUUID();
  const shot = {
    id: revision + '-front', revision, part: 'front', code: detected.code,
    sample: detected.sample, image: detected.front, at: new Date().toISOString(),
  };
  return {
    ...detected, ...legacyCard, batchId, revision, excluded, confirmed: true, extra: legacyCard?.extra || '',
    history: legacyCard?.history || (excluded ? [] : [shot]),
    savedRevision: legacyCard?.savedRevision || legacyCard?.estimate?.revision,
  };
}

function replaceCardPhoto(card, photo, kind, { identifier, manual } = {}) {
  const revision = crypto.randomUUID();
  const part = kind === 'extra' ? evidencePart(card.estimate?.result.nextPhoto) : 'front';
  const shot = {
    id: revision + '-' + kind, revision, part, code: card.code, sample: card.sample,
    image: photo, at: new Date().toISOString(),
  };
  const change = kind === 'extra'
    ? { extra: photo, closeup: card.sample || card.closeup }
    : { front: photo, extra: '', closeup: false, manual: Boolean(manual) };
  return {
    ...card, ...change, identifier: card.identifier || identifier, revision, error: '', estimate: null,
    savedRevision: card.savedRevision || card.estimate?.revision,
    photoSlot: kind, photoPart: part, history: [...(card.history || []), shot],
  };
}

export function Appraisal({ user, token, next, settings }) {
  const key = user.id + ':' + next;
  const draft = useRef(emptyDraft());
  const activeView = useRef('');
  const [view, setView] = useState(draft.current);
  const [step, setStep] = useState('loading');
  const [index, setIndex] = useState(0);
  const [target, setTarget] = useState(null);
  const targetRef = useRef(null);
  const returnCard = useRef(null);
  const [picked, setPicked] = useState(null);
  const [replaceChoice, setReplaceChoice] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [working, setWorking] = useState(new Set());
  const [queued, setQueued] = useState(new Set());
  const [storageError, setStorageError] = useState('');
  const [reviewError, setReviewError] = useState('');
  const action = useAction();
  const back = next ? checkoutPath(next) + '?method=balance' : '/trades';

  function resumeBatch(batch) {
    const position = Math.max(0, batch.candidates.findIndex(candidate => !candidate.choice));
    setIndex(position);
    setReplaceChoice(batch.candidates[position]?.choice?.targetId || '');
    setAcknowledged(Boolean(batch.candidates[position]?.choice?.acknowledged));
    setReviewError('');
    setStep(batch.candidates.length ? 'review' : 'confirm');
  }

  useEffect(() => {
    activeView.current = key;
    setStep('loading');
    draftStorage(key).then(saved => {
      if (activeView.current !== key) return;
      draft.current = restoreDraft(saved);
      setView(draft.current);
      if (draft.current.pending) resumeBatch(draft.current.pending);
      else setStep(draft.current.cards.length || draft.current.batches.length ? 'results' : 'capture');
    }).catch(() => {
      if (activeView.current !== key) return;
      setStorageError('このブラウザーでは撮影途中の状態を保存できません。完了した査定は保存済み一覧から開けます。');
      setStep('capture');
    });
    return () => { activeView.current = ''; };
  }, [key]);

  useEffect(() => {
    if (step !== 'results' || !returnCard.current) return;
    const frame = requestAnimationFrame(() => {
      const destination = returnCard.current;
      if (!action.pending) returnCard.current = null;
      if (!destination) return;
      const article = document.getElementById('appraisal-card-' + destination.id);
      const control = article?.querySelector('[data-retake="' + destination.kind + '"]');
      const anchor = article?.querySelector('.appraisal-result-title') || article;
      if (!anchor) return;
      anchor.focus({ preventScroll: true });
      if (control && destination.offset !== undefined) {
        const position = window.scrollY + control.getBoundingClientRect().top - destination.offset;
        window.scrollTo(0, position);
      } else {
        anchor.scrollIntoView({ block: 'center' });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [step, action.pending]);

  function update(data) {
    if (activeView.current !== key) return;
    draft.current = { ...draft.current, ...data };
    setView(draft.current);
    const persisted = user.demo ? demoSampleDraft(draft.current) : draft.current;
    draftStorage(key, persisted).catch(() => setStorageError('撮影途中の状態をこのブラウザーに保存できませんでした。'));
  }
  function patchCard(id, change) {
    update({ cards: draft.current.cards.map(card => card.id === id ? { ...card, ...change } : card) });
  }
  function forgetWithdrawn(cardId) {
    patchCard(cardId, { withdrawn: true, front: '', extra: '', history: [], estimate: null, error: '' });
  }

  async function assess(card) {
    const revision = card.revision;
    setWorking(previous => new Set(previous).add(card.id));
    setQueued(previous => new Set([...previous].filter(id => id !== card.id)));
    try {
      const data = {
        code: card.code, sample: card.sample, sampleCloseup: card.closeup,
        photo: card.sample ? '' : card.front, extraPhoto: card.sample ? '' : card.extra,
        manual: card.manual, sourceListing: next, saveKey: revision, replaceID: card.replaceID, identifier: cardName(card, ''),
        cardReference: card.cardReference || '', cardCondition: card.cardCondition || '',
        expectedRevision: card.savedRevision, photoSlot: card.replaceID ? card.photoSlot || 'front' : card.extra ? 'both' : 'front',
        photoPart: card.photoPart, retainPending: true,
      };
      const result = await api('/estimates', { token, method: 'POST', data });
      if (draft.current.cards.some(item => item.id === card.id && item.revision === revision)) {
        patchCard(card.id, {
          estimate: result, error: '', replaceID: result.id || result.draftId || card.replaceID, savedRevision: result.revision || card.savedRevision,
          history: (card.history || []).map(shot => shot.revision === revision ? { ...shot, result: result.result, range: result.range } : shot),
        });
      }
    } catch (error) {
      if (draft.current.cards.some(item => item.id === card.id && item.revision === revision)) {
        if (error.status === 410) forgetWithdrawn(card.id);
        else patchCard(card.id, { error: error.message });
      }
    } finally {
      setWorking(previous => new Set([...previous].filter(id => id !== card.id)));
    }
  }

  function runAssessments(cards) {
    if (!cards.length) return;
    setQueued(new Set(cards.map(card => card.id)));
    action.run(async () => {
      for (let cursor = 0; cursor < cards.length; cursor += 2) {
        if (activeView.current !== key) break;
        await Promise.all(cards.slice(cursor, cursor + 2).map(assess));
      }
    });
  }

  function chooseOriginal(photo, sample) {
    const previous = draft.current.pending;
    if (previous?.candidates.length && previous.original !== photo &&
        !window.confirm('確認途中の候補だけを新しい写真に切り替えます。前の写真で確認済みのカードは残ります。切り替えますか？')) return false;
    const pending = previous?.original === photo ? previous : { id: crypto.randomUUID(), original: photo, sample, candidates: [] };
    update({ pending });
    setStep('confirm');
    return true;
  }

  function startReview() {
    const batch = draft.current.pending;
    if (batch.candidates.length) {
      resumeBatch(batch);
      return;
    }
    action.run(async () => {
      const { original, sample } = batch;
      const found = await api('/cards/detect', { token, method: 'POST', data: { sample, photo: sample ? '' : original } });
      if (draft.current.pending?.id !== batch.id) return;
      const tabletop = sample && original === sampleTable;
      const candidates = await Promise.all(found.cards.map(async (candidate, position) => {
        const card = tabletop ? { ...candidate, ...sampleTableBounds[candidate.code] } : candidate;
        return {
          ...card, id: crypto.randomUUID(), sample, closeup: sample && position > 0,
          front: !sample || tabletop ? await cropPhoto(original, card) : '', manual: found.mode === 'manual',
        };
      }));
      if (draft.current.pending?.id !== batch.id) return;
      if (!candidates.length) throw new Error('カードを見つけられませんでした。撮り直してください。');
      const pending = { ...batch, candidates };
      update({ pending });
      resumeBatch(pending);
    });
  }

  function selectCandidate(position, candidates = draft.current.pending.candidates) {
    const replacement = candidates[position]?.choice;
    setIndex(position);
    setReplaceChoice(replacement?.kind === 'replace' ? replacement.targetId : '');
    setAcknowledged(Boolean(replacement?.acknowledged));
    setReviewError('');
  }

  function updateCandidate(values) {
    const batch = draft.current.pending;
    update({ pending: { ...batch, candidates: batch.candidates.map((candidate, position) => position === index ? { ...candidate, ...values } : candidate) } });
    setReviewError('');
  }

  function confirmCandidate(choice) {
    const batch = draft.current.pending;
    const selected = batch.candidates[index];
    if (choice.kind === 'add' && selected.cardReference?.trim() && (!validCardReference(selected.cardReference) || !selected.cardCondition)) {
      setReviewError('相場を調べるには、シリーズ:カード番号:版とカードの状態を入力してください。');
      return;
    }
    let candidates = batch.candidates.map((candidate, position) => position === index ? { ...candidate, choice } : candidate);
    const nextIndex = candidates.findIndex((candidate, position) => position > index && !candidate.choice);
    const earlierIndex = candidates.findIndex(candidate => !candidate.choice);
    if (earlierIndex >= 0) {
      update({ pending: { ...batch, candidates } });
      selectCandidate(nextIndex < 0 ? earlierIndex : nextIndex, candidates);
      return;
    }

    const originalCards = draft.current.cards;
    const targets = new Set();
    const staleIndex = candidates.findIndex(candidate => {
      if (candidate.choice.kind !== 'replace') return false;
      const { targetId, revision, acknowledged } = candidate.choice;
      const old = originalCards.find(card => card.id === targetId);
      if (!old || old.withdrawn || old.applied || old.excluded || old.revision !== revision || targets.has(targetId)) return true;
      targets.add(targetId);
      const match = compareCard(old, candidate);
      return match !== 'same' && !(match === 'unknown' && acknowledged);
    });
    if (staleIndex >= 0) {
      candidates = candidates.map((candidate, position) => position === staleIndex ? { ...candidate, choice: null } : candidate);
      update({ pending: { ...batch, candidates } });
      selectCandidate(staleIndex, candidates);
      setReviewError('更新先のカードを確認し直してください。元のカードは変更していません。');
      return;
    }

    let cards = [...originalCards];
    const requested = [];
    const finalized = candidates.map(candidate => {
      const { choice, front, legacyCard, ...detection } = candidate;
      let card;
      if (choice.kind === 'replace') {
        const old = cards.find(item => item.id === choice.targetId);
        card = replaceCardPhoto(old, candidate.front, 'front', candidate);
        cards = cards.map(item => item.id === old.id ? card : item);
      } else {
        card = newCard(candidate, batch.id, choice.kind === 'exclude');
        cards.push(card);
      }
      if (!card.excluded && !card.estimate && !card.applied) requested.push(card);
      return { ...detection, choice, cardId: card.id };
    });
    update({ cards, pending: null, batches: [...draft.current.batches, { ...batch, candidates: finalized }] });
    setReplaceChoice('');
    setAcknowledged(false);
    setStep('results');
    runAssessments(requested);
  }

  function selectCapture(kind, card, event) {
    const intent = { kind, id: card.id, revision: card.revision };
    returnCard.current = {
      id: card.id, kind, offset: event.currentTarget.getBoundingClientRect().top,
    };
    targetRef.current = intent;
    setTarget(intent);
    setPicked(null);
    setAcknowledged(false);
    setStep(card.sample ? 'sample-evidence' : 'evidence');
    if (!card.sample) window.scrollTo(0, 0);
  }

  function goBackToCard() {
    targetRef.current = null;
    setTarget(null);
    setPicked(null);
    setAcknowledged(false);
    setStep('results');
  }

  async function reviewEvidence(photo, card, intent) {
    if (targetRef.current !== intent) return;
    const sample = card.sample;
    let candidate = sample ? { kind: 'card', sample, code: card.code, identifier: cardName(card, '') } : null;
    let front = photo;
    let ambiguous = false;
    let manual = !sample;
    if (!sample) {
      try {
        const found = await api('/cards/detect', { token, method: 'POST', data: { photo, sample: false } });
        manual = found.mode === 'manual';
        const relevant = found.cards.filter(item => item.kind !== 'other');
        ambiguous = relevant.length > 1;
        const single = ambiguous ? null : relevant[0] || found.cards[0];
        if (single && !manual) {
          candidate = { ...single, sample: false };
          if (intent.kind === 'front' && candidate.kind !== 'other') front = await cropPhoto(photo, candidate);
        }
      } catch {
        // An unreadable shot still needs the user to verify its subject before use.
      }
    }
    if (targetRef.current !== intent) return;
    setAcknowledged(false);
    setPicked({ photo, front, candidate, manual, ambiguous, sample });
    setStep('confirm-evidence');
  }

  function applyEvidence() {
    const card = draft.current.cards.find(item => item.id === target?.id);
    if (!card || card.revision !== target.revision || card.applied || card.withdrawn || !picked) return;
    const match = picked.ambiguous ? 'multiple' : compareCard(card, picked.candidate);
    if (match !== 'same' && !(match === 'unknown' && acknowledged)) return;
    const changed = replaceCardPhoto(card, target.kind === 'extra' ? picked.photo : picked.front, target.kind, {
      identifier: picked.candidate?.identifier, manual: picked.manual,
    });
    patchCard(card.id, changed);
    goBackToCard();
    runAssessments([changed]);
  }

  function submit(estimate) {
    return action.run(async () => {
      const card = draft.current.cards.find(item => item.estimate?.id === estimate.id);
      try {
        await api('/trades', { token, method: 'POST', data: { estimateId: estimate.id, revision: estimate.revision } });
      } catch (error) {
        if (error.status === 410 && card) forgetWithdrawn(card.id);
        throw error;
      }
      if (card) patchCard(card.id, { applied: true });
      jump('/trades' + tradePaths(next));
    });
  }

  const batch = view.pending;
  const selectedCard = batch?.candidates[index];
  const evidenceCard = view.cards.find(card => card.id === target?.id);
  const sampleImage = target?.kind === 'extra' && evidenceCard?.sample ? sampleCorners[evidenceCard.code] : evidenceCard?.front;
  const sampleCapture = step === 'sample-camera';
  const isCamera = sampleCapture || step === 'sample-evidence';
  const hasOld = view.cards.length > 0 || view.batches.length > 0;
  const oldCards = view.cards.filter(card => !card.excluded && !card.applied && !card.withdrawn && Boolean(card.sample) === Boolean(selectedCard?.sample) &&
    !batch?.candidates.some(candidate => candidate.id !== selectedCard?.id && candidate.choice?.targetId === card.id));
  const replacement = oldCards.find(card => card.id === replaceChoice);
  const replacementMatch = replacement ? compareCard(replacement, selectedCard) : '';
  const retakeMatch = evidenceCard && picked ? picked.ambiguous ? 'multiple' : compareCard(evidenceCard, picked.candidate) : '';
  const groups = Object.fromEntries(resultGroups.map(([id]) => [id, []]));
  for (const [position, card] of view.cards.entries()) {
    const status = queued.has(card.id) ? ['progress', '査定待ち'] : resultState(card, working, user.demo && !card.sample);
    groups[status[0]].push({ card, position, label: status[1] });
  }
  const statesById = new Map(Object.values(groups).flat().map(row => [row.card.id, row.label]));
  const done = view.cards.filter(card => !card.excluded && !card.withdrawn && (card.estimate || card.applied)).length;
  const total = view.cards.filter(card => !card.excluded && !card.withdrawn).length;
  const titles = {
    loading: 'カードを写真査定', capture: 'カードを撮る', confirm: '写真を確認',
    review: '写っているカードを確認', results: 'カードごとの査定結果',
    evidence: 'このカードを撮る', 'confirm-evidence': 'このカードの写真を確認',
  };

  function cancelSample() {
    if (batch) resumeBatch(batch);
    else if (hasOld) setStep('results');
    else setStep('capture');
  }

  return <section className="narrow stack appraisal">
    {!isCamera && <PageTitle title={titles[step]} back={back} backLabel={next ? '購入手続きへ戻る' : '下取り一覧へ'} />}
    {!isCamera && <PurchaseSource next={next} balance={user.balance} />}
    <Note error>{storageError}</Note>
    {step === 'loading' && <p role="status">撮影と査定の状態を読み込んでいます…</p>}
    {step === 'capture' && !hasOld && !batch &&
      <AppraisalIntake demo={user.demo} gemini={settings?.gemini} />}
    {sampleCapture && <SampleCamera key="sample-overview" title={hasOld ? '別の全体写真を撮る' : 'カードを撮る'}
      instruction="カードが重ならず、四隅が枠に入るように撮ります。" photo={sampleTable} onCancel={cancelSample}
      onUse={() => chooseOriginal(sampleTable, true)} />}
    {step === 'capture' && <>
      {user.demo && <p className="muted">実物は写真査定まで、サンプルは下取りと模擬購入まで試せます。</p>}
      <p>1枚の写真に最大4枚まで。カードが重ならないように並べてください。</p>
      <Capture onPhoto={file => action.run(async () => chooseOriginal(await photoData(file), false))}
        onSample={() => setStep('sample-camera')} busy={action.pending} />
      {batch && <Button variant="secondary" onClick={() => resumeBatch(batch)}>撮影済みの写真へ戻る</Button>}
      {hasOld && <Button variant="secondary" onClick={() => setStep('results')}>結果へ戻る</Button>}
    </>}
    {step === 'confirm' && batch && <section className="panel stack">
      <CandidatePhoto original={batch.original} cards={[]} />
      <p>{hasOld ? '前の写真で確認したカードを残したまま、この写真のカードを選びます。' : batch.sample ? 'サンプル写真の中からカードを確認します。' : 'カードの表面と四隅が写っているか確認してください。'}</p>
      {!batch.sample && settings?.gemini && <p className="muted">検出に使う写真をGeminiに送信します。</p>}
      <div className="actions">
        <Button variant="secondary" disabled={action.pending} onClick={() => setStep('capture')}>撮影へ戻る</Button>
        <Button disabled={action.pending} onClick={startReview}>{action.pending ? 'カードを検出中…' : 'この写真でカードを検出'}</Button>
        {hasOld && <Button variant="secondary" disabled={action.pending} onClick={() => setStep('results')}>結果へ戻る</Button>}
      </div>
    </section>}
    {step === 'review' && selectedCard && <section className="panel stack">
      <div className="line"><h2>候補 {index + 1} / {batch.candidates.length}</h2><span className="pill gray">{batch.sample ? 'サンプル' : selectedCard.manual ? '運営確認候補' : '検出候補'}</span></div>
      <CandidatePhoto original={batch.original} cards={batch.candidates.map(candidate => ({ ...candidate, excluded: candidate.choice?.kind === 'exclude' }))} selected={index} />
      <h3>{cardName(selectedCard, 'カード ' + (index + 1))}</h3>
      {selectedCard.kind !== 'card' && <Note>{selectedCard.kind === 'other' ? 'トレカ対象外の可能性があります。' : '写真だけでは種類を確認できません。'}</Note>}
      <p>{selectedCard.features} {selectedCard.condition}</p>
      {!selectedCard.sample && !selectedCard.manual && selectedCard.kind === 'card' && <div className="stack">
        <CardReferenceField value={selectedCard.cardReference || ''} suggestedNumber={selectedCard.printedNumber}
          onChange={value => updateCandidate({ cardReference: value })} />
        <label className="field"><span>カードの状態</span>
          <select value={selectedCard.cardCondition || ''} onChange={event => updateCandidate({ cardCondition: event.target.value })}>
            <option value="">選択してください</option>
            {settings.conditions.map(condition => <option key={condition}>{condition}</option>)}
          </select>
        </label>
        <p className="muted">{user.demo ? '情報が揃わない場合も、写真の所見は確認できます。' : '情報が揃わない場合は、金額を保留して運営に確認を依頼できます。'}</p>
        {selectedCard.cardReference && <div><Button variant="ghost" onClick={() => updateCandidate({ cardReference: '', cardCondition: '' })}>カード情報を消す</Button></div>}
      </div>}
      <Note error>{reviewError}</Note>
      <div className="actions">
        <Button variant="secondary" onClick={() => index > 0 ? selectCandidate(index - 1) : setStep('confirm')}>前へ戻る</Button>
        <Button variant="secondary" onClick={() => confirmCandidate({ kind: 'exclude' })}>この候補を除外</Button>
        <Button onClick={() => confirmCandidate({ kind: 'add' })}>{hasOld ? '別のカードとして追加' : 'このカードを確認'}</Button>
      </div>
      {oldCards.length > 0 && <details className="replace-card-select" key={selectedCard.id}>
        <summary>既存カードの写真を更新</summary>
        <label className="field"><span>更新するカード</span>
          <select value={replaceChoice} onChange={event => { setReplaceChoice(event.target.value); setAcknowledged(false); }}>
            <option value="">カードを選択</option>
            {oldCards.map(card => <option value={card.id} key={card.id}>{cardName(card)} · 登録 {view.cards.indexOf(card) + 1}</option>)}
          </select>
        </label>
        {replacement && <div className="stack">
          <PhotoComparison card={replacement} nextPhoto={selectedCard.front} nextIdentifier={selectedCard.identifier} />
          <Note error={replacementMatch !== 'unknown'}>{compareWarnings[replacementMatch]}</Note>
          {replacementMatch === 'unknown' && <SameCardCheck checked={acknowledged} onChange={setAcknowledged} />}
          <Button disabled={replacementMatch !== 'same' && !(replacementMatch === 'unknown' && acknowledged)}
            onClick={() => confirmCandidate({ kind: 'replace', targetId: replacement.id, revision: replacement.revision, acknowledged })}>このカードを更新候補にする</Button>
        </div>}
      </details>}
    </section>}
    {step === 'results' && <>
      <p role="status">写真の確認 {done} / {total}件</p>
      <div className="actions">
        <Button variant="secondary" disabled={action.pending} onClick={() => batch ? resumeBatch(batch) : setStep('capture')}>
          {batch ? '追加写真の確認を続ける' : '別の全体写真を追加'}
        </Button>
        <LinkButton variant="secondary" href={'/trades/saved' + tradePaths(next)}>保存した査定を開く</LinkButton>
      </div>
      {view.batches.map((item, position) => <details className="batch-preview" key={item.id} open={position === view.batches.length - 1}>
        <summary>全体写真 {position + 1} · {item.candidates.length}候補</summary>
        <CandidatePhoto original={item.original} cards={item.candidates.map(candidate => ({
          ...candidate, excluded: candidate.choice.kind === 'exclude', status: statesById.get(candidate.cardId),
        }))} />
        <ol className="batch-progress">
          {item.candidates.map(candidate => <li key={candidate.id}>
            <span>{cardName(candidate, 'カード候補')}</span>
            <strong>{statesById.get(candidate.cardId) || '確認済み'}</strong>
          </li>)}
        </ol>
      </details>)}
      <p className="muted">写真の所見と価格の根拠をカードごとに表示します。</p>
      {resultGroups.map(([groupId, label]) => groups[groupId].length > 0 && <section key={groupId} className="stack appraisal-result-group" aria-label={label}>
        <h2>{label}</h2>
        {groups[groupId].map(({ card, position, label: status }) => <article key={card.id} className="panel stack appraisal-result" id={'appraisal-card-' + card.id} tabIndex={-1}>
          <div className="line">
            <h3 className="appraisal-result-title" tabIndex={-1}>{cardName(card, 'カード ' + (position + 1))}</h3>
            <span className="pill">{status}</span>
          </div>
          {!card.excluded && !card.withdrawn && <>
            <div className="appraisal-photos"><CardPicture card={card} />{card.extra && <CardPicture card={card} extra />}</div>
            {card.estimate && <ResultText result={card.estimate.result} range={card.estimate.range} identifier={card.identifier} preview={user.demo && !card.sample}
              previousEvidence={card.history?.findLast(shot => shot.revision !== card.revision && shot.result)} />}
            <CardEvidenceHistory evidence={card.history} />
            <Note error>{card.error}</Note>
            {!card.applied && <div className="actions">
              {(card.error || !card.estimate) && <Button disabled={action.pending} onClick={() => runAssessments([card])}>このカードを査定</Button>}
              {card.estimate?.result.route === 'more_photo' && <Button data-retake="extra" disabled={action.pending} onClick={event => selectCapture('extra', card, event)}>指定箇所を撮る</Button>}
              <Button variant="secondary" data-retake="front" disabled={action.pending} onClick={event => selectCapture('front', card, event)}>このカードを撮り直す</Button>
              {card.estimate?.id && (!user.demo || card.sample) && <Button disabled={action.pending} onClick={() => submit(card.estimate)}>下取りを申し込む</Button>}
            </div>}
          </>}
        </article>)}
      </section>)}
    </>}
    {step === 'sample-evidence' && evidenceCard && <SampleCamera key={evidenceCard.id + target.kind}
      title={target.kind === 'extra' ? '指定箇所を撮る' : 'このカードを撮り直す'}
      subject={cardName(evidenceCard)}
      instruction={target.kind === 'extra' ? evidenceCard.estimate?.result.nextPhoto : 'このカードの表面と四隅を枠に入れてください。'}
      photo={sampleImage} photoAlt={target.kind === 'extra' ? 'このカードの右上の角を撮ったサンプル写真' : 'このカードの表面を撮ったサンプル写真'}
      onCancel={goBackToCard} onUse={() => reviewEvidence(sampleImage || '', evidenceCard, target)}>
      {!sampleImage && <CardPicture card={evidenceCard} />}
    </SampleCamera>}
    {step === 'evidence' && evidenceCard && <>
      <section className="panel stack">
        <h2>{cardName(evidenceCard)}</h2>
        {target.kind === 'extra' && <p className="capture-guide">{evidenceCard.estimate?.result.nextPhoto}</p>}
        <CardPicture card={evidenceCard} />
      </section>
      <Capture busy={action.pending} subject={cardName(evidenceCard)}
        instruction={target.kind === 'extra' ? evidenceCard.estimate?.result.nextPhoto : undefined}
        onPhoto={file => action.run(async () => reviewEvidence(await photoData(file), evidenceCard, target))} />
      {action.pending && <p role="status">新しい写真のカードを確認しています…</p>}
      <Button variant="secondary" onClick={goBackToCard}>結果へ戻る</Button>
    </>}
    {step === 'confirm-evidence' && evidenceCard && picked && <section className="panel stack">
      <PhotoComparison card={evidenceCard} nextPhoto={picked.photo} nextIdentifier={picked.candidate?.identifier}
        newLabel={target.kind === 'extra' ? '新しい追加写真' : '新しい表面写真'} />
      {retakeMatch === 'same' ? <Note>識別候補が一致しています。同じ現物か確認してください。</Note>
        : <Note error={retakeMatch !== 'unknown'}>{compareWarnings[retakeMatch]}</Note>}
      {retakeMatch === 'unknown' && <SameCardCheck checked={acknowledged} onChange={setAcknowledged} />}
      <div className="actions">
        <Button variant="secondary" onClick={() => setStep(evidenceCard.sample ? 'sample-evidence' : 'evidence')}>撮影へ戻る</Button>
        <Button variant="secondary" onClick={goBackToCard}>更新せず結果へ戻る</Button>
        {['different', 'multiple'].includes(retakeMatch) && target.kind === 'front' &&
          <Button variant="secondary" onClick={() => {
            if (!chooseOriginal(picked.photo, picked.sample)) return;
            targetRef.current = null;
            returnCard.current = null;
            setTarget(null);
            setPicked(null);
          }}>別の全体写真として追加</Button>}
        <Button onClick={applyEvidence} disabled={action.pending || (retakeMatch !== 'same' && !(retakeMatch === 'unknown' && acknowledged))}>
          {target.kind === 'extra' ? '同じカードの追加写真を保存する' : '同じカードの写真に更新する'}
        </Button>
      </div>
    </section>}
    <Note error>{action.error}</Note>
  </section>;
}

function SameCardCheck({ checked, onChange }) {
  return <label className="same-card-check">
    <input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} />
    同じカードの写真だと確認しました
  </label>;
}

function PhotoComparison({ card, nextPhoto, nextIdentifier, newLabel = '新しい写真' }) {
  return <div className="photo-comparison">
    <figure>
      <figcaption>元のカード · {cardName(card, '識別情報なし')}</figcaption>
      <CardPicture card={card} />
    </figure>
    <figure>
      <figcaption>{newLabel} · {nextIdentifier || '識別情報なし'}</figcaption>
      {nextPhoto && <img className="appraisal-evidence" src={nextPhoto} alt={newLabel} />}
    </figure>
  </div>;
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
  const chronological = [...evidence].reverse();
  const latest = chronological.filter(shot => latestByPart.get(shot.part) === shot.id);
  const older = chronological.filter(shot => latestByPart.get(shot.part) !== shot.id);
  return <details className="evidence-history" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>このカードの撮影履歴（{evidence.length}枚）</summary>
    {open && <>
      <p className="muted">撮影済みの部位ごとに、最新の写真を先に表示します。</p>
      <ul className="evidence-history-list">
      {[...latest, ...older].map(shot => <li key={shot.id}>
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
      </ul>
    </>}
  </details>;
}

export function SavedAppraisals({ token, settings, next, user }) {
  const load = useLoad(() => api('/estimates', { token }), [token]);
  const action = useAction();
  const [confirm, setConfirm] = useState('');
  const [notice, setNotice] = useState('');
  const [withdrawn, setWithdrawn] = useState([]);
  function withdraw(item) {
    action.run(async () => {
      setNotice('');
      try {
        await api('/estimates/' + encodeURIComponent(item.id) + '/withdraw', {
          token, method: 'POST', data: { revision: item.revision },
        });
      } catch (error) {
        if (error.status === 409) load.refresh();
        throw error;
      }
      setWithdrawn(ids => [...ids, item.id]);
      setConfirm('');
      setNotice('査定を取り下げました。');
      load.refresh();
      if (user?.id) {
        await draftStorage(user.id + ':' + (item.source_listing || ''), saved => {
          if (!saved) return;
          return { ...saved, cards: saved.cards.filter(card => card.replaceID !== item.id && card.estimate?.id !== item.id) };
        }).catch(() => setNotice('査定を取り下げました。この端末に表示が残る場合は、査定画面を開き直してください。'));
      }
    });
  }
  function apply(item) {
    action.run(async () => {
      setNotice('');
      try {
        await api('/trades', { token, method: 'POST', data: { estimateId: item.id, revision: item.revision } });
      } catch (error) {
        if (error.status === 409 || error.status === 410) load.refresh();
        throw error;
      }
      jump('/trades' + tradePaths(item.source_listing || next));
    });
  }
  return <section className="narrow stack">
    <PageTitle title="保存した査定" back={'/trades' + tradePaths(next)} backLabel="下取り一覧へ" />
    <PurchaseSource next={next} balance={user?.balance} />
    {notice && <p role="status" className="note">{notice}</p>}
    <Pending load={load}>{items => {
      const visible = items.filter(item => !withdrawn.includes(item.id));
      return visible.length ? visible.map(item => {
      const entry = settings.catalog[item.catalog_code];
      const previous = item.evidence?.findLast(shot =>
        (shot.revision || shot.id.replace(/-(front|extra)$/, '')) !== item.revision && shot.result);
      return <article className="panel stack" key={item.id}>
        <h2>{item.result.identifier || entry?.name || item.catalog_code}</h2>
        <div className="appraisal-photos">
          {item.has_image && <SavedPhoto item={item} token={token} />}
          {item.has_extra_image && <SavedPhoto item={item} token={token} extra />}
          {item.result.mode === 'demo' && <CardPicture card={{ code: item.catalog_code, sample: true }} />}
        </div>
        <ResultText result={item.result} range={item.result.route === 'estimate' && entry?.low != null && [entry.low, entry.high]} previousEvidence={previous} />
        <CardEvidenceHistory evidence={item.evidence} item={item} token={token} />
        {confirm === item.id ? <div className="appraisal-changes">
          <p>このカードの保存済み査定と、その査定に保存された写真を取り下げます。</p>
          <div className="actions">
            <Button variant="secondary" disabled={action.pending} onClick={() => setConfirm('')}>やめる</Button>
            <Button variant="secondary danger" disabled={action.pending} onClick={() => withdraw(item)}>取り下げる</Button>
          </div>
        </div> : <div className="actions">
          <Button disabled={action.pending} onClick={() => apply(item)}>下取りを申し込む</Button>
          <Button variant="secondary danger" disabled={action.pending} onClick={() => setConfirm(item.id)}>この査定を取り下げる</Button>
        </div>}
      </article>;
      }) : <p className="empty">保存中の査定はありません。</p>;
    }}</Pending>
    <Note error>{action.error}</Note>
  </section>;
}
