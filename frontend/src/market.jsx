import { useState } from 'react';
import {
  api, apiPending, useLoad, useAction, LinkButton, Button, Note, Pending, PageTitle, Field, Art, yen, jump,
  listingPath, listingImage, dmPath, checkoutPath, tradePaths, photoData, PhotoChoice, moneyRows, tstamp,
} from './shared';

const categories = { cards: 'トレカ', accessories: '装飾品', other: 'その他' };
const sampleCatalog = [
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

const marketItems = () => apiPending ? Promise.resolve(sampleCatalog) : api('/listings');
const marketItem = id => {
  if (!apiPending) return api(listingPath(id));
  const item = sampleCatalog.find(sample => sample.id === id);
  return item ? Promise.resolve(item) : Promise.reject(new Error('表示例の商品が見つかりません。'));
};

function ListingGrid({ items }) {
  if (!items.length) return <p className="empty">条件に合う出品がありません。</p>;
  return <div className="cards">
    {items.map(item => <a key={item.id} className="listing" href={'#' + listingPath(item.id)}>
      <div className="listing-visual">
        <Art art={listingArt(item)} image={listingImage(item)} sold={item.sold} />
        <strong className="listing-price">{yen(item.price)}</strong>
      </div>
      <div className="listing-info">
        <h3>{item.title}</h3>
        <p>{item.condition}{item.seller_id === 'sample-seller' && <span className="sample-label">サンプル</span>}</p>
      </div>
    </a>)}
  </div>;
}

export function Market() {
  const listings = useLoad(marketItems, []);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState('new');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const keyword = searchText(query);
  return <>
    <div className="market-tools">
      <div className="market-search">
        <span className="ui-icon i-search" aria-hidden="true" />
        <input aria-label="商品名で検索" type="search" placeholder="商品名で検索" value={query} onChange={e => setQuery(e.target.value)} />
      </div>
      <a className="market-trade" href="#/trades/new">
        <span className="ui-icon i-trade" aria-hidden="true" />
        <span>トレカ下取り</span>
        <span className="market-trade-arrow" aria-hidden="true">›</span>
      </a>
    </div>
    <div className="market-categories" role="group" aria-label="商品カテゴリ">
      {Object.entries({ '': 'すべて', ...categories }).map(([key, label]) =>
        <button key={key} type="button" aria-pressed={category === key} onClick={() => setCategory(key)}>{label}</button>
      )}
    </div>
    <section className="market-feed" aria-labelledby="listings-title">
      <div className="feed-heading">
        <h1 id="listings-title">{keyword ? '検索結果' : '商品一覧'}</h1>
        <div className="filters">
          <Button variant={onlyAvailable ? 'filter-chip selected' : 'filter-chip'} aria-pressed={onlyAvailable} onClick={() => setOnlyAvailable(value => !value)}>販売中のみ</Button>
          <select aria-label="並び順" value={sort} onChange={e => setSort(e.target.value)}>
            <option value="new">新着順</option><option value="price">価格が安い順</option>
          </select>
        </div>
      </div>
      {apiPending && <p className="preview-banner" role="status"><strong>画面プレビュー</strong>　公開APIの接続待ち。以下は表示例です。</p>}
      <Pending load={listings}>{items => {
        const visible = items.filter(item => (!onlyAvailable || !item.sold)
          && (!category || listingCategory(item) === category)
          && searchText(item.title).includes(keyword));
        if (sort === 'price') visible.sort((a, b) => a.price - b.price);
        return <ListingGrid items={visible} />;
      }}</Pending>
    </section>
  </>;
}

export function Authentication({ mode, next, signIn, demoLogin, loading }) {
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
  const redirect = '?next=' + encodeURIComponent(next);
  const prefill = register ? undefined : demoLogin;
  return <section className="narrow">
    <PageTitle title={register ? 'アカウントを登録' : 'ログイン'} />
    {!register && loading ? <p role="status">ログイン画面を準備中…</p> : <form className="panel stack" onSubmit={submit}>
      {prefill && <p className="note">デモ用の情報でサンプル査定を試せます。ご自身のアカウントで使う場合は入力欄を書き換えてください。</p>}
      {register && <Field label="表示名"><input name="name" autoComplete="nickname" maxLength={40} required /></Field>}
      <Field label="メールアドレス"><input name="email" type="email" autoComplete="email" defaultValue={prefill?.email} required /></Field>
      <Field label="パスワード" hint={register ? '8文字以上' : undefined}>
        <input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} defaultValue={prefill?.password} required minLength={register ? 8 : 1} maxLength={128} />
      </Field>
      <Note error>{action.error}</Note>
      <Button type="submit" disabled={action.pending}>{register ? '登録する' : 'ログイン'}</Button>
      <LinkButton variant="ghost" href={(register ? '/login' : '/register') + redirect}>{register ? 'ログインへ' : '新規登録へ'}</LinkButton>
    </form>}
  </section>;
}

export function Sell({ token, settings }) {
  const [description, setDescription] = useState('');
  const [image, setImage] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoKey, setPhotoKey] = useState(0);
  const action = useAction();
  function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    action.run(async () => {
      const result = await api('/listings', { token, method: 'POST', data: { ...data, price: Number(data.price), image } });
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
  function addPhoto(file) {
    if (!file) return;
    setPhotoBusy(true);
    action.run(async () => {
      try { setImage(await photoData(file)); }
      finally { setPhotoBusy(false); }
    });
  }
  return <section className="narrow">
    <PageTitle title="商品を出品" back="/" />
    <form className="stack" onSubmit={submit}>
      <section className="panel stack photo-panel">
        <h2>商品写真</h2>
        <div className="photo-slot">
          {image
            ? <img src={image} alt="出品写真のプレビュー" />
            : <span className="ui-icon i-camera" aria-hidden="true" />}
        </div>
        <PhotoChoice key={photoKey} label="出品写真（任意）" hint="商品全体が写る明るい写真を選んでください。"
          disabled={action.pending} onChoose={addPhoto} />
        {photoBusy && <p role="status">プレビューを準備中…</p>}
        {image && <div><Button variant="ghost" disabled={action.pending} onClick={() => { setImage(''); setPhotoKey(value => value + 1); }}>写真を外す</Button></div>}
      </section>
      <section className="panel stack">
        <h2>商品情報</h2>
        <Field label="商品名"><input name="title" required maxLength={80} /></Field>
        <Field label="カテゴリ（任意）"><select name="category">
          <option value="">指定なし</option>
          {Object.entries(categories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></Field>
        <Field label="状態"><select name="condition">{settings.conditions.map(value => <option key={value}>{value}</option>)}</select></Field>
        {settings.gemini && <details className="draft-tool">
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

export function Listing({ id, user }) {
  const load = useLoad(() => marketItem(id), [id]);
  return <Pending load={load}>{item => <>
    <a className="back" href="#/">← マーケットへ</a>
    {apiPending && <p className="preview-banner" role="status"><strong>画面プレビュー</strong>　この商品は表示例です。</p>}
    <section className="split details">
      <Art art={listingArt(item)} title={item.title + 'の商品画像'} image={listingImage(item)} sold={item.sold} />
      <div className="item-body">
        <section className="panel stack item-summary">
          <div className="item-heading">
            <h1>{item.title}</h1>
            <p className="item-price">{yen(item.price)}</p>
          </div>
          <dl className="item-facts">
            <div><dt>商品の状態</dt><dd><span className="pill gray">{item.condition}</span></dd></div>
            <div><dt>出品者</dt><dd><span className="avatar" aria-hidden="true">{Array.from(item.seller)[0]}</span>{item.seller}</dd></div>
          </dl>
          <div className="item-actions">
            {apiPending ? <Note>公開APIへの接続後に購入・DMが使えます。</Note>
              : user?.id === item.seller_id
                ? <LinkButton href="/inbox" variant="secondary">メッセージを確認</LinkButton>
                : <>
                    {!user?.demo && item.seller_id !== 'sample-seller' && <LinkButton href={user ? dmPath(id, user.id) : '/login?next=' + encodeURIComponent(listingPath(id))} variant="secondary">出品者にDM</LinkButton>}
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
  const [receipt, setReceipt] = useState(null);
  const [method, setMethod] = useState(preferredMethod === 'balance' ? 'balance' : 'card');
  const action = useAction();
  const recorded = receipt || orders.value?.find(order => order.listing_id === id);
  return <section className="narrow">
    <PageTitle title={recorded ? '購入完了' : '購入手続き'} back={listingPath(id)} backLabel="商品詳細へ" />
    <Pending load={load}>{item => {
      const credit = recorded?.credit ?? (method === 'balance' ? Math.min(user.balance, item.price) : 0);
      const payment = recorded?.payment ?? item.price - credit;
      const limited = method === 'balance' && payment > 10000;
      const inactive = !user.demo && (item.seller_id === user.id || item.sold);
      return <div className="stack">
        <div className="panel checkout-item">
          <Art art={listingArt(item)} image={listingImage(item)} />
          <div><h2>{item.title}</h2><strong>{yen(item.price)}</strong></div>
        </div>
        <div className="panel stack">
          <div className="line"><h2>支払い内訳</h2><span className="pill gray">{user.demo ? 'デモ購入' : '模擬決済'}</span></div>
          {!recorded && !inactive && <fieldset className="payment-methods" disabled={action.pending}>
            <legend>支払い方法を選ぶ</legend>
            <label><input type="radio" name="method" checked={method === 'card'} onChange={() => setMethod('card')} /> カードで全額支払う</label>
            <label><input type="radio" name="method" checked={method === 'balance'} onChange={() => setMethod('balance')} /> 下取り残高を使う</label>
          </fieldset>}
          <div className="checkout-box">{moneyRows(item.price, credit, payment)}</div>
          {recorded
            ? <><Note>購入を記録しました。下取り残高は {yen(user.balance)} です。</Note><LinkButton variant="secondary" href="/account">購入履歴へ</LinkButton></>
            : inactive
              ? <Note error>{item.sold ? 'この商品は売り切れました。' : '自分の出品は購入できません。'}</Note>
              : <>
                {limited && <Note error>残高充当後の不足額は、1回10,000円までです。</Note>}
                <Note error>{action.error}</Note>
                <Button disabled={orders.pending || action.pending || limited} onClick={() => action.run(async () => {
                  try { setReceipt(await api(listingPath(id) + '/buy', { token, method: 'POST', data: { method, credit, payment } })); }
                  catch (error) { if (error.status === 409) load.refresh(); throw error; }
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

export function Account({ user, token, signOut }) {
  const load = useLoad(() => api('/orders', { token }), [token]);
  const action = useAction();
  return <section className="narrow stack">
    <PageTitle title="アカウント" />
    <div className="panel line"><span>{user.name}</span><strong>購入残高 {yen(user.balance)}</strong>
      <Button variant="secondary" disabled={action.pending} onClick={() => action.run(signOut)}>ログアウト</Button>
    </div>
    <Note error>{action.error}</Note>
    <h2>購入履歴</h2>
    <Pending load={load}>{items => items.length ? <div className="stack">
      {items.map(item => <article className="panel stack" key={item.listing_id}>
        <div><a className="back" href={'#' + listingPath(item.listing_id)}>{item.title}</a><p><small>{tstamp(item.created_at)}</small></p></div>
        {moneyRows(item.credit + item.payment, item.credit, item.payment)}
      </article>)}
    </div> : <p className="empty">購入履歴はまだありません。</p>}</Pending>
  </section>;
}
