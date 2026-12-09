async (page) => {
  const url = new URL(page.url()).origin + '/';
  const suffix = Date.now().toString(36);
  const password = 'browser-flow-local-password';
  const buyer = page;
  const newPage = async () => (await page.context().browser().newContext()).newPage();
  const seller = await newPage();
  const operator = await newPage();
  const expectVisible = async (locator) => locator.waitFor({ state: 'visible', timeout: 9000 });
  const at = (context, route) => context.goto(url + '#' + route);
  const button = (context, name) => context.getByRole('button', { name, exact: true });
  const link = (context, name) => context.getByRole('link', { name, exact: true });
  const login = async (context, email, secret) => {
    await at(context, '/login');
    await context.getByLabel('メールアドレス').fill(email);
    await context.getByLabel('パスワード').fill(secret);
    await button(context, 'ログイン').click();
  };
  const register = async (context, name) => {
    await at(context, '/register');
    await context.getByLabel('表示名').fill(name + '-' + suffix);
    await context.getByLabel('メールアドレス').fill(name + '-' + suffix + '@cardloop.test');
    await context.getByLabel('パスワード').fill(password);
    await button(context, '登録する').click();
    await expectVisible(context.getByRole('link', { name: 'アカウント、購入残高 ¥0' }));
  };
  const list = async (title, price, upload) => {
    await link(seller, '出品する').click();
    await seller.getByLabel('商品名').fill(title);
    await seller.getByLabel('希望価格（円）').fill(String(price));
    if (upload) await seller.getByLabel('出品写真（任意）').and(seller.locator('input[type=file]')).setInputFiles('frontend/art/pouch.webp');
    if (upload) await expectVisible(seller.getByAltText('出品写真のプレビュー'));
    await seller.getByLabel('商品説明').fill('検証用に出品した商品です。');
    await button(seller, '出品する').click();
    await expectVisible(seller.getByRole('heading', { name: title, exact: true }));
    return new URL(seller.url()).hash;
  };
  const operatorCard = name => operator.getByRole('article')
    .filter({ hasText: 'browser-buyer-' + suffix })
    .filter({ has: operator.getByRole('heading', { name, exact: true }) });
  const setOffer = async (item, amount) => {
    await item.getByLabel('検品後の最終額（円）').fill(String(amount));
    await button(item, '最終額を提示する').click();
    await expectVisible(item.getByText('最終額を提示済み', { exact: true }));
  };
  try {
    await buyer.setViewportSize({ width: 390, height: 844 });
    await seller.setViewportSize({ width: 1280, height: 900 });
    await operator.setViewportSize({ width: 1280, height: 900 });
    await register(seller, 'browser-seller');
    await register(buyer, 'browser-buyer');
    await login(operator, 'operator@cardloop.test', 'cardloop-local-demo');
    await expectVisible(link(operator, '運営画面'));
    const listingTitle = 'ブラウザー検証商品 ' + suffix;
    const hash = await list(listingTitle, 12000, true);

    await at(buyer, '/');
    await button(buyer, '更新').click();
    await buyer.getByLabel('商品名で検索').fill(listingTitle);
    await buyer.getByRole('link', { name: new RegExp(listingTitle) }).click();
    await expectVisible(buyer.getByRole('heading', { name: listingTitle, exact: true }));
    await link(buyer, '出品者にDM').click();
    await buyer.getByLabel('メッセージを入力').fill('右上の角に傷はありますか？');
    await button(buyer, '送信する').click();
    await expectVisible(buyer.getByText('右上の角に傷はありますか？', { exact: true }));
    await link(seller, 'メッセージ').click();
    await seller.getByRole('link', { name: new RegExp(listingTitle) }).click();
    await seller.getByLabel('メッセージを入力').fill('右上に白欠けが一か所あります。');
    await button(seller, '送信する').click();
    await expectVisible(seller.getByText('右上に白欠けが一か所あります。', { exact: true }));
    await button(buyer, '更新').click();
    await expectVisible(buyer.getByText('右上に白欠けが一か所あります。', { exact: true }));

    const ordinaryHash = await list('帆布のポーチ ' + suffix, 2600, false);
    await buyer.goto(url + ordinaryHash);
    await link(buyer, '購入手続きへ').click();
    await expectVisible(buyer.getByText('¥2,600', { exact: true }).first());
    await button(buyer, '模擬決済で購入').click();
    await expectVisible(buyer.getByRole('heading', { name: '購入完了' }));
    await expectVisible(buyer.getByRole('link', { name: 'アカウント、購入残高 ¥0' }));

    await buyer.goto(url + hash);
    await link(buyer, '購入手続きへ').click();
    await expectVisible(buyer.getByRole('alert').filter({ hasText: '10,000円まで' }));
    if (!(await button(buyer, '模擬決済で購入').isDisabled())) throw new Error('Over-limit action enabled');
    await link(buyer, '手持ちのトレカを下取り').click();
    await button(buyer, 'サンプル写真で試す').click();
    await button(buyer, '写真を確認する').click();
    await expectVisible(buyer.getByText('右上の角を、光が反射しない角度から撮影してください。', { exact: true }));
    await button(buyer, 'サンプルの追加写真を使う').click();
    await expectVisible(buyer.getByText('¥3,000 〜 ¥4,500', { exact: true }));
    await button(buyer, '下取りを申し込む').click();
    await button(buyer, '発送を記録する').click();
    await expectVisible(buyer.getByText('運営への発送済み', { exact: true }));

    await link(operator, '運営画面').click();
    await expectVisible(operator.getByRole('heading', { name: '運営の下取り確認' }));
    await link(operatorCard('オーロラの使い'), '案件を開く').click();
    await expectVisible(operator.getByRole('heading', { name: '下取り案件の詳細', exact: true }));
    const buyerItem = operatorCard('オーロラの使い');
    await button(buyerItem, '受取を記録する').click();
    await setOffer(buyerItem, 4000);
    await button(buyer, '再読み込み').click();
    await button(buyer, '¥4,000で同意する').click();
    await expectVisible(buyer.getByText('下取り成立', { exact: true }));
    await expectVisible(buyer.getByRole('link', { name: 'アカウント、購入残高 ¥4,000' }));
    await link(buyer, '購入手続きに戻る').click();
    await expectVisible(buyer.getByText('¥8,000', { exact: true }));
    await button(buyer, '残高を充当して購入').click();
    await expectVisible(buyer.getByRole('heading', { name: '購入完了' }));
    await expectVisible(buyer.getByRole('link', { name: 'アカウント、購入残高 ¥0' }));

    await link(buyer, '下取り').click();
    await link(buyer, '写真査定を始める').click();
    await button(buyer, 'サンプル写真で試す').click();
    await buyer.getByRole('combobox', { name: /サンプルカード/ }).selectOption('other');
    await button(buyer, '写真を確認する').click();
    await button(buyer, 'サンプルの追加写真を使う').click();
    await expectVisible(buyer.getByText('写真だけでは価格の根拠を確かめられないため、発送前に運営が確認します。', { exact: true }));
    await button(buyer, '運営確認を申し込む').click();
    await expectVisible(buyer.getByText('発送前の運営確認待ち', { exact: true }));
    await link(operator, '← 運営の案件一覧へ').click();
    await link(operatorCard('価格表にないカード'), '案件を開く').click();
    const review = operatorCard('価格表にないカード');
    await button(review, '発送を案内する').click();
    await expectVisible(review.getByText('発送待ち', { exact: true }));
    await button(buyer, '再読み込み').click();
    await button(buyer, '発送を記録する').click();
    await expectVisible(buyer.getByText('運営への発送済み', { exact: true }));
    await button(operator, '再読み込み').click();
    await button(review, '受取を記録する').click();
    await setOffer(review, 3300);
    await button(buyer, '再読み込み').click();
    await button(buyer, '同意せず返送する').click();
    await expectVisible(buyer.getByText('返送扱い', { exact: true }));
    await expectVisible(buyer.getByRole('link', { name: 'アカウント、購入残高 ¥0' }));

    await link(buyer, '写真査定を始める').click();
    await buyer.getByLabel('カードの表面').and(buyer.locator('input[type=file]')).setInputFiles('frontend/art/cards.webp');
    await expectVisible(buyer.getByAltText('査定に使用する表面写真', { exact: true }));
    await button(buyer, '写真を確認する').click();
    await expectVisible(buyer.getByRole('heading', { name: '次に撮る写真', exact: true }));
    await buyer.getByLabel('追加写真').and(buyer.locator('input[type=file]')).setInputFiles('frontend/art/cards.webp');
    await expectVisible(buyer.getByAltText('査定に使用する追加写真', { exact: true }));
    await button(buyer, '追加写真を確認する').click();
    await button(buyer, '運営確認を申し込む').click();
    await expectVisible(buyer.getByText('発送前の運営確認待ち', { exact: true }));
    await link(operator, '← 運営の案件一覧へ').click();
    await link(operatorCard('価格表にないカード').filter({ hasText: '発送前の運営確認待ち' }), '案件を開く').click();
    await expectVisible(operator.getByAltText('申込み写真', { exact: true }));
    await expectVisible(operator.getByAltText('追加写真', { exact: true }));

    await buyer.setViewportSize({ width: 390, height: 844 });
    await at(buyer, '/');
    await expectVisible(buyer.getByRole('heading', { name: '商品を探す' }));
    const overflows = await buyer.locator('html').evaluate(element => element.scrollWidth > innerWidth);
    if (overflows) throw new Error('Market overflows the mobile viewport');
    console.log('Verified regular marketplace purchase without trade-ins, registration, two-user DM, buyer/operator split, sample and uploaded photo, human review, acceptance/refusal, checkout, and 390px market.');
  } finally {
    await seller.context().close();
    await operator.context().close();
  }
}
