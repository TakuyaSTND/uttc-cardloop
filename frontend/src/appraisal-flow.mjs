export const emptyDraft = () => ({ batches: [], pending: null, cards: [] });

export function demoSampleDraft({ batches, pending, cards }) {
  return { batches: batches.filter(batch => batch.sample), pending: pending?.sample ? pending : null, cards: cards.filter(card => card.sample) };
}

export function restoreDraft(saved) {
  if (!saved) return emptyDraft();
  if (Array.isArray(saved.batches)) return saved;
  const { original, sample, cards = [], reviewed } = saved;
  if (!original) return { ...emptyDraft(), cards };
  const candidates = cards.map(card => ({
    id: card.id, top: card.top, left: card.left, bottom: card.bottom, right: card.right,
    identifier: card.identifier, kind: card.kind, features: card.features, condition: card.condition,
    code: card.code, sample: card.sample, front: card.front, manual: card.manual, closeup: card.closeup,
    choice: card.confirmed || reviewed ? { kind: card.excluded ? 'exclude' : 'add' } : null,
    cardId: reviewed ? card.id : undefined,
    legacyCard: reviewed ? undefined : card,
  }));
  const batch = { id: 'legacy', original, sample, candidates };
  return reviewed ? { batches: [batch], pending: null, cards } : { ...emptyDraft(), pending: batch };
}

const normalize = value => (value || '').normalize('NFKC').trim().toLowerCase().replace(/[\s・]/g, '');

export function compareCard(previous, picked) {
  if (!picked) return 'unknown';
  if (picked.kind === 'other') return 'outside';
  if (Boolean(previous.sample) !== Boolean(picked.sample)) return 'source';
  if (previous.sample && picked.code && picked.code !== previous.code) return 'different';
  const before = normalize(previous.identifier || previous.estimate?.result?.identifier);
  const after = normalize(picked.identifier);
  if (before && after && before !== after) return 'different';
  return before && after && picked.kind !== 'uncertain' ? 'same' : 'unknown';
}

export const compareWarnings = {
  outside: '新しい写真は対象外と判定されました。元のカードは更新できません。',
  source: 'サンプルと実際の写真は別に扱います。',
  different: '識別候補が元のカードと一致しません。元のカードは更新されません。',
  multiple: '複数のカードが見つかりました。この写真は別の全体写真として追加できます。',
  unknown: '写真から同じカードか判定できませんでした。表面・型番・状態を見比べて確認してください。',
};

export function resultState(card, working, preview) {
  if (card.withdrawn) return ['closed', '取り下げ済み'];
  if (card.excluded) return ['closed', '除外済み'];
  if (card.applied) return ['closed', '申込み済み'];
  if (working.has(card.id)) return ['progress', '査定中'];
  if (card.error) return ['action', '再試行が必要'];
  if (card.estimate?.result.route === 'more_photo') return ['action', '追加写真が必要'];
  if (preview && card.estimate) return ['ready', card.estimate.result.route === 'estimate' ? '査定の目安' : '金額を保留'];
  if (card.estimate?.result.route === 'operator_review') return ['review', '運営確認を申し込めます'];
  if (card.estimate?.id) return ['ready', '概算を保存済み'];
  return ['action', '未査定'];
}
