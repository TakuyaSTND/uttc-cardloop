import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, apiPending, useLoad, useAction, LinkButton, Button, Note, Pending, PageTitle,
  yen, jump, listingPath, dmPath, tstamp } from './shared';
import { Market, Authentication, Sell, Listing, Checkout, Account } from './market';
import { TradeList, BalanceHistory } from './trades';
import { Appraisal, SavedAppraisals, clearAppraisalDrafts } from './assessment';
import { AuthenticityOperations } from './authenticity';
import '../style.css';

const authKey = 'cardloop-session';

function Inbox({ token, user }) {
  const load = useLoad(() => api('/inbox', { token }), [token]);
  return <section className="narrow stack">
    <PageTitle title="メッセージ" />
    {user.demo && <Note>デモの相手は架空の利用者です。このログイン内にだけ会話が表示されます。</Note>}
    <Pending load={load}>{items => items.length ? <div className="stack">
      {items.map(item => <a key={item.listing_id + item.buyer_id} className="panel inbox-link" href={'#' + dmPath(item.listing_id, item.buyer_id)}>
        <div className="line"><strong>{item.title}</strong><small>{tstamp(item.created_at)}</small></div>
        <p>{item.partner}</p><p className="muted desc">{item.body}</p>
      </a>)}
    </div> : <p className="empty">受信したメッセージはありません。商品詳細から出品者にDMを送れます。</p>}</Pending>
    <div><Button variant="secondary" disabled={load.pending} onClick={load.refresh}>更新</Button></div>
  </section>;
}

function Conversation({ id, buyer, user, token }) {
  const listing = listingPath(id);
  const source = id.startsWith('demo-listing-') ? '/demo' + listing : listing;
  const endpoint = user.demo ? '/demo' + listing + '/dm' : listing + '/dm/' + encodeURIComponent(buyer);
  const load = useLoad(() => Promise.all([api(source, { token }), api(endpoint, { token })]), [source, endpoint, token]);
  const action = useAction();
  const [message, setMessage] = useState('');
  function send(event) {
    event.preventDefault();
    action.run(async () => {
      await api(endpoint, { token, method: 'POST', data: { message } });
      setMessage('');
      load.refresh();
    });
  }
  return <section className="narrow stack">
    <PageTitle title="出品についてのDM" back="/inbox" backLabel="メッセージ一覧へ" />
    {user.demo && <Note>架空の相手とのデモです。返信は自動生成された定型文です。</Note>}
    <Pending load={load}>{([listing, messages]) => <>
      <div className="line"><a className="back" href={'#' + listingPath(id)}>{listing.title}</a>
        <Button onClick={load.refresh} variant="secondary">更新</Button></div>
      <div className="panel stack" aria-label="メッセージ履歴" aria-live="polite">
        {messages.length === 0 && <p className="muted">この出品について、出品者に質問できます。</p>}
        {messages.map(item => <article key={item.id} className={'message' + (item.sender_id === user.id ? ' mine' : '')}>
          <small>{item.name} · {tstamp(item.created_at)}</small><p>{item.body}</p>
        </article>)}
      </div>
      <form className="stack" onSubmit={send}>
        <textarea aria-label="メッセージを入力" placeholder="メッセージを入力" required maxLength={1500} value={message} onChange={event => setMessage(event.target.value)} />
        <Note error>{action.error}</Note>
        <Button type="submit" disabled={action.pending || !message.trim()}>送信する</Button>
      </form>
    </>}</Pending>
  </section>;
}

function App() {
  const [route, setRoute] = useState(() => window.location.hash.slice(1) || '/');
  const [token, setToken] = useState(() => sessionStorage.getItem(authKey) || '');
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(Boolean(token));
  const [authError, setAuthError] = useState('');
  const [demoRestartNotice, setDemoRestartNotice] = useState('');
  const settings = useLoad(() => api('/config'), []);
  const authOptions = { demoLogin: settings.value?.demoLogin, loading: settings.pending };
  const [path, search] = route.split('?');
  const params = new URLSearchParams(search);
  const candidate = params.get('next') || '/';
  const pieces = path.split('/').slice(1);
  const [page, id, action, buyer] = pieces;
  const isProtected = ['sell', 'account', 'trades', 'inbox', 'operations', 'demo-operations'].includes(page)
    || ['checkout', 'dm'].includes(action) || (page === 'listings' && id?.startsWith('demo-listing-'));

  useEffect(() => {
    const update = () => {
      const path = window.location.hash.slice(1);
      if (path.startsWith('/') || !path) {
        setRoute(path || '/');
        if (path !== '/trades/new') setDemoRestartNotice('');
        window.scrollTo(0, 0);
        document.getElementById('content')?.focus();
      }
    };
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);

  useEffect(() => {
    let active = true;
    if (!token) {
      setAuthLoading(false);
      return;
    }
    api('/me', { token }).then(value => {
      if (active) { setUser(value); setAuthError(''); }
    }).catch(error => {
      if (!active) return;
      if (error.status === 401) {
        sessionStorage.removeItem(authKey);
        setToken('');
        setUser(null);
      } else setAuthError(error.message);
    }).finally(() => { if (active) setAuthLoading(false); });
    return () => { active = false; };
  }, [token]);

  function signIn(session) {
    sessionStorage.setItem(authKey, session.token);
    setToken(session.token);
    setUser(session.user);
    setAuthError('');
  }

  async function refreshUser() {
    const value = await api('/me', { token });
    if (sessionStorage.getItem(authKey) === token) setUser(value);
  }

  async function signOut() {
    await api('/logout', { token, method: 'POST' }).catch(error => { if (error.status !== 401) throw error; });
    sessionStorage.removeItem(authKey);
    setToken('');
    setUser(null);
    setAuthError('');
    jump('/');
  }

  async function restartDemo() {
    const session = await api('/demo/restart', { token, method: 'POST' }).catch(error => {
      if (error.status !== 401 || !authOptions.demoLogin || sessionStorage.getItem(authKey) !== token) throw error;
      return api('/login', { method: 'POST', data: authOptions.demoLogin });
    });
    const draftsCleared = await clearAppraisalDrafts(user.id).then(() => true, () => false);
    if (sessionStorage.getItem(authKey) !== token) return;
    signIn(session);
    setDemoRestartNotice(draftsCleared ? '新しいデモを開始しました。'
      : '新しいデモを開始しました。このブラウザーの古い撮影下書きは削除できませんでした。');
    jump('/trades/new');
  }

  function show() {
    if (apiPending && page && !(page === 'listings' && id && !action)) return <PageTitle title="公開APIの接続待ち">登録・出品・購入・下取りは、APIのデプロイ後に利用できます。</PageTitle>;
    if (authLoading && isProtected) return <p role="status">ログインを確認中…</p>;
    if (authError && isProtected) return <Note error>{authError + ' ページを再読み込みしてください。'}</Note>;
    if (!user && isProtected) return <Authentication key="protected" mode="login" next={route} signIn={signIn} {...authOptions} />;
    const authNext = candidate.startsWith('/') && !candidate.startsWith('//') ? candidate : '/';
    const nextId = /^[a-zA-Z0-9-]{1,80}$/.test(candidate) ? candidate : '';
    const common = { token, user, refreshUser };
    if (page === 'login' || page === 'register') return <Authentication key={page} mode={page} next={authNext} signIn={signIn} {...authOptions} />;
    if (page === 'listings' && id && action === 'checkout') return <Checkout key={route} id={id} preferredMethod={params.get('method')} {...common} />;
    if (page === 'listings' && id && action === 'dm' && buyer) return <Conversation key={route} id={id} buyer={buyer} {...common} />;
    if (page === 'listings' && id) return <Listing key={route} id={id} {...common} />;
    if (page === 'inbox') return <Inbox {...common} />;
    if (page === 'account' && id === 'balance') return <Pending load={settings}>{value => <BalanceHistory token={token} settings={value} selectedEntry={params.get('entry')} />}</Pending>;
    if (page === 'account') return <Account {...common} signOut={signOut} restartDemo={restartDemo} />;
    if (page === 'sell') return <Pending load={settings}>{value => <Sell {...common} settings={value} />}</Pending>;
    if (page === 'operations' && id === 'authenticity') return user.role === 'operator'
      ? <AuthenticityOperations token={token} />
      : <Note error>運営アカウントでログインしてください。</Note>;
    if (page === 'operations') return user.role === 'operator'
      ? <Pending load={settings}>{value => <TradeList key={route} {...common} operator selectedId={id} settings={value} />}</Pending>
      : <Note error>運営アカウントでログインしてください。</Note>;
    if (page === 'demo-operations') return user.demo
      ? <Pending load={settings}>{value => <TradeList key={route} {...common} operator selectedId={id} settings={value} next={nextId} />}</Pending>
      : <Note error>デモアカウントでログインしてください。</Note>;
    if (page === 'trades') return <Pending load={settings}>{value => {
      if (id === 'new') return <Appraisal key={route} {...common} settings={value} next={nextId} />;
      if (id === 'saved') return <SavedAppraisals key={route} token={token} user={user} settings={value} next={nextId} />;
      return <TradeList key={route} {...common} selectedId={id} settings={value} next={nextId} />;
    }}</Pending>;
    return <Market {...common} />;
  }

  const navigation = ['trades', 'operations', 'demo-operations'].includes(page) ? 'trades'
    : page === 'inbox' || action === 'dm' ? 'inbox'
    : ['account', 'login', 'register'].includes(page) ? 'account' : 'market';
  const detailView = page === 'listings' && id && !action;
  const mobileMenu = [
    ['market', '/', 'マーケット', 'home'],
    ['trades', '/trades', '下取り', 'trade'],
    ['inbox', '/inbox', 'メッセージ', 'chat'],
    ['account', user ? '/account' : '/login', user ? 'アカウント' : 'ログイン', 'person'],
  ];
  return <>
    <a className="skip" href="#content" onClick={event => { event.preventDefault(); document.getElementById('content').focus(); }}>本文へ移動</a>
    <header className="site-header"><div className="head-inner">
      <a className="logo" href="#/" aria-label="Cardloop マーケット"><span className="logo-mark" aria-hidden="true" />Cardloop</a>
      <nav className="desktop-navigation" aria-label="メインメニュー">
        <a href="#/" aria-current={navigation === 'market' ? 'page' : undefined}>マーケット</a>
        <a href="#/trades" aria-current={navigation === 'trades' ? 'page' : undefined}>下取り</a>
        <a href="#/inbox" aria-current={navigation === 'inbox' ? 'page' : undefined}>メッセージ</a>
      </nav>
      <div className="account-menu">
        {user ? <a className="wallet" href="#/account" aria-label={'アカウント、購入残高 ' + yen(user.balance)}>{yen(user.balance)}</a>
          : <LinkButton href="/login" variant="ghost">ログイン</LinkButton>}
        {user?.role === 'operator'
          ? <LinkButton href="/operations" variant="secondary">運営画面</LinkButton>
          : <LinkButton href="/sell">{user?.demo ? 'デモ出品' : '出品する'}</LinkButton>}
      </div>
    </div></header>
    <main id="content" tabIndex="-1" className={'page' + (detailView ? ' detail-page' : '')}>
      {route === '/trades/new' && demoRestartNotice && <p className="note" role="status">{demoRestartNotice}</p>}
      {show()}
    </main>
    <nav className="mobile-navigation" aria-label="モバイルメニュー">
      {mobileMenu.map(([key, href, label, icon]) => (
        <a key={key} href={'#' + href} aria-current={navigation === key ? 'page' : undefined}>
          <span className={'ui-icon i-' + icon} aria-hidden="true" /><span>{label}</span>
        </a>
      ))}
    </nav>
    <footer className="site-footer"><span className="footer-brand">Cardloop</span><span>UTTC ハッカソン用デモ · 発送・検品・支払いは模擬操作</span></footer>
  </>;
}

createRoot(document.getElementById('root')).render(<App />);
