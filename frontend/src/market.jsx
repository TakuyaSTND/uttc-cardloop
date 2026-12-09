import { useState } from 'react';
import {
  api, apiPending, useLoad, useAction, LinkButton, Button, Note, Pending, PageTitle, Field, Art, yen, jump,
  listingPath, listingImage, dmPath, checkoutPath, tradePaths, photoData, fileTypes, moneyRows, tstamp,
} from './shared';

export function Market() {
  const listings = useLoad(() => api('/listings'), []);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('new');
  return <>
    <section className="hero">
      <div>
        <h1>見つける。<br />ゆずる。つながる。</h1>
        <p>気になる商品を探したり、手持ちの品を出品したりできるフリマ。</p>
        <div className="actions"><LinkButton href="/sell" variant="lime">商品を出品する</LinkButton></div>
      </div>
      <div className="hero-art" aria-hidden="true"><div className="collectible aurora" /><div className="collectible tidal" /></div>
    </section>
    <section aria-labelledby="listings-title">
      <div className="section-head">
        <h2 id="listings-title">商品を探す</h2>
        {!apiPending && <div className="filters">
          <input aria-label="商品名で検索" type="search" placeholder="商品名で検索" value={query} onChange={e => setQuery(e.target.value)} />
          <select aria-label="並び順" value={sort} onChange={e => setSort(e.target.value)}>
            <option value="new">新着順</option><option value="price">価格が安い順</option>
          </select>
          <Button variant="secondary" onClick={listings.refresh} disabled={listings.pending}>更新</Button>
        </div>}
      </div>
      {apiPending ? <div className="empty" role="status">
        <strong>公開APIの接続待ち</strong><p>商品一覧・登録・購入は、APIのデプロイ後に利用できます。</p>
      </div> : <Pending load={listings}>{items => {
        const visible = items.filter(item => item.title.toLowerCase().includes(query.trim().toLowerCase()));
        if (sort === 'price') visible.sort((a, b) => a.price - b.price);
        return visible.length ? <div className="cards">
          {visible.map(item => <a key={item.id} className="listing" href={'#' + listingPath(item.id)}>
            <Art art={item.art} image={listingImage(item)} sold={item.sold} />
            <div className="listing-info">
              <span className="pill gray">{item.condition}</span>
              <h3>{item.title}</h3><strong>{yen(item.price)}</strong>
            </div>
          </a>)}
        </div> : <p className="empty">条件に合う出品がありません。</p>;
      }}</Pending>}
    </section>
    <aside className="panel line trade-promo" aria-label="トレカ下取り">
      <div><h2>トレカの下取り</h2><p className="muted">手持ちのトレカを査定に出し、下取り残高を次の購入に使えます。</p></div>
      <LinkButton href="/trades/new" variant="secondary">トレカを写真査定</LinkButton>
    </aside>
  </>;
}

export function Authentication({ mode, next, signIn }) {
  const register = mode === 'register';
  const action = useAction();
  function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    action.run(async () => {
      signIn(await api('/' + mode, { method: 'POST', data }));
      jump(next);
    });
  }
  const redirect = '?next=' + encodeURIComponent(next);
  return <section className="narrow">
    <PageTitle title={register ? 'アカウントを登録' : 'ログイン'} />
    <form className="panel stack" onSubmit={submit}>
      {register && <Field label="表示名"><input name="name" autoComplete="nickname" maxLength={40} required /></Field>}
      <Field label="メールアドレス"><input name="email" type="email" autoComplete="email" required /></Field>
      <Field label="パスワード" hint={register ? '8文字以上' : undefined}>
        <input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 8 : 1} maxLength={128} />
      </Field>
      <Note error>{action.error}</Note>
      <Button type="submit" disabled={action.pending}>{register ? '登録する' : 'ログイン'}</Button>
      <LinkButton variant="ghost" href={(register ? '/login' : '/register') + redirect}>{register ? 'ログインへ' : '新規登録へ'}</LinkButton>
    </form>
  </section>;
}

export function Sell({ token, settings }) {
  const [description, setDescription] = useState('');
  const [image, setImage] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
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
  return <section className="narrow">
    <PageTitle title="商品を出品" back="/" />
    <form className="panel stack" onSubmit={submit}>
      <Field label="商品名"><input name="title" required maxLength={80} /></Field>
      <Field label="状態"><select name="condition">{settings.conditions.map(value => <option key={value}>{value}</option>)}</select></Field>
      <Field label="希望価格（円）"><input name="price" type="number" inputMode="numeric" min="1" max="1000000" step="1" required /></Field>
      <Field label="出品写真（任意）">
        <input type="file" accept={fileTypes} onChange={event => {
          const file = event.target.files[0];
          setImage('');
          setPhotoBusy(true);
          action.run(async () => {
            try { setImage(await photoData(file)); }
            finally { setPhotoBusy(false); }
          });
        }} />
      </Field>
      {image && <img className="photo-preview" src={image} alt="出品写真のプレビュー" />}
      {settings.gemini ? <div className="stack">
        <small>{settings.geminiMode === 'gemini-vertex' ? 'Gemini Enterprise Agent Platform' : 'Gemini Developer API'}</small>
        <Field label="写真や現物で確認した特徴"><input name="facts" maxLength={700} placeholder="例　素材は布、左下に小さな汚れ" /></Field>
        <div><Button variant="secondary" disabled={action.pending || photoBusy} onClick={draft}>Geminiで説明を下書き</Button></div>
      </div> : <small>説明の自動生成はGeminiの接続設定後に利用できます。</small>}
      <Field label="商品説明"><textarea name="description" required value={description} maxLength={1500} onChange={event => setDescription(event.target.value)} /></Field>
      <Note error>{action.error}</Note>
      <Button type="submit" disabled={action.pending || photoBusy}>出品する</Button>
    </form>
  </section>;
}

export function Listing({ id, user }) {
  const load = useLoad(() => api(listingPath(id)), [id]);
  return <Pending load={load}>{item => <>
    <a className="back" href="#/">← マーケットへ</a>
    <section className="split details">
      <Art art={item.art} title={item.title + 'の商品画像'} image={listingImage(item)} sold={item.sold} />
      <div className="panel stack">
        <div><span className="pill gray">{item.condition}</span><h1>{item.title}</h1><p className="price"><strong>{yen(item.price)}</strong></p></div>
        <p className="desc">{item.description}</p>
        <p className="muted">出品者　{item.seller}</p>
        {user?.id === item.seller_id
          ? <LinkButton href="/inbox" variant="secondary">メッセージを確認</LinkButton>
          : <div className="actions">
              {!item.sold && <LinkButton href={checkoutPath(id)}>購入手続きへ</LinkButton>}
              {item.seller_id !== 'sample-seller' && <LinkButton href={user ? dmPath(id, user.id) : '/login?next=' + encodeURIComponent(listingPath(id))} variant="secondary">出品者にDM</LinkButton>}
            </div>}
      </div>
    </section>
  </>}</Pending>;
}

export function Checkout({ id, user, token, refreshUser }) {
  const load = useLoad(() => api(listingPath(id)), [id]);
  const [receipt, setReceipt] = useState(null);
  const action = useAction();
  return <section className="narrow">
    <PageTitle title={receipt ? '購入完了' : '購入手続き'} back={listingPath(id)} backLabel="商品詳細へ" />
    <Pending load={load}>{item => {
      const credit = receipt?.credit ?? Math.min(user.balance, item.price);
      const payment = receipt?.payment ?? item.price - credit;
      return <div className="panel stack">
        <div className="line"><h2>{item.title}</h2><strong>{yen(item.price)}</strong></div>
        <div className="checkout-box">{moneyRows(item.price, credit, payment)}</div>
        {receipt
          ? <><Note>購入を記録しました。下取り残高は {yen(user.balance)} です。</Note><LinkButton variant="secondary" href="/account">購入履歴へ</LinkButton></>
          : item.seller_id === user.id || item.sold
            ? <Note error>{item.sold ? 'この商品は売り切れました。' : '自分の出品は購入できません。'}</Note>
            : <>
              {payment > 10000 && <Note error>残高充当後の不足額は、1回10,000円までです。下取りで残高を増やすと購入できる場合があります。</Note>}
              <Note error>{action.error}</Note>
              <Button disabled={action.pending || payment > 10000} onClick={() => action.run(async () => {
                try { setReceipt(await api(listingPath(id) + '/buy', { token, method: 'POST', data: { credit, payment } })); }
                catch (error) { if (error.status === 409) load.refresh(); throw error; }
                finally { await refreshUser().catch(() => {}); }
              })}>{credit > 0 ? '残高を充当して購入' : '模擬決済で購入'}</Button>
              <LinkButton href={'/trades/new' + tradePaths(id)} variant="secondary">手持ちのトレカを下取り</LinkButton>
            </>}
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
