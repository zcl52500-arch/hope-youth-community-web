// Integration seam for a future approved browser identity provider.
export function createRemoteTransport({baseUrl, getAccessToken, fetcher = globalThis.fetch}) {
  const endpoint = new URL(baseUrl);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new TypeError('远程服务需要受信任的 HTTPS 地址');
  }
  const api = endpoint.href.replace(/\/$/, '') + '/api/v1/';
  return async function request(path, {method = 'GET', body, key, signal} = {}) {
    if (!/^\/[a-z][a-z0-9/-]*(?:\?[^#]*)?$/i.test(path) || path.includes('//')) throw new TypeError('无效 API 路径');
    const token = await getAccessToken();
    if (!token) throw new Error('缺少浏览器会话');
    const headers = {Authorization: 'Bearer ' + token, Accept: 'application/json'};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (key) headers['Idempotency-Key'] = key;
    const result = await fetcher(api + path.slice(1), {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal,
      cache: 'no-store', credentials: 'omit', redirect: 'error'
    });
    if (result.status === 204) return undefined;
    const data = await result.json();
    if (!result.ok) {
      throw Object.assign(new Error(data?.error?.message || '远程请求失败'), {
        code: data?.error?.code, status: result.status
      });
    }
    return data;
  };
}

const kinds = {idea: '想法', interest: '兴趣实践', exploration: '共同探索', project: '持续项目', event: '具体活动'};
const modes = {open: '公开加入', approval: '申请加入', invite: '邀请参与'};
const codeFor = (mapping, value) => Object.keys(mapping).find(key => mapping[key] === value);
const pathFor = id => {
  if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) throw new TypeError('远程行动需要有效编号');
  return '/actions/' + id;
};
function query(path, params) {
  const data = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value != null) data.set(key, value);
  return data.size ? path + '?' + data : path;
}
function action(row) {
  const viewer = row.viewer || {};
  const relation = viewer.membership || {};
  return {...row, kind: kinds[row.kind], mode: modes[row.join_mode], owner: row.organizer_label,
    mine: !!viewer.is_owner, canReview: !!viewer.can_review, canPost: !!viewer.can_post_update,
    joined: relation.status === 'active', requested: relation.status === 'pending',
    rejected: relation.status === 'rejected', requestId: relation.request_id,
    saved: !!viewer.reactions?.includes('favorite'), interested: !!viewer.reactions?.includes('interest')};
}

// The public demo never constructs this repository or transmits its local data.
export function createRemoteRepository(configuration) {
  const send = createRemoteTransport(configuration);
  const write = (method, path, body, key) => send(path, {method, body, key});
  return {
    async listActions({view, kind, cursor} = {}) {
      const result = await send(query('/actions', {view, kind: codeFor(kinds, kind), cursor}));
      return {items: result.items.map(action), cursor: result.next_cursor};
    },
    async getAction(id) { return action(await send(pathFor(id))); },
    createAction({title, summary, kind, mode}, key) {
      return write('POST', '/actions', {title, summary, kind: codeFor(kinds, kind), join_mode: codeFor(modes, mode)}, key);
    },
    join(id) { return write('PUT', pathFor(id) + '/membership'); },
    leave(id, request_id) { return write('DELETE', query(pathFor(id) + '/membership', {request_id})); },
    getRequests(id, cursor) { return send(query(pathFor(id) + '/members', {cursor})); },
    review(id, user, request_id, status) {
      return write('PUT', pathFor(id) + '/members/' + encodeURIComponent(user), {request_id, status});
    },
    async getUpdates(id, cursor) {
      const result = await send(query(pathFor(id) + '/updates', {cursor}));
      return {items: result.items.map(item => ({id: item.id, text: item.content, by: item.author_label})), cursor: result.next_cursor};
    },
    addUpdate(id, content, key) { return write('POST', pathFor(id) + '/updates', {content}, key); },
    setReaction(id, field, selected) {
      if (!['saved', 'interested'].includes(field)) throw new TypeError('无效互动类型');
      return write(selected ? 'PUT' : 'DELETE', pathFor(id) + '/reactions/' + (field === 'saved' ? 'favorite' : 'interest'));
    },
    async getProfile() {
      const {nickname, bio, interests} = await send('/me');
      return {name: nickname || '', bio: bio || '', interests: interests || '', visibility: '仅自己'};
    },
    saveProfile({name, bio, interests}) { return write('PUT', '/me', {nickname: name, bio, interests}); },
    getPublishedInterest() { return send('/me/published-interest'); },
    publishInterest(content) { return write('PUT', '/me/published-interest', {content}); },
    withdrawInterest() { return write('DELETE', '/me/published-interest'); },
    listInterests(cursor) { return send(query('/published-interests', {cursor})); }
  };
}
