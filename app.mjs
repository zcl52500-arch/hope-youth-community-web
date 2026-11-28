import {createDemoRepository, DEMO_IDENTITIES, KINDS, JOIN_MODES, STORAGE_KEY} from './data.mjs';
import {TOPICS, MAX_EXPRESSION_LENGTH} from './expressions.mjs';
import './pwa.mjs';

const repository = createDemoRepository();
const content = document.querySelector('#content');
const identity = document.querySelector('#identity');
const message = document.querySelector('#message');
const resetDialog = document.querySelector('#reset-dialog');
let filter = '';
let homeView = 'all';
let homeLimit = 20;
let listView = 'discover';
let cursor;
let expanded = [];

function node(tag, attributes = {}, ...children) {
  const result = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name.startsWith('on')) result.addEventListener(name.slice(2), value);
    else if (name === 'class') result.className = value;
    else result.setAttribute(name, value);
  }
  result.append(...children.flat().filter(child => child != null));
  return result;
}
const text = (value, kind = '') => node('p', {class: kind}, value);
const title = (value, control) => node('div', {class: 'page-title'}, node('h1', {}, value), control);
const button = (label, handler, attributes = {}) => node('button', {type: 'button', onclick: handler, ...attributes}, label);
const link = (label, href, kind = '') => node('a', {href, class: kind}, label);
const buttons = (...children) => node('div', {class: 'buttons'}, children);
const grid = items => node('div', {class: 'grid'}, items);
const card = (...children) => node('article', {class: 'card'}, children);
const pill = (value, tone = 'blue') => node('span', {class: 'pill', 'data-tone': tone}, value);
const kindTone = kind => kind === '想法' || kind === '具体活动' ? 'yellow' : kind === '兴趣实践' || kind === '持续项目' ? 'green' : 'blue';
const actionUrl = id => '#action/' + encodeURIComponent(id);
const create = () => link('发起一件事', '#create', 'primary');

function flash(value, error = false) {
  message.hidden = !value;
  message.textContent = value;
  message.classList.toggle('error', error);
}
async function perform(work, notice, fallback) {
  try {
    await work();
    if (notice) flash(notice);
  } catch (error) {
    flash(error.message || '操作失败，请重试。', true);
    if (fallback) await fallback();
  }
}
function control(label, field) { return node('label', {}, label, field); }
function input(name, value = '', max, required = false) {
  const el = node('input', {name, maxlength: max, value});
  el.required = required;
  return el;
}
function area(name, value = '', max, required = false) {
  const el = node('textarea', {name, maxlength: max}, value);
  el.required = required;
  return el;
}
function dropdown(name, options) {
  return node('select', {name}, options.map(option => node('option', {value: option}, option)));
}
function form(submitLabel, handler, ...children) {
  const element = node('form', {class: 'form'}, children,
    node('button', {class: 'primary', type: 'submit'}, submitLabel));
  element.addEventListener('submit', event => {
    event.preventDefault();
    const submit = element.querySelector('button[type=submit]');
    submit.disabled = true;
    perform(() => handler(Object.fromEntries(new FormData(element)))).finally(() => { submit.disabled = false; });
  });
  return element;
}
function route() {
  const value = location.hash.slice(1);
  if (value.startsWith('conversation/')) return {name: 'conversation', id: decodeURIComponent(value.slice(13)), nav: 'home'};
  if (value.startsWith('member/')) return {name: 'member', id: decodeURIComponent(value.slice(7)), nav: 'partners'};
  if (value.startsWith('partners/')) return {name: 'partners', view: value.slice(9), nav: 'partners'};
  if (value === 'responses') return {name: 'responses', nav: 'profile'};
  if (value === 'my-expressions') return {name: 'home', nav: 'home', mine: true};
  if (value === 'share' || value.startsWith('share/')) return {name: 'share', id: value.slice(6), nav: 'home'};
  if (value.startsWith('action/')) return {name: 'action', id: decodeURIComponent(value.slice(7)), nav: 'actions'};
  if (['home', 'partners', 'actions', 'profile', 'create'].includes(value)) {
    return {name: value, nav: value === 'create' ? 'actions' : value};
  }
  return {name: 'home', nav: 'home'};
}
function actionCard(item) {
  return card(pill(item.kind, kindTone(item.kind)), pill(item.mode, 'green'), node('h3', {}, link(item.title, actionUrl(item.id))),
    text(item.summary), text('发起者 · ' + item.owner, 'meta'));
}
function feedFilter(choices, selected, change, label) {
  return node('div', {class: 'buttons filters', 'aria-label': label}, choices.map(([value, name]) =>
    button(name, () => change(value), {'aria-pressed': String(selected === value)})));
}

function expressionCard(item, actor) {
  const time = new Intl.DateTimeFormat('zh-CN', {dateStyle: 'medium', timeStyle: 'short'}).format(new Date(item.createdAt));
  const status = item.status === 'withdrawn' ? '已撤回' : item.visibility === 'private' ? '仅自己可见' : '';
  const publiclyVisible = item.status === 'active' && item.visibility === 'members';
  const controls = item.mine && item.status === 'active' ? buttons(
    link('编辑动态', '#share/' + encodeURIComponent(item.id), 'link'),
    button('撤回动态', () => perform(async () => {
      repository.withdrawExpression(item.id, actor);
      await render();
    }, '动态已撤回。'))
  ) : null;
  return node('article', {class: 'card expression-card'},
    node('div', {class: 'expression-meta'}, publiclyVisible ? link(item.author, memberUrl(item.authorId)) : node('strong', {}, item.author), node('time', {datetime: item.createdAt}, time),
      item.topic ? pill(item.topic, 'green') : null, status ? pill(status, 'yellow') : null),
    text(item.body, 'expression-body'), buttons(
      publiclyVisible ? link('回应与评论', conversationUrl(item.id), 'link') : null,
      publiclyVisible && !item.mine ? link('认识一下', memberUrl(item.authorId), 'link') : null, controls));
}

function home(own = false) {
  const view = own ? 'mine' : homeView;
  const mine = view === 'mine';
  const actor = repository.identity().id;
  const entries = view === 'actions' ? [] : repository.listExpressions({mine})
    .map(item => ({time: item.createdAt, render: () => expressionCard(item, actor)}));
  if (view === 'all' || view === 'actions') {
    let after;
    do {
      const result = repository.listActions({kind: view === 'actions' ? filter || undefined : undefined, cursor: after});
      entries.push(...result.items.map(item => ({time: item.created_at, render: () => actionCard(item)})));
      after = result.cursor;
    } while (after);
  }
  entries.sort((a, b) => b.time.localeCompare(a.time));
  const select = feedFilter([['all', '全部'], ['expressions', '动态'], ['actions', '行动'], ['mine', '我的动态']],
    view, value => {
      homeView = value;
      filter = '';
      homeLimit = 20;
      if (own) location.hash = '#home';
      else render();
    }, '内容筛选');
  const kinds = view === 'actions' ? feedFilter([['', '全部类型'], ...KINDS.map(kind => [kind, kind])],
    filter, value => {
      filter = value;
      homeLimit = 20;
      render();
    }, '行动筛选') : null;
  return node('div', {}, node('section', {class: 'hero'}, node('h1', {}, '今天，想做点什么？'),
    text('从一个兴趣开始，遇见伙伴，一起把想法变成行动。'),
    buttons(link('分享一下', '#share', 'primary'), link('发起一件事', '#create', 'secondary'))),
    node('h2', {}, '正在发生'), select, kinds,
    entries.length ? node('div', {class: 'feed'}, entries.slice(0, homeLimit).map(item => item.render())) :
      card(text(mine ? '你还没有动态。也可以先保存一条仅自己可见的记录。' : '暂无符合条件的内容。')),
    entries.length > homeLimit ? button('加载更多', () => {homeLimit += 20; render();}) : null);
}

async function discovery() {
  const result = await repository.listActions({view: listView, cursor});
  const items = expanded.concat(result.items);
  const filters = feedFilter([['discover', '全部'], ['mine', '我发起的'], ['participating', '我参与的'], ['saved', '收藏']],
    listView, value => {
      listView = value;
      expanded = [];
      cursor = undefined;
      render();
    }, '行动筛选');
  return node('div', {}, title('一起行动', create()), filters,
    items.length ? grid(items.map(actionCard)) : card(text('暂无行动。可以试试其他筛选，或发起一个想法。')),
    result.cursor ? button('加载更多行动', () => {expanded = items; cursor = result.cursor; render();}) : null);
}

function expressionEditor(id) {
  const item = id ? repository.getOwnExpression(decodeURIComponent(id)) : null;
  if (item?.status === 'withdrawn') throw Error('这条动态已撤回。');
  const actor = repository.identity().id;
  const topic = dropdown('topic', ['不选话题', ...TOPICS]);
  topic.options[0].value = '';
  topic.value = item?.topic || '';
  const visibility = node('select', {name: 'visibility'},
    node('option', {value: 'private'}, '仅自己可见'),
    node('option', {value: 'members'}, '共同体成员可见'));
  visibility.value = item?.visibility || 'private';
  const editor = form('保存私人记录', fields => {
    const saved = item ? repository.editExpression(item.id, fields, actor) : repository.createExpression(fields, actor);
    location.hash = '#home';
    homeView = saved.visibility === 'private' ? 'mine' : 'all';
    homeLimit = 20;
    flash(saved.visibility === 'private' ? '已保存，仅当前体验身份可见。' : '动态已发布，其他体验身份可见。');
  }, control('写点什么', area('body', item?.body || '', MAX_EXPRESSION_LENGTH, true)),
    node('div', {class: 'expression-options'}, control('话题（可选）', topic), control('可见范围', visibility)),
    text('可以只写一句。请使用虚构信息。', 'muted'));
  const submit = editor.querySelector('button[type=submit]');
  function updateLabel() {
    submit.textContent = item ? '保存修改' : visibility.value === 'private' ? '保存私人记录' : '发布动态';
  }
  visibility.addEventListener('change', updateLabel);
  updateLabel();
  return node('section', {}, title(item ? '编辑动态' : '分享一下', link('返回正在发生', '#home')), editor);
}

function createPage() {
  return node('div', {}, title('发起一件事'),
    form('发布演示行动', async values => {
      const result = await repository.createAction(values);
      location.hash = actionUrl(result.id);
      flash('行动已发布到本机演示。');
    }, control('行动名称', input('title', '', 60, true)), control('简单介绍', area('summary', '', 1000, true)),
    control('行动类型', dropdown('kind', KINDS)), control('加入方式', dropdown('mode', JOIN_MODES)),
    text('体验身份可以看到行动简介。请勿填写真实姓名或联系方式。', 'muted')));
}
async function detail(id) {
  let item;
  try { item = await repository.getAction(id); }
  catch (error) { if (error.status !== 404) throw error; }
  if (!item) return card(text('找不到这件事。'), link('返回行动列表', '#actions'));
  const mutate = (work, notice) => perform(async () => {await work(); await render();}, notice);
  const participation = !item.mine && !item.rejected
    ? item.joined || item.requested
      ? button(item.joined ? '退出行动' : '撤回申请', () => mutate(() => repository.leave(id, item.requestId),
        item.joined ? '已退出行动。' : '已撤回申请。'))
      : button(item.mode === '公开加入' ? '加入行动' : '申请加入', () => mutate(() => repository.join(id), '已提交参与意愿。'), {class: 'primary'})
    : null;
  const status = item.mine ? '你是发起者' : item.joined ? '已加入' : item.requested ? '等待发起者审核' : item.rejected ? '申请未获通过' : '';
  const requestBlock = item.canReview ? await repository.getRequests(id) : null;
  const updateBlock = item.canPost ? await repository.getUpdates(id) : null;
  const requestCards = [];
  if (requestBlock) {
    let current = requestBlock;
    while (current) {
      for (const row of current.items) requestCards.push(card(node('h3', {}, row.display_label),
        buttons(button('同意', () => mutate(() => repository.review(id, row.user_id, row.request_id, 'active'), '已同意申请。')),
          button('拒绝', () => mutate(() => repository.review(id, row.user_id, row.request_id, 'rejected'), '已处理申请。')))));
      current = current.next_cursor ? await repository.getRequests(id, current.next_cursor) : null;
    }
  }
  const updates = updateBlock ? updateBlock.items.map(row => card(text(row.by, 'meta'), text(row.text))) : [];
  const moreUpdates = updateBlock?.cursor ? button('更多进展', async event => {
    const control = event.currentTarget;
    control.disabled = true;
    await perform(async () => {
      const result = await repository.getUpdates(id, control.dataset.cursor);
      control.before(...result.items.map(row => card(text(row.by, 'meta'), text(row.text))));
      if (result.cursor) control.dataset.cursor = result.cursor;
      else control.remove();
    });
    control.disabled = false;
  }, {'data-cursor': updateBlock.cursor}) : null;
  return node('div', {}, title(item.title, link('返回行动列表', '#actions')), card(pill(item.kind, kindTone(item.kind)), pill(item.mode, 'green'),
    text(item.summary), text('发起者 · ' + item.owner, 'meta'), status ? text(status) : null,
    buttons(participation,
      button(item.interested ? '取消兴趣' : '表达兴趣', () => mutate(() => repository.setReaction(id, 'interested', !item.interested))),
      button(item.saved ? '取消收藏' : '收藏行动', () => mutate(() => repository.setReaction(id, 'saved', !item.saved))))),
    requestBlock ? node('section', {}, node('h2', {}, '参与申请'),
      requestCards.length ? grid(requestCards) : text('暂无待审核申请。', 'muted')) : null,
    node('section', {}, node('h2', {}, '行动进展'),
      updateBlock ? node('div', {},
        form('记录进展', async ({note}) => { await repository.addUpdate(id, note); await render(); flash('进展已记录。'); },
          control('写下观察和进展', area('note', '', 500, true))),
        updates.length ? grid(updates) : text('还没有进展。', 'muted'), moreUpdates
      ) : text('进展仅发起者和当前参与者可见。')));
}
const memberUrl = id => '#member/' + encodeURIComponent(id);
const conversationUrl = id => '#conversation/' + encodeURIComponent(id);

function changeAndRender(work, notice) {
  return perform(async () => {
    work();
    await render();
  }, notice);
}

function reportBox(type, targetId, actor) {
  return node('details', {class: 'report-box'}, node('summary', {}, '举报'),
    text('仅保存本机演示记录，暂无受理或自动处置。', 'muted'),
    form('保存举报记录', async ({reason}) => {
      repository.report({type, targetId, reason}, actor);
      await render();
      flash('已保存本机举报记录。');
    }, control('举报原因', area('reason', '', 160, true))));
}

function conversation(id) {
  const actor = repository.identity().id;
  const {expression, reactions, comments} = repository.getConversation(id);
  const replyButtons = reactions.map(({kind, selected}) => button(kind, () => changeAndRender(
    () => repository.setResponse(id, kind, !selected, actor), selected ? '回应已撤销。' : '回应已保存。'
  ), {'aria-pressed': String(selected)}));
  const responds = expression.mine ? reactions.filter(row => row.members.length).map(row =>
    node('section', {class: 'card'}, node('h3', {}, row.kind), row.members.map(({id, name}) =>
      node('p', {}, link(name, memberUrl(id)), id !== actor ? link('认识一下', memberUrl(id), 'link') : null)))) : [];
  return node('section', {}, title('回应与评论', link('返回正在发生', '#home')),
    expressionCard(expression, actor),
    node('h2', {}, '轻量回应'), buttons(...replyButtons), responds,
    node('h2', {}, '评论'),
    form('发表评论', async ({body}) => {
      repository.addComment(id, body, actor);
      await render();
      flash('评论已发布。');
    }, control('写一条评论', area('body', '', 280, true))),
    comments.length ? node('div', {class: 'feed'}, comments.map(row => card(
      node('div', {class: 'expression-meta'}, link(row.author, memberUrl(row.authorId)),
        row.authorId !== actor ? link('认识一下', memberUrl(row.authorId), 'link') : null),
      text(row.body), row.canDelete ? button('删除评论', () => changeAndRender(
        () => repository.deleteComment(row.id, actor), '评论已删除。')) : null,
      row.authorId !== actor ? reportBox('comment', row.id, actor) : null))) : text('还没有评论。', 'muted'),
    !expression.mine ? reportBox('expression', id, actor) : null);
}

function memberPage(id) {
  const actor = repository.identity().id;
  const person = repository.getPublicMember(id);
  const {received, sent, relations} = repository.listConnections();
  const linked = relations.some(row => row.otherId === id);
  const pending = received.concat(sent).some(row => row.otherId === id && row.status === 'pending');
  return node('section', {}, title(person.name, link('返回认识伙伴', '#partners')),
    card(node('h2', {}, '主动公开的成员资料'), text(person.content || '这位演示成员尚未发布公开资料。')),
    person.mine ? link('管理公开资料', '#profile', 'link') :
      linked || pending ? link(linked ? '查看我的连接' : '查看连接请求', linked ? '#partners/connections' : '#partners/received', 'link') :
      form('发送连接请求', async ({reason}) => {
        repository.requestConnection(id, reason, actor);
        location.hash = '#partners/sent';
        flash('请求已发出，等待对方选择。');
      }, node('h2', {}, '认识一下'), text('对方可选择同意、拒绝或暂不处理。连接不会开放私人档案。', 'muted'),
      control('自我介绍或理由（可选）', area('reason', '', 160))),
    !person.mine ? buttons(button('屏蔽成员', () => perform(() => {
      repository.blockMember(id, actor);
      location.hash = '#partners/blocks';
    }, '已屏蔽。公开互动与连接申请将不再互相显示。'))) : null,
    !person.mine ? reportBox('member', id, actor) : null);
}

const requestStatus = {pending: '待处理', accepted: '已接受', rejected: '已拒绝', withdrawn: '已撤回'};
const partnerViews = [['', '发现伙伴'], ['connections', '我的连接'], ['received', '收到的请求'],
  ['sent', '发出的请求'], ['blocks', '已屏蔽']];
function connectionsSection(view) {
  const actor = repository.identity().id;
  const {received, sent, relations} = repository.listConnections();
  const resolve = (id, decision, notice) => changeAndRender(() => repository.resolveConnectionRequest(id, decision, actor), notice);
  const rows = view === 'connections' ? relations.map(row => card(node('h3', {}, link(row.name, memberUrl(row.otherId))),
    button('解除连接', () => changeAndRender(() => repository.endConnection(row.id, actor), '连接已解除。')))) :
    view === 'blocks' ? repository.listBlocks().map(row => card(node('h3', {}, row.name),
      button('解除屏蔽', () => changeAndRender(() => repository.unblockMember(row.id, actor), '已解除屏蔽。')))) :
    (view === 'received' ? received : sent).map(row => card(node('h3', {}, link(row.name, memberUrl(row.otherId))),
      pill(requestStatus[row.status]), row.reason ? text(row.reason) : null,
      row.status === 'pending' ? view === 'received' ? buttons(
        button('接受', () => resolve(row.id, 'accepted', '已建立连接。'), {class: 'primary'}),
        button('拒绝', () => resolve(row.id, 'rejected', '请求已拒绝。')),
        text('也可以暂不处理。', 'muted')) :
        button('撤回请求', () => resolve(row.id, 'withdrawn', '请求已撤回。')) : null));
  return rows.length ? grid(rows) : card(text('目前没有记录。'));
}

function partners(view = '') {
  const tabs = node('div', {class: 'buttons filters', 'aria-label': '伙伴页面'},
    partnerViews.map(([key, name]) => node('a', {href: key ? '#partners/' + key : '#partners',
      class: view === key ? 'secondary selected-link' : 'secondary', ...(view === key ? {'aria-current': 'page'} : {})}, name)));
  if (view) return node('section', {}, title('认识伙伴'), tabs, connectionsSection(view));
  const search = node('input', {type: 'search', placeholder: '搜索演示伙伴', maxlength: 80});
  const results = node('div');
  function refresh() {
    const rows = repository.discoverMembers(search.value);
    results.replaceChildren(rows.length ? grid(rows.map(row => card(node('h3', {}, link(row.name, memberUrl(row.id))),
      text(row.content || '尚未发布公开资料。'), link('认识一下', memberUrl(row.id), 'link')))) : card(text('没有匹配的伙伴。')));
  }
  search.addEventListener('input', refresh);
  refresh();
  return node('section', {}, title('认识伙伴', link('发布公开资料', '#profile', 'primary')), tabs,
    text('发现演示成员主动公开的兴趣、需求、技能与经验。', 'muted'),
    node('div', {class: 'filters'}, control('按关键词查找', search)), results);
}

function myResponses() {
  const rows = repository.listMyResponses();
  return node('section', {}, title('我的回应', link('返回我的空间', '#profile')),
    rows.length ? grid(rows.map(row => card(pill(row.kind), text(row.body), link('查看动态', conversationUrl(row.expressionId))))) :
      card(text('还没有可查看的回应。')));
}

function updateFeedback(output, value, error = false) {
  output.textContent = value;
  output.classList.toggle('error', error);
}

function profileForm(label, save, ...fields) {
  const feedback = node('p', {class: 'form-feedback', role: 'status'});
  function report(work, success) {
    try {
      work();
      updateFeedback(feedback, success);
    } catch (error) {
      updateFeedback(feedback, error.message || '操作失败，请重试。', true);
    }
  }
  const editor = form(label, fields => report(() => save.run(fields), save.success), ...fields, feedback);
  editor.addEventListener('invalid', () => updateFeedback(feedback, '请填写必填项后再提交。', true), true);
  editor.addEventListener('input', () => updateFeedback(feedback, ''));
  return {editor, report};
}

function publicationEditor(publication, actor) {
  const field = area('interest', publication.content, 500, true);
  const preview = text(publication.content);
  const heading = node('h3', {}, '当前已发布');
  const current = card(heading, preview);
  function showPublication(content) {
    preview.textContent = content;
    current.hidden = !content;
    withdraw.hidden = !content;
    editor.querySelector('button[type=submit]').textContent = content ? '更新已发布信息' : '发布给共同体成员';
  }
  const {editor, report} = profileForm('发布给共同体成员', {
    success: '发布成功。其他演示身份可在「认识伙伴」查看。',
    run({interest}) {
      const saved = repository.publishInterest(interest, actor);
      field.value = saved.content;
      showPublication(saved.content);
    }
  }, control('愿意公开的内容', field));
  const withdraw = button('撤回发布', () => report(() => {
    repository.withdrawInterest(actor);
    field.value = '';
    showPublication('');
    field.focus();
  }, '已撤回公开信息。私人档案已保留。'));
  editor.append(withdraw);
  showPublication(publication.content);
  return node('section', {}, node('h2', {}, '发布给共同体成员'),
    text('可以介绍兴趣、成长需求、技能、经验或希望寻找的伙伴。只有此处主动发布的文字对其他演示身份可见。请勿填写真实个人信息。', 'muted'),
    editor, current);
}

async function profile() {
  const actor = repository.identity().id;
  const mine = repository.getProfile();
  const publication = repository.getPublishedInterest();
  const notes = repository.getShares();
  const name = input('name', mine.name, 30, true);
  const bio = area('bio', mine.bio, 300);
  const interests = area('interests', mine.interests, 500);
  const archive = profileForm('保存到我的档案', {
    success: '已保存到我的档案，仅当前演示身份可见。',
    run(fields) {
      const saved = repository.saveProfile(fields, actor);
      name.value = saved.name;
      bio.value = saved.bio;
      interests.value = saved.interests;
    }
  }, control('昵称', name), control('个人介绍', bio), control('私人兴趣记录', interests));
  return node('div', {}, title('我的空间'),
    buttons(link('我的动态', '#my-expressions', 'secondary'), link('我的回应', '#responses', 'secondary'),
      link('我的连接', '#partners/connections', 'secondary'), link('待处理的连接请求', '#partners/received', 'secondary')),
    node('h2', {}, '个人成长档案'), text('此处只保存私人档案。其他演示身份无法在网页体验中看到这些字段。', 'muted'),
    archive.editor,
    publicationEditor(publication, actor),
    node('h2', {}, '我的记录'), text('演示笔记仅在当前体验身份的视图中显示。', 'muted'),
    form('保存笔记', async ({note}) => { await repository.addShare(note); await render(); flash('笔记已保存。'); },
      control('记录一个想法或实践片段', area('note', '', 500, true))),
    notes.length ? grid(notes.map(note => card(text(note.text), button('删除笔记', () => perform(async () => {
      await repository.removeShare(note.id);
      await render();
    }, '笔记已删除。'))))) : text('还没有笔记。', 'muted'));
}
let renderId = 0;
async function render(focus = false) {
  const attempt = ++renderId;
  try {
    const current = route();
    document.querySelectorAll('nav [data-route]').forEach(item => {
      if (item.dataset.route === current.nav) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
    const view = current.name === 'home' ? home(current.mine) : current.name === 'actions' ? await discovery() :
      current.name === 'share' ? expressionEditor(current.id) :
      current.name === 'action' ? await detail(current.id) : current.name === 'create' ? createPage() :
        current.name === 'partners' ? partners(current.view) : current.name === 'conversation' ? conversation(current.id) :
        current.name === 'member' ? memberPage(current.id) : current.name === 'responses' ? myResponses() : await profile();
    if (attempt !== renderId) return;
    content.replaceChildren(view);
    if (focus) content.focus();
  } catch (error) {
    if (attempt !== renderId) return;
    content.replaceChildren(title('暂时无法打开页面'), card(text(error.message || '请刷新后重试。'), link('返回首页', '#home')));
  }
}
function resetList() {
  filter = '';
  listView = 'discover';
  cursor = undefined;
  expanded = [];
}
identity.replaceChildren(...DEMO_IDENTITIES.map(({id, label}) => node('option', {value: id}, label)));
await perform(async () => { identity.value = (await repository.identity()).id; });
identity.addEventListener('change', () => perform(async () => {
  content.replaceChildren();
  await repository.switchIdentity(identity.value);
  homeView = 'all';
  homeLimit = 20;
  resetList();
  await render(true);
}, '已切换体验身份。'));
window.addEventListener('storage', event => {
  if (event.key !== null && event.key !== STORAGE_KEY) return;
  content.replaceChildren();
  perform(async () => {
    identity.value = (await repository.identity()).id;
    resetList();
    await render();
  });
});
window.addEventListener('hashchange', () => {
  if (location.hash === '#content') return;
  resetList();
  render(true);
});
document.querySelector('#reset').addEventListener('click', () => {
  resetDialog.returnValue = '';
  resetDialog.showModal();
});
resetDialog.addEventListener('close', () => {
  if (resetDialog.returnValue !== 'reset') return;
  perform(async () => {
    await repository.reset();
    homeView = 'all';
    homeLimit = 20;
    resetList();
    identity.value = (await repository.identity()).id;
    location.hash = '#home';
    await render(true);
  }, '已恢复初始演示数据。');
});
await render();
