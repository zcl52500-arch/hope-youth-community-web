import {isSharedOffer} from './connections.mjs';
import {blocked, publicExpression} from './social.mjs';
import {notify} from './messages.mjs';

function fail(status, message) {
  throw Object.assign(new Error(message), {status});
}

function optional(value = '', max) {
  if (typeof value !== 'string' || value.length > max) fail(400, '请检查输入内容的长度。');
  return value.trim();
}

export function participants(action) {
  return [action.creator, ...Object.keys(action.members).filter(id => action.members[id].status === 'active')];
}

export function canSeeAction(state, action) {
  return !action.micro || !blocked(state, state.actor, action.creator);
}

export function pendingInvite(state, actionId, actor) {
  return (state.practiceInvitations || []).find(row => row.actionId === actionId && row.to === actor && row.status === 'pending');
}

function sourceFor(state, id, creator) {
  return (state.expressions || []).find(row => row.id === id && row.authorId === creator &&
    row.visibility === 'members' && row.status === 'active');
}

export function createPracticeService({read, write, actionById, label}) {
  function ownSource(state, id) {
    const row = publicExpression(state, id);
    if (row.authorId !== state.actor) fail(403, '只有作者能从自己的公开动态发起微行动。');
    return row;
  }
  function candidates(state, action) {
    const origin = sourceFor(state, action.micro?.sourceId, action.creator);
    const responders = (state.responses || []).filter(row => origin && row.expressionId === origin.id &&
      ['我也感兴趣', '我可以帮忙'].includes(row.kind));
    const comments = (state.comments || []).filter(row => origin && row.expressionId === origin.id && !row.deletedAt);
    const ids = new Set([...responders, ...comments].map(row => row.authorId));
    for (const row of state.offers || []) if (isSharedOffer(row)) ids.add(row.ownerId);
    for (const row of state.connections || []) {
      if (!row.endedAt && row.from === state.actor) ids.add(row.to);
      if (!row.endedAt && row.to === state.actor) ids.add(row.from);
    }
    return [...ids].filter(id => id !== state.actor && !blocked(state, state.actor, id) &&
      !action.members[id] && !(state.practiceInvitations || []).some(row => row.actionId === action.id && row.to === id));
  }
  function activePractice(state, id) {
    const action = actionById(state, id);
    if (!action.micro || action.micro.status !== 'open') fail(409, '这件事已结束、取消或不支持该操作。');
    return action;
  }
  return {
    practiceSource(id) {
      return ownSource(read(), id).body;
    },
    createPractice(input, actor) {
      return write(state => {
        const {sourceId} = input;
        if (sourceId) ownSource(state, sourceId);
        const title = optional(input.title, 60);
        const summary = optional(input.summary, 500);
        if (!title && !summary) fail(400, '写一个名称或一句说明就可以开始。');
        const mode = input.mode || '公开加入';
        if (!['公开加入', '申请加入'].includes(mode)) fail(400, '请选择有效的参与方式。');
        const size = optional(input.size, 20);
        if (size && (!/^\d+$/.test(size) || Number(size) < 1 || Number(size) > 999)) {
          fail(400, '预计人数可留空，或填写 1–999 的整数。');
        }
        const id = globalThis.crypto.randomUUID();
        state.actions.unshift({id, title: title || [...summary].slice(0, 28).join(''), summary,
          kind: '微行动', mode, creator: state.actor, created_at: new Date().toISOString(),
          members: {}, reactions: {}, updates: [], micro: {
            sourceId: sourceId || null, status: 'open', time: optional(input.time, 80), place: optional(input.place, 80),
            size, goal: optional(input.goal, 160), theme: optional(input.theme, 60), help: optional(input.help, 160), arrangements: []
          }});
        return {id};
      }, actor);
    },
    getPractice(id) {
      const state = read();
      const action = actionById(state, id);
      const micro = action.micro;
      if (!micro) return null;
      const mine = action.creator === state.actor;
      const active = participants(action).includes(state.actor);
      const invitation = pendingInvite(state, id, state.actor);
      const source = sourceFor(state, micro.sourceId, action.creator);
      const known = id => !blocked(state, state.actor, id);
      return {
        status: micro.status, goal: micro.goal, sourceId: source ? source.id : null, theme: micro.theme, size: micro.size, help: micro.help,
        canArrange: active && micro.status === 'open', canClose: mine && micro.status === 'open',
        time: active || invitation ? micro.time : null, place: active || invitation ? micro.place : null,
        arrangements: active ? micro.arrangements.filter(row => known(row.authorId))
          .map(row => ({...row, author: label(row.authorId, state)})) : [],
        people: active ? participants(action).filter(known).map(id => ({id, name: label(id, state)})) : [],
        invitation: invitation && micro.status === 'open' ? {id: invitation.id} : null,
        candidates: mine && micro.status === 'open' ? candidates(state, action).map(id => ({id, name: label(id, state)})) : [],
        sent: mine ? (state.practiceInvitations || []).filter(row => row.actionId === id && known(row.to))
          .map(row => ({id: row.id, name: label(row.to, state), status: row.status})) : []
      };
    },
    getActionInvitations(id) {
      const state = read();
      const action = actionById(state, id);
      const mine = action.creator === state.actor;
      const known = id => !blocked(state, state.actor, id);
      const invitation = known(action.creator) && pendingInvite(state, id, state.actor);
      return {
        invitation: invitation ? {id: invitation.id} : null,
        candidates: mine && (!action.micro || action.micro.status === 'open') ? candidates(state, action).map(id => ({id, name: label(id, state)})) : [],
        sent: mine ? (state.practiceInvitations || []).filter(row => row.actionId === id && known(row.to))
          .map(row => ({id: row.id, name: label(row.to, state), status: row.status})) : []
      };
    },
    listPracticeInvitations() {
      const state = read();
      return (state.practiceInvitations || []).filter(row => row.to === state.actor && row.status === 'pending').flatMap(row => {
        const action = state.actions.find(item => item.id === row.actionId);
        return action && (!action.micro || action.micro.status === 'open') && !blocked(state, state.actor, action.creator) ? [{id: row.id, actionId: action.id,
          title: action.title, name: label(action.creator, state)}] : [];
      });
    },
    inviteToPractice(id, ids, actor) {
      return write(state => {
        const action = actionById(state, id);
        if (action.micro && action.micro.status !== 'open') fail(409, '这件事已结束或取消。');
        if (action.creator !== state.actor) fail(403, '只有发起者可以邀请。');
        const selected = new Set(Array.isArray(ids) ? ids : [ids]);
        const eligible = candidates(state, action);
        if (!selected.size || [...selected].some(id => !eligible.includes(id))) fail(409, '请选择仍可邀请的成员。');
        state.practiceInvitations ??= [];
        for (const to of selected) {
          const invitation = {id: globalThis.crypto.randomUUID(), actionId: id, from: state.actor, to, status: 'pending',
            createdAt: new Date().toISOString(), decidedAt: null};
          state.practiceInvitations.unshift(invitation);
          notify(state, {from: state.actor, to, type: 'practice-invite', objectId: id, eventId: invitation.id});
        }
      }, actor);
    },
    decidePracticeInvitation(id, decision, actor) {
      return write(state => {
        const row = (state.practiceInvitations || []).find(item => item.id === id && item.to === state.actor);
        if (!row || blocked(state, row.from, row.to)) fail(404, '找不到这条邀请。');
        const action = actionById(state, row.actionId);
        if (action.micro && action.micro.status !== 'open') fail(409, '这件事已结束或取消。');
        if (!['accepted', 'declined'].includes(decision) || row.status !== 'pending') fail(409, '这条邀请已处理或不可用。');
        row.status = decision;
        row.decidedAt = new Date().toISOString();
        if (decision === 'accepted') action.members[state.actor] = {request_id: row.id, status: 'active'};
        notify(state, {from: state.actor, to: row.from, type: 'practice-invite-result', objectId: row.actionId, eventId: row.id, detail: decision});
      }, actor);
    },
    updateArrangement(id, {time, place}, actor) {
      return write(state => {
        const action = activePractice(state, id);
        if (!participants(action).includes(state.actor)) fail(403, '只有当前参与者可以更新安排。');
        const next = {time: optional(time, 80), place: optional(place, 80)};
        if (next.time === action.micro.time && next.place === action.micro.place) return;
        const change = {id: globalThis.crypto.randomUUID(), authorId: state.actor,
          ...next, createdAt: new Date().toISOString()};
        Object.assign(action.micro, next);
        action.micro.arrangements.unshift(change);
        for (const to of participants(action)) notify(state, {from: state.actor, to, type: 'practice-arrangement',
          objectId: id, eventId: change.id, quietMs: 120000});
      }, actor);
    },
    closePractice(id, status, actor) {
      return write(state => {
        const action = activePractice(state, id);
        if (action.creator !== state.actor) fail(403, '只有发起者可以结束或取消。');
        if (!['ended', 'cancelled'].includes(status)) fail(400, '请选择有效状态。');
        action.micro.status = status;
        for (const row of state.practiceInvitations || []) {
          if (row.actionId === id && row.status === 'pending') {
            row.status = 'closed';
            row.decidedAt = new Date().toISOString();
          }
        }
        for (const to of participants(action)) notify(state, {from: state.actor, to, type: 'practice-closed',
          objectId: id, eventId: status, detail: status});
      }, actor);
    }
  };
}
