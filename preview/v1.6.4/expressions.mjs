import {offerLinks} from './connections.mjs';
import {MAX_IMAGES} from './attachments.mjs';

export const TOPICS = Object.freeze(['随便聊聊', '找个搭子', '分享日常', '寻求帮助', '兴趣交流', '一个想法']);
export const MAX_EXPRESSION_LENGTH = 280;

function failure(status, message) {
  return Object.assign(new Error(message), {status});
}

function fields({body = '', topic = '', visibility, imageIds = []}) {
  if (!Array.isArray(imageIds) || imageIds.length > MAX_IMAGES ||
      new Set(imageIds).size !== imageIds.length || imageIds.some(id => typeof id !== 'string' || !/^[\da-f-]{36}$/i.test(id))) {
    throw failure(400, '请选择至多 9 张不同的图片。');
  }
  if (typeof body !== 'string' || body.length > MAX_EXPRESSION_LENGTH || (!body.trim() && !imageIds.length)) {
    throw failure(400, '请写点什么或添加图片。正文最多 280 个字符。');
  }
  if ((topic !== '' && !TOPICS.includes(topic)) || !['private', 'members'].includes(visibility)) {
    throw failure(400, '请检查话题和可见范围。');
  }
  return {body: body.trim(), imageIds, topic: topic || null, visibility};
}

function owned(state, id) {
  const row = state.expressions?.find(item => item.id === id && item.authorId === state.actor);
  if (!row) throw failure(404, '找不到这条动态，或你没有编辑权限。');
  return row;
}

export function createExpressionService({read, write, label, blocked}) {
  function view({offerIds, ...row}, actor, state) {
    return {...row, ...(row.authorId === actor ? {offerIds} : {}), imageIds: row.status === 'active' ? row.imageIds || [] : [], author: label(row.authorId, state), mine: row.authorId === actor};
  }

  return {
    listExpressions({mine = false} = {}) {
      const state = read();
      return (state.expressions || [])
        .filter(row => mine ? row.authorId === state.actor : row.visibility === 'members' && row.status === 'active' && !blocked(state, state.actor, row.authorId))
        .map(row => view(row, state.actor, state));
    },
    expressionImageIds(id) {
      const state = read();
      const row = (state.expressions || []).find(item => item.id === id && item.status === 'active' &&
        (item.authorId === state.actor || (item.visibility === 'members' && !blocked(state, state.actor, item.authorId))));
      return row?.imageIds || [];
    },
    getOwnExpression(id) {
      const state = read();
      return view(owned(state, id), state.actor, state);
    },
    createExpression(input, expectedActor) {
      const values = fields(input);
      return write((state, actor) => {
        const now = new Date().toISOString();
        const row = {...values, offerIds: offerLinks(state, actor, input.offerIds), id: globalThis.crypto.randomUUID(), authorId: actor, status: 'active',
          createdAt: now, updatedAt: now, actionId: null};
        state.expressions ??= [];
        state.expressions.unshift(row);
        return view(row, actor, state);
      }, expectedActor);
    },
    editExpression(id, input, expectedActor) {
      return write((state, actor) => {
        const row = owned(state, id);
        if (row.status === 'withdrawn') throw failure(409, '已撤回的动态无法编辑。');
        const values = fields({...input, imageIds: input.imageIds ?? row.imageIds});
        Object.assign(row, values, {offerIds: offerLinks(state, actor, input.offerIds ?? row.offerIds), updatedAt: new Date().toISOString()});
        return view(row, actor, state);
      }, expectedActor);
    },
    withdrawExpression(id, expectedActor) {
      return write(state => {
        const row = owned(state, id);
        if (row.status === 'active') {
          const removed = row.imageIds || [];
          row.imageIds = [];
          row.status = 'withdrawn';
          row.updatedAt = new Date().toISOString();
          return removed;
        }
        return [];
      }, expectedActor);
    }
  };
}
