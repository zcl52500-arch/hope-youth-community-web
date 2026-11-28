export const TOPICS = Object.freeze(['随便聊聊', '找个搭子', '分享日常', '寻求帮助', '兴趣交流', '一个想法']);
export const MAX_EXPRESSION_LENGTH = 280;

function failure(status, message) {
  return Object.assign(new Error(message), {status});
}

function fields({body, topic = '', visibility}) {
  if (typeof body !== 'string' || !body.trim() || body.length > MAX_EXPRESSION_LENGTH) {
    throw failure(400, '请填写 1–280 个字符的正文。');
  }
  if ((topic !== '' && !TOPICS.includes(topic)) || !['private', 'members'].includes(visibility)) {
    throw failure(400, '请检查话题和可见范围。');
  }
  return {body: body.trim(), topic: topic || null, visibility};
}

function owned(state, id) {
  const row = state.expressions?.find(item => item.id === id && item.authorId === state.actor);
  if (!row) throw failure(404, '找不到这条动态，或你没有编辑权限。');
  return row;
}

export function createExpressionService({read, write, label, blocked}) {
  function view(row, actor) {
    return {...row, author: label(row.authorId), mine: row.authorId === actor};
  }

  return {
    listExpressions({mine = false} = {}) {
      const state = read();
      return (state.expressions || [])
        .filter(row => mine ? row.authorId === state.actor : row.visibility === 'members' && row.status === 'active' && !blocked(state, state.actor, row.authorId))
        .map(row => view(row, state.actor));
    },
    getOwnExpression(id) {
      const state = read();
      return view(owned(state, id), state.actor);
    },
    createExpression(input, expectedActor) {
      const values = fields(input);
      return write((state, actor) => {
        const now = new Date().toISOString();
        const row = {...values, id: globalThis.crypto.randomUUID(), authorId: actor, status: 'active',
          createdAt: now, updatedAt: now, actionId: null};
        state.expressions ??= [];
        state.expressions.unshift(row);
        return view(row, actor);
      }, expectedActor);
    },
    editExpression(id, input, expectedActor) {
      const values = fields(input);
      return write((state, actor) => {
        const row = owned(state, id);
        if (row.status === 'withdrawn') throw failure(409, '已撤回的动态无法编辑。');
        Object.assign(row, values, {updatedAt: new Date().toISOString()});
        return view(row, actor);
      }, expectedActor);
    },
    withdrawExpression(id, expectedActor) {
      return write(state => {
        const row = owned(state, id);
        if (row.status === 'active') {
          row.status = 'withdrawn';
          row.updatedAt = new Date().toISOString();
        }
      }, expectedActor);
    }
  };
}
