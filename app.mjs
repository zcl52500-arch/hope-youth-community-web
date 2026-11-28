import {createDemoRepository, DEMO_IDENTITIES, KINDS, JOIN_MODES, STORAGE_KEY} from './data.mjs';
import './pwa.mjs';

const repository = createDemoRepository();
const content = document.querySelector('#content');
const identity = document.querySelector('#identity');
const message = document.querySelector('#message');
const resetDialog = document.querySelector('#reset-dialog');
let filter = '';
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
async function discovery(home) {
  const result = await repository.listActions({view: home ? 'discover' : listView, kind: home ? filter || undefined : undefined, cursor});
  const items = expanded.concat(result.items);
  const heading = home ? node('section', {class: 'hero'}, node('div', {}, node('h1', {}, '今天，想做点什么？'),
    text('从一个兴趣开始，遇见伙伴，一起把想法变成行动。'), create())) : title('一起行动', create());
  const choices = home ? [['', '全部'], ...KINDS.map(kind => [kind, kind])] :
    [['discover', '全部'], ['mine', '我发起的'], ['participating', '我参与的'], ['saved', '收藏']];
  const selection = home ? filter : listView;
  const filters = node('div', {class: 'buttons filters', 'aria-label': '行动筛选'}, choices.map(([value, label]) =>
    button(label, () => {
      if (home) filter = value;
      else listView = value;
      expanded = [];
      cursor = undefined;
      render();
    }, {'aria-pressed': String(selection === value)})));
  return node('div', {}, heading, home ? node('h2', {}, '正在发生') : null, filters,
    items.length ? grid(items.map(actionCard)) : card(text('暂无行动。可以试试其他筛选，或发起一个想法。')),
    result.cursor ? button('加载更多行动', () => { expanded = items; cursor = result.cursor; render(); }) : null);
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
async function partners() {
  const result = await repository.listInterests();
  const list = grid(result.items.map(item => card(text(item.content))));
  const more = result.next_cursor ? button('加载更多', async event => {
    const control = event.currentTarget;
    control.disabled = true;
    await perform(async () => {
      const page = await repository.listInterests(control.dataset.cursor);
      list.append(...page.items.map(item => card(text(item.content))));
      if (page.next_cursor) control.dataset.cursor = page.next_cursor;
      else control.remove();
    });
    control.disabled = false;
  }, {'data-cursor': result.next_cursor}) : null;
  return node('section', {}, title('认识伙伴', link('发布兴趣或需求', '#profile', 'primary')),
    text('查看其他体验身份主动发布的兴趣和成长需求。', 'muted'),
    result.items.length ? list : card(text('暂无其他体验身份发布的内容。')), more);
}
async function profile() {
  const [mine, publication, notes] = await Promise.all([repository.getProfile(), repository.getPublishedInterest(), repository.getShares()]);
  return node('div', {}, title('我的空间'),
    node('h2', {}, '个人成长档案'), text('仅当前体验身份可见。', 'muted'),
    form('保存档案', async fields => { await repository.saveProfile(fields); flash('私人档案已保存。'); },
      control('昵称', input('name', mine.name, 30, true)),
      control('个人介绍', area('bio', mine.bio, 300)),
      control('私人兴趣记录', area('interests', mine.interests, 500))),
    node('h2', {}, '发布兴趣或成长需求'), text('只有主动发布的这段文字会向其他体验身份显示。', 'muted'),
    form('发布给演示成员', async ({interest}) => { await repository.publishInterest(interest); await render(); flash('已发布。'); },
      control('愿意分享的内容', area('interest', publication.content, 500, true))),
    publication.content ? button('撤回发布', () => perform(async () => {
      await repository.withdrawInterest();
      await render();
    }, '已撤回。')) : null,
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
    const view = current.name === 'home' ? await discovery(true) : current.name === 'actions' ? await discovery(false) :
      current.name === 'action' ? await detail(current.id) : current.name === 'create' ? createPage() :
        current.name === 'partners' ? await partners() : await profile();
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
    resetList();
    identity.value = (await repository.identity()).id;
    location.hash = '#home';
    await render(true);
  }, '已恢复初始演示数据。');
});
await render();
