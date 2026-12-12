import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const base = process.env.CARDLOOP_TEST_URL || 'http://127.0.0.1:8787';
const suffix = randomUUID().slice(0, 8);
const password = 'acceptable-demo-password';
const image = 'data:image/webp;base64,' + (await readFile(new URL('../frontend/art/cards.webp', import.meta.url))).toString('base64');

async function call(method, path, { expected = 200, token = '', data } = {}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(base + '/api' + path, {
    method, headers, body: data === undefined ? undefined : JSON.stringify(data),
  });
  const payload = response.status === 204 ? null : await response.json();
  assert.equal(response.status, expected, method + ' ' + path + ': ' + JSON.stringify(payload));
  return payload;
}
const get = (path, token, expected) => call('GET', path, { token, expected });
const post = (path, data, token, expected) => call('POST', path, { token, data, expected });

const register = role => post('/register', { email: role + '-' + suffix + '@cardloop.test', name: role, password }, '', 201);
const balance = async token => (await get('/me', token)).balance;
const findTrade = async (path, token, id) => (await get(path, token)).find(item => item.id === id);
const update = (token, id, action, amount, expected) => post('/trades/' + id + '/action', { action, amount }, token, expected);

async function draft(token, code, options = {}) {
  return post('/estimates', { code, sample: true, sampleCloseup: true, ...options }, token, 201);
}

async function request(token, estimateId) {
  return (await post('/trades', { estimateId }, token, 201)).id;
}

test('public demo completes an isolated appraisal, trade and checkout', async () => {
  const { demoLogin } = await get('/config');
  await post('/register', { ...demoLogin, name: '試験登録' }, '', 409);
  await post('/login', { ...demoLogin, password: 'incorrect-sample-password' }, '', 401);
  const first = await post('/login', demoLogin);
  const second = await post('/login', demoLogin);
  try {
    assert.notEqual(first.user.id, second.user.id);
    assert.notEqual(first.token, second.token);
    for (const session of [first, second]) {
      const profile = await get('/me', session.token);
      assert.equal(profile.id, session.user.id);
      assert.equal(profile.role, 'member');
      assert.equal(profile.demo, true);
      assert.equal(profile.balance, 0);
    }
    const detected = await post('/cards/detect', { sample: true }, first.token);
    assert.equal(detected.mode, 'demo');
    assert.ok(detected.cards.length >= 2);
    assert.notEqual(detected.cards[0].left, detected.cards[1].left);
    await post('/cards/detect', { photo: image }, first.token, 403);
    const initial = await draft(first.token, 'aurora', { sampleCloseup: false });
    assert.equal(initial.result.route, 'more_photo');
    const saveKey = randomUUID();
    const sample = { saveKey, sourceListing: 'sample-aurora', identifier: '検出したオーロラ' };
    const estimate = await draft(first.token, 'aurora', sample);
    assert.equal(estimate.result.mode, 'demo');
    assert.equal(estimate.result.route, 'estimate');
    assert.ok(estimate.id);
    assert.equal((await draft(first.token, 'aurora', sample)).id, estimate.id);
    const saved = await get('/estimates', first.token);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].result.identifier, sample.identifier);
    const replacement = await draft(first.token, 'aurora', { replaceID: estimate.id, identifier: sample.identifier });
    assert.equal(replacement.id, estimate.id);
    for (const path of ['/trades', '/inbox', '/orders', '/estimates']) {
      assert.deepEqual(await get(path, second.token), []);
    }
    await post('/listings/sample-aurora/favorite', { saved: true }, first.token, 204);
    assert.deepEqual((await get('/favorites', first.token)).map(item => item.id), ['sample-aurora']);
    assert.deepEqual(await get('/favorites', second.token), []);
    await post('/listings/sample-aurora/favorite', { saved: false }, first.token, 204);
    assert.deepEqual(await get('/favorites', first.token), []);
    await post('/estimates', { code: 'aurora', sample: true, photo: image }, first.token, 403);
    await post('/listings', {}, first.token, 403);
    await post('/listings/sample-pouch/dm/' + first.user.id, {}, first.token, 403);
    await get('/operations/trades', first.token, 403);
    const id = await request(first.token, estimate.id);
    await post('/trades', { estimateId: id }, second.token, 404);
    assert.equal(await request(first.token, id), id);
    await update(first.token, id, 'ship');
    await update(first.token, id, 'receive');
    await update(first.token, id, 'offer', 4000);
    await Promise.all([update(first.token, id, 'accept', 4000), update(first.token, id, 'accept', 4000)]);
    assert.equal(await balance(first.token), 4000);
    assert.equal(await balance(second.token), 0);
    assert.equal((await get('/trades', first.token))[0].source_listing, 'sample-aurora');
    await update(second.token, id, 'accept', 4000, 404);

    const sale = await get('/listings/sample-aurora');
    const buy = { method: 'balance', credit: 4000, payment: 8000 };
    const orders = await Promise.all([post('/listings/sample-aurora/buy', buy, first.token), post('/listings/sample-aurora/buy', buy, first.token)]);
    assert.deepEqual(orders[0], orders[1]);
    assert.equal(await balance(first.token), 0);
    assert.equal((await get('/orders', first.token)).length, 1);
    assert.deepEqual(await get('/orders', second.token), []);
    assert.equal((await get('/listings/sample-aurora')).sold, sale.sold);

    const declined = await draft(first.token, 'tidal');
    const declinedID = await request(first.token, declined.id);
    await update(first.token, declinedID, 'ship');
    await update(first.token, declinedID, 'receive');
    await update(first.token, declinedID, 'offer', 3000);
    assert.equal((await update(first.token, declinedID, 'decline')).status, 'returned');
    assert.equal(await balance(first.token), 0);
  } finally {
    await post('/logout', {}, first.token, 204);
    assert.equal((await get('/me', second.token)).id, second.user.id);
    await post('/logout', {}, second.token, 204);
  }
  await get('/me', first.token, 401);
  await get('/me', second.token, 401);
});

test('demo listing and messages stay in the issuing session', async () => {
  const { demoLogin } = await get('/config');
  const first = await post('/login', demoLogin);
  const second = await post('/login', demoLogin);
  const member = await register('demo-isolation-member');
  try {
    const title = 'デモ限定の子猫カード';
    const requested = await post('/demo/listings', {
      title, condition: '未使用に近い', description: 'このデモ内だけで使う商品', price: 1200,
      category: 'cards', images: [image, image],
    }, first.token, 201);
    const path = '/demo/listings/' + requested.id;
    const owned = await get(path, first.token);
    assert.equal(owned.title, title);
    assert.equal(owned.seller_id, first.user.id);
    assert.equal(owned.image_count, 2);
    assert.deepEqual(owned.demo_images, [image, image]);
    assert.equal((await get('/demo/listings', first.token))[0].id, requested.id);
    assert.deepEqual(await get('/demo/listings', second.token), []);
    assert.ok((await get('/listings')).every(item => item.id !== requested.id));
    await get('/listings/' + requested.id, '', 404);
    await get(path, '', 401);
    await get(path, second.token, 404);
    await get(path, member.token, 403);
    await get(path + '/dm', second.token, 404);
    await get(path + '/dm', member.token, 403);
    const thread = await get(path + '/dm', first.token);
    assert.equal(thread.length, 1);
    assert.equal(thread[0].name, 'サンプル購入者');
    await post(path + '/dm', { message: 'きれいなカードです。' }, first.token, 204);
    const replied = await get(path + '/dm', first.token);
    assert.equal(replied.length, 3);
    assert.equal(replied[1].sender_id, first.user.id);
    assert.match(replied[2].body, /デモ用の自動返信/);
    const sample = '/demo/listings/sample-aurora/dm';
    await post(sample, { message: 'カードの角の状態を教えてください。' }, first.token, 204);
    assert.equal((await get(sample, first.token)).length, 2);
    assert.deepEqual(await get(sample, second.token), []);
    assert.deepEqual(await get('/inbox', second.token), []);
    assert.deepEqual(await get('/inbox', member.token), []);
    assert.equal((await get('/inbox', first.token)).length, 2);
  } finally {
    await post('/logout', {}, first.token, 204);
    await post('/logout', {}, second.token, 204);
  }
});

test('optional mock authenticity is isolated and checkout waits for a passed review', async () => {
  const { demoLogin } = await get('/config');
  const first = await post('/login', demoLogin);
  const second = await post('/login', demoLogin);
  const optsOut = await post('/login', demoLogin);
  const seller = await register('authenticity-seller');
  const buyer = await register('authenticity-buyer');
  const operator = await post('/login', {
    email: process.env.DEMO_OPERATOR_EMAIL || 'operator@cardloop.test',
    password: process.env.DEMO_OPERATOR_PASSWORD || 'cardloop-local-demo',
  });
  const sample = '/listings/sample-aurora';
  const buy = { method: 'card', credit: 0, payment: 12000 };
  try {
    assert.deepEqual(await get(sample + '/authenticity', first.token), { eligible: true, simulated: true, review: null });
    assert.equal((await get('/listings/sample-tidal/authenticity', first.token)).eligible, false);
    await post('/listings/sample-tidal/authenticity', {}, first.token, 409);
    const firstReview = await post(sample + '/authenticity', {}, first.token);
    assert.equal(firstReview.status, 'pending');
    assert.equal((await post(sample + '/authenticity', {}, first.token)).id, firstReview.id);
    assert.equal((await get(sample + '/authenticity', second.token)).review, null);
    await post('/demo/authenticity/' + firstReview.id, { status: 'passed' }, second.token, 404);
    await post(sample + '/buy', buy, first.token, 409);
    assert.deepEqual(await get('/orders', first.token), []);
    assert.equal((await post(sample + '/buy', buy, optsOut.token)).listing_id, 'sample-aurora');
    const secondReview = await post(sample + '/authenticity', {}, second.token);
    await post('/demo/authenticity/' + secondReview.id, { status: 'failed' }, second.token);
    await post(sample + '/buy', buy, second.token, 409);
    await post('/demo/authenticity/' + secondReview.id, { status: 'passed' }, second.token, 404);
    await post('/demo/authenticity/' + firstReview.id, { status: 'passed' }, first.token);
    assert.equal((await get(sample + '/authenticity', first.token)).review.status, 'passed');
    assert.equal((await post(sample + '/buy', buy, first.token)).listing_id, 'sample-aurora');

    const item = await post('/listings', {
      title: '模擬真贋確認専用のトレカ', description: '通常会員の模擬確認', condition: '未使用に近い', price: 12000, category: 'cards',
    }, seller.token, 201);
    const memberPath = '/listings/' + item.id;
    const memberReview = await post(memberPath + '/authenticity', {}, buyer.token);
    assert.equal(memberReview.status, 'pending');
    await post(memberPath + '/buy', buy, buyer.token, 409);
    await get('/operations/authenticity', buyer.token, 403);
    await get('/operations/authenticity', first.token, 403);
    await post('/demo/authenticity/' + memberReview.id, { status: 'passed' }, first.token, 404);
    const queue = await get('/operations/authenticity', operator.token);
    assert.ok(queue.some(item => item.id === memberReview.id));
    assert.ok(queue.every(item => item.id !== firstReview.id && item.id !== secondReview.id));
    await post('/operations/authenticity/' + memberReview.id, { status: 'passed' }, operator.token);
    assert.equal((await post(memberPath + '/buy', buy, buyer.token)).listing_id, item.id);
    const completed = await get(memberPath + '/authenticity', buyer.token);
    assert.equal(completed.simulated, true);
    assert.equal(completed.review.status, 'passed');
  } finally {
    await post('/logout', {}, first.token, 204);
    await post('/logout', {}, second.token, 204);
    await post('/logout', {}, optsOut.token, 204);
  }
});

test('Cardloop API acceptance', async t => {
  const seller = await register('seller');
  const buyer = await register('buyer');
  const outsider = await register('outsider');
  const sellerLogin = await post('/login', { email: 'seller-' + suffix + '@cardloop.test', password });
  const operator = await post('/login', {
    email: process.env.DEMO_OPERATOR_EMAIL || 'operator@cardloop.test',
    password: process.env.DEMO_OPERATOR_PASSWORD || 'cardloop-local-demo',
  });
  const sellerToken = sellerLogin.token;
  const buyerToken = buyer.token;
  const operatorToken = operator.token;
  const outsiderToken = outsider.token;
  assert.equal(sellerLogin.user.id, seller.user.id);
  assert.equal(operator.user.role, 'operator');

  const list = async (title, price, withPhoto = false) => (await post('/listings', {
    title: title + ' ' + suffix, price, condition: '目立った傷なし', description: '検証用カード',
    ...(withPhoto ? { image } : {}),
  }, sellerToken, 201)).id;

  await t.test('registration, login, fresh API session, listing photo', async () => {
    await post('/register', { email: 'seller-' + suffix + '@cardloop.test', name: 'duplicate', password }, '', 409);
    await post('/login', { email: 'seller-' + suffix + '@cardloop.test', password: 'wrong-password' }, '', 401);
    const id = await list('試験出品', 3000, true);
    const detail = await get('/listings/' + id);
    assert.equal(detail.price, 3000);
    assert.equal(detail.has_image, true);
    assert.equal(detail.image_count, 1);
    assert.equal((await fetch(base + '/api/listings/' + id + '/image')).headers.get('content-type'), 'image/webp');
    assert.ok((await get('/listings')).some(item => item.id === id));
    await post('/logout', {}, seller.token, 204);
    await get('/me', seller.token, 401);
  });

  await t.test('three listing photos and favorites are attached to the right listing and account', async () => {
    const payload = {
      title: '複数写真 ' + suffix, price: 3000, condition: '目立った傷なし', description: '真鍮と四隅の写真を使った試験',
    };
    const secondary = 'data:image/webp;base64,' + (await readFile(new URL('../frontend/art/twist.webp', import.meta.url))).toString('base64');
    const third = 'data:image/webp;base64,' + (await readFile(new URL('../frontend/art/leaf.webp', import.meta.url))).toString('base64');
    await post('/listings', { ...payload, images: [image, 'invalid', third] }, sellerToken, 400);
    await post('/listings', { ...payload, images: [image, secondary, third, image] }, sellerToken, 400);
    const { id } = await post('/listings', { ...payload, images: [image, secondary, third] }, sellerToken, 201);
    const path = '/listings/' + id;
    const detail = await get(path);
    assert.equal(detail.image_count, 3);
    assert.ok((await get('/listings')).some(item => item.id === id && item.image_count === 3));
    for (const [suffix, payload] of [['/image', image], ['/images/2', secondary], ['/images/3', third]]) {
      const response = await fetch(base + '/api' + path + suffix);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'image/webp');
      assert.equal(Buffer.from(await response.arrayBuffer()).toString('base64'), payload.split(',')[1]);
    }
    await get(path + '/images/4', '', 404);
    await Promise.all([
      post(path + '/favorite', { saved: true }, buyerToken, 204),
      post(path + '/favorite', { saved: true }, buyerToken, 204),
    ]);
    const favoriteIds = async token => (await get('/favorites', token)).map(item => item.id);
    assert.deepEqual(await favoriteIds(buyerToken), [id]);
    assert.deepEqual(await favoriteIds(outsiderToken), []);
    const session = await post('/login', { email: 'buyer-' + suffix + '@cardloop.test', password });
    assert.deepEqual(await favoriteIds(session.token), [id]);
    await post(path + '/favorite', { saved: false }, session.token, 204);
    assert.deepEqual(await favoriteIds(buyerToken), []);
  });

  await t.test('buyer-to-seller DM and reply, isolated from another member', async () => {
    const id = await list('DM確認', 3200);
    const path = '/listings/' + id + '/dm/' + buyer.user.id;
    await post(path, { message: 'カードの角に傷はありますか？' }, buyerToken, 204);
    assert.ok((await get('/inbox', sellerToken)).some(thread => thread.listing_id === id));
    await get(path, outsiderToken, 403);
    await post(path, { message: '右上に小さな白欠けがあります。' }, sellerToken, 204);
    assert.deepEqual((await get(path, buyerToken)).map(message => message.sender_id), [buyer.user.id, seller.user.id]);
  });

  await t.test('ordinary products can be bought with zero trade-in history or balance', async () => {
    const id = await list('帆布ポーチ', 2600);
    assert.equal((await get('/trades', outsiderToken)).length, 0);
    assert.equal(await balance(outsiderToken), 0);
    const receipt = await post('/listings/' + id + '/buy', { credit: 0, payment: 2600 }, outsiderToken);
    assert.equal(receipt.credit, 0);
    assert.equal(receipt.payment, 2600);
    assert.equal((await get('/listings/' + id)).sold, true);
  });

  await t.test('missing detail requests photo, no-price card requires pre-shipment operator review', async () => {
    const initial = await draft(buyerToken, 'aurora', { sampleCloseup: false });
    assert.equal(initial.result.route, 'more_photo');
    assert.equal(initial.id, '');
    assert.ok(initial.result.nextPhoto.includes('右上'));
    assert.equal(initial.range, null);
    await requestTradeRejected(buyerToken, initial.id);
    const estimate = await draft(buyerToken, 'other');
    assert.equal(estimate.result.route, 'operator_review');
    assert.equal(estimate.range, null);
    await requestTradeRejected(outsiderToken, estimate.id);
    const id = await request(buyerToken, estimate.id);
    assert.equal(await request(buyerToken, estimate.id), id);
    assert.equal((await findTrade('/trades', buyerToken, id)).status, 'review');
    assert.equal(await findTrade('/trades', operatorToken, id), undefined);
    assert.equal((await findTrade('/operations/trades', operatorToken, id)).status, 'review');
    await get('/operations/trades', buyerToken, 403);
    await update(buyerToken, id, 'ship', undefined, 409);
    await update(buyerToken, id, 'authorize', undefined, 403);
    assert.equal((await update(operatorToken, id, 'authorize')).status, 'requested');
    assert.equal((await update(buyerToken, id, 'ship')).status, 'shipped');
    await update(buyerToken, id, 'receive', undefined, 403);
    assert.equal((await update(operatorToken, id, 'receive')).status, 'received');
    assert.equal((await update(operatorToken, id, 'reject')).status, 'returned');
    assert.equal(await balance(buyerToken), 0);
  });

  await t.test('refusal after receipt returns the card without balance', async () => {
    const estimate = await draft(buyerToken, 'aurora');
    assert.equal(estimate.result.mode, 'demo');
    assert.deepEqual(estimate.range, [3000, 4500]);
    const id = await request(buyerToken, estimate.id);
    await update(buyerToken, id, 'ship');
    await update(operatorToken, id, 'receive');
    await update(operatorToken, id, 'offer', 4000);
    assert.equal((await update(buyerToken, id, 'decline')).status, 'returned');
    assert.equal((await update(buyerToken, id, 'decline')).status, 'returned');
    assert.equal(await balance(buyerToken), 0);
  });

  await t.test('no Agent Platform configured: real photos stay in manual review and protected', async t => {
    if ((await get('/config')).gemini) {
      t.skip('The offline case requires Agent Platform to be unset.');
      return;
    }
    const first = await post('/estimates',{ code: 'other', photo: image }, outsiderToken, 201);
    assert.equal(first.result.mode, 'manual');
    assert.equal(first.result.route, 'more_photo');
    const next = await post('/estimates',{ code: 'other', photo: image, extraPhoto: image }, outsiderToken, 201);
    assert.equal(next.result.route, 'operator_review');
    assert.equal(next.range, null);
    const id = await request(outsiderToken, next.id);
    const route = '/api/trades/' + id + '/image?view=extra';
    const imageAccess = token => fetch(base + route, { headers: { Authorization: 'Bearer ' + token } });
    assert.equal((await imageAccess(buyerToken)).status, 404);
    assert.equal((await imageAccess(operatorToken)).headers.get('content-type'), 'image/webp');
    assert.equal((await update(operatorToken, id, 'reject')).status, 'cancelled');
  });

  await t.test('double acceptance credits once and receipt plus purchase retry debit once', async () => {
    const id = await request(buyerToken, (await draft(buyerToken, 'aurora')).id);
    await update(buyerToken, id, 'ship');
    await update(operatorToken, id, 'receive');
    await update(operatorToken, id, 'offer', 4000);
    await update(buyerToken, id, 'accept', 4500, 409);
    assert.equal(await balance(buyerToken), 0);
    const approvals = await Promise.all([
      update(buyerToken, id, 'accept', 4000), update(buyerToken, id, 'accept', 4000),
    ]);
    assert.ok(approvals.every(item => item.status === 'completed'));
    assert.equal(await balance(buyerToken), 4000);
    const above = await list('上限を超える', 14001);
    await post('/listings/' + above + '/buy', { credit: 4000, payment: 10001 }, buyerToken, 409);
    assert.equal((await get('/listings/' + above)).sold, false);
    assert.equal(await balance(buyerToken), 4000);
    const id12000 = await list('12,000円のカード', 12000);
    await post('/listings/' + id12000 + '/buy', { credit: 3999, payment: 8001 }, buyerToken, 409);
    assert.equal(await balance(buyerToken), 4000);
    const purchases = await Promise.all([
      post('/listings/' + id12000 + '/buy', { credit: 4000, payment: 8000 }, buyerToken),
      post('/listings/' + id12000 + '/buy', { credit: 4000, payment: 8000 }, buyerToken),
    ]);
    assert.deepEqual(purchases[0], purchases[1]);
    assert.equal(purchases[0].payment, 8000);
    assert.equal(await balance(buyerToken), 0);
    await post('/listings/' + id12000 + '/buy', { credit: 0, payment: 12000 }, outsiderToken, 409);
    assert.equal((await get('/orders', buyerToken)).length, 1);
  });

  await t.test('exact 10,000 yen shortfall with residual balance allowed; over limit rolls back', async () => {
    const id = await request(buyerToken, (await draft(buyerToken, 'aurora')).id);
    await update(buyerToken, id, 'ship');
    await update(operatorToken, id, 'receive');
    await update(operatorToken, id, 'offer', 4000);
    await update(buyerToken, id, 'accept', 4000);
    const over = await list('不足額10,001円', 14001);
    await post('/listings/' + over + '/buy', { credit: 4000, payment: 10001 }, buyerToken, 409);
    assert.equal(await balance(buyerToken), 4000);
    assert.equal((await get('/listings/' + over)).sold, false);
    const edge = await list('不足額10,000円', 14000);
    assert.equal((await post('/listings/' + edge + '/buy', { credit: 4000, payment: 10000 }, buyerToken)).payment, 10000);
    assert.equal(await balance(buyerToken), 0);
  });

  await t.test('explicit full card payment works above 10,000 yen and preserves an existing balance', async () => {
    const cardPay = { method: 'card', credit: 0, payment: 12000 };
    const first = await list('全額カード・残高なし', 12000);
    assert.equal((await post('/listings/' + first + '/buy', cardPay, buyerToken)).method, 'card');
    assert.equal(await balance(buyerToken), 0);
    const trade = await request(buyerToken, (await draft(buyerToken, 'aurora')).id);
    await update(buyerToken, trade, 'ship');
    await update(operatorToken, trade, 'receive');
    await update(operatorToken, trade, 'offer', 4000);
    await update(buyerToken, trade, 'accept', 4000);
    const second = await list('全額カード・残高あり', 12000);
    const receipt = await post('/listings/' + second + '/buy', cardPay, buyerToken);
    assert.equal(receipt.credit, 0);
    assert.equal(receipt.payment, 12000);
    assert.equal(await balance(buyerToken), 4000);
    const third = await list('残高併用', 12000);
    const combined = await post('/listings/' + third + '/buy', { method: 'balance', credit: 4000, payment: 8000 }, buyerToken);
    assert.equal(combined.method, 'balance');
    assert.equal(await balance(buyerToken), 0);
  });
});

function requestTradeRejected(token, estimateId) {
  return post('/trades', { estimateId }, token, 404);
}
