import {OFFER_TYPES} from './connections.mjs';
import {createAttachmentStore, IMAGE_ACCEPT, MAX_IMAGES, prepareImage} from './attachments.mjs';
import {createDemoRepository, DEMO_IDENTITIES, KINDS, JOIN_MODES, STORAGE_KEY} from './data.mjs';
import {TOPICS, MAX_EXPRESSION_LENGTH} from './expressions.mjs';
import './pwa.mjs';

const repository = createDemoRepository();
const attachments = createAttachmentStore();
const imageUrls = new Set();
let photoViewer;

function imageUrl(blob) {
  const url = URL.createObjectURL(blob);
  imageUrls.add(url);
  return url;
}

function releaseImage(url) {
  URL.revokeObjectURL(url);
  imageUrls.delete(url);
}

function clearImages() {
  photoViewer?.close();
  for (const url of imageUrls) releaseImage(url);
}

function openPhoto(url, number) {
  photoViewer?.close();
  const close = button('关闭大图', () => dialog.close());
  const dialog = node('dialog', {class: 'photo-viewer', 'aria-label': '查看大图'}, close,
    node('img', {src: url, alt: '动态图片 ' + number}));
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (photoViewer === dialog) photoViewer = undefined;
  });
  document.body.append(dialog);
  photoViewer = dialog;
  dialog.showModal();
}

function expressionImages(item) {
  if (!item.imageIds?.length) return null;
  const grid = node('div', {class: 'photo-grid', 'data-count': item.imageIds.length},
    item.imageIds.map((id, index) => {
      const tile = node('div', {class: 'photo-tile'}, text('正在读取图片', 'muted'));
      const number = index + 1;
      queueMicrotask(async () => {
        try {
          const row = await attachments.get(id);
          if (!tile.isConnected || !repository.expressionImageIds(item.id).includes(id)) return;
          if (!row) throw Error('图片已不可用。');
          const url = imageUrl(row.blob);
          const image = node('img', {src: url, alt: '', width: row.width, height: row.height, loading: 'lazy'});
          const view = button('查看图片 ' + number, () => {
            if (repository.expressionImageIds(item.id).includes(id)) openPhoto(url, number);
          }, {'aria-label': '查看图片 ' + number});
          view.replaceChildren(image);
          tile.replaceChildren(view);
        } catch {
          if (tile.isConnected) tile.replaceChildren(text('图片暂时无法读取。', 'muted'));
        }
      });
      return tile;
    }));
  return grid;
}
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
const create = () => link('发起一件事', '#create', 'secondary');
const startPractice = () => link('一起做件事', '#practice', 'primary');
const practiceStatus = {open: '可以一起做', ended: '已结束', cancelled: '已取消'};
const inviteStatus = {pending: '等待回应', accepted: '已接受', declined: '已谢绝', closed: '行动已关闭'};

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
  if (value.startsWith('conversation/')) {
    const [, id, focus] = value.split('/');
    return {name: 'conversation', id: decodeURIComponent(id), focus: focus && decodeURIComponent(focus), nav: 'home'};
  }
  if (value === 'practice' || value.startsWith('practice/')) return {name: 'practice', id: decodeURIComponent(value.slice(9)), nav: 'actions'};
  if (value === 'messages') return {name: 'messages'};
  if (value.startsWith('member/')) {
    const [, id, view] = value.split('/');
    return {name: 'member', id: decodeURIComponent(id), view, nav: 'partners'};
  }
  if (value.startsWith('partners/')) {
    const [, view, focus] = value.split('/');
    return {name: 'partners', view, focus, nav: 'partners'};
  }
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
  return card(pill(item.kind, kindTone(item.kind)), pill(item.micro ? practiceStatus[item.status] : item.mode, 'green'), node('h3', {}, link(item.title, actionUrl(item.id))),
    text(item.summary), text('发起者 · ' + item.owner, 'meta'));
}
function feedFilter(choices, selected, change, label) {
  return node('div', {class: 'buttons filters', 'aria-label': label}, choices.map(([value, name]) =>
    button(name, () => change(value), {'aria-pressed': String(selected === value)})));
}

function avatar(name) {
  return node('span', {class: 'member-avatar', 'aria-hidden': 'true'}, name.slice(-1));
}

function byline(name, id, createdAt, clickable = true, isAuthor = false) {
  const time = createdAt && new Intl.DateTimeFormat('zh-CN', {dateStyle: 'medium', timeStyle: 'short'}).format(new Date(createdAt));
  const elapsed = time ? Math.max(0, Date.now() - Date.parse(createdAt)) : 0;
  const relative = elapsed < 60000 ? '刚刚' : elapsed < 3600000 ? Math.floor(elapsed / 60000) + ' 分钟前'
    : elapsed < 86400000 ? Math.floor(elapsed / 3600000) + ' 小时前'
    : elapsed < 604800000 ? Math.floor(elapsed / 86400000) + ' 天前' : time;
  return node('div', {class: 'byline'}, clickable ? node('a', {href: memberUrl(id), class: 'avatar-link', 'aria-label': '查看' + name + '的成员主页'}, avatar(name)) : avatar(name), node('div', {},
    clickable ? link(name, memberUrl(id)) : node('strong', {}, name),
    isAuthor ? node('span', {class: 'author-mark'}, '作者') : null,
    time ? node('time', {datetime: createdAt, title: time},
      node('details', {class: 'post-time'}, node('summary', {}, relative), node('span', {}, time))) : null));
}

function more(label, ...items) {
  const actions = items.filter(Boolean);
  return actions.length ? node('details', {class: 'more-actions'},
    node('summary', {'aria-label': label}, '···'), node('div', {class: 'more-panel'}, actions)) : null;
}

function expressionCard(item, actor, interaction) {
  const status = item.status === 'withdrawn' ? '已撤回' : item.visibility === 'private' ? '仅自己可见' : '';
  const publiclyVisible = item.status === 'active' && item.visibility === 'members';
  const editing = item.mine && item.status === 'active';
  return node('article', {class: 'card expression-card'},
    node('header', {class: 'post-header'}, byline(item.author, item.authorId, item.createdAt, publiclyVisible),
      more('动态更多操作', editing ? link('编辑动态', '#share/' + encodeURIComponent(item.id)) : null,
        editing ? button('撤回动态', () => perform(async () => {
          const removed = repository.withdrawExpression(item.id, actor);
          await render();
          await attachments.remove(removed);
          flash('动态已撤回。');
        })) : null,
        interaction && !item.mine ? reportBox('expression', item.id, actor) : null)),
    item.body ? text(item.body, 'expression-body') : null, expressionImages(item),
    node('div', {class: 'offer-links'}, repository.getExpressionOffers(item.id).map(row =>
      item.mine && row.visibility === 'private' ? pill('私人关联 · ' + offerName(row)) :
        link(offerName(row), memberUrl(item.authorId) + '/offers', 'link'))),
    item.topic ? pill(item.topic, 'green') : null, status ? pill(status, 'yellow') : null,
    interaction || (publiclyVisible ? buttons(link('看动态', conversationUrl(item.id), 'link')) : null));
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
  const kinds = view === 'actions' ? feedFilter([['', '全部类型'], ...['微行动', ...KINDS].map(kind => [kind, kind])],
    filter, value => {
      filter = value;
      homeLimit = 20;
      render();
    }, '行动筛选') : null;
  return node('div', {}, node('section', {class: 'hero'}, node('h1', {}, '今天，想做点什么？'),
    text('从一个兴趣开始，遇见伙伴，一起把想法变成行动。'),
    buttons(link('分享一下', '#share', 'primary'), startPractice(), create())),
    node('h2', {}, '正在发生'), select, kinds,
    entries.length ? node('div', {class: 'feed'}, entries.slice(0, homeLimit).map(item => item.render())) :
      card(text(mine ? '你还没有动态。也可以先保存一条仅自己可见的记录。' : '暂无符合条件的内容。')),
    entries.length > homeLimit ? button('加载更多', () => {homeLimit += 20; render();}) : null);
}

async function discovery() {
  const inviteView = listView === 'invited';
  const result = inviteView ? {items: []} : await repository.listActions({view: listView, cursor});
  const items = expanded.concat(result.items);
  const invitations = inviteView ? repository.listPracticeInvitations() : [];
  const filters = feedFilter([
    ['discover', '发现可以参与的事'], ['mine', '我发起的事'], ['participating', '我参与的事'],
    ['invited', '等待我回应的邀请'], ['saved', '收藏']
  ], listView, value => {
    listView = value;
    expanded = [];
    cursor = undefined;
    render();
  }, '行动筛选');
  const listing = inviteView
    ? (invitations.length ? grid(invitations.map(row => card(node('h3', {}, link(row.title, actionUrl(row.actionId))),
      text(row.name + '邀请你一起做。', 'muted'), link('查看邀请', actionUrl(row.actionId), 'secondary'))))
      : card(text('目前没有待回应的邀请。')))
    : (items.length ? grid(items.map(actionCard)) : card(text('暂无行动。可以试试其他筛选，或发起一个想法。')));
  return node('div', {}, title('一起行动', buttons(startPractice(), create())), filters, listing,
    result.cursor ? button('加载更多行动', () => {expanded = items; cursor = result.cursor; render();}) : null);
}

function imagePicker(item) {
  const existingIds = item?.imageIds || [];
  const rows = existingIds.map(id => ({id}));
  const gallery = node('ol', {class: 'image-picker-list'});
  const status = node('p', {class: 'muted', role: 'status'});
  const choose = node('input', {type: 'file', accept: IMAGE_ACCEPT, multiple: ''});
  let loading = false;
  function update() {
    gallery.replaceChildren(...rows.map((row, index) => {
      const preview = row.url ? node('img', {src: row.url, alt: '预览图片 ' + (index + 1)}) : text('正在读取图片', 'muted');
      if (!row.url && !row.blob) {
        attachments.get(row.id).then(saved => {
          if (!preview.isConnected || !repository.expressionImageIds(item.id).includes(row.id)) return;
          if (!saved) { preview.textContent = '图片已不可用。'; return; }
          row.url = imageUrl(saved.blob);
          preview.replaceWith(node('img', {src: row.url, alt: '预览图片 ' + (index + 1)}));
        }).catch(() => { preview.textContent = '图片暂时无法读取。'; });
      }
      const move = direction => {
        const other = index + direction;
        if (other < 0 || other >= rows.length) return;
        [rows[index], rows[other]] = [rows[other], rows[index]];
        update();
        gallery.children[other].querySelector('button').focus();
      };
      return node('li', {}, preview, buttons(
        button('前移', () => move(-1), {'aria-label': '前移图片 ' + (index + 1)}),
        button('后移', () => move(1), {'aria-label': '后移图片 ' + (index + 1)}),
        button('移除', () => {
          if (row.url) releaseImage(row.url);
          rows.splice(index, 1);
          update();
          choose.focus();
        }, {'aria-label': '移除图片 ' + (index + 1)})));
    }));
  }
  choose.addEventListener('change', async () => {
    const files = [...choose.files];
    choose.value = '';
    if (!files.length || loading) return;
    if (rows.length + files.length > MAX_IMAGES) {
      status.textContent = '一条动态最多可放 9 张图片。';
      return;
    }
    loading = choose.disabled = true;
    status.textContent = '正在处理图片…';
    try {
      const prepared = [];
      for (const file of files) prepared.push(await prepareImage(file));
      if (!choose.isConnected) return;
      rows.push(...prepared.map(row => ({...row, url: imageUrl(row.blob)})));
      status.textContent = '已添加 ' + prepared.length + ' 张图片。';
      update();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      loading = choose.disabled = false;
    }
  });
  queueMicrotask(update);
  return {element: node('div', {class: 'image-picker'},
    control('添加图片（可选）', choose),
    text('最多 9 张，每张原图不超过 12 MB。支持 JPEG、PNG、WebP。请只选择有权分享的图片。', 'muted'),
    status, gallery),
  async save(commit) {
    if (loading) throw Error('图片正在处理，请稍后再保存。');
    const fresh = rows.filter(row => row.blob).map(({url, ...row}) => row);
    const ids = rows.map(row => row.id);
    await attachments.add(fresh);
    let saved;
    try {
      saved = commit(ids);
    } catch (error) {
      await attachments.remove(fresh.map(row => row.id)).catch(() => {});
      throw error;
    }
    await attachments.remove(existingIds.filter(id => !ids.includes(id))).catch(() => {
      status.textContent = '动态已保存，但旧图片暂未从本机存储清理。';
    });
    return saved;
  }};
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
  const picker = imagePicker(item);
  const offers = repository.listOwnOffers();
  const associations = offers.length ? node('details', {class: 'practice-options'},
    node('summary', {}, '关联我的表达（可选）'),
    text('只有在动态与表达均公开时，其他成员才能看到关联。', 'muted'),
    node('div', {class: 'candidate-list'}, offers.map(row => {
      const check = node('input', {type: 'checkbox', name: 'offer-' + row.id});
      check.checked = item?.offerIds?.includes(row.id) || false;
      return control(offerName(row), check);
    }))) : null;
  const editor = form('保存私人记录', async fields => {
    const offerIds = Object.keys(fields).filter(key => key.startsWith('offer-')).map(key => key.slice(6));
    const saved = await picker.save(imageIds => item
      ? repository.editExpression(item.id, {...fields, imageIds, offerIds}, actor)
      : repository.createExpression({...fields, imageIds, offerIds}, actor));
    location.hash = '#home';
    homeView = saved.visibility === 'private' ? 'mine' : 'all';
    homeLimit = 20;
    flash(saved.visibility === 'private' ? '已保存，仅当前体验身份可见。' : '动态已发布，其他体验身份可见。');
  }, control('写点什么', area('body', item?.body || '', MAX_EXPRESSION_LENGTH)), picker.element, associations,
    node('div', {class: 'expression-options'}, control('话题（可选）', topic), control('可见范围', visibility)),
    text('可以只写一句，也可以只放图片。', 'muted'));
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
function practiceEditor(sourceId) {
  const actor = repository.identity().id;
  const description = sourceId ? repository.practiceSource(sourceId) : '';
  return node('section', {}, title('一起做件事', link('返回一起行动', '#actions', 'secondary')),
    text(sourceId ? '已带入你的公开动态，可在这里改成更适合一起做的描述。原动态会保留。'
      : '写一个简短名称或一句说明就能发起，其他信息可以以后再商量。', 'muted'),
    form('发起微行动', values => {
      const {id} = repository.createPractice({...values, sourceId}, actor);
      location.hash = actionUrl(id);
      flash('已发起微行动。');
    }, control('简短名称', input('title', '', 60)),
      control('一句说明', area('summary', description, 500)),
      node('details', {class: 'practice-options'}, node('summary', {}, '补充安排（可选）'),
        control('时间（可选）', node('input', {name: 'time', maxlength: 80, placeholder: '大家一起商量'})),
        control('地点（可选）', node('input', {name: 'place', maxlength: 80, placeholder: '大家一起商量'})),
        control('预计人数（可选）', node('input', {name: 'size', type: 'number', min: 1, max: 999})),
        control('兴趣主题（可选）', input('theme', '', 60)),
        control('希望获得的帮助（可选）', area('help', '', 160))),
      text('名称和说明对演示成员可见，安排仅向参与者和待回应的受邀者显示。请勿填写真实地点或联系方式。', 'muted')));
}

function invitationPanel(id, practice, actor, mutate) {
  const invitation = practice.invitation ? card(node('h3', {}, '有人邀请你一起做'),
    text('你可以接受、谢绝或暂不回应。', 'muted'),
    buttons(button('接受邀请', () => mutate(() => repository.decidePracticeInvitation(practice.invitation.id, 'accepted', actor),
      '已接受邀请。'), {class: 'primary'}),
    button('谢绝邀请', () => mutate(() => repository.decidePracticeInvitation(practice.invitation.id, 'declined', actor),
      '已谢绝邀请。')))) : null;
  const inviteForm = practice.candidates.length ? form('发送邀请', fields => mutate(
    () => repository.inviteToPractice(id, Object.keys(fields).map(key => key.slice(7)), actor),
    '已发送邀请，受邀者仍需自行回应。'),
    text('只邀请你勾选的成员。候选包括伙伴、公开表达的成员及来源动态互动者。', 'muted'),
    node('div', {class: 'candidate-list'}, practice.candidates.map(person =>
      control(person.name, node('input', {type: 'checkbox', name: 'invite-' + person.id}))))) : null;
  return node('div', {class: 'invitation-panel'}, invitation,
    inviteForm ? node('section', {}, node('h3', {}, '邀请伙伴'), inviteForm) : null,
    practice.sent.length ? node('section', {}, node('h3', {}, '邀请状态'),
      node('ul', {}, practice.sent.map(row => node('li', {}, row.name + ' · ' + inviteStatus[row.status])))) : null);
}

function practicePanel(item, practice, actor, mutate) {
  const id = item.id;
  const arrangement = practice.time !== null ? node('div', {},
    text('时间 · ' + (practice.time || '大家一起商量')),
    text('地点 · ' + (practice.place || '大家一起商量'))) : text('加入后可查看时间和地点。', 'muted');
  return node('div', {class: 'practice-panel'},
    invitationPanel(id, practice, actor, mutate),
    node('h2', {}, '一起商量'),
    card(arrangement, practice.theme ? text('兴趣主题 · ' + practice.theme) : null,
      practice.size ? text('预计人数 · ' + practice.size) : null, practice.help ? text('希望得到的帮助 · ' + practice.help) : null,
      practice.sourceId ? link('查看来源动态', conversationUrl(practice.sourceId), 'link') : null),
    practice.people.length ? node('section', {}, node('h3', {}, '已同意参与的伙伴'),
      node('div', {class: 'buttons'}, practice.people.map(person => link(person.name, memberUrl(person.id), 'secondary')))) : null,
    practice.canArrange ? node('details', {class: 'practice-options'}, node('summary', {}, '更新时间和地点'),
      form('保存新安排', fields => mutate(() => repository.updateArrangement(id, fields, actor), '已更新安排。'),
        control('约定时间', node('input', {name: 'time', value: practice.time, maxlength: 80, placeholder: '大家一起商量'})),
        control('约定地点', node('input', {name: 'place', value: practice.place, maxlength: 80, placeholder: '大家一起商量'})))) : null,
    practice.arrangements.length ? node('details', {class: 'practice-options'}, node('summary', {}, '查看协商记录'),
      node('ul', {}, practice.arrangements.map(row => node('li', {}, row.author + ' · ' +
        (row.time || '时间待商量') + ' · ' + (row.place || '地点待商量'))))) : null,
    practice.canClose ? node('details', {class: 'practice-options'}, node('summary', {}, '结束或取消这件事'),
      buttons(button('标记已结束', () => mutate(() => repository.closePractice(id, 'ended', actor), '微行动已结束。')),
      button('取消微行动', () => mutate(() => repository.closePractice(id, 'cancelled', actor), '微行动已取消。')))) : null);
}

async function detail(id) {
  let item;
  try { item = await repository.getAction(id); }
  catch (error) { if (error.status !== 404) throw error; }
  if (!item) return card(text('找不到这件事。'), link('返回行动列表', '#actions'));
  const actor = repository.identity().id;
  const practice = item.micro ? repository.getPractice(id) : null;
  const mutate = (work, notice) => perform(async () => {await work(); await render();}, notice);
  const invites = practice || repository.getActionInvitations(id);
  const participation = !item.mine && !item.rejected && !invites.invitation
    ? item.joined || item.requested
      ? button(item.joined ? '退出行动' : '撤回申请', () => mutate(() => repository.leave(id, item.requestId, actor),
        item.joined ? '已退出行动。' : '已撤回申请。'))
      : practice && practice.status !== 'open' ? null : button(item.mode === '公开加入' ? '加入行动' : '申请加入', () => mutate(() => repository.join(id, actor), '已提交参与意愿。'), {class: 'primary'})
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
  return node('div', {}, title(item.title, link('返回行动列表', '#actions')), card(pill(item.kind, kindTone(item.kind)), pill(item.micro ? practiceStatus[item.status] : item.mode, 'green'),
    text(item.summary), text('发起者 · ' + item.owner, 'meta'), status ? text(status) : null,
    buttons(participation,
      button(item.interested ? '取消兴趣' : '表达兴趣', () => mutate(() => repository.setReaction(id, 'interested', !item.interested))),
      button(item.saved ? '取消收藏' : '收藏行动', () => mutate(() => repository.setReaction(id, 'saved', !item.saved))))),
    practice ? practicePanel(item, practice, actor, mutate) : invitationPanel(id, invites, actor, mutate),
    requestBlock ? node('section', {}, node('h2', {}, '参与申请'),
      requestCards.length ? grid(requestCards) : text('暂无待审核申请。', 'muted')) : null,
    node('section', {}, node('h2', {}, practice ? '讨论与进展' : '行动进展'),
      updateBlock ? node('div', {},
        practice?.status !== 'cancelled' ? form(practice?.status === 'ended' ? '保存自愿经验记录' : practice ? '分享讨论或进展' : '记录进展',
          async ({note}) => { await repository.addUpdate(id, note, actor); await render(); flash(practice ? '记录已保存。' : '进展已记录。'); },
          control(practice ? '写下讨论、进展或经验' : '写下观察和进展', area('note', '', 500, true))) : null,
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

function conversation(id, focus) {
  const actor = repository.identity().id;
  const {expression, reactions, comments} = repository.getConversation(id);
  const replyButtons = reactions.map(({kind, selected, count}) => button((selected ? '✓ ' : '') + kind + ' · ' + count, () => changeAndRender(
    () => repository.setResponse(id, kind, !selected, actor), selected ? '回应已撤销。' : '回应已保存。'
  ), {'aria-pressed': String(selected)}));
  const responses = reactions.filter(row => row.members.length).map(row =>
    node('div', {class: 'response-line'}, node('span', {}, row.kind + ' · '),
      row.members.map(({id, name}) => link(name, memberUrl(id)))));
  const interaction = node('div', {class: 'post-interaction'},
    node('div', {class: 'buttons reactions', 'aria-label': '回应'}, replyButtons),
    responses,
    expression.mine ? node('div', {class: 'practice-invitation'},
      text('聊出了想一起做的事？', 'muted'),
      link('一起试试看', '#practice/' + encodeURIComponent(id), 'secondary')) : null);
  const field = area('body', '', 280, true);
  field.rows = 1;
  field.setAttribute('placeholder', '说点什么…');
  field.setAttribute('aria-label', '写评论');
  let replyTo = null;
  const context = node('div', {class: 'reply-context', hidden: ''});
  const resetReply = () => {
    replyTo = null;
    context.hidden = true;
    context.replaceChildren();
  };
  const composer = form('发送', async ({body}) => {
    const newId = repository.addComment(id, body, actor, replyTo?.id);
    await render(false, newId);
    flash(replyTo ? '回复已发送。' : '评论已发布。');
  }, context, field);
  composer.className = 'comment-composer';
  const commentList = [...comments].reverse().map(row =>
    node('li', {class: row.reply ? 'comment-row has-reply' : 'comment-row', id: 'comment-' + row.id, tabindex: '-1'},
      node('div', {class: 'post-header'}, byline(row.author, row.authorId, row.createdAt, true, row.authorId === expression.authorId),
        more('评论更多操作',
          row.canDelete ? button('删除评论', () => changeAndRender(() => repository.deleteComment(row.id, actor), '评论已删除。')) : null,
          row.authorId !== actor ? reportBox('comment', row.id, actor) : null)),
      node('p', {class: 'comment-body'},
        row.reply ? link('回复 ' + row.reply.author, conversationUrl(id) + '/' + encodeURIComponent(row.reply.id), 'reply-reference') : null,
        row.body),
      buttons(button('回复', () => {
        replyTo = row;
        context.replaceChildren('回复 ' + row.author, button('取消回复', () => { resetReply(); field.focus(); }));
        context.hidden = false;
        field.focus();
      }, {class: 'link', 'aria-label': '回复 ' + row.author}),
      )));
  return node('section', {class: 'conversation'}, title('动态详情', link('返回正在发生', '#home', 'link')),
    expressionCard(expression, actor, interaction),
    node('section', {class: 'card comment-thread'},
      node('h2', {}, '评论', comments.length ? ' · ' + comments.length : ''),
      commentList.length ? node('ol', {class: 'comment-list'}, commentList) : text('还没有评论。', 'muted'),
      focus && !comments.some(row => row.id === focus) ? text('这条评论已不可见。', 'muted') : null,
      composer));
}

function memberPage(id, view) {
  const actor = repository.identity().id;
  const mutedMember = repository.listBlocks().find(row => row.id === id);
  if (mutedMember) return node('section', {}, title(mutedMember.name, link('返回认识伙伴', '#partners', 'secondary')),
    card(text('你已屏蔽这位成员。'), button('解除屏蔽', () => changeAndRender(
      () => repository.unblockMember(id, actor), '已解除屏蔽。'))));
  const person = repository.getPublicMember(id);
  if (view === 'offers') return node('section', {}, title(person.name + '的公开表达',
    link('返回成员页', memberUrl(id), 'secondary')), publicOffers(id, true));
  if (view === 'posts') {
    const rows = repository.listExpressions().filter(row => row.authorId === id);
    return node('section', {}, title(person.name + '的公开动态', link('返回成员页', memberUrl(id), 'secondary')),
      rows.length ? node('div', {class: 'feed'}, rows.map(row => expressionCard(row, actor))) :
        card(text('还没有公开动态。')));
  }
  const {received, sent, relations} = repository.listConnections();
  const linked = relations.find(row => row.otherId === id);
  const incoming = received.find(row => row.otherId === id && row.status === 'pending');
  const outgoing = sent.find(row => row.otherId === id && row.status === 'pending');
  let status, primary;
  if (person.mine) {
    status = '这是你的公开成员页';
    primary = link('编辑关于我', '#profile', 'primary');
  } else if (linked) {
    status = '已互相认识';
    primary = link('查看公开动态', memberUrl(id) + '/posts', 'primary');
  } else if (incoming) {
    status = '对方想认识你';
    primary = link('查看认识请求', '#partners/received/' + encodeURIComponent(incoming.id), 'primary');
  } else if (outgoing) {
    status = '等待对方回应';
    primary = button('撤回请求', () => changeAndRender(
      () => repository.resolveConnectionRequest(outgoing.id, 'withdrawn', actor), '请求已撤回。'), {class: 'secondary'});
  } else {
    status = '还没有互相认识';
    primary = node('details', {class: 'introduce'}, node('summary', {class: 'primary'}, '认识一下'),
      form('发送认识请求', async ({reason}) => {
        repository.requestConnection(id, reason, actor);
        await render();
        flash('请求已发出，等待对方回应。');
      }, text('可以留一句话。对方也可以暂不回应。', 'muted'),
      control('想对对方说的话（可选）', area('reason', '', 160))));
  }
  const more = person.mine ? null : node('details', {class: 'member-more'},
    node('summary', {}, '更多操作'),
    buttons(button('屏蔽成员', () => changeAndRender(
      () => repository.blockMember(id, actor), '已屏蔽这位成员。')),
    linked ? button('解除伙伴关系', () => changeAndRender(
      () => repository.endConnection(linked.id, actor), '已解除伙伴关系。')) : null),
    reportBox('member', id, actor));
  return node('section', {}, link('返回认识伙伴', '#partners', 'secondary'),
    node('header', {class: 'member-hero'}, avatar(person.name),
      node('div', {}, node('h1', {}, person.name), pill(status, linked ? 'green' : 'blue'))),
    card(node('h2', {}, '关于我'), text(person.content || '这位演示成员还没有公开介绍。')),
    publicOffers(id, true),
    buttons(linked ? null : link('查看公开动态', memberUrl(id) + '/posts', 'secondary'), person.mine ? null : startPractice()),
    node('div', {class: 'member-primary'}, primary), more);
}

const requestStatus = {pending: '待回应', accepted: '已互相认识', rejected: '已拒绝', withdrawn: '已撤回'};
const partnerViews = [['', '发现伙伴'], ['connections', '我的伙伴'], ['received', '有人想认识你'],
  ['sent', '我想认识的人'], ['blocks', '已屏蔽']];
function connectionsSection(view, focus) {
  const actor = repository.identity().id;
  const {received, sent, relations} = repository.listConnections();
  const resolve = (id, decision, notice) => changeAndRender(() => repository.resolveConnectionRequest(id, decision, actor), notice);
  const rows = view === 'connections' ? relations.map(row => card(node('h3', {}, link(row.name, memberUrl(row.otherId))),
    link('查看伙伴', memberUrl(row.otherId), 'secondary'))) :
    view === 'blocks' ? repository.listBlocks().map(row => card(node('h3', {}, row.name),
      button('解除屏蔽', () => changeAndRender(() => repository.unblockMember(row.id, actor), '已解除屏蔽。')))) :
    (view === 'received' ? received : sent).filter(row => !focus || row.id === focus).map(row => card(node('h3', {}, link(row.name, memberUrl(row.otherId))),
      pill(requestStatus[row.status]), row.reason ? text(row.reason) : null,
      row.status === 'pending' ? view === 'received' ? buttons(
        button('接受', () => resolve(row.id, 'accepted', '已互相认识。'), {class: 'primary'}),
        button('拒绝', () => resolve(row.id, 'rejected', '请求已拒绝。')),
        text('也可以暂不处理。', 'muted')) :
        button('撤回请求', () => resolve(row.id, 'withdrawn', '请求已撤回。')) : null));
  return rows.length ? grid(rows) : card(text('目前没有记录。'));
}

function partners(view = '', focus) {
  const tabs = node('div', {class: 'buttons filters', 'aria-label': '伙伴页面'},
    partnerViews.map(([key, name]) => node('a', {href: key ? '#partners/' + key : '#partners',
      class: view === key ? 'secondary selected-link' : 'secondary', ...(view === key ? {'aria-current': 'page'} : {})}, name)));
  if (view) return node('section', {}, title('认识伙伴'), tabs, connectionsSection(view, focus));
  const search = node('input', {type: 'search', placeholder: '搜索演示伙伴', maxlength: 80});
  const results = node('div');
  function refresh() {
    const rows = repository.discoverOffers(repository.discoverMembers(), search.value);
    results.replaceChildren(rows.length ? grid(rows.map(row => card(byline(row.name, row.id),
      row.content ? text(row.content) : null,
      row.matches.length ? node('ul', {class: 'match-reasons'}, row.matches.map(match =>
        node('li', {}, match.reason + ' · ' + match.key + (match.content ? '：' + match.content : '')))) : null,
      row.entries.length ? link('查看公开表达', memberUrl(row.id) + '/offers', 'link') : null,
      link('认识一下', memberUrl(row.id), 'link')))) : card(text('没有匹配的伙伴。')));
  }
  search.addEventListener('input', refresh);
  refresh();
  return node('section', {}, title('认识伙伴', link('发布公开资料', '#profile', 'primary')), tabs,
    text('这里会说明你们有哪些共同兴趣，或哪些经验与需求有关。是否联系或一起做件事，由你们决定。', 'muted'),
    node('div', {class: 'filters'}, control('按关键词查找', search)), results);
}

function myResponses() {
  const rows = repository.listMyResponses();
  return node('section', {}, title('我的回应', link('返回我的空间', '#profile')),
    rows.length ? grid(rows.map(row => card(pill(row.kind), text(row.body), link('查看动态', conversationUrl(row.expressionId))))) :
      card(text('还没有可查看的回应。')));
}

const unread = document.querySelector('#unread');
const inbox = document.querySelector('#inbox');
function refreshBadge() {
  const count = repository.unreadMessages();
  unread.hidden = count === 0;
  unread.textContent = count > 99 ? '99+' : count;
  inbox.setAttribute('aria-label', count ? `消息，${count} 条未读` : '消息');
}

function messages() {
  const actor = repository.identity().id;
  const rows = repository.listMessages();
  const date = new Intl.DateTimeFormat('zh-CN', {dateStyle: 'medium', timeStyle: 'short'});
  const mark = id => repository.markMessagesRead(id, actor);
  return node('section', {}, title('消息', rows.some(row => !row.readAt) ? button('全部标为已读', () => changeAndRender(() => mark())) : null),
    rows.length ? node('div', {class: 'feed'}, rows.map(row => {
      const action = node('a', {class: 'message-link', href: row.href, onclick: event => {
        event.preventDefault();
        perform(async () => {
          mark(row.id);
          refreshBadge();
          location.hash = row.href;
        });
      }}, node('strong', {}, row.from), ' · ', row.text);
      return card(node('div', {class: 'expression-meta'}, !row.readAt ? pill('未读', 'green') : null,
        node('time', {datetime: row.createdAt}, date.format(new Date(row.createdAt)))),
        text(action), !row.readAt ? button('标为已读', () => changeAndRender(() => mark(row.id))) : null);
    })) : card(text('这里暂时没有消息。')));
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

const offerName = row => row.content || row.tags.join('、');

function publicOffers(id, posts) {
  const rows = repository.listSharedOffers(id);
  if (!rows.length) return null;
  return node('section', {}, node('h2', {}, '兴趣、需求与资源'),
    grid(rows.map(row => card(pill(OFFER_TYPES[row.type], 'green'), text(row.content),
      row.tags.length ? text(row.tags.join(' · '), 'muted') : null,
      posts ? node('div', {class: 'offer-links'}, repository.listOfferPosts(row.id).map(post =>
        link(post.body || '查看关联图片动态', conversationUrl(post.id), 'link'))) : null))));
}

function offerEditor(row, actor) {
  const type = node('select', {name: 'type'}, Object.entries(OFFER_TYPES).map(([key, label]) =>
    node('option', {value: key}, label)));
  type.value = row?.type || 'interest';
  const visibility = node('select', {name: 'visibility'}, node('option', {value: 'private'}, '仅自己可见'),
    node('option', {value: 'members'}, '共同体成员可发现'));
  visibility.value = row?.visibility || 'private';
  const confirm = node('input', {type: 'checkbox', name: 'confirm', value: 'yes'});
  const confirmation = node('div', {class: 'candidate-list'}, control('我同意这条内容在共同体内被搜索和匹配', confirm));
  function update() {
    confirmation.hidden = visibility.value !== 'members';
    confirm.required = !confirmation.hidden;
    confirm.checked = false;
  }
  visibility.addEventListener('change', update);
  update();
  return form(row ? '保存表达修改' : '保存表达', fields => changeAndRender(
    () => repository.saveOffer({...fields, id: row?.id}, actor), '已保存表达及可见范围。'),
  control('表达类型', type), control('说一句（可选）', area('content', row?.content || '', 240)),
  control('标签（可选，用逗号隔开）', input('tags', row?.tags.join('，') || '', 120)),
  control('谁可以看到', visibility), confirmation);
}

function ownOffers(actor) {
  const rows = repository.listOwnOffers();
  return node('section', {class: 'offer-section'}, node('h2', {}, '我的兴趣、需求与资源'),
    text('选你现在想说的就好。每条表达单独设置可见范围。', 'muted'),
    node('details', {class: 'practice-options'}, node('summary', {}, '添加一条表达'), offerEditor(null, actor)),
    ...rows.map(row => card(pill(OFFER_TYPES[row.type]), pill(row.visibility === 'members' ? '共同体可发现' : '仅自己可见', 'green'),
      text(offerName(row)), row.content && row.tags.length ? text(row.tags.join(' · '), 'muted') : null,
      node('details', {class: 'practice-options'}, node('summary', {}, '编辑表达'), offerEditor(row, actor),
        button('删除表达', () => changeAndRender(() => repository.deleteOffer(row.id, actor), '已删除表达及其动态关联。'))))));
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
      link('我的伙伴', '#partners/connections', 'secondary'), link('有人想认识你', '#partners/received', 'secondary')),
    ownOffers(actor),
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
async function render(focus = false, commentId) {
  const attempt = ++renderId;
  try {
    const current = route();
    refreshBadge();
    document.querySelectorAll('nav [data-route]').forEach(item => {
      if (item.dataset.route === current.nav) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
    const view = current.name === 'home' ? home(current.mine) : current.name === 'actions' ? await discovery() :
      current.name === 'share' ? expressionEditor(current.id) :
      current.name === 'practice' ? practiceEditor(current.id) :
      current.name === 'action' ? await detail(current.id) : current.name === 'create' ? createPage() :
        current.name === 'partners' ? partners(current.view, current.focus) : current.name === 'conversation' ? conversation(current.id, current.focus) :
        current.name === 'member' ? memberPage(current.id, current.view) : current.name === 'responses' ? myResponses() :
        current.name === 'messages' ? messages() : await profile();
    if (attempt !== renderId) return;
    clearImages();
    content.replaceChildren(view);
    const targetId = commentId || (focus ? current.focus : null);
    const target = current.name === 'conversation' && targetId && document.getElementById('comment-' + targetId);
    if (target) {
      target.classList.add('focused-comment');
      setTimeout(() => target.classList.remove('focused-comment'), 2800);
      target.focus({preventScroll: true});
      target.scrollIntoView({block: 'center'});
    } else if (focus) content.focus();
  } catch (error) {
    if (attempt !== renderId) return;
    clearImages();
    content.replaceChildren(title('暂时无法打开页面'), card(text(error.message || '请刷新后重试。'), link('返回首页', '#home')));
  }
}
function resetList() {
  filter = '';
  listView = 'discover';
  cursor = undefined;
  expanded = [];
}
let identityToastTimer;
const guide = document.querySelector('#guide');
const guideKey = STORAGE_KEY + ':guide-complete';
try {
  if (localStorage.getItem(guideKey) === 'yes') document.querySelector('#guide-label').textContent = '体验帮助';
} catch { /* The guide remains available if local storage is restricted. */ }
document.querySelector('#complete-guide').addEventListener('click', () => {
  guide.open = false;
  document.querySelector('#guide-label').textContent = '体验帮助';
  try { localStorage.setItem(guideKey, 'yes'); } catch { /* The current page remains usable. */ }
});
identity.replaceChildren(...DEMO_IDENTITIES.map(({id, label}) => node('option', {value: id}, label)));
await perform(async () => { identity.value = (await repository.identity()).id; });
identity.addEventListener('change', () => perform(async () => {
  clearImages();
  content.replaceChildren();
  flash('');
  await repository.switchIdentity(identity.value);
  homeView = 'all';
  homeLimit = 20;
  resetList();
  await render(true);
  const toast = document.querySelector('#identity-toast');
  toast.textContent = '已切换体验身份。';
  toast.hidden = false;
  clearTimeout(identityToastTimer);
  identityToastTimer = setTimeout(() => {toast.hidden = true;}, 1900);
}));
window.addEventListener('storage', event => {
  if (event.key !== null && event.key !== STORAGE_KEY) return;
  clearImages();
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
    const cleared = await attachments.clear().then(() => true, () => false);
    homeView = 'all';
    homeLimit = 20;
    resetList();
    identity.value = (await repository.identity()).id;
    location.hash = '#home';
    await render(true);
    flash(cleared ? '已恢复初始演示数据。' : '已恢复初始演示数据，但本机图片暂未清理。', !cleared);
  });
});
await render(true);
