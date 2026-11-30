export const OFFER_TYPES = {
  interest: '我感兴趣的', learn: '我想学习的', skill: '我会一点的',
  offer: '我可以提供的', try: '我想一起尝试的', help: '我目前需要的帮助'
};

const topics = [['视频剪辑', ['视频剪辑', '剪映', 'premiere', '达芬奇']]];
const rules = {
  interest: {interest: '共同兴趣'},
  learn: {skill: '你想学习，对方会一点', offer: '你想学习，对方愿意提供'},
  skill: {learn: '对方想学习，你会一点'},
  offer: {learn: '对方想学习，你愿意提供', help: '你能提供的帮助与对方需求相关'},
  help: {offer: '对方能提供的帮助与你的需求相关'},
  try: {try: '共同想尝试'}
};

const normalize = value => value.normalize('NFKC').trim().toLowerCase();
const excerpt = row => [row.content, ...row.tags].join(' ');
function keywords(row) {
  const value = normalize(excerpt(row));
  return [...row.tags.map(normalize), ...topics.filter(([, aliases]) => aliases.some(alias => value.includes(alias)))
    .map(([topic]) => topic), ...value.match(/[\p{L}\p{N}]+/gu)?.filter(word => word.length >= 2) || []];
}

export function matchOffers(mine, theirs) {
  const matches = [];
  for (const own of mine) {
    for (const other of theirs) {
      const reason = rules[own.type]?.[other.type];
      if (!reason) continue;
      const otherWords = keywords(other);
      const key = keywords(own).find(word => otherWords.includes(word));
      if (key) matches.push({reason, key, content: other.content, offerId: other.id});
    }
  }
  return matches;
}

export function isSharedOffer(row) {
  return row.status === 'active' && row.visibility === 'members' && row.authorization === 'confirmed';
}

export function offerLinks(state, actor, ids = []) {
  if (!Array.isArray(ids) || ids.length > 12) throw Object.assign(Error('最多关联 12 条表达。'), {status: 400});
  const unique = [...new Set(ids)];
  if (unique.some(id => !(state.offers || []).some(row => row.id === id && row.ownerId === actor && row.status === 'active'))) {
    throw Object.assign(Error('只能关联自己仍有效的表达。'), {status: 403});
  }
  return unique;
}

export function createOfferService({read, write, label, blocked}) {
  const visible = (state, id) => blocked(state, state.actor, id) ? [] :
    (state.offers || []).filter(row => row.ownerId === id && isSharedOffer(row));
  function owned(state, id) {
    const row = (state.offers || []).find(row => row.id === id && row.ownerId === state.actor && row.status === 'active');
    if (!row) throw Object.assign(Error('找不到这条表达。'), {status: 404});
    return row;
  }
  return {
    listOwnOffers() {
      const state = read();
      return (state.offers || []).filter(row => row.ownerId === state.actor && row.status === 'active');
    },
    listSharedOffers(id) { return visible(read(), id); },
    listOfferPosts(id) {
      const state = read();
      const offer = (state.offers || []).find(row => row.id === id && isSharedOffer(row));
      if (!offer || blocked(state, state.actor, offer.ownerId)) return [];
      return (state.expressions || []).filter(row => row.authorId === offer.ownerId && row.status === 'active' &&
        row.visibility === 'members' && row.offerIds?.includes(id)).map(row => ({id: row.id, body: row.body}));
    },
    saveOffer(input, actor) {
      return write(state => {
        const {id, type, visibility = 'private', confirm, content, tags = ''} = input;
        if (!Object.hasOwn(OFFER_TYPES, type) || !['private', 'members'].includes(visibility) ||
          typeof content !== 'string' || content.length > 240 || typeof tags !== 'string' || tags.length > 120) {
          throw Object.assign(Error('请检查表达类型、可见范围和长度。'), {status: 400});
        }
        const labels = [...new Set(tags.split(/[,，、]/).map(word => word.trim()).filter(Boolean))];
        if ((!content.trim() && !labels.length) || labels.length > 6 || labels.some(word => word.length > 24)) {
          throw Object.assign(Error('请写一句说明或添加标签，最多 6 个标签，每个不超过 24 字。'), {status: 400});
        }
        if (visibility === 'members' && confirm !== 'yes') {
          throw Object.assign(Error('请确认这条内容可以在共同体内被发现。'), {status: 400});
        }
        const now = new Date().toISOString();
        const row = id ? owned(state, id) : {id: crypto.randomUUID(), ownerId: state.actor, status: 'active',
          createdAt: now, source: 'member'};
        Object.assign(row, {type, visibility, authorization: visibility === 'members' ? 'confirmed' : 'private',
          content: content.trim(), tags: labels, updatedAt: now});
        state.offers ??= [];
        if (!id) state.offers.unshift(row);
        return row;
      }, actor);
    },
    deleteOffer(id, actor) {
      return write(state => {
        owned(state, id);
        state.offers = state.offers.filter(row => row.id !== id);
        for (const post of state.expressions || []) {
          if (post.authorId === state.actor && post.offerIds?.includes(id)) post.offerIds = post.offerIds.filter(key => key !== id);
        }
      }, actor);
    },
    discoverOffers(members, query = '') {
      const state = read();
      const mine = visible(state, state.actor);
      const words = normalize(query).split(/\s+/).filter(Boolean);
      return members.filter(member => member.id !== state.actor && !blocked(state, state.actor, member.id)).flatMap(member => {
        const entries = visible(state, member.id);
        const terms = normalize([member.name, member.content, ...entries.flatMap(entry => [excerpt(entry), ...keywords(entry)])].join(' '));
        if (!words.every(word => terms.includes(word))) return [];
        return [{...member, name: label(member.id, state), entries, matches: matchOffers(mine, entries)}];
      });
    },
    getExpressionOffers(id) {
      const state = read();
      const post = (state.expressions || []).find(row => row.id === id && row.status === 'active' &&
        (row.authorId === state.actor || (row.visibility === 'members' && !blocked(state, state.actor, row.authorId))));
      if (!post) return [];
      const entries = post.authorId === state.actor ? (state.offers || []).filter(row => row.ownerId === state.actor && row.status === 'active')
        : visible(state, post.authorId);
      return entries.filter(row => post.offerIds?.includes(row.id));
    }
  };
}
