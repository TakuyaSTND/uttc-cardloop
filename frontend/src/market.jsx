import { useEffect, useRef, useState } from 'react';
import { CardReferenceField } from './market-price';
import {
  api, apiPending, origin, useLoad, useAction, LinkButton, Button, Note, Pending, PageTitle, Field, Art, yen, jump,
  listingPath, listingImage, dmPath, checkoutPath, tradePaths, balanceEntryPath, photoData, moneyRows, purchaseAmounts, tstamp,
} from './shared';
import { AuthenticityCheckout } from './authenticity';

const categories = { cards: 'トレカ', accessories: '装飾品', other: 'その他' };
const sampleCatalog = [
  { id: 'sample-emberfox', title: '夕映えの金狐', condition: '未使用に近い', price: 4600, art: 'emberfox', category: 'cards', description: '夕日の草原に立つ金色のキツネを描いた架空トレカです。' },
  { id: 'sample-ribboncuff', title: 'リボンのイヤーカフ', condition: '目立った傷なし', price: 2100, art: 'ribboncuff', category: 'accessories', description: 'リボンのようにひねった、銀色の細身イヤーカフです。' },
  { id: 'sample-moonarchive', title: '月影の書庫', condition: '目立った傷なし', price: 7200, art: 'moonarchive', category: 'cards', description: '三日月の下に浮かぶ書庫の塔を描いた架空トレカです。' },
  { id: 'sample-amberpendant', title: '琥珀色のオーバルペンダント', condition: '未使用に近い', price: 4900, art: 'amberpendant', category: 'accessories', description: '透ける琥珀色のオーバル型ガラスに、細いチェーンを合わせたペンダントです。' },
  { id: 'sample-frostowl', title: '霜空のフクロウ', condition: 'やや傷あり', price: 3600, art: 'frostowl', category: 'cards', description: '霜の降りた夜空を飛ぶ白いフクロウを描いた架空トレカです。' },
  { id: 'sample-hammeredbangle', title: '槌目の真鍮バングル', condition: 'やや傷あり', price: 3700, art: 'hammeredbangle', category: 'accessories', description: '打ち跡の凹凸が光を拾う、真鍮色の丸いバングルです。' },
  { id: 'sample-volcanogolem', title: '火口の巨人', condition: '未使用に近い', price: 8900, art: 'volcanogolem', category: 'cards', description: '溶岩の火口から現れる巨人を、朱と黒で描いた架空トレカです。' },
  { id: 'sample-moonbrooch', title: '青い三日月のブローチ', condition: '目立った傷なし', price: 2900, art: 'moonbrooch', category: 'accessories', description: '青いエナメル風の三日月に、細い金色の縁を付けたブローチです。' },
  { id: 'sample-glasskoi', title: '硝子の錦鯉', condition: '目立った傷なし', price: 3100, art: 'glasskoi', category: 'cards', description: '透き通った錦鯉が青緑の水流を進む、架空トレカです。' },
  { id: 'sample-twist', title: 'ツイストリング', condition: '目立った傷なし', price: 3200, art: 'twist', category: 'accessories', description: '銀色のロープ模様が一周する細身のリングです。' },
  { id: 'sample-reef', title: '月灯りのクラゲ', condition: '未使用に近い', price: 3400, art: 'reef', category: 'cards', description: '月明かりに浮かぶクラゲを描いた、青緑の架空トレカです。' },
  { id: 'sample-phoenix', title: '暁の不死鳥', condition: '目立った傷なし', price: 5400, art: 'phoenix', category: 'cards', description: '赤い峡谷から飛び立つ不死鳥を描いた架空トレカです。' },
  { id: 'sample-moonfox', title: '白嶺のキツネ', condition: '未使用に近い', price: 3800, art: 'moonfox', category: 'cards', description: '雪山と白いキツネを描いた、深い青の架空トレカです。' },
  { id: 'sample-leaf', title: '葉のヴィンテージ風ブローチ', condition: 'やや傷あり', price: 2400, art: 'leaf', category: 'accessories', description: '葉脈を刻んだ真鍮色のブローチです。' },
  { id: 'sample-greenstone', title: '若草色のしずくネックレス', condition: '目立った傷なし', price: 4800, art: 'greenstone', category: 'accessories', description: '淡い緑のしずく形ペンダントを金色の細いチェーンに合わせています。' },
  { id: 'sample-earrings', title: '小粒パール風ピアス', condition: '未使用に近い', price: 1900, art: 'earrings', category: 'accessories', description: 'アイボリー色の丸いパーツを使ったスタッドピアスです。' },
  { id: 'sample-pouch', title: '帆布のミニポーチ', condition: '目立った傷なし', price: 2600, art: 'pouch', category: 'other', description: '生成り色の帆布ポーチ。小物を持ち歩くのにちょうどよいサイズです。' },
  { id: 'sample-aurora', title: 'オーロラの使い', condition: '未使用に近い', price: 12000, art: 'aurora', category: 'cards', description: '箔押しの架空カード。表面の図柄に沿って光が走ります。' },
  { id: 'sample-tidal', title: '潮の守護者', condition: '目立った傷なし', price: 6800, art: 'tidal', category: 'cards', description: '潮の流れを描いた、光沢のあるブルーの架空カードです。' },
  { id: 'sample-grove', title: '深緑の庭師', condition: 'やや傷あり', price: 2800, art: 'grove', category: 'cards', description: '森を題材にした架空シリーズのカードです。' },
  { id: 'sample-atlas', title: '星図の旅人', condition: '未使用に近い', price: 4200, art: 'atlas', category: 'cards', description: '星図と観測機器を題材にした架空シリーズのカードです。' },
].map(item => ({ ...item, seller_id: 'sample-seller', seller: 'Cardloop サンプル', sold: false }));
const sampleCategories = new Map(sampleCatalog.map(item => [item.id, item.category]));
const listingCategory = item => item.category || sampleCategories.get(item.id) || 'other';
const listingArt = item => item.id === 'sample-pouch' ? 'pouch' : item.art;
const searchText = text => text.normalize('NFKC').toLowerCase().trim();

const isDemoListing = id => id.startsWith('demo-listing-');
const primaryListingImage = item => isDemoListing(item.id) ? item.demo_images?.[0] : listingImage(item);
const marketItems = async (user, token) => {
  if (apiPending) return sampleCatalog;
  if (!user?.demo) return api('/listings');
  const [publicItems, demoItems] = await Promise.all([api('/listings'), api('/demo/listings', { token })]);
  return [...demoItems, ...publicItems];
};
const marketItem = (id, token) => {
  if (!apiPending) return isDemoListing(id) ? api('/demo' + listingPath(id), { token }) : api(listingPath(id));
  const item = sampleCatalog.find(sample => sample.id === id);
  return item ? Promise.resolve(item) : Promise.reject(new Error('表示例の商品が見つかりません。'));
};

function useFavorites(user, token) {
  const load = useLoad(async () => ({ token, items: user ? await api('/favorites', { token }) : [] }), [token, user?.id]);
  const [changes, setChanges] = useState({});
  const pending = useRef(new Set());
  const [working, setWorking] = useState([]);
  const action = useAction();
  const entries = new Map((load.value?.token === token ? load.value.items : []).map(item => [item.id, item]));
  for (const [id, entry] of Object.entries(changes)) {
    if (entry.token !== token) continue;
    if (entry.item) entries.set(id, entry.item);
    else entries.delete(id);
  }
  function change(item, save) {
    const key = token + ':' + item.id;
    if (pending.current.has(key)) return;
    pending.current.add(key);
    setWorking([...pending.current]);
    action.run(async () => {
      try {
        await api(listingPath(item.id) + '/favorite', { token, method: 'POST', data: { saved: save } });
        setChanges(previous => ({ ...previous, [item.id]: { token, item: save ? item : null } }));
      } finally {
        pending.current.delete(key);
        setWorking([...pending.current]);
      }
    });
  }
  return { entries, change, error: action.error || load.error, pending: load.pending, working, user, token };
}

function FavoriteButton({ item, favorites, compact = false }) {
  if (!favorites || apiPending || isDemoListing(item.id)) return null;
  const saved = favorites.entries.has(item.id);
  return <Button type="button" variant={compact ? 'favorite-control' : 'secondary favorite-detail'}
    aria-pressed={saved} aria-label={item.title + (saved ? 'のお気に入りを解除' : 'をお気に入りに保存')}
    disabled={Boolean(favorites.user && (favorites.pending || favorites.working.includes(favorites.token + ':' + item.id)))}
    onClick={() => favorites.user ? favorites.change(item, !saved) : jump('/login?next=' + encodeURIComponent(listingPath(item.id)))}>
    <span aria-hidden="true">{saved ? '♥' : '♡'}</span>{!compact && (saved ? '保存済み' : 'お気に入り')}
  </Button>;
}

function ListingGrid({ items, favorites, onOpen }) {
  if (!items.length) return <p className="empty">条件に合う出品がありません。</p>;
  return <div className="cards">
    {items.map(item => <article key={item.id} className="listing" data-listing-id={item.id}>
      <a className="listing-link" href={'#' + listingPath(item.id)} onClick={onOpen ? event => onOpen(event, item.id) : undefined}>
        <div className="listing-visual">
          <Art art={listingArt(item)} image={primaryListingImage(item)} sold={item.sold} />
          <strong className="listing-price">{yen(item.price)}</strong>
        </div>
        <div className="listing-info">
          <h3>{item.title}</h3>
          <p>{item.condition}{(item.seller_id === 'sample-seller' || isDemoListing(item.id)) && <span className="sample-label">サンプル</span>}</p>
        </div>
      </a>
      <FavoriteButton item={item} favorites={favorites} compact />
    </article>)}
  </div>;
}

let marketFilters = { query: '', category: '', sort: 'new', onlyAvailable: false, minPrice: '', maxPrice: '', conditions: [], open: false };
let marketReturn = null;

export function Market({ user, token }) {
  const listings = useLoad(() => marketItems(user, token), [user?.demo, token]);
  const favorites = useFavorites(user, token);
  const [filters, setFilters] = useState(() => marketFilters);
  const feed = useRef(null);
  const { query, category, sort, onlyAvailable, minPrice, maxPrice, conditions, open } = filters;
  function update(change) {
    marketFilters = { ...marketFilters, ...change };
    setFilters(marketFilters);
  }
  function rememberResult(event, id) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    marketReturn = { id, y: window.scrollY, offset: event.currentTarget.getBoundingClientRect().top };
  }
  useEffect(() => {
    if (!listings.value || !marketReturn) return;
    const destination = marketReturn;
    const frame = requestAnimationFrame(() => {
      const card = [...feed.current.querySelectorAll('[data-listing-id]')].find(node => node.dataset.listingId === destination.id);
      if (card) {
        window.scrollTo(0, window.scrollY + card.getBoundingClientRect().top - destination.offset);
      } else {
        window.scrollTo(0, destination.y);
      }
      marketReturn = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [listings.value]);
  const keyword = searchText(query);
  const words = keyword ? keyword.split(/\s+/) : [];
  const badBudget = minPrice !== '' && maxPrice !== '' && Number(minPrice) > Number(maxPrice);
  return <>
    <div className="market-tools">
      <div className="market-search">
        <span className="ui-icon i-search" aria-hidden="true" />
        <input aria-label="商品名・説明で検索" type="search" placeholder="商品名・説明で検索" value={query} onChange={event => update({ query: event.target.value })} />
      </div>
      <a className="market-trade" href="#/trades/new">
        <span className="ui-icon i-trade" aria-hidden="true" />
        <span>トレカ下取り</span>
        <span className="market-trade-arrow" aria-hidden="true">›</span>
      </a>
    </div>
    <div className="market-categories" role="group" aria-label="商品カテゴリ">
      {Object.entries({ '': 'すべて', ...categories }).map(([key, label]) =>
        <button key={key} type="button" aria-pressed={category === key} onClick={() => update({ category: key })}>{label}</button>
      )}
    </div>
    <section className="market-feed" aria-labelledby="listings-title" ref={feed}>
      <div className="feed-heading">
        <h1 id="listings-title">{keyword ? '検索結果' : '商品一覧'}</h1>
        <div className="filters">
          <Button variant={onlyAvailable ? 'filter-chip selected' : 'filter-chip'} aria-pressed={onlyAvailable} onClick={() => update({ onlyAvailable: !onlyAvailable })}>販売中のみ</Button>
          <select aria-label="並び順" value={sort} onChange={event => update({ sort: event.target.value })}>
            <option value="new">新着順</option><option value="price">価格が安い順</option><option value="high">価格が高い順</option>
          </select>
        </div>
      </div>
      {apiPending && <p className="preview-banner" role="status"><strong>画面プレビュー</strong>　公開APIの接続待ち。以下は表示例です。</p>}
      <Pending load={listings}>{items => {
        const conditionOptions = [...new Set(items.map(item => item.condition).concat(conditions))];
        const visible = badBudget ? [] : items.filter(item => (!onlyAvailable || !item.sold)
          && (!category || listingCategory(item) === category)
          && (minPrice === '' || item.price >= Number(minPrice))
          && (maxPrice === '' || item.price <= Number(maxPrice))
          && (conditions.length === 0 || conditions.includes(item.condition))
          && words.every(word => searchText(item.title + ' ' + item.description).includes(word)));
        if (sort === 'price') visible.sort((a, b) => a.price - b.price);
        if (sort === 'high') visible.sort((a, b) => b.price - a.price);
        const filterCount = conditions.length + Number(minPrice !== '') + Number(maxPrice !== '');
        return <>
          <details className="market-refine" open={open} onToggle={event => {
            if (event.currentTarget.open !== marketFilters.open) update({ open: event.currentTarget.open });
          }}>
            <summary>絞り込み{filterCount ? '（' + filterCount + '件）' : ''}</summary>
            <div className="market-refine-fields">
              <fieldset>
                <legend>価格（円）</legend>
                <div className="budget-inputs">
                  <Field label="最低価格"><input type="number" inputMode="numeric" min="0" step="1" value={minPrice} onChange={event => update({ minPrice: event.target.value })} /></Field>
                  <Field label="最高価格"><input type="number" inputMode="numeric" min="0" step="1" value={maxPrice} onChange={event => update({ maxPrice: event.target.value })} /></Field>
                </div>
              </fieldset>
              <fieldset>
                <legend>商品の状態</legend>
                <div className="market-condition-options">{conditionOptions.map(condition => <label key={condition}>
                  <input type="checkbox" checked={conditions.includes(condition)} onChange={event => update({
                    conditions: event.target.checked ? [...conditions, condition] : conditions.filter(value => value !== condition),
                  })} />{condition}
                </label>)}</div>
              </fieldset>
              {filterCount > 0 && <Button variant="ghost" onClick={() => update({ minPrice: '', maxPrice: '', conditions: [] })}>価格・状態をクリア</Button>}
            </div>
          </details>
          <Note error>{badBudget && '最低価格は最高価格以下で入力してください。'}</Note>
          <Note error>{favorites.error}</Note>
          <ListingGrid items={visible} favorites={favorites} onOpen={rememberResult} />
        </>;
      }}</Pending>
    </section>
  </>;
}

export function Authentication({ mode, next, signIn, demoLogin, loading, realCard = false }) {
  const register = mode === 'register';
  const action = useAction();
  function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    action.run(async () => {
      const session = await api('/' + mode, { method: 'POST', data });
      signIn(session);
      jump(session.user.demo && next === '/' ? '/trades/new' : next);
    });
  }
  const redirect = '?next=' + encodeURIComponent(next) + (realCard ? '&real=1' : '');
  const prefill = register || realCard ? undefined : demoLogin;
  return <section className="narrow">
    <PageTitle title={register ? 'アカウントを登録' : 'ログイン'} />
    {!register && !realCard && loading ? <p role="status">ログイン画面を準備中…</p> : <form className="panel stack" onSubmit={submit}>
      {realCard && <p className="note">実物のカードを撮影・査定するには、通常アカウントを使ってください。</p>}
      {prefill && <p className="note">デモ用の情報でサンプル査定を試せます。ご自身のアカウントで使う場合は入力欄を書き換えてください。</p>}
      {register && <Field label="表示名"><input name="name" autoComplete="nickname" maxLength={40} required /></Field>}
      <Field label="メールアドレス"><input name="email" type="email" autoComplete="email" defaultValue={prefill?.email} required /></Field>
      <Field label="パスワード" hint={register ? '8文字以上' : undefined}>
        <input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} defaultValue={prefill?.password} required minLength={register ? 8 : 1} maxLength={128} />
      </Field>
      <Note error>{action.error}</Note>
      <Button type="submit" disabled={action.pending}>{register ? '登録する' : 'ログイン'}</Button>
      <LinkButton variant="ghost" href={(register ? '/login' : '/register') + redirect}>{register ? 'ログインへ' : '新規登録へ'}</LinkButton>
      {prefill && next.startsWith('/trades/new') && <LinkButton variant="secondary" href={'/login' + redirect + '&real=1'}>実物のカードを査定する</LinkButton>}
    </form>}
  </section>;
}

const photoTypes = 'image/jpeg,image/png,image/webp';
const listingImageLimit = 3;

export function Sell({ user, token, settings }) {
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [cardReference, setCardReference] = useState('');
  const [images, setImages] = useState([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const camera = useRef(null);
  const action = useAction();
  function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    action.run(async () => {
      const result = await api(user?.demo ? '/demo/listings' : '/listings', { token, method: 'POST', data: { ...data, price: Number(data.price), images } });
      jump(listingPath(result.id));
    });
  }
  function draft(event) {
    const form = new FormData(event.currentTarget.form);
    action.run(async () => {
      const result = await api('/description', { token, method: 'POST', data: {
        title: form.get('title'), condition: form.get('condition'), facts: form.get('facts'),
      } });
      setDescription(result.description);
    });
  }
  function addPhotos(event) {
    const files = Array.from(event.currentTarget.files);
    event.currentTarget.value = '';
    if (!files.length) return;
    setPhotoBusy(true);
    action.run(async () => {
      try {
        if (images.length + files.length > listingImageLimit) throw new Error('出品写真は3枚までです。選ぶ枚数を減らしてください。');
        const added = [];
        for (const file of files) added.push(await photoData(file));
        setImages(previous => [...previous, ...added]);
      }
      finally { setPhotoBusy(false); }
    });
  }
  return <section className="narrow">
    <PageTitle title="商品を出品" back="/" />
    <form className="stack" onSubmit={submit}>
      <section className="panel stack photo-panel">
        <h2>商品写真</h2>
        {images.length === 0 && <div className="photo-slot"><span className="ui-icon i-camera" aria-hidden="true" /></div>}
        {images.length > 0 && <ol className="sell-photo-previews">
          {images.map((image, index) => <li key={index}>
            <div className="photo-slot"><img src={image} alt={'出品写真' + (index + 1) + 'のプレビュー'} /></div>
            <span>{index === 0 ? '表紙' : (index + 1) + '枚目'}</span>
            <Button variant="ghost" aria-label={'写真' + (index + 1) + 'を外す'} disabled={action.pending}
              onClick={() => setImages(previous => previous.filter((_, position) => position !== index))}>外す</Button>
          </li>)}
        </ol>}
        <div className="photo-choice">
          <Field label={'出品写真（任意・' + images.length + ' / 3枚）'} hint="表面・裏面・傷や四隅など、状態の分かる写真を選んでください。">
            <input className="photo-input" type="file" accept={photoTypes} multiple disabled={action.pending || images.length === listingImageLimit} onChange={addPhotos} />
          </Field>
          <input ref={camera} type="file" accept={photoTypes} capture="environment" disabled={action.pending || images.length === listingImageLimit} onChange={addPhotos} hidden />
          <Button variant="secondary" aria-label="出品写真をカメラで撮る" disabled={action.pending || images.length === listingImageLimit}
            onClick={() => camera.current?.click()}>カメラを開く</Button>
        </div>
        {photoBusy && <p role="status">プレビューを準備中…</p>}
      </section>
      <section className="panel stack">
        <h2>商品情報</h2>
        <Field label="商品名"><input name="title" required maxLength={80} /></Field>
        <Field label="カテゴリ（任意）"><select name="category" value={category} onChange={event => setCategory(event.target.value)}>
          <option value="">指定なし</option>
          {Object.entries(categories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></Field>
        {category === 'cards' && !user?.demo && <CardReferenceField value={cardReference} onChange={setCardReference} />}
        <Field label="状態"><select name="condition">{settings.conditions.map(value => <option key={value}>{value}</option>)}</select></Field>
        {settings.gemini && !user?.demo && <details className="draft-tool">
          <summary>Geminiで商品説明を作る</summary>
          <div className="stack">
            <small>{settings.geminiMode === 'gemini-vertex' ? 'Gemini Enterprise Agent Platform' : 'Gemini Developer API'}</small>
            <Field label="写真や現物で確認した特徴"><input name="facts" maxLength={700} placeholder="素材は布、左下に小さな汚れ" /></Field>
            <div><Button variant="secondary" disabled={action.pending || photoBusy} onClick={draft}>Geminiで説明を下書き</Button></div>
          </div>
        </details>}
        <Field label="商品説明"><textarea name="description" required value={description} maxLength={1500} onChange={event => setDescription(event.target.value)} /></Field>
        <Field label="希望価格（円）"><input name="price" type="number" inputMode="numeric" min="1" max="1000000" step="1" required /></Field>
        <Note error>{action.error}</Note>
        <Button type="submit" disabled={action.pending || photoBusy}>出品する</Button>
      </section>
    </form>
  </section>;
}

function ListingGallery({ item }) {
  const [selection, setSelection] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const dialog = useRef(null);
  const primaryImage = listingImage(item);
  const images = item.demo_images || (primaryImage ? [
    primaryImage,
    ...Array.from({ length: Math.max(0, (item.image_count || 1) - 1) }, (_, index) =>
      origin + '/api' + listingPath(item.id) + '/images/' + (index + 2)),
  ] : []);
  const count = images.length;
  const activeImage = images[selection];
  const photoLabel = item.title + 'の写真' + (selection + 1);
  function select(index) {
    setSelection(index);
    setZoomed(false);
  }
  function photoPicker() {
    return <div className="gallery-thumbnails" role="group" aria-label="商品写真を切り替える">
      {images.map((src, index) => <button key={index} type="button" aria-pressed={selection === index} aria-label={'写真' + (index + 1) + 'を表示'} onClick={() => select(index)}>
        <img src={src} alt="" />
      </button>)}
    </div>;
  }
  return <div className="listing-gallery">
    <Art art={listingArt(item)} title={activeImage ? photoLabel : item.title + 'の商品画像'} image={activeImage} sold={item.sold} />
    {count > 0 && <div className="gallery-toolbar">
      {count > 1 && photoPicker()}
      <Button variant="secondary" onClick={() => dialog.current.showModal()}>写真を拡大</Button>
    </div>}
    {count > 0 && <dialog className="gallery-dialog" aria-label={item.title + 'の拡大写真'} ref={dialog} onClose={() => setZoomed(false)}>
      <div className="gallery-dialog-title">
        <strong>{selection + 1} / {count}</strong>
        <Button variant="secondary" onClick={() => dialog.current.close()}>閉じる</Button>
      </div>
      <div className={'gallery-zoom-area' + (zoomed ? ' enlarged' : '')} tabIndex={0} role="region" aria-label={photoLabel + 'を拡大表示'}>
        <img src={activeImage} alt={photoLabel} />
      </div>
      <div className="gallery-toolbar">
        {count > 1 && photoPicker()}
        <Button variant="secondary" aria-pressed={zoomed} onClick={() => setZoomed(value => !value)}>{zoomed ? '元の大きさ' : 'さらに拡大'}</Button>
      </div>
    </dialog>}
  </div>;
}

export function Listing({ id, user, token }) {
  const load = useLoad(() => marketItem(id, token), [id, token]);
  const favorites = useFavorites(user, token);
  return <Pending load={load}>{item => <>
    <a className="back" href="#/">← マーケットへ</a>
    {apiPending && <p className="preview-banner" role="status"><strong>画面プレビュー</strong>　この商品は表示例です。</p>}
    <section className="split details">
      <ListingGallery key={item.id} item={item} />
      <div className="item-body">
        <section className="panel stack item-summary">
          <div className="item-heading">
            <h1>{item.title}</h1>
            <p className="item-price">{yen(item.price)}</p>
          </div>
          <div><FavoriteButton item={item} favorites={favorites} /></div>
          <Note error>{favorites.error}</Note>
          <dl className="item-facts">
            {item.card_reference && <div><dt>カード識別コード</dt><dd>{item.card_reference}</dd></div>}
            <div><dt>商品の状態</dt><dd><span className="pill gray">{item.condition}</span></dd></div>
            <div><dt>出品者</dt><dd><span className="avatar" aria-hidden="true">{Array.from(item.seller)[0]}</span>{item.seller}</dd></div>
          </dl>
          <div className="item-actions">
            {apiPending ? <Note>公開APIへの接続後に購入・DMが使えます。</Note>
              : user?.id === item.seller_id
                ? <LinkButton href="/inbox" variant="secondary">メッセージを確認</LinkButton>
                : <>
                    {(user?.demo ? item.seller_id === 'sample-seller' : item.seller_id !== 'sample-seller') &&
                      <LinkButton href={user ? dmPath(id, user.id) : '/login?next=' + encodeURIComponent(listingPath(id))} variant="secondary">出品者にDM</LinkButton>}
                    {!item.sold && <LinkButton href={checkoutPath(id)}>購入手続きへ</LinkButton>}
                    {item.sold && <Note>この商品は売り切れました。</Note>}
                  </>}
          </div>
        </section>
        <section className="panel stack item-description">
          <h2>商品説明</h2><p className="desc">{item.description}</p>
        </section>
      </div>
    </section>
  </>}</Pending>;
}

export function Checkout({ id, user, token, refreshUser, preferredMethod }) {
  const load = useLoad(() => api(listingPath(id)), [id]);
  const orders = useLoad(() => api('/orders', { token }), [token]);
  const authenticityPath = listingPath(id) + '/authenticity';
  const authenticity = useLoad(() => api(authenticityPath, { token }), [authenticityPath, token]);
  const reviewAction = useAction();
  const [requestedReview, setRequestedReview] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [method, setMethod] = useState(preferredMethod === 'balance' ? 'balance' : 'card');
  const action = useAction();
  const recorded = receipt || orders.value?.find(order => order.listing_id === id);
  const review = authenticity.value?.review;
  const reviewBlocked = Boolean((requestedReview || review) && review?.status !== 'passed');
  function requestReview() {
    reviewAction.run(async () => {
      await api(authenticityPath, { token, method: 'POST' });
      setRequestedReview(true);
      authenticity.refresh();
    });
  }
  function decideDemoReview(status) {
    reviewAction.run(async () => {
      await api('/demo/authenticity/' + encodeURIComponent(review.id), { token, method: 'POST', data: { status } });
      authenticity.refresh();
    });
  }
  return <section className="narrow">
    <PageTitle title={recorded ? '購入完了' : '購入手続き'} back={listingPath(id)} backLabel="商品詳細へ" />
    <Pending load={load}>{item => {
      const preview = purchaseAmounts(item.price, user.balance, method);
      const credit = recorded?.credit ?? preview.credit;
      const payment = recorded?.payment ?? preview.payment;
      const limited = method === 'balance' && payment > 10000;
      const inactive = !user.demo && (item.seller_id === user.id || item.sold);
      const balancePreview = recorded || inactive ? undefined : { current: user.balance, remaining: preview.remainingBalance };
      return <div className="stack">
        <div className="panel checkout-item">
          <Art art={listingArt(item)} image={listingImage(item)} />
          <div><h2>{item.title}</h2><strong>{yen(item.price)}</strong></div>
        </div>
        {user.demo && <section className="panel stack" aria-labelledby="demo-shipping-title">
          <div className="line"><h2 id="demo-shipping-title">お届け先</h2><span className="pill gray">デモ用</span></div>
          <p>デモ購入者<br />東京都サンプル区 デモ町 1-2-3</p>
          <p className="muted">架空のお届け先です。住所の入力は不要です。</p>
        </section>}
        <AuthenticityCheckout gate={authenticity} action={reviewAction} requested={requestedReview}
          inactive={Boolean(recorded || inactive)} demo={user.demo} onRequest={requestReview} onDecision={decideDemoReview} />
        <div className="panel stack">
          <div className="line"><h2>支払い内訳</h2><span className="pill gray">{user.demo ? 'デモ購入' : '模擬決済'}</span></div>
          {!recorded && !inactive && <fieldset className="payment-methods" disabled={action.pending}>
            <legend>支払い方法を選ぶ</legend>
            <label><input type="radio" name="method" checked={method === 'card'} onChange={() => setMethod('card')} /> カードで全額支払う</label>
            <label><input type="radio" name="method" checked={method === 'balance'} onChange={() => setMethod('balance')} /> 下取り残高を使う</label>
          </fieldset>}
          <div className="checkout-box">{moneyRows(credit + payment, credit, payment, balancePreview)}</div>
          {recorded
            ? <>
                <Note>購入を記録しました。下取り残高は {yen(user.balance)} です。</Note>
                <div className="actions">
                  <LinkButton variant="secondary" href="/account">購入履歴へ</LinkButton>
                  {credit > 0 ? <LinkButton variant="ghost" href={balanceEntryPath('use', id)}>使った残高の明細</LinkButton>
                    : <LinkButton variant="ghost" href="/account/balance">残高履歴を見る</LinkButton>}
                </div>
              </>
            : inactive
              ? <Note error>{item.sold ? 'この商品は売り切れました。' : '自分の出品は購入できません。'}</Note>
              : <>
                {limited && <Note error>残高充当後の不足額は、1回10,000円までです。</Note>}
                <Note error>{action.error}</Note>
                <Button disabled={orders.pending || action.pending || reviewAction.pending || reviewBlocked || limited} onClick={() => action.run(async () => {
                  try { setReceipt(await api(listingPath(id) + '/buy', { token, method: 'POST', data: { method, credit, payment } })); }
                  catch (error) {
                    if (error.status === 409) {
                      load.refresh();
                      authenticity.refresh();
                    }
                    throw error;
                  }
                  finally { await refreshUser().catch(() => {}); }
                })}>{method === 'balance' ? '残高を使って購入する' : 'カードで購入する'}</Button>
              </>}
        </div>
        {!recorded && !inactive && (
          <aside className="panel checkout-trade">
            <div><h2>トレカの下取り残高を使う</h2><p>手持ちのカードを査定し、下取り成立後にこの購入へ戻れます。</p></div>
            <LinkButton href={'/trades/new' + tradePaths(id)} variant="secondary">手持ちのトレカを下取り</LinkButton>
          </aside>
        )}
      </div>;
    }}</Pending>
  </section>;
}

export function Account({ user, token, signOut, restartDemo }) {
  const load = useLoad(() => api('/orders', { token }), [token]);
  const favorites = useFavorites(user, token);
  const action = useAction();
  function confirmRestart() {
    if (window.confirm('このデモの査定・出品・メッセージ・購入履歴や残高を消して、最初から試しますか？')) {
      action.run(restartDemo);
    }
  }
  return <section className="narrow stack">
    <PageTitle title="アカウント" />
    <div className="panel line"><span>{user.name}</span><strong>購入残高 {yen(user.balance)}</strong>
      <LinkButton variant="secondary" href="/account/balance">残高履歴を見る</LinkButton>
      <Button variant="secondary" disabled={action.pending} onClick={() => action.run(signOut)}>ログアウト</Button>
    </div>
    <Note error>{action.error}</Note>
    {user.demo && <section className="panel stack">
      <h2>デモのやり直し</h2>
      <p>このログインで試した内容を消して、新しいデモを始められます。</p>
      <div><Button variant="secondary" disabled={action.pending} onClick={confirmRestart}>最初から試す</Button></div>
    </section>}
    <h2>購入履歴</h2>
    <Pending load={load}>{items => items.length ? <div className="stack">
      {items.map(item => <article className="panel stack" key={item.listing_id}>
        <div><a className="back" href={'#' + listingPath(item.listing_id)}>{item.title}</a><p><small>{tstamp(item.created_at)}</small></p></div>
        {moneyRows(item.credit + item.payment, item.credit, item.payment)}
        <div className="actions">
          <LinkButton variant="ghost" href={checkoutPath(item.listing_id)}>購入記録を見る</LinkButton>
          {item.credit > 0 && <LinkButton variant="ghost" href={balanceEntryPath('use', item.listing_id)}>使った残高の明細</LinkButton>}
        </div>
      </article>)}
    </div> : <p className="empty">購入履歴はまだありません。</p>}</Pending>
    <h2>お気に入り</h2>
    <Note error>{favorites.error}</Note>
    {favorites.pending ? <p role="status">お気に入りを読み込み中…</p> : favorites.entries.size
      ? <ListingGrid items={[...favorites.entries.values()]} favorites={favorites} />
      : <p className="empty">お気に入りの商品はまだありません。</p>}
  </section>;
}
