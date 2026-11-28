import {notify} from './messages.mjs';

export const REACTIONS = Object.freeze(['共鸣', '我也感兴趣', '我可以帮忙']);
const COOLDOWN = 24 * 60 * 60 * 1000;

function fail(status, message) {
  throw Object.assign(new Error(message), {status});
}
function clean(value, max, required = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) {
    fail(400, required ? '请填写有效内容，且不要超过字数上限。' : '请检查说明的字数。');
  }
  return value.trim();
}
function involves(row, actor) {
  return row.from === actor || row.to === actor;
}
function pair(row, a, b) {
  return (row.from === a && row.to === b) || (row.from === b && row.to === a);
}
export function blocked(state, a, b) {
  return (state.blocks || []).some(row => pair(row, a, b));
}
export function publicExpression(state, id) {
  const expression = (state.expressions || []).find(row => row.id === id);
  if (!expression || expression.visibility !== 'members' || expression.status !== 'active' ||
      blocked(state, state.actor, expression.authorId)) fail(404, '这条公开动态目前不可见。');
  return expression;
}
function visibleContributor(state, expression, author) {
  return !blocked(state, state.actor, author) && !blocked(state, expression.authorId, author);
}
function record(state, collection, values) {
  state[collection] ??= [];
  const row = {id: globalThis.crypto.randomUUID(), createdAt: new Date().toISOString(), ...values};
  state[collection].unshift(row);
  return row;
}

export function createSocialService({read, write, label, identities}) {
  function member(state, id) {
    if (!label(id, state) || blocked(state, state.actor, id)) fail(404, '这位成员目前不可见。');
    return {id, name: label(id, state), content: state.interests[id]?.content || '', mine: id === state.actor};
  }
  function decorate(state, row) {
    const otherId = row.from === state.actor ? row.to : row.from;
    return {...row, otherId, name: label(otherId, state)};
  }

  return {
    getPublicMember(id) { return member(read(), id); },
    discoverMembers(keyword = '') {
      const state = read();
      const query = keyword.trim().toLowerCase();
      return identities.filter(row => row.id !== state.actor && !blocked(state, state.actor, row.id))
        .map(row => member(state, row.id)).filter(row => (row.name + ' ' + row.content).toLowerCase().includes(query));
    },
    getConversation(id) {
      const state = read();
      const {offerIds, ...expression} = publicExpression(state, id);
      const reactions = (state.responses || []).filter(row => row.expressionId === id && visibleContributor(state, expression, row.authorId));
      const comments = (state.comments || []).filter(row => row.expressionId === id && !row.deletedAt &&
        visibleContributor(state, expression, row.authorId));
      const visibleComments = new Map(comments.map(row => [row.id, row]));
      const mine = expression.authorId === state.actor;
      return {
        expression: {...expression, author: label(expression.authorId, state), mine},
        reactions: REACTIONS.map(kind => ({
          kind, count: reactions.filter(row => row.kind === kind).length, selected: reactions.some(row => row.kind === kind && row.authorId === state.actor),
          members: mine ? reactions.filter(row => row.kind === kind).map(row => ({id: row.authorId, name: label(row.authorId, state)})) : []
        })),
        comments: comments.map(({replyTo, ...row}) => {
          const parent = visibleComments.get(replyTo);
          return {...row, author: label(row.authorId, state), canDelete: mine || row.authorId === state.actor,
            reply: parent ? {id: parent.id, author: label(parent.authorId, state)} : null};
        })
      };
    },
    setResponse(id, kind, selected, actor) {
      return write(state => {
        const post = publicExpression(state, id);
        if (!REACTIONS.includes(kind) || typeof selected !== 'boolean') fail(400, '请选择有效回应。');
        const matches = row => row.expressionId === id && row.authorId === state.actor && row.kind === kind;
        if (!selected) state.responses = (state.responses || []).filter(row => !matches(row));
        else if (!(state.responses || []).some(matches)) {
          const row = record(state, 'responses', {expressionId: id, authorId: state.actor, kind});
          notify(state, {from: state.actor, to: post.authorId, type: 'response', objectId: id, eventId: row.id, detail: kind, once: true});
        }
      }, actor);
    },
    listMyResponses() {
      const state = read();
      const visible = new Map((state.expressions || []).filter(row => row.visibility === 'members' && row.status === 'active'
        && !blocked(state, state.actor, row.authorId)).map(row => [row.id, row]));
      return (state.responses || []).filter(row => row.authorId === state.actor && visible.has(row.expressionId))
        .map(row => ({...row, body: visible.get(row.expressionId).body}));
    },
    addComment(id, body, actor, replyTo = null) {
      return write(state => {
        const post = publicExpression(state, id);
        const parent = replyTo && (state.comments || []).find(row => row.id === replyTo && row.expressionId === id &&
          !row.deletedAt && visibleContributor(state, post, row.authorId));
        if (replyTo && !parent) fail(404, '这条评论已不可回复。');
        const row = record(state, 'comments', {expressionId: id, authorId: state.actor, body: clean(body, 280, true),
          replyTo, deletedAt: null});
        if (parent?.authorId !== post.authorId) notify(state, {from: state.actor, to: post.authorId, type: 'comment', objectId: id, eventId: row.id, quietMs: 120000});
        if (parent && parent.authorId !== state.actor) {
          notify(state, {from: state.actor, to: parent.authorId, type: 'comment-reply', objectId: id, eventId: row.id});
        }
        return row.id;
      }, actor);
    },
    deleteComment(id, actor) {
      return write(state => {
        const row = (state.comments || []).find(item => item.id === id && !item.deletedAt);
        if (!row) fail(404, '评论已不存在。');
        const expression = publicExpression(state, row.expressionId);
        if (!visibleContributor(state, expression, row.authorId) ||
            (row.authorId !== state.actor && expression.authorId !== state.actor)) fail(404, '没有权限管理这条评论。');
        row.deletedAt = new Date().toISOString();
        row.body = '';
      }, actor);
    },
    listConnections() {
      const state = read();
      const requests = (state.connectionRequests || [])
        .filter(row => involves(row, state.actor) && !blocked(state, row.from, row.to)).map(row => decorate(state, row));
      const relations = (state.connections || []).filter(row => involves(row, state.actor) && !row.endedAt &&
        !blocked(state, row.from, row.to)).map(row => decorate(state, row));
      return {received: requests.filter(row => row.to === state.actor),
        sent: requests.filter(row => row.from === state.actor), relations};
    },
    requestConnection(id, reason, actor) {
      return write(state => {
        member(state, id);
        if (id === state.actor) fail(400, '不能向自己发起连接。');
        const existing = (state.connectionRequests || []).find(row => pair(row, state.actor, id) && row.status === 'pending');
        const connection = (state.connections || []).some(row => pair(row, state.actor, id) && !row.endedAt);
        if (existing || connection) fail(409, '已有待处理请求或连接。');
        if ((state.connectionRequests || []).some(row => pair(row, state.actor, id) && row.status === 'rejected' &&
          Date.now() - Date.parse(row.updatedAt) < COOLDOWN)) fail(409, '请求被拒绝后，24 小时内不能重新发起。');
        const row = record(state, 'connectionRequests', {from: state.actor, to: id, reason: clean(reason || '', 160),
          status: 'pending', updatedAt: new Date().toISOString()});
        notify(state, {from: row.from, to: row.to, type: 'connection-request', objectId: row.to, eventId: row.id, quietMs: 600000});
        return row.id;
      }, actor);
    },
    resolveConnectionRequest(id, decision, actor) {
      return write(state => {
        const row = (state.connectionRequests || []).find(item => item.id === id);
        if (!row || !involves(row, state.actor) || blocked(state, row.from, row.to)) fail(404, '连接请求不可见。');
        if (row.status !== 'pending') fail(409, '请求已处理。');
        const toCanDecide = row.to === state.actor && ['accepted', 'rejected'].includes(decision);
        const fromCanWithdraw = row.from === state.actor && decision === 'withdrawn';
        if (!toCanDecide && !fromCanWithdraw) fail(403, '没有权限处理此请求。');
        row.status = decision;
        row.updatedAt = new Date().toISOString();
        if (decision === 'accepted') {
          record(state, 'connections', {from: row.from, to: row.to, requestId: id, endedAt: null});
          notify(state, {from: row.to, to: row.from, type: 'connection-accepted', objectId: row.from, eventId: id});
        }
      }, actor);
    },
    endConnection(id, actor) {
      return write(state => {
        const row = (state.connections || []).find(item => item.id === id && !item.endedAt && involves(item, state.actor));
        if (!row) fail(404, '当前连接不存在。');
        row.endedAt = new Date().toISOString();
      }, actor);
    },
    listBlocks() {
      const state = read();
      return (state.blocks || []).filter(row => row.from === state.actor).map(row => ({id: row.to, name: label(row.to, state)}));
    },
    blockMember(id, actor) {
      return write(state => {
        if (!label(id, state) || id === state.actor) fail(400, '请选择其他演示成员。');
        if ((state.blocks || []).some(row => row.from === state.actor && row.to === id)) return;
        record(state, 'blocks', {from: state.actor, to: id});
        const now = new Date().toISOString();
        for (const row of state.connectionRequests || []) {
          if (row.status === 'pending' && pair(row, state.actor, id)) {
            row.status = 'withdrawn';
            row.updatedAt = now;
          }
        }
        for (const row of state.connections || []) {
          if (!row.endedAt && pair(row, state.actor, id)) row.endedAt = now;
        }
      }, actor);
    },
    unblockMember(id, actor) {
      return write(state => {
        state.blocks = (state.blocks || []).filter(row => row.from !== state.actor || row.to !== id);
      }, actor);
    },
    report({type, targetId, reason}, actor) {
      return write(state => {
        if (type === 'member') member(state, targetId);
        else if (type === 'expression') publicExpression(state, targetId);
        else if (type === 'comment') {
          const comment = (state.comments || []).find(row => row.id === targetId && !row.deletedAt);
          if (!comment || !visibleContributor(state, publicExpression(state, comment.expressionId), comment.authorId)) {
            fail(404, '评论目前不可见。');
          }
        } else fail(400, '举报对象无效。');
        const value = clean(reason, 160, true);
        record(state, 'reports', {targetType: type, targetId, reporterId: state.actor, reason: value, status: 'local'});
      }, actor);
    }
  };
}
