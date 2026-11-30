import {actionState, participants, requireRecruitment} from './action-state.mjs';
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

export function canSeeAction(state, action) {
  return (actionState(action).phase !== 'withdrawn' || action.creator === state.actor) &&
    !blocked(state, state.actor, action.creator);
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
  function activeAction(state, id) {
    const action = actionById(state, id);
    if (actionState(action).closed) fail(409, '这件事已结束、取消或不支持该操作。');
    return action;
  }
  function capacity(value) {
    if (value === '' || value === undefined || value === null) return null;
    if (!/^\d{1,3}$/.test(String(value)) || Number(value) < 1) fail(400, '人数上限须为 1–999 的整数，或留空。');
    return Number(value);
  }

  function announce(state, action, detail, fields = []) {
    const pending = new Set(Object.keys(action.members).filter(id => action.members[id].status === 'pending'));
    for (const row of state.practiceInvitations || []) {
      if (row.actionId === action.id && row.status === 'pending') pending.add(row.to);
    }
    const event = {id: crypto.randomUUID(), detail, at: new Date().toISOString(),
      fields, recipients: [...new Set([...participants(action), ...pending])].filter(id =>
        id !== state.actor && !blocked(state, state.actor, id)), pending: [...pending]};
    (action.events ??= []).unshift(event);
    for (const to of event.recipients) notify(state, {from: state.actor, to, objectId: action.id, type: 'action-changed',
      eventId: event.id, detail});
  }

  function finish(state, action, phase) {
    if (action.creator !== state.actor) fail(403, '只有发起者可以管理行动。');
    if (!['ended', 'cancelled', 'withdrawn'].includes(phase)) fail(400, '请选择有效状态。');
    if (phase === 'withdrawn' && participants(action).some(id => id !== action.creator)) {
      fail(409, '已有其他参与者，请取消行动并通知成员。');
    }
    announce(state, action, phase);
    (action.management ??= {}).phase = phase;
    if (action.micro) action.micro.status = phase;
    for (const member of Object.values(action.members)) if (member.status === 'pending') member.status = 'closed';
    for (const row of state.practiceInvitations || []) {
      if (row.actionId === action.id && row.status === 'pending') {
        row.status = 'closed';
        row.decidedAt = new Date().toISOString();
      }
    }
  }

  return {
    editAction(id, input, actor) {
      return write(state => {
        const action = activeAction(state, id);
        if (action.creator !== state.actor) fail(403, '只有发起者可以编辑行动。');
        if (input.revision !== undefined && input.revision !== actionState(action).revision) {
          fail(409, '行动已更新，请返回后重新打开编辑页。');
        }
        const {phase, mode, kind} = input;
        if (!['idea', 'preparing', 'active'].includes(phase) || !['公开加入', '申请加入'].includes(mode) ||
            !['微行动', '想法', '兴趣实践', '共同探索', '持续项目', '具体活动'].includes(kind)) fail(400, '请选择有效的行动信息。');
        const title = optional(input.title, 60);
        if (!title) fail(400, '请填写行动标题。');
        const changes = {title, summary: optional(input.summary, 1000), mode, kind};
        const management = {phase, limit: capacity(input.limit), organizerAttends: input.organizerAttends === true,
          paused: Boolean(action.management?.paused)};
        const count = participants({...action, management}).length;
        if (management.limit !== null && count > management.limit) fail(409, '人数上限不能低于实际参与人数。');
        const info = action.micro || (action.details ??= {arrangements: []});
        const next = {time: optional(input.time, 80), place: optional(input.place, 80), goal: optional(input.goal, 160)};
        const prior = actionState(action);
        const changed = [...Object.keys(changes).filter(key => changes[key] !== action[key]),
          ...Object.keys(next).filter(key => next[key] !== (info[key] || '')),
          ...['phase', 'limit', 'organizerAttends'].filter(key => management[key] !== prior[key])];
        if (!changed.length) return;
        Object.assign(action, changes, {management});
        Object.assign(info, next);
        announce(state, action, 'edited', changed);
      }, actor);
    },
    pauseAction(id, paused, actor) {
      return write(state => {
        const action = activeAction(state, id);
        if (action.creator !== state.actor) fail(403, '只有发起者可以调整招募。');
        if (typeof paused !== 'boolean') fail(400, '请选择招募状态。');
        if (Boolean(action.management?.paused) === paused) return;
        (action.management ??= {}).paused = paused;
        announce(state, action, paused ? 'paused' : 'resumed');
      }, actor);
    },
    archiveAction(id, archived, actor) {
      return write(state => {
        const action = actionById(state, id);
        if (!actionState(action).closed || (action.creator !== state.actor && action.members[state.actor]?.status !== 'active')) {
          fail(403, '只有此行动的发起者或参与者可以归档已关闭行动。');
        }
        (action.archivedBy ??= {})[state.actor] = Boolean(archived);
      }, actor);
    },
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
          members: {}, reactions: {}, updates: [], management: {limit: capacity(input.limit)}, micro: {
            sourceId: sourceId || null, status: 'open', time: optional(input.time, 80), place: optional(input.place, 80),
            size, goal: optional(input.goal, 160), theme: optional(input.theme, 60), help: optional(input.help, 160), arrangements: []
          }});
        return {id};
      }, actor);
    },
    getPractice(id) {
      const state = read();
      const action = actionById(state, id);
      const micro = action.micro || action.details || {};
      const current = actionState(action);
      const mine = action.creator === state.actor;
      const active = mine || participants(action).includes(state.actor);
      const invitation = pendingInvite(state, id, state.actor);
      const source = sourceFor(state, micro.sourceId, action.creator);
      const known = id => !blocked(state, state.actor, id);
      return {
        status: current.closed ? current.phase : 'open', goal: micro.goal, sourceId: source ? source.id : null, theme: micro.theme, size: micro.size, help: micro.help,
        canArrange: active && !current.closed,
        time: active || invitation ? micro.time || '' : null, place: active || invitation ? micro.place || '' : null,
        arrangements: active ? (micro.arrangements || []).filter(row => known(row.authorId))
          .map(row => ({...row, author: label(row.authorId, state)})) : [],
        people: active ? participants(action).filter(known).map(id => ({id, name: label(id, state)})) : [],
        invitation: invitation && !current.closed ? {id: invitation.id, canAccept: current.recruitment === 'open'} : null,
        candidates: mine && current.recruitment === 'open' ? candidates(state, action).map(id => ({id, name: label(id, state)})) : [],
        sent: mine ? (state.practiceInvitations || []).filter(row => row.actionId === id && known(row.to))
          .map(row => ({id: row.id, name: label(row.to, state), status: row.status})) : []
      };
    },
    getActionInvitations(id) {
      const {invitation, candidates, sent} = this.getPractice(id);
      return {invitation, candidates, sent};
    },
    listPracticeInvitations() {
      const state = read();
      return (state.practiceInvitations || []).filter(row => row.to === state.actor && row.status === 'pending').flatMap(row => {
        const action = state.actions.find(item => item.id === row.actionId);
        return action && !actionState(action).closed && canSeeAction(state, action) ? [{id: row.id, actionId: action.id,
          title: action.title, name: label(action.creator, state)}] : [];
      });
    },
    inviteToPractice(id, ids, actor) {
      return write(state => {
        const action = actionById(state, id);
        requireRecruitment(action);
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
        if (actionState(action).closed) fail(409, '这件事已结束或取消。');
        if (decision === 'accepted') requireRecruitment(action);
        if (!['accepted', 'declined'].includes(decision) || row.status !== 'pending') fail(409, '这条邀请已处理或不可用。');
        row.status = decision;
        row.decidedAt = new Date().toISOString();
        if (decision === 'accepted') action.members[state.actor] = {request_id: row.id, status: 'active', joinedAt: row.decidedAt};
        notify(state, {from: state.actor, to: row.from, type: 'practice-invite-result', objectId: row.actionId, eventId: row.id, detail: decision});
      }, actor);
    },
    updateArrangement(id, {time, place}, actor) {
      return write(state => {
        const action = activeAction(state, id);
        if (action.creator !== state.actor && !participants(action).includes(state.actor)) fail(403, '只有当前参与者可以更新安排。');
        const next = {time: optional(time, 80), place: optional(place, 80)};
        const info = action.micro || (action.details ??= {arrangements: []});
        if (next.time === (info.time || '') && next.place === (info.place || '')) return;
        const change = {id: globalThis.crypto.randomUUID(), authorId: state.actor,
          ...next, createdAt: new Date().toISOString()};
        Object.assign(info, next);
        info.arrangements.unshift(change);
        announce(state, action, 'edited', ['time', 'place']);
      }, actor);
    },
    closePractice(id, status, actor) {
      return write(state => finish(state, activeAction(state, id), status), actor);
    }
  };
}
