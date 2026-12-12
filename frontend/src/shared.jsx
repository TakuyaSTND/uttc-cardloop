import { useEffect, useRef, useState } from 'react';

export const apiPending = import.meta.env.VITE_CARDLOOP_API_PENDING === '1';
export const origin = (import.meta.env.VITE_CARDLOOP_API_ORIGIN || '').replace(/\/$/, '');
export const yen = value => '¥' + Number(value).toLocaleString('ja-JP');
export const jump = path => { window.location.hash = path; };
export const listingPath = id => '/listings/' + encodeURIComponent(id);
export const dmPath = (id, buyer) => listingPath(id) + '/dm/' + encodeURIComponent(buyer);
export const checkoutPath = id => listingPath(id) + '/checkout';
export const balanceEntryPath = (kind, ref) => '/account/balance?entry=' + encodeURIComponent(kind + ':' + ref);
export const tradePaths = id => '?next=' + encodeURIComponent(id || '');
export const tstamp = time => new Intl.DateTimeFormat('ja-JP', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(time));

export async function api(path, { token = '', method = 'GET', data, raw = false } = {}) {
  if (apiPending) throw new Error('公開APIの接続待ちです。');
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(origin + '/api' + path, {
    method, headers, body: data === undefined ? undefined : JSON.stringify(data),
  });
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    throw Object.assign(new Error(details.error || 'サーバーへの接続を確認してください。'), { status: response.status });
  }
  if (response.status === 204) return null;
  return raw ? response.blob() : response.json();
}

export function useLoad(load, dependencies) {
  const [state, setState] = useState({ pending: true });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    setState(previous => ({ ...previous, pending: true, error: '' }));
    load().then(value => {
      if (active) setState({ value, pending: false });
    }).catch(error => {
      if (active) setState({ pending: false, error: error.message });
    });
    return () => { active = false; };
  }, [...dependencies, version]);
  return { ...state, refresh: () => setVersion(value => value + 1) };
}

export function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function run(work) {
    setPending(true);
    setError('');
    try { await work(); }
    catch (issue) { setError(issue.message); }
    finally { setPending(false); }
  }
  return { pending, error, run };
}
export function LinkButton({ href, children, variant = '', ...rest }) {
  return <a href={'#' + href} className={'btn ' + variant} {...rest}>{children}</a>;
}
export function Button({ children, variant = '', ...rest }) {
  return <button type={rest.type || 'button'} className={'btn ' + variant} {...rest}>{children}</button>;
}
export function Note({ children, error = false }) {
  return children ? <p className={'note' + (error ? ' warning' : '')} role={error ? 'alert' : undefined}>{children}</p> : null;
}
export function Pending({ load, children }) {
  if (load.error) return <div className="stack"><Note error>{load.error}</Note><div><Button variant="secondary" onClick={load.refresh}>再読み込み</Button></div></div>;
  if (load.value === undefined) return <p role="status">読み込み中…</p>;
  return children(load.value);
}
export function PageTitle({ title, children, back, backLabel = 'マーケットへ' }) {
  return <div className="page-title">
    {back && <a className="back" href={'#' + back}>← {backLabel}</a>}
    <h1>{title}</h1>{children && <p>{children}</p>}
  </div>;
}
export function Field({ label, hint, children }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
export function purchaseAmounts(price, balance, method = 'balance') {
  const credit = method === 'balance' ? Math.min(balance, price) : 0;
  return { credit, payment: price - credit, remainingBalance: balance - credit };
}

export function moneyRows(price, credit, payment, balancePreview) {
  return <dl className="breakdown">
    <div><dt>商品価格</dt><dd>{yen(price)}</dd></div>
    {balancePreview && <div><dt>現在の確定残高</dt><dd>{yen(balancePreview.current)}</dd></div>}
    <div><dt>下取り残高を充当</dt><dd>−{yen(credit)}</dd></div>
    {balancePreview && <div><dt>購入後の残高見込み</dt><dd>{yen(balancePreview.remaining)}</dd></div>}
    <div><dt>模擬決済額</dt><dd>{yen(payment)}</dd></div>
  </dl>;
}

export function Art({ art = 'plain', title, image, sold }) {
  return <div className="art-frame">
    {image
      ? <img className="listing-photo" src={image} alt={title || ''} />
      : <div className={'collectible ' + art} role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} />}
    {sold && <span className="pill sold">売り切れ</span>}
  </div>;
}
const catalogArtwork = import.meta.glob('../art/catalog/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

export const listingImage = listing => listing.has_image
  ? origin + '/api' + listingPath(listing.id) + '/image'
  : catalogArtwork['../art/catalog/' + listing.art + '.webp'];

export async function photoData(file) {
  if (!file) return '';
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('JPEG・PNG・WebPの写真を選んでください。');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const ratio = Math.min(1, 1250 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL('image/jpeg', .83);
    if (image.length > 1_400_000) throw new Error('写真を読み取れませんでした。小さい写真を選び直してください。');
    return image;
  } finally {
    bitmap.close();
  }
}

const fileTypes = 'image/jpeg,image/png,image/webp';

export function PhotoChoice({ label, onChoose, disabled, hint }) {
  const camera = useRef(null);
  function select(event) {
    onChoose(event.target.files[0]);
  }
  return <div className="photo-choice">
    <Field label={label} hint={hint}><input className="photo-input" type="file" accept={fileTypes} disabled={disabled} onChange={select} /></Field>
    <input ref={camera} type="file" accept={fileTypes} capture="environment" disabled={disabled} onChange={select} hidden />
    <Button variant="secondary" aria-label={label + "をカメラで撮る"} disabled={disabled} onClick={() => camera.current?.click()}>カメラを開く</Button>
  </div>;
}
