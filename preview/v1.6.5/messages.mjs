import {actionState} from './action-state.mjs';
// Records contain routing references only. Content and authorization are resolved on read.
export function notify(state, {from, to, type, objectId, eventId, detail = '', quietMs = 0, once = false}) {
  if (from === to) return;
  state.messages ??= [];
  const now = new Date();
  const same = row => row.from === from && row.to === to && row.type === type &&
    row.objectId === objectId && row.detail === detail;
  if (state.messages.some(row => same(row) && (once || row.eventId === eventId))) return;
  const recent = quietMs && state.messages.find(row => same(row) && now - Date.parse(row.createdAt) < quietMs);
  if (recent) {
    // Refresh the target for a burst without resetting a member's read choice.
    recent.eventId = eventId;
    return;
  }
  state.messages.unshift({id: globalThis.crypto.randomUUID(), from, to, type, objectId, eventId,
    detail, createdAt: now.toISOString(), readAt: null});
}

function target(state, row, blocked) {
  const {type, objectId, eventId, from, to, detail} = row;
  if (blocked(state, from, to)) return null;
  if (type === 'comment-reply') {
    const post = (state.expressions || []).find(item => item.id === objectId);
    if (!post || post.visibility !== 'members' || post.status !== 'active' ||
        blocked(state, to, post.authorId) || blocked(state, from, post.authorId)) return null;
    const comments = state.comments || [];
    const reply = comments.find(item => item.id === eventId && item.expressionId === objectId && item.authorId === from && !item.deletedAt);
    if (!reply || !comments.some(item => item.id === reply.replyTo && item.expressionId === objectId &&
      item.authorId === to && !item.deletedAt)) return null;
    return {text: '回复了你的评论', href: '#conversation/' + encodeURIComponent(objectId) + '/' + encodeURIComponent(eventId)};
  }
  if (type === 'response' || type === 'comment') {
    const post = (state.expressions || []).find(item => item.id === objectId && item.authorId === to);
    if (!post || post.visibility !== 'members' || post.status !== 'active') return null;
    const visible = type === 'response'
      ? (state.responses || []).some(item => item.expressionId === objectId && item.authorId === from && item.kind === detail)
      : (state.comments || []).some(item => item.id === eventId && item.expressionId === objectId && item.authorId === from && !item.deletedAt);
    if (!visible) return null;
    return {text: type === 'response' ? '回应了你的动态：' + detail : '评论了你的动态', href: '#conversation/' + encodeURIComponent(objectId)};
  }
  if (type === 'connection-request' || type === 'connection-accepted') {
    const request = (state.connectionRequests || []).find(item => item.id === eventId);
    if (!request) return null;
    if (type === 'connection-request' && request.status === 'pending' && request.from === from && request.to === to) {
      return {text: '想认识你', href: '#partners/received/' + encodeURIComponent(eventId)};
    }
    if (type === 'connection-accepted' && request.from === to && request.to === from &&
      (state.connections || []).some(item => item.requestId === eventId && !item.endedAt)) {
      return {text: '接受了你的认识请求', href: '#member/' + encodeURIComponent(from)};
    }
    return null;
  }
  const action = state.actions.find(item => item.id === objectId);
  if (!action || blocked(state, to, action.creator)) return null;
  const href = '#action/' + encodeURIComponent(objectId);
  if (type === 'action-changed') {
    const event = action.events?.find(item => item.id === eventId && item.recipients.includes(to));
    if (!event || event.detail !== detail) return null;
    const terminal = ['ended','cancelled','withdrawn'].includes(detail);
    const current = [action.creator, ...Object.keys(action.members).filter(id => ['active','pending'].includes(action.members[id].status))].includes(to)
      || (state.practiceInvitations || []).some(item => item.actionId === action.id && item.to === to && item.status === 'pending');
    if (!terminal && (!current || actionState(action).closed)) return null;
    const copy = {edited: '更新了行动信息', paused: '暂停了行动招募', resumed: '恢复了行动招募',
      ended: '结束了行动', cancelled: '取消了行动', withdrawn: '撤回了行动'};
    return {text: copy[detail], href: detail === 'withdrawn' || (terminal && event.pending.includes(to)) ? '#actions' : href};
  }
  if (actionState(action).phase === 'withdrawn') return null;
  if (type === 'practice-invite' || type === 'practice-invite-result') {
    const invitation = (state.practiceInvitations || []).find(item => item.id === eventId && item.actionId === objectId);
    if (!invitation) return null;
    if (type === 'practice-invite' && invitation.from === from && invitation.to === to &&
        invitation.status === 'pending' && !actionState(action).closed) return {text: '邀请你一起做件事', href};
    if (type === 'practice-invite-result' && invitation.from === to && invitation.to === from && invitation.status === detail) {
      return {text: detail === 'accepted' ? '接受了你的行动邀请' : '谢绝了你的行动邀请', href};
    }
    return null;
  }
  if ((type === 'practice-arrangement' || type === 'practice-closed') && action.micro &&
      (action.creator === to || action.members[to]?.status === 'active')) {
    if (type === 'practice-arrangement' && action.micro.status === 'open' &&
        action.micro.arrangements.some(item => item.id === eventId)) return {text: '更新了微行动的时间或地点', href};
    if (type === 'practice-closed' && action.micro.status === detail) {
      return {text: detail === 'ended' ? '结束了微行动' : '取消了微行动', href};
    }
  }
  if (type === 'action-request' || type === 'action-joined') {
    const membership = action.members[from];
    if (action.creator !== to || membership?.request_id !== eventId ||
      membership.status !== (type === 'action-request' ? 'pending' : 'active')) return null;
    return {text: type === 'action-request' ? '申请加入你发起的行动' : '加入了你发起的行动', href};
  }
  if (type === 'action-result') {
    const membership = action.members[to];
    if (action.creator !== from || membership?.request_id !== eventId || membership.status !== detail) return null;
    return {text: detail === 'active' ? '同意了你的行动加入申请' : '处理了你的行动加入申请：未通过', href};
  }
  if (type === 'action-progress' && (action.creator === to || action.members[to]?.status === 'active') &&
    action.updates.some(item => String(item.id) === eventId)) {
    return {text: '记录了行动进展', href};
  }
  return null;
}

export function createMessageService({read, write, label, blocked}) {
  const visible = state => (state.messages || []).filter(row => row.to === state.actor).flatMap(row => {
    const route = target(state, row, blocked);
    return route ? [{id: row.id, from: label(row.from, state), createdAt: row.createdAt, readAt: row.readAt, ...route}] : [];
  });
  return {
    listMessages() { return visible(read()); },
    unreadMessages() { return visible(read()).filter(row => !row.readAt).length; },
    markMessagesRead(id, actor) {
      return write(state => {
        const ids = new Set(visible(state).filter(row => !id || row.id === id).map(row => row.id));
        if (id && !ids.has(id)) throw Object.assign(Error('这条消息已不可访问。'), {status: 404});
        const now = new Date().toISOString();
        for (const row of state.messages || []) if (ids.has(row.id) && !row.readAt) row.readAt = now;
      }, actor);
    }
  };
}
