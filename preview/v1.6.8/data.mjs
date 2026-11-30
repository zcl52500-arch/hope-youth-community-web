import {actionState, requireRecruitment} from './action-state.mjs';
import {createOfferService} from './connections.mjs';
import {createPracticeService, canSeeAction, pendingInvite} from './practice.mjs';
import {createMessageService, notify} from './messages.mjs';
import {createSocialService, blocked} from './social.mjs';
import {createExpressionService} from './expressions.mjs';

// Same-browser synthetic collaboration. Local storage is not an access-control boundary.
export const STORAGE_KEY = 'hope-youth-community-web:preview:v1.6.8';
export const DEMO_IDENTITIES = Object.freeze([
  Object.freeze({id: 'demo-a', label: '小林'}),
  Object.freeze({id: 'demo-b', label: '阿禾'}),
  Object.freeze({id: 'demo-c', label: '小岚'})
]);
export const KINDS = Object.freeze(['想法', '兴趣实践', '共同探索', '持续项目', '具体活动']);
export const JOIN_MODES = Object.freeze(['公开加入', '申请加入']);
const PAGE_SIZE = 20;

function emptyProfile(label) {
  return {name: label, bio: '', interests: '', visibility: '仅自己'};
}
function initialState() {
  return {
    actor: 'demo-a',
    expressions: [],
    profiles: Object.fromEntries(DEMO_IDENTITIES.map(({id, label}) => [id, emptyProfile(label)])),
    interests: {
      'demo-b': {id: 'demo-interest-1', content: '想学习拍摄短片，寻找愿意互相交流作品的伙伴。'},
      'demo-c': {id: 'demo-interest-2', content: '对校园公共空间感兴趣，可以一起观察并记录。'}
    },
    actions: [
      {id: 'demo-action-completed', title: '给校园旧书找新读者', summary: '一起整理闲置书，在午休办了一次交换。', kind: '具体活动',
        mode: '公开加入', creator: 'demo-b', created_at: '2026-11-02T08:00:00.000Z',
        management: {phase:'ended'}, members: {'demo-a':{status:'active'},'demo-b':{status:'active'}}, reactions: {}, updates: []},
      {id: 'demo-action-1', title: '校园光影采集', summary: '周五傍晚带上手机走一圈，把喜欢的校园角落拍下来。', kind: '兴趣实践',
        mode: '公开加入', creator: 'demo-b', created_at: '2026-11-12T10:30:00.000Z', members: {}, reactions: {}, updates: []},
      {id: 'demo-action-2', title: '做一份友好的校园地图', summary: '从教室到食堂，看看哪些路口需要更清晰的指引。', kind: '共同探索',
        mode: '申请加入', creator: 'demo-c', created_at: '2026-11-11T08:00:00.000Z', members: {}, reactions: {}, updates: []},
      {id: 'demo-action-3', title: '交换一项拿手技能', summary: '带一件擅长的小事来，剪辑、编织、写作都可以。', kind: '想法',
        mode: '公开加入', creator: 'demo-a', created_at: '2026-11-09T09:00:00.000Z', members: {}, reactions: {}, updates: []}
    ],
    shares: Object.fromEntries(DEMO_IDENTITIES.map(({id}) => [id, []]))
  };
}
function failure(status, code, message) {
  return Object.assign(new Error(message), {status, code});
}
function text(value, length, required = false) {
  if (typeof value !== 'string' || value.length > length || (required && !value.trim())) {
    throw failure(400, 'INVALID_INPUT', '请检查输入内容和长度');
  }
  return value.trim();
}
function demoLabel(id) {
  return DEMO_IDENTITIES.find(identity => identity.id === id)?.label;
}
function actionById(state, id) {
  const action = state.actions.find(row => row.id === id);
  if (!action || !canSeeAction(state, action)) throw failure(404, 'NOT_FOUND', '未找到这件事');
  return action;
}
function allowed(action, actor) {
  return action.creator === actor || action.members[actor]?.status === 'active';
}
function requireAccess(condition) {
  if (!condition) throw failure(403, 'FORBIDDEN', '这个演示身份没有操作权限');
}
function conflict(message = '状态已变更，请刷新后重试') {
  return failure(409, 'STATE_CONFLICT', message);
}
function actionView(action, actor, label) {
  const {id, title, summary, kind, mode, created_at} = action;
  const membership = action.members[actor];
  const mine = action.creator === actor;
  return {
    id, title, summary, kind, mode, created_at, ...actionState(action), archived: Boolean(action.archivedBy?.[actor]),
    canWithdraw: mine && !Object.entries(action.members).some(([id, row]) => id !== action.creator && row.status === 'active'), status: action.micro?.status || 'idea', micro: !!action.micro,
    join_mode: mode === JOIN_MODES[0] ? 'open' : 'approval',
    owner: label(action.creator), mine, canReview: mine && !actionState(action).closed && (mode === JOIN_MODES[1] || Object.values(action.members).some(row => row.status === 'pending')), canPost: allowed(action, actor),
    joined: membership?.status === 'active', requested: membership?.status === 'pending',
    rejected: membership?.status === 'rejected', requestId: membership?.request_id,
    saved: !!action.reactions[actor]?.saved, interested: !!action.reactions[actor]?.interested
  };
}
function timePage(items, cursor) {
  const offset = cursor == null ? 0 : Number(cursor);
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw failure(400, 'INVALID_CURSOR', '分页已失效，请刷新');
  }
  const next = offset + PAGE_SIZE;
  return {items: items.slice(offset, next), cursor: next < items.length ? String(next) : null};
}
function nextCursor({items, cursor}) {
  return {items, next_cursor: cursor};
}
function matchesView(action, view) {
  switch (view) {
    case 'discover':
    case 'friends': return !action.closed;
    case 'completed': return action.phase === 'ended';
    case 'archive': return action.archived;
    case 'mine': return action.mine;
    case 'participating': return action.joined;
    case 'saved': return action.saved;
    case 'personal': return action.mine || action.joined || action.requested;
    default: return false;
  }
}

export function createDemoRepository(storage = globalThis.localStorage) {
  const read = () => {
    const raw = storage.getItem(STORAGE_KEY);
    return raw === null ? initialState() : JSON.parse(raw);
  };
  const label = (id, state = read()) => state.displayNames?.[id]?.name || demoLabel(id);
  const write = (apply, expectedActor) => {
    const state = read();
    if (expectedActor && state.actor !== expectedActor) throw conflict('体验身份已切换，请重新打开个人主页');
    const value = apply(state, state.actor);
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      throw failure(503, 'STORAGE_WRITE_FAILED', '浏览器无法保存本机数据。请检查存储权限或空间后重试。');
    }
    return value;
  };

  const areFriends = (state, a, b) => !blocked(state,a,b) && (state.connections || []).some(row =>
    !row.endedAt && ((row.from === a && row.to === b) || (row.to === a && row.from === b)));
  function chatRoom(state, kind, id) {
    if (kind === 'direct' && areFriends(state,state.actor,id)) {
      return {title:label(id,state), key:[state.actor,id].sort().join(':')};
    }
    const group = kind === 'group' ? (state.chatGroups || []).find(row => row.id === id) : null;
    if (group?.members[state.actor] === 'active') return {title:group.title,key:group.id};
    throw failure(404,'CHAT_UNAVAILABLE','当前无法进入这个聊天。');
  }

  function growthEntry(state, action) {
    const actor = state.actor;
    const own = action.creator === actor;
    const membership = action.members[actor];
    const former = action.pastParticipants?.[actor];
    const reflection = state.growthReflections?.[actor]?.[action.id] || '';
    if (!own && membership?.status !== 'active' && !former) return null;
    const visible = canSeeAction(state,action);
    const participatedAt = membership?.joinedAt || former?.joinedAt;
    return {id:action.id,title:visible ? action.title : '一项目前不可打开的行动',
      phase:visible ? actionState(action).phase : null, visible,
      role:own ? '我发起的' : membership?.status === 'active' ? '我参加的' : '曾参加',
      date:participatedAt || action.created_at, dateLabel:participatedAt ? '参加于' : '行动发起于', reflection};
  }

  return {
    ...createOfferService({read, write, label, blocked}),
    ...createExpressionService({read, write, label, blocked}),
    ...createSocialService({read, write, label, identities: DEMO_IDENTITIES}),
    ...createMessageService({read, write, label, blocked}),
    ...createPracticeService({read, write, actionById, label}),
    listGrowthEntries() {
      const state = read();
      return state.actions.map(action => growthEntry(state,action)).filter(Boolean)
        .sort((a,b) => b.date.localeCompare(a.date));
    },
    getGrowthEntry(id) {
      const state = read();
      const action = state.actions.find(row => row.id === id);
      return action ? growthEntry(state,action) : null;
    },
    saveGrowthReflection(id, value, actor) {
      const reflection = text(value,500);
      return write(state => {
        const action = state.actions.find(row => row.id === id);
        requireAccess(action && growthEntry(state,action));
        state.growthReflections ||= {};
        state.growthReflections[state.actor] ||= {};
        if (reflection) state.growthReflections[state.actor][id] = reflection;
        else delete state.growthReflections[state.actor][id];
      },actor);
    },
    getChat(kind, id) {
      const state = read();
      const room = chatRoom(state,kind,id);
      const messages = (state.chatMessages?.[room.key] || []).filter(row => !blocked(state,state.actor,row.author))
        .map(row => ({...row,name:label(row.author,state),mine:row.author === state.actor}));
      return {title:room.title,messages};
    },
    sendChat(kind, id, body, actor) {
      const message = text(body,500,true);
      return write(state => {
        const room = chatRoom(state,kind,id);
        state.chatMessages ||= {};
        state.chatMessages[room.key] ||= [];
        state.chatMessages[room.key].push({id:crypto.randomUUID(),author:state.actor,body:message,time:new Date().toISOString()});
      },actor);
    },
    listChatGroups() {
      const state = read();
      return (state.chatGroups || []).filter(row => row.members[state.actor] === 'active' ||
        (row.members[state.actor] === 'pending' && areFriends(state,state.actor,row.owner)))
        .map(row => ({id:row.id,title:row.title,owner:label(row.owner,state),pending:row.members[state.actor] === 'pending'}));
    },
    createChatGroup(title, people, actor) {
      const name = text(title,40,true);
      return write(state => {
        const invited = [...new Set(people)];
        if (!invited.length || invited.some(id => !areFriends(state,state.actor,id))) {
          throw failure(400,'INVALID_INVITE','请选择至少一位当前好友。');
        }
        const id = crypto.randomUUID();
        state.chatGroups ||= [];
        state.chatGroups.unshift({id,title:name,owner:state.actor,members:{
          [state.actor]:'active', ...Object.fromEntries(invited.map(member => [member,'pending']))
        }});
        return id;
      },actor);
    },
    decideChatGroup(id, decision, actor) {
      return write(state => {
        const room = (state.chatGroups || []).find(row => row.id === id);
        const status = room?.members[state.actor];
        if (status === 'pending' && ['active','declined'].includes(decision) && areFriends(state,state.actor,room.owner)) {
          room.members[state.actor] = decision;
        } else if (status === 'active' && decision === 'left') {
          room.members[state.actor] = decision;
        } else {
          throw failure(404,'CHAT_UNAVAILABLE','当前无法处理这个群聊。');
        }
      },actor);
    },
    identity() {
      const state = read();
      return {id: state.actor, label: label(state.actor, state)};
    },
    switchIdentity(id) {
      if (!demoLabel(id)) throw failure(400, 'INVALID_IDENTITY', '请选择一个演示身份');
      return write(state => { state.actor = id; return {id, label: label(id, state)}; });
    },
    reset() {
      storage.removeItem(STORAGE_KEY);
    },
    listActions({view = 'discover', kind, cursor, query = '', creatorId} = {}) {
      const state = read();
      const friends = view === 'friends' ? new Set(this.listConnections().relations.map(row => row.otherId)) : null;
      const items = state.actions.filter(action => canSeeAction(state, action) &&
        (!friends || friends.has(action.creator)) && (!creatorId || action.creator === creatorId) &&
        (view !== 'completed' || Object.entries(action.members).some(([id,row]) => id !== action.creator && row.status === 'active'))).map(action => actionView(action, state.actor, id => label(id, state)))
        .filter(action => (view === 'archive' || !action.archived) && (!kind || action.kind === kind) &&
          matchesView(action, view) && [action.title, action.summary, action.owner, action.kind].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
      return timePage(items, cursor);
    },
    getAction(id) {
      const state = read();
      return actionView(actionById(state, id), state.actor, id => label(id, state));
    },
    createAction({title, summary, kind, mode}) {
      if (!KINDS.includes(kind) || !JOIN_MODES.includes(mode)) {
        throw failure(400, 'INVALID_CHOICE', '请选择行动类型与加入方式');
      }
      const fields = {title: text(title, 60, true), summary: text(summary, 1000, true), kind, mode};
      return write((state, actor) => {
        const id = globalThis.crypto.randomUUID();
        state.actions.unshift({...fields, id, creator: actor, created_at: new Date().toISOString(),
          members: {}, reactions: {}, updates: []});
        return {id};
      });
    },
    setReaction(id, field, value) {
      if (!['saved', 'interested'].includes(field)) {
        throw failure(400, 'INVALID_CHOICE', '无效的互动类型');
      }
      write((state, actor) => {
        const action = actionById(state, id);
        action.reactions[actor] ||= {};
        action.reactions[actor][field] = Boolean(value);
      });
    },
    join(id, expectedActor) {
      return write((state, actor) => {
        const action = actionById(state, id);
        if (actionState(action).closed) throw conflict('这件事已结束或取消。');
        if (pendingInvite(state, id, actor)) throw conflict('请先选择是否接受邀请。');
        if (action.creator === actor) throw conflict('不能申请自己发起的行动');
        const current = action.members[actor];
        if (current?.status === 'rejected') throw conflict('此申请未通过，暂不能再次提交');
        if (!current) requireRecruitment(action);
        const membership = current || {
          request_id: globalThis.crypto.randomUUID(), status: action.mode === JOIN_MODES[0] ? 'active' : 'pending',
          ...(action.mode === JOIN_MODES[0] ? {joinedAt:new Date().toISOString()} : {})
        };
        action.members[actor] = membership;
        if (!current) notify(state, {from: actor, to: action.creator,
          type: membership.status === 'pending' ? 'action-request' : 'action-joined',
          objectId: id, eventId: membership.request_id, quietMs: 600000});
        return {...membership};
      }, expectedActor);
    },
    leave(id, requestId, expectedActor) {
      write((state, actor) => {
        const action = actionById(state, id);
        const current = action.members[actor];
        if (!current) return;
        if (current.request_id !== requestId || current.status === 'rejected') throw conflict();
        if (current.status === 'active') {
          action.pastParticipants ||= {};
          action.pastParticipants[actor] = {joinedAt:current.joinedAt};
        }
        delete action.members[actor];
      }, expectedActor);
    },
    getRequests(id, cursor) {
      const state = read();
      const action = actionById(state, id);
      requireAccess(action.creator === state.actor);
      const items = Object.entries(action.members).filter(([, request]) => request.status === 'pending')
        .map(([user_id, request]) => ({user_id, ...request, display_label: label(user_id, state)}));
      return nextCursor(timePage(items, cursor));
    },
    review(id, user, requestId, status) {
      if (!['active', 'rejected'].includes(status)) {
        throw failure(400, 'INVALID_CHOICE', '请选择同意或拒绝');
      }
      return write((state, actor) => {
        const action = actionById(state, id);
        requireAccess(action.creator === actor);
        if (actionState(action).closed) throw conflict('这件事已结束或取消。');
        const current = Object.hasOwn(action.members, user) ? action.members[user] : null;
        if (!current || current.request_id !== requestId || !['pending', status].includes(current.status)) throw conflict();
        if (current.status === 'pending') {
          if (status === 'active') requireRecruitment(action);
          if (blocked(state, actor, user)) throw conflict();
          current.status = status;
          if (status === 'active') current.joinedAt = new Date().toISOString();
          notify(state, {from: actor, to: user, type: 'action-result', objectId: id, eventId: requestId,
            detail: status, quietMs: 600000});
        }
        return {...current};
      });
    },
    getUpdates(id, cursor) {
      const state = read();
      const action = actionById(state, id);
      requireAccess(allowed(action, state.actor));
      const rows = action.updates.map(row => {
        // Older demo writes used one of the fixed role aliases as their author snapshot.
        const authorId = row.authorId || DEMO_IDENTITIES.find(identity => identity.label === row.by)?.id;
        return {...row, authorId, by: authorId ? label(authorId, state) : row.by};
      }).filter(row => !row.authorId || !blocked(state, state.actor, row.authorId));
      return timePage(rows, cursor);
    },
    addUpdate(id, content, expectedActor) {
      const note = text(content, 500, true);
      return write((state, actor) => {
        const action = actionById(state, id);
        requireAccess(allowed(action, actor));
        if (['cancelled', 'withdrawn'].includes(actionState(action).phase)) throw conflict('已取消的微行动不能添加记录。');
        const item = {id: globalThis.crypto.randomUUID(), text: note, by: label(actor, state), authorId: actor};
        action.updates.unshift(item);
        const participants = Object.keys(action.members).filter(user => action.members[user].status === 'active');
        for (const user of [action.creator, ...participants]) {
          notify(state, {from: actor, to: user, type: 'action-progress', objectId: id, eventId: item.id, quietMs: 120000});
        }
        return item;
      }, expectedActor);
    },
    getDisplayName() {
      const state = read();
      return state.displayNames?.[state.actor]?.name || '';
    },
    saveDisplayName({name, confirm}, expectedActor) {
      const value = text(name, 30);
      if (value && confirm !== 'yes') throw failure(400, 'CONFIRM_REQUIRED', '请确认显示名将在共同体内公开。');
      return write((state, actor) => {
        state.displayNames ??= {};
        const before = state.displayNames[actor]?.name || '';
        if (value !== before) {
          if (value) state.displayNames[actor] = {name: value, updatedAt: new Date().toISOString()};
          else delete state.displayNames[actor];
          state.displayNameAudit ??= [];
          state.displayNameAudit.push({actor, operation: value ? 'publish' : 'withdraw', at: new Date().toISOString()});
        }
        return label(actor, state);
      }, expectedActor);
    },
    getProfile() {
      const state = read();
      return state.profiles[state.actor];
    },
    saveProfile({name, bio = '', interests = ''}, expectedActor) {
      const profile = {name: text(name, 30, true), bio: text(bio, 300), interests: text(interests, 500), visibility: '仅自己'};
      return write((state, actor) => {
        state.profiles[actor] = profile;
        return profile;
      }, expectedActor);
    },
    getPublishedInterest() {
      const state = read();
      return {content: state.interests[state.actor]?.content || ''};
    },
    publishInterest(content, expectedActor) {
      const value = text(content, 500, true);
      return write((state, actor) => {
        const id = state.interests[actor]?.id || globalThis.crypto.randomUUID();
        state.interests[actor] = {id, content: value};
        return {content: value};
      }, expectedActor);
    },
    withdrawInterest(expectedActor) {
      write((state, actor) => { delete state.interests[actor]; }, expectedActor);
    },
    listInterests(cursor) {
      const state = read();
      const items = Object.entries(state.interests).filter(([actor]) => actor !== state.actor && !blocked(state, state.actor, actor))
        .map(([, {id, content}]) => ({id, content}));
      return nextCursor(timePage(items, cursor));
    },
    getShares() {
      const state = read();
      return state.shares[state.actor];
    },
    addShare(content) {
      const note = text(content, 500, true);
      write((state, actor) => {
        state.shares[actor].unshift({id: globalThis.crypto.randomUUID(), text: note});
      });
    },
    removeShare(id) {
      write((state, actor) => {
        state.shares[actor] = state.shares[actor].filter(item => item.id !== id);
      });
    }
  };
}

export function listCommunityExpressions(repository, view) {
  const rows = repository.listExpressions({mine:view === 'mine'});
  if (view !== 'friends') return rows;
  const friends = new Set(repository.listConnections().relations.map(row=>row.otherId));
  return rows.filter(row=>friends.has(row.authorId));
}
