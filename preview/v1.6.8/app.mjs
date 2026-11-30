import {FEEDBACK_KEY, FEEDBACK_TYPES, FEEDBACK_STATES, createFeedbackStore, feedbackSource, feedbackSourceKey} from './feedback.mjs';
import {visitRoute} from './opportunities.mjs';
import {opportunityView} from './opportunity-view.mjs';
import {ACTION_PHASES, RECRUITMENT} from './action-state.mjs';
import {OFFER_TYPES} from './connections.mjs';
import {createAttachmentStore, IMAGE_ACCEPT, MAX_IMAGES, POST_IMAGE_LIMIT_MB, prepareImage} from './attachments.mjs';
import {createDemoRepository, listCommunityExpressions, DEMO_IDENTITIES, KINDS, JOIN_MODES, STORAGE_KEY} from './data.mjs';
import {TOPICS, MAX_EXPRESSION_LENGTH} from './expressions.mjs';
import './pwa.mjs';

const repository = createDemoRepository();
const attachments = createAttachmentStore();
const feedback = createFeedbackStore();
const feedbackImages = createAttachmentStore(globalThis.indexedDB,'hope-feedback-images-v1.6.8');
let feedbackOperator = false;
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
let partnerQuery = '';
let homeLimit = 20;
let listView = 'discover';
let actionQuery = '';
let actionKind = '';
let actionPages = 1;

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
const actionUrl = id => '#action/' + encodeURIComponent(id);
const create = (kind = 'primary') => link('发起一件事', '#create', kind);
const inviteStatus = {pending: '等待回应', accepted: '已接受', declined: '已谢绝', closed: '行动已关闭'};

let flashTimer;
function flash(value, error = false) {
  clearTimeout(flashTimer);
  message.classList.toggle('toast', Boolean(value) && !error);
  message.hidden = !value;
  message.textContent = value;
  message.classList.toggle('error', error);
  if (value && !error) flashTimer = setTimeout(() => flash(''), 2600);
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
  const open = visitRoute(location.hash);
  if (open) return open;
  const value = location.hash.slice(1);
  if (value.startsWith('conversation/')) {
    const [, id, focus] = value.split('/');
    return {name: 'conversation', id: decodeURIComponent(id), focus: focus && decodeURIComponent(focus), nav: 'home'};
  }
  if (value === 'create' || value === 'practice' || value.startsWith('practice/')) return {name: 'practice', id: decodeURIComponent(value.slice(9)), nav: 'actions'};
  if (value.startsWith('profile/')) return {name: 'profile', view: value.split('/')[1], offerType: value.split('/')[2], nav: 'profile'};
  if (/^feedback(?:\?|$)/.test(value)) return {name:'feedback',nav:'profile',
    source:new URLSearchParams(value.split('?')[1]).get('from') || '#profile'};
  if (value === 'messages') return {name: 'messages'};
  if (value.startsWith('introduce/')) return {name: 'introduce', id: decodeURIComponent(value.slice(10)), nav: 'partners'};
  if (value.startsWith('member/')) {
    const [, id, view] = value.split('/');
    return {name: 'member', id: decodeURIComponent(id), view, nav: 'partners'};
  }
  const chat = /^chat\/(direct|group)\/([a-z0-9-]+)$/.exec(value);
  if (chat) return {name:'chat',kind:chat[1],id:chat[2],nav:'partners'};
  if (value.startsWith('partners/')) {
    const [, view, focus] = value.split('/');
    return {name: 'partners', view, focus, nav: 'partners'};
  }
  if (value === 'responses') return {name: 'responses', nav: 'profile'};
  if (value === 'my-expressions') return {name:'home',nav:'home',mine:true};
  if (value === 'friends') return {name:'home',nav:'home',friends:true};
  if (value === 'together') return {name:'home',nav:'home',together:true};
  if (value === 'share' || value.startsWith('share/')) return {name: 'share', id: value.slice(6), nav: 'home'};
  if (/^actions\/(personal|saved|invited|friends)$/.test(value)) return {name:'actions',nav:'actions',actionTab:value.split('/')[1]};
  if (value.startsWith('action-edit/')) return {name: 'action-edit', id: decodeURIComponent(value.slice(12)), nav: 'actions'};
  if (value.startsWith('action/')) return {name: 'action', id: decodeURIComponent(value.slice(7)), nav: 'actions'};
  if (['home', 'partners', 'actions', 'profile', 'create'].includes(value)) {
    return {name: value, nav: value === 'create' ? 'actions' : value};
  }
  return {name: 'missing'};
}
function actionFacts(item) {
  return [ACTION_PHASES[item.phase], RECRUITMENT[item.recruitment], '已参加 ' + item.count + ' 人',
    item.remaining !== null && !item.closed ? '剩 ' + item.remaining + ' 名' : null].filter(Boolean).join(' · ');
}

function actionEntry(item) {
  if (item.mine || item.joined) return '查看进展';
  if (item.requested || item.rejected || item.recruitment !== 'open') return '查看行动';
  if (item.join_mode === 'approval') return '申请加入';
  if (item.kind === '具体活动') return '参加活动';
  return '我想一起';
}

function actionCard(item) {
  const url = actionUrl(item.id);
  return node('article', {class: 'card action-card'}, text('发起者 · ' + item.owner, 'meta'),
    node('h3', {}, link(item.title, url)), item.summary === item.title ? null : text(item.summary),
    text(actionFacts(item), 'meta'), node('div', {class: 'action-card-bottom'},
      buttons(link(actionEntry(item), url, 'secondary'),
        !item.closed && !item.mine && !item.joined ? button(item.interested ? '取消兴趣' : '我也感兴趣',
          () => changeAndRender(() => repository.setReaction(item.id, 'interested', !item.interested), item.interested ? '已取消兴趣。' : '已表达兴趣。'),
          {class: 'link', 'aria-pressed': String(item.interested)}) : null),
      node('small', {class: 'action-attributes'}, item.kind + ' · ' + item.mode)));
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

const communityTabs = [['#home','广场'],['#together','我们一起做过的事'],['#my-expressions','我发布的']];
function linkTabs(items, selected, label, sticky = false) {
  return node('nav',{class:'text-tabs' + (sticky ? ' sticky-tabs' : ''),'aria-label':label},
    items.map(([href,name])=>node('a',{href,...(selected===href ? {'aria-current':'page'} : {})},name)));
}

function home({mine, friends, together}) {
  if (together) {
    const limit = homeLimit / 20;
    let page = repository.listActions({view:'completed'});
    const rows = [...page.items];
    for (let index = 1; index < limit && page.cursor; index++) {
      page = repository.listActions({view:'completed',cursor:page.cursor});
      rows.push(...page.items);
    }
    return node('section',{},title('我们一起做过的事'),
      rows.length ? grid(rows.map(item => card(node('h3',{},link(item.title,actionUrl(item.id))),
        item.summary === item.title ? null : text(item.summary),text('已结束 · ' + item.owner + ' 发起','meta'))))
        : card(text('还没有可查看的共同实践记录。'),link('去一起行动','#actions','secondary')),
      page.cursor ? button('加载更多',()=>{homeLimit+=20;render();}) : null);
  }
  const actor = repository.identity().id;
  const rows = listCommunityExpressions(repository,mine ? 'mine' : friends ? 'friends' : 'square');
  const heading = mine ? '我发布的' : friends ? '好友动态' : '广场';
  return node('section',{},title(heading,friends ? null : link('分享一下','#share','primary')),
    !mine ? linkTabs([['#home','全部动态'],['#friends','好友动态']],friends ? '#friends' : '#home','广场动态') : null,
    rows.length ? node('div',{class:'feed'},rows.slice(0,homeLimit).map(item=>expressionCard(item,actor))) :
      card(text(mine ? '还没有发布或保存的记录。' : friends ? '好友还没有分享动态。' : '广场还没有动态，分享一件最近的小事吧。'),
        friends ? link('找伙伴','#partners','link') : null),
    rows.length>homeLimit ? button('加载更多',()=>{homeLimit+=20;render();}) : null);
}

function discovery() {
  const invitations = repository.listPracticeInvitations();
  const tabs = linkTabs([
    ['#actions','发现行动'],['#actions/personal','我的行动'],
    ['#actions/invited','邀请' + (invitations.length ? '（' + invitations.length + '）' : '')],['#actions/saved','收藏']
  ], ['discover','friends'].includes(listView) ? '#actions' : '#actions/' + (listView === 'archive' ? 'personal' : listView), '行动栏目', true);
  if (listView === 'invited') return node('section', {}, tabs, title('一起行动', create()),
    invitations.length ? grid(invitations.map(row => card(node('h3', {}, link(row.title, actionUrl(row.actionId))),
      text(row.name + '邀请你一起做。', 'muted'), link('查看邀请', actionUrl(row.actionId), 'secondary'))))
      : card(text('目前没有待回应的邀请。')));
  const query = node('input', {type: 'search', value: actionQuery, maxlength: 80, placeholder: '搜索行动'});
  const kind = dropdown('kind', ['全部类型', '微行动', ...KINDS]);
  kind.value = actionKind || '全部类型';
  const listing = node('div', {class: 'action-list'});
  function refresh() {
    let page = {items: []};
    const rows = [];
    for (let index = 0; index < actionPages; index++) {
      page = repository.listActions({view: listView, kind: actionKind, query: actionQuery, cursor: page.cursor});
      rows.push(...page.items);
      if (!page.cursor) break;
    }
    listing.replaceChildren(
      rows.length ? grid(rows.map(actionCard)) : card(text(listView === 'friends' ? '还没有符合条件的好友行动。' : '暂无符合条件的行动。')),
      ...(page.cursor ? [button('加载更多行动', () => {actionPages++; refresh();})] : []));
  }
  query.addEventListener('input', () => { actionQuery = query.value; actionPages = 1; refresh(); });
  kind.addEventListener('change', () => { actionKind = kind.value === '全部类型' ? '' : kind.value; actionPages = 1; refresh(); });
  refresh();
  return node('section', {}, tabs, title('一起行动', create()),
    ['discover','friends'].includes(listView) ? linkTabs([['#actions','全部'],['#actions/friends','好友发起的']], listView === 'friends' ? '#actions/friends' : '#actions','发现行动筛选') : null,
    listView === 'personal' || listView === 'archive' ? button(listView === 'archive' ? '返回我的行动' : '查看已归档',
      () => {listView = listView === 'archive' ? 'personal' : 'archive'; actionPages = 1; render();}, {class: 'link'}) : null,
    node('details', {class: 'browse-filters', ...(actionQuery || actionKind ? {open: ''} : {})},
      node('summary', {}, '搜索与筛选'), control('按关键词搜索行动', query), control('行动类型', kind)),
    listing);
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
    text(`最多 ${MAX_IMAGES} 张，每张原图不超过 ${POST_IMAGE_LIMIT_MB} MB。支持 JPEG、PNG、WebP。请只选择有权分享的图片。`, 'muted'),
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
    navigate(saved.visibility === 'private' ? '#my-expressions' : '#home', {replace: true});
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
  return node('section', {}, title(item ? '编辑动态' : '分享一下', back('#home')), editor);
}

function practiceEditor(sourceId) {
  const actor = repository.identity().id;
  const description = sourceId ? repository.practiceSource(sourceId) : '';
  return node('section', {}, title('发起一件事', back('#actions')),
    text(sourceId ? '已带入你的公开动态，可在这里改成更适合一起做的描述。原动态会保留。'
      : '写一个简短名称或一句说明就能发起，其他信息可以以后再商量。', 'muted'),
    form('发布行动', values => {
      const {id} = repository.createPractice({...values, sourceId}, actor);
      navigate(actionUrl(id), {replace: true});
      flash('已发起行动。');
    }, control('想做什么', area('summary', description, 500, true)),
      node('details', {class: 'practice-options'}, node('summary', {}, '补充安排（可选）'),
        control('简短标题（可选）', input('title', '', 60)),
        control('参与方式', dropdown('mode', JOIN_MODES)),
        control('行动目标（可选）', area('goal', '', 160)),
        control('时间（可选）', node('input', {name: 'time', maxlength: 80, placeholder: '大家一起商量'})),
        control('地点（可选）', node('input', {name: 'place', maxlength: 80, placeholder: '大家一起商量'})),
        control('人数上限（可选，含实际参与的发起者）', node('input', {name: 'limit', type: 'number', min: 1, max: 999})),
        control('兴趣主题（可选）', input('theme', '', 60)),
        control('希望获得的帮助（可选）', area('help', '', 160))),
      text('名称和说明对演示成员可见，安排仅向参与者和待回应的受邀者显示。请勿填写真实地点或联系方式。', 'muted')));
}

function invitationPanel(id, practice, actor, mutate) {
  const invitation = practice.invitation ? card(node('h3', {}, '有人邀请你一起做'),
    text('你可以接受、谢绝或暂不回应。', 'muted'),
    buttons(button('接受邀请', () => mutate(() => repository.decidePracticeInvitation(practice.invitation.id, 'accepted', actor),
      '已接受邀请。'), {class: 'primary', ...(practice.invitation.canAccept ? {} : {disabled: ''})}),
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
      practice.goal ? text('行动目标 · ' + practice.goal) : null,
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
        (row.time || '时间待商量') + ' · ' + (row.place || '地点待商量'))))) : null);
}

function actionManagement(item, actor, mutate) {
  if (item.closed) return item.mine || item.joined ? button(item.archived ? '恢复显示' : '归档到我的行动',
    () => mutate(() => repository.archiveAction(item.id, !item.archived, actor), item.archived ? '已恢复显示。' : '已归档。')) : null;
  if (!item.mine) return null;
  const settings = node('details', {class: 'practice-options'}, node('summary', {}, '管理行动'),
    buttons(link('编辑行动', '#action-edit/' + encodeURIComponent(item.id), 'secondary'),
      button(item.recruitment === 'paused' ? '恢复招募' : '暂停招募',
        () => mutate(() => repository.pauseAction(item.id, item.recruitment !== 'paused', actor), '招募状态已更新。'))));
  for (const [phase, label, hint] of [
    ['withdrawn', '撤回行动', '这件事将从其他成员的视图消失。'],
    ['cancelled', '取消行动', '这件事将停止，相关成员会收到通知。'],
    ['ended', '结束行动', '招募将停止，参与者仍可留下自愿经验记录。']
  ]) {
    if (phase === 'withdrawn' && !item.canWithdraw) continue;
    settings.append(node('details', {class: 'practice-options'}, node('summary', {}, label), text(hint, 'muted'),
      button('确认' + label, () => mutate(() => repository.closePractice(item.id, phase, actor), '已' + label + '。'))));
  }
  return settings;
}

function editAction(id) {
  const item = repository.getAction(id);
  if (!item.mine || item.closed) throw Error('这件事目前不可编辑。');
  const practice = repository.getPractice(id);
  const actor = repository.identity().id;
  const phase = node('select', {name: 'phase'}, ['idea', 'preparing', 'active'].map(key =>
    node('option', {value: key}, ACTION_PHASES[key])));
  phase.value = item.phase;
  const mode = dropdown('mode', JOIN_MODES);
  mode.value = item.mode;
  const kind = dropdown('kind', ['微行动', ...KINDS]);
  kind.value = item.kind;
  const organizer = node('input', {type: 'checkbox', name: 'attends', value: 'yes'});
  organizer.checked = item.organizerAttends;
  return node('section', {}, title('编辑行动', back(actionUrl(id))),
    form('保存行动修改', values => {
      repository.editAction(id, {...values, revision: item.revision, organizerAttends: values.attends === 'yes'}, actor);
      if (history.state?.previous === actionUrl(id)) history.back();
      else navigate(actionUrl(id), {replace: true});
      flash('行动已更新。');
    }, control('行动标题', input('title', item.title, 60, true)), control('想做什么', area('summary', item.summary, 1000)),
    control('行动阶段', phase), control('行动类型', kind), control('参与方式', mode),
    control('人数上限（可选）', node('input', {name: 'limit', type: 'number', min: 1, max: 999, value: item.limit ?? ''})),
    node('div', {class: 'candidate-list'}, control('我也实际参加（计入名额）', organizer)),
    control('约定时间', input('time', practice.time, 80)), control('约定地点', input('place', practice.place, 80)),
    control('行动目标（可选）', area('goal', practice.goal || '', 160))));
}

async function detail(id) {
  let item;
  try { item = await repository.getAction(id); }
  catch (error) { if (error.status !== 404) throw error; }
  if (!item) return card(text('找不到这件事。'), back('#actions'));
  const actor = repository.identity().id;
  const practice = repository.getPractice(id);
  const mutate = (work, notice) => perform(async () => {await work(); await render();}, notice);
  const invites = practice;
  const participation = !item.mine && !item.rejected && !invites.invitation
    ? item.joined || item.requested
      ? button(item.joined ? '退出行动' : '撤回申请', () => mutate(() => repository.leave(id, item.requestId, actor),
        item.joined ? '已退出行动。' : '已撤回申请。'))
      : item.recruitment !== 'open' ? null : button(actionEntry(item), () => mutate(() => repository.join(id, actor), '已提交参与意愿。'), {class: 'primary'})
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
  return node('div', {}, title(item.title, back('#actions')), card(text(actionFacts(item), 'meta'),
    text(item.summary), text('发起者 · ' + item.owner, 'meta'), status ? text(status) : null,
    buttons(participation,
      button(item.interested ? '取消兴趣' : '我也感兴趣', () => mutate(() => repository.setReaction(id, 'interested', !item.interested))),
      button(item.saved ? '取消收藏' : '收藏行动', () => mutate(() => repository.setReaction(id, 'saved', !item.saved))))),
    item.mine || item.joined ? link('记下我的收获', '#profile/growth/' + encodeURIComponent(id), 'secondary') : null,
    actionManagement(item, actor, mutate),
    practicePanel(item, practice, actor, mutate),
    requestBlock ? node('section', {}, node('h2', {}, '参与申请'),
      requestCards.length ? grid(requestCards) : text('暂无待审核申请。', 'muted')) : null,
    node('section', {}, node('h2', {}, '讨论与进展'),
      updateBlock ? node('div', {},
        !['cancelled', 'withdrawn'].includes(item.phase) ? form(item.phase === 'ended' ? '分享经验给行动伙伴' : item.micro ? '分享讨论或进展' : '记录进展',
          async ({note}) => { await repository.addUpdate(id, note, actor); await render(); flash(item.micro ? '记录已保存。' : '进展已记录。'); },
          control(item.micro ? '写下讨论、进展或经验' : '写下观察和进展', area('note', '', 500, true))) : null,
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
  return node('section', {class: 'conversation'}, title('动态详情', back('#home')),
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
  if (mutedMember) return node('section', {}, title(mutedMember.name, back('#partners')),
    card(text('你已屏蔽这位成员。'), button('解除屏蔽', () => changeAndRender(
      () => repository.unblockMember(id, actor), '已解除屏蔽。'))));
  const person = repository.getPublicMember(id);
  if (view === 'offers') return node('section', {}, title(person.name + '的公开表达',
    back(memberUrl(id))), publicOffers(id, true));
  if (view === 'actions') {
    const section = node('section',{},title(person.name + '发起的行动',back(memberUrl(id))));
    const listing = node('div',{class:'grid'});
    const more = button('加载更多行动',()=>load(page.cursor));
    let page;
    function load(cursor) {
      page = repository.listActions({view:'friends',creatorId:id,cursor});
      listing.append(...page.items.map(actionCard));
      more.hidden = !page.cursor;
    }
    load();
    section.append(listing,more);
    if (!page.items.length) section.append(card(text('暂时没有可查看的好友行动。')));
    return section;
  }
  if (view === 'posts') {
    const rows = repository.listExpressions().filter(row => row.authorId === id);
    return node('section', {}, title(person.name + '的公开动态', back(memberUrl(id))),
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
    primary = link('编辑关于我', '#profile/publication', 'primary');
  } else if (linked) {
    status = '已是伙伴';
    primary = link('查看公开动态', memberUrl(id) + '/posts', 'primary');
  } else if (incoming) {
    status = '收到伙伴请求';
    primary = link('查看认识请求', '#partners/received/' + encodeURIComponent(incoming.id), 'primary');
  } else if (outgoing) {
    status = '等待对方回应';
    primary = button('撤回请求', () => changeAndRender(
      () => repository.resolveConnectionRequest(outgoing.id, 'withdrawn', actor), '请求已撤回。'), {class: 'secondary'});
  } else {
    status = '尚未建立伙伴关系';
    primary = addPartnerLink(id);
  }
  const more = person.mine ? null : node('details', {class: 'member-more'},
    node('summary', {}, '更多操作'),
    buttons(button('屏蔽成员', () => changeAndRender(
      () => repository.blockMember(id, actor), '已屏蔽这位成员。')),
    linked ? button('解除伙伴关系', () => changeAndRender(
      () => repository.endConnection(linked.id, actor), '已解除伙伴关系。')) : null),
    reportBox('member', id, actor));
  return node('section', {}, back('#partners'),
    node('header', {class: 'member-hero'}, avatar(person.name),
      node('div', {}, node('h1', {}, person.name), pill(status, linked ? 'green' : 'blue'))),
    card(node('h2', {}, '关于我'), text(person.content || '这位演示成员还没有公开介绍。')),
    publicOffers(id, true),
    buttons(linked ? link('查看好友发起的行动', memberUrl(id) + '/actions', 'secondary') : link('查看公开动态', memberUrl(id) + '/posts', 'secondary'), person.mine ? null : create('secondary')),
    node('div', {class: 'member-primary'}, primary), more);
}

const requestStatus = {pending: '待回应', accepted: '已是伙伴', rejected: '已拒绝', withdrawn: '已撤回'};
function connectionsSection(view, focus) {
  const actor = repository.identity().id;
  const {received, sent, relations} = repository.listConnections();
  const resolve = (id, decision, notice) => changeAndRender(() => repository.resolveConnectionRequest(id, decision, actor), notice);
  const rows = view === 'connections' ? relations.map(row => card(node('h3', {}, link(row.name, memberUrl(row.otherId))),
    buttons(link('聊天','#chat/direct/' + row.otherId,'primary'), link('查看伙伴', memberUrl(row.otherId), 'secondary')))) :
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

const chatDemo = '本机文字聊天演示。切换体验身份可查看消息，其他设备无法收到。';
function groupChats() {
  const actor = repository.identity().id;
  const friends = repository.listConnections().relations;
  const groups = repository.listChatGroups();
  return node('section',{},title('群聊'),text(chatDemo,'muted'),
    friends.length ? node('details',{},node('summary',{},'新建群聊'),
      form('创建并邀请', values => {
        const id = repository.createChatGroup(values.name,friends.filter(row => values[row.otherId]).map(row => row.otherId),actor);
        navigate('#chat/group/' + id);
      },control('群聊名称',input('name','',40,true)),
      node('fieldset',{},node('legend',{},'邀请好友'),friends.map(row => control(row.name,node('input',{type:'checkbox',name:row.otherId})))))) :
      text('添加好友后可以邀请他们加入群聊。','muted'),
    groups.length ? grid(groups.map(row => card(node('h3',{},row.title),
      row.pending ? text(row.owner + '邀请你加入。') : null,
      row.pending ? buttons(
        button('接受邀请',()=>changeAndRender(()=>repository.decideChatGroup(row.id,'active',actor),'已加入群聊。'),{class:'primary'}),
        button('拒绝邀请',()=>changeAndRender(()=>repository.decideChatGroup(row.id,'declined',actor),'已拒绝邀请。'))) :
        link('打开群聊','#chat/group/' + row.id,'secondary')))) : card(text('还没有群聊。')));
}
function chatView(kind,id) {
  let room;
  try { room = repository.getChat(kind,id); }
  catch (error) {
    if (error.status !== 404) throw error;
    return card(text(error.message),link('返回好友','#partners/connections','secondary'));
  }
  const actor = repository.identity().id;
  return node('section',{class:'chat-screen'},title(room.title),
    text(chatDemo,'muted'),
    room.messages.length ? node('ol',{class:'chat-log','aria-label':'聊天记录'},room.messages.map(row =>
      node('li',{'data-mine':String(row.mine)},text(row.name,'meta'),text(row.body)))) : card(text('还没有消息。')),
    form('发送',({message})=>{repository.sendChat(kind,id,message,actor);return render();},
      control('消息',area('message','',500,true))),
    kind === 'group' ? button('退出群聊',()=>perform(()=>{
      repository.decideChatGroup(id,'left',actor);
      navigate('#partners/groups');
    },'已退出群聊。'),{class:'link'}) : null);
}

function addPartnerLink(id) {
  return link([node('span', {'aria-hidden': 'true'}, '+'), '添加伙伴'],
    '#introduce/' + encodeURIComponent(id), 'primary partner-add');
}

function connectEntry(id) {
  const {received, sent, relations} = repository.listConnections();
  const active = rows => rows.find(row => row.otherId === id && row.status === 'pending');
  const request = active(received);
  if (request) return link('收到伙伴请求', '#partners/received/' + encodeURIComponent(request.id), 'secondary');
  if (active(sent)) return link('等待回应', memberUrl(id), 'secondary');
  if (relations.some(row => row.otherId === id)) return pill('已是伙伴', 'green');
  return addPartnerLink(id);
}

function introduce(id) {
  const member = repository.getPublicMember(id);
  if (member.mine) return card(text('这是你自己的成员主页。'));
  const actor = repository.identity().id;
  return node('section', {}, title('添加伙伴', back(memberUrl(id))),
    form('发送伙伴请求', ({reason}) => {
      repository.requestConnection(id, reason, actor);
      navigate(memberUrl(id), {replace: true});
      flash('请求已发出，等待对方回应。');
    }, text('向' + member.name + '发送请求，可附一句话。', 'muted'),
      control('想对对方说的话（可选）', area('reason', '', 160))));
}

function partners(view = '', focus) {
  if (view === 'groups') return groupChats();
  if (view) return node('section', {}, title(({connections:'我的好友',received:'好友申请',sent:'我发出的申请',blocks:'已屏蔽'})[view] || '关系管理'),
    connectionsSection(view, focus));
  const search = node('input', {type: 'search', placeholder: '搜索伙伴或公开表达', maxlength: 80});
  search.value = partnerQuery;
  const results = node('div');
  function refresh() {
    partnerQuery = search.value;
    const rows = repository.discoverOffers(repository.discoverMembers(), search.value);
    results.replaceChildren(rows.length ? grid(rows.map(row => card(byline(row.name, row.id),
      row.content ? text(row.content) : null,
      row.matches.length ? node('ul', {class: 'match-reasons'}, row.matches.map(match =>
        node('li', {}, match.reason + ' · ' + match.key + (match.content ? '：' + match.content : '')))) : null,
      row.entries.length ? link('查看公开表达', memberUrl(row.id) + '/offers', 'link') : null,
      link('查看成员', memberUrl(row.id), 'link'), connectEntry(row.id)))) : card(text('没有匹配的伙伴。')));
  }
  search.addEventListener('input', refresh);
  refresh();
  return node('section', {}, title('找伙伴', link('发布公开资料', '#profile/offers', 'link')),
    link('看看找搭子的示例','#scene/companions','link'),
    text('这里会说明你们有哪些共同兴趣，或哪些经验与需求有关。是否联系或一起做件事，由你们决定。', 'muted'),
    node('div', {class: 'filters'}, control('按关键词查找', search)), results);
}

function myResponses() {
  const rows = repository.listMyResponses();
  return node('section', {}, title('我的回应', back('#profile')),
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
      const action = node('a', {id: 'message-' + row.id, class: 'message-link', href: row.href, onclick: event => {
        event.preventDefault();
        perform(async () => {
          mark(row.id);
          refreshBadge();
          navigate(row.href, {anchor: 'message-' + row.id});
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

function offerEditor(row, actor, initialType) {
  const type = node('select', {name: 'type'}, Object.entries(OFFER_TYPES).map(([key, label]) =>
    node('option', {value: key}, label)));
  type.value = row?.type || (Object.hasOwn(OFFER_TYPES,initialType) ? initialType : 'interest');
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

function ownOffers(actor, initialType) {
  const rows = repository.listOwnOffers();
  return node('section', {class: 'offer-section'}, node('h2', {}, '兴趣、需求与资源'),
    text('选你现在想说的就好。每条表达单独设置可见范围。', 'muted'),
    node('details', {class: 'practice-options', ...initialType && {open:''}}, node('summary', {}, '添加一条表达'), offerEditor(null, actor, initialType)),
    ...rows.map(row => card(pill(OFFER_TYPES[row.type]), pill(row.visibility === 'members' ? '共同体可发现' : '仅自己可见', 'green'),
      text(offerName(row)), row.content && row.tags.length ? text(row.tags.join(' · '), 'muted') : null,
      node('details', {class: 'practice-options'}, node('summary', {}, '编辑表达'), offerEditor(row, actor),
        button('删除表达', () => changeAndRender(() => repository.deleteOffer(row.id, actor), '已删除表达及其动态关联。'))))));
}

function growthTrail(id) {
  const root = '#profile/growth';
  if (id) {
    const item = repository.getGrowthEntry(id);
    if (!item) return node('section',{},title('找不到这段经历',back(root)),text('只可回顾自己的经历。'));
    const actor = repository.identity().id;
    return node('section',{},title(item.title,back(root)),
      node('p',{class:'meta'},item.role, item.phase ? ' · ' + ACTION_PHASES[item.phase] : ''),
      item.visible ? link('查看原行动与进展',actionUrl(id),'secondary') : text('原行动目前不可查看，你的私人记录仍会保留。','muted'),
      card(node('h2',{},'我想记下什么？'),
        text('什么做法有用？这次和以前有什么不同？或者下次想怎么做？选一个想写的就好。','muted'),
        text('这段收获只保存在本机，仅当前演示身份可在个人主页查看。','muted'),
        item.reflection ? text(item.reflection,'expression-body') : null,
        form('保存收获',({reflection})=>changeAndRender(()=>repository.saveGrowthReflection(id,reflection,actor),
          reflection.trim() ? '已保存私人收获。' : '已清空私人收获。'),
          control('我的收获（选填，留空保存可清除）',area('reflection',item.reflection,500)))));
  }
  const rows = repository.listGrowthEntries();
  const formatter = new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'long',day:'numeric'});
  return node('section',{},title('我的成长足迹',back('#profile')),
    text('回看做过的事，留下一句自己想记住的收获。','muted'),
    rows.length ? node('ol',{class:'growth-trail'},rows.map(item => node('li',{},card(
      node('h2',{},link(item.title,root + '/' + encodeURIComponent(item.id))),
      text([item.role,item.phase && ACTION_PHASES[item.phase],item.dateLabel + formatter.format(Date.parse(item.date))].filter(Boolean).join(' · '),'meta'),
      item.reflection ? text(item.reflection,'expression-body') : null,
      link(item.reflection ? '回看或编辑收获' : '写一句收获',root + '/' + encodeURIComponent(item.id),'secondary'))))) :
      card(text('这里会留下你发起或实际参加过的行动。'),link('看看有哪些行动','#actions','secondary')));
}

function profile(view, offerType) {
  if (view === 'growth') return growthTrail(offerType);
  const {id: actor, label} = repository.identity();
  if (view === 'offers') return node('section', {}, title('我的表达', back('#profile')), ownOffers(actor, offerType));
  if (view === 'publication') return node('section', {}, title('公开介绍', back('#profile')),
    publicationEditor(repository.getPublishedInterest(), actor));
  if (view === 'name') {
    const confirmed = node('input', {name: 'confirm', type: 'checkbox', value: 'yes'});
    return node('section', {}, title('公开昵称', back('#profile')),
      form('保存公开昵称', fields => changeAndRender(() => repository.saveDisplayName(fields, actor), '公开昵称已更新。'),
        control('公开显示名', input('name', repository.getDisplayName(), 30)),
        node('div', {class: 'candidate-list'}, control('我同意共同体成员看到此昵称', confirmed)),
        text('用于成员页和历史内容。留空保存会恢复演示名称。私人姓名在档案中单独保存。', 'muted')));
  }
  if (view === 'works') {
    const works = repository.listExpressions({mine:true}).filter(row=>row.status==='active' && row.imageIds.length);
    return node('section',{},title('我的图片作品',back('#profile')),
      works.length ? grid(works.map(row=>expressionCard(row,actor))) : card(text('还没有带图片的作品。'),link('分享图片','#share','link')));
  }
  if (view === 'notes') {
    const notes = repository.getShares();
    return node('section', {}, title('我的记录', back('#profile')),
      form('保存笔记', async ({note}) => { await repository.addShare(note); await render(); flash('笔记已保存。'); },
        control('记录一个想法或实践片段', area('note', '', 500, true))),
      notes.length ? grid(notes.map(note => card(text(note.text), button('删除笔记', () => changeAndRender(
        () => repository.removeShare(note.id), '笔记已删除。'))))) : text('还没有笔记。', 'muted'));
  }
  if (view === 'archive') {
    const mine = repository.getProfile();
    return node('section', {}, title('私人档案', back('#profile')), profileForm('保存到我的档案', {
      success: '已保存，仅当前演示身份可见。',
      run: fields => repository.saveProfile(fields, actor)
    }, control('档案姓名（仅自己可见）', input('name', mine.name, 30, true)),
    control('个人介绍', area('bio', mine.bio, 300)), control('私人兴趣记录', area('interests', mine.interests, 500))).editor);
  }
  return node('section', {}, title('个人主页'), node('div', {class: 'member-hero'}, avatar(label),
    node('div', {}, node('h2', {}, label), text(repository.getPublishedInterest().content || '还没有公开简介。','muted'), link('编辑公开昵称', '#profile/name', 'link'))),
    node('div', {class: 'profile-directory'}, [
      ['我的成长足迹', '#profile/growth'], ['私人档案', '#profile/archive'], ['兴趣、需求与资源', '#profile/offers'], ['公开介绍', '#profile/publication'],
      ['我发布的', '#my-expressions'], ['我的图片作品', '#profile/works'], ['我的行动', '#actions/personal'], ['收藏的行动', '#actions/saved'], ['我的好友', '#partners/connections'], ['我的回应', '#responses'], ['我的记录', '#profile/notes'], ['意见与反馈','#feedback']
    ].map(([name, href]) => link(name, href, 'profile-row'))));
}
function feedbackView(source) {
  const actor = repository.identity().id;
  const types = current => node('select',{name:'type'},
    ['',...FEEDBACK_TYPES].map(type=>node('option',{value:type,...(type===current ? {selected:''} : {})},type || '不分类')));
  const download = (blob,name) => {
    const url = URL.createObjectURL(blob);
    const anchor = node('a',{href:url,download:name});
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const showRow = row => card(node('h3',{},row.type || '反馈'),pill(row.status,'blue'),
    text(row.body),text([row.version,new Date(row.createdAt).toLocaleString('zh-CN'),row.source].join(' · '),'muted'),
    row.contact ? text('联系方式：' + row.contact,'muted') : null,
    row.device ? text('已授权的环境信息：' + row.device.browser + ' · ' + row.device.screen,'muted') : null,
    ...row.history.map(entry=>node('div',{class:'feedback-update'},
      text(entry.status + ' · ' + new Date(entry.at).toLocaleString('zh-CN'),'muted'),
      entry.reply ? text('模拟回复：' + entry.reply) : null,
      entry.note ? text('处理备注：' + entry.note,'muted') : null)));
  const screenshot = row => row.imageId ? button('下载截图',()=>perform(async()=>{
    const file = await feedbackImages.get(row.imageId);
    if (!file) throw Error('截图目前不可用。');
    download(file.blob,'HOPE-反馈截图.webp');
  })) : null;
  if (feedbackOperator) {
    return node('section',{class:'feedback-page'},title('本机模拟处理'),
      text('这是公开体验中的模拟运营视图。本机体验者可开启，正式权限由服务端提供。请只使用虚构资料。','status'),
      button('返回我的反馈',()=>{feedbackOperator=false;render(true);}),
      ...feedback.listOperator(true).map(row=>card(showRow(row),screenshot(row),form('保存模拟处理',async values=>{
        feedback.review(row.id,values,feedbackOperator);
        await render();
        flash('模拟处理已保存在本机。');
      },control('分类（选填）',types(row.type)),
      control('处理状态',node('select',{name:'status'},FEEDBACK_STATES.map(status=>
        node('option',{value:status,...(row.status===status ? {selected:''} : {})},status)))),
      control('处理备注（模拟运营者可见）',area('note','',600)),
      control('回复体验者（选填）',area('reply','',600))))));
  }
  const photo = node('input',{type:'file',accept:IMAGE_ACCEPT,name:'photo'});
  const consent = node('input',{type:'checkbox',name:'deviceConsent',value:'yes'});
  const list = feedback.listOwn(actor);
  return node('section',{class:'feedback-page'},title('一起把这里变得更好'),
    text('哪里不好用？有什么想增加的？或者你有一个更有意思的想法？都可以告诉我们。'),
    text('反馈仅保存在此浏览器，尚未发送给运营者。保存后可复制或导出，通过现有渠道转发。请只填写虚构联系方式，并检查截图是否含私人内容。','status'),
    form('保存到本机',async values=>{
      if (!values.body.trim()) throw Error('请输入反馈内容。');
      const file = photo.files[0];
      const image = file ? await prepareImage(file, {feedback:true}) : null;
      if (image) await feedbackImages.add([image]);
      try {
        const device = values.deviceConsent ? {
          browser: (()=>{const match=navigator.userAgent.match(/MicroMessenger|EdgA?|Firefox|Chrome|Safari/i);return match?.[0] || '其他浏览器';})(),
          screen: window.innerWidth < 650 ? '窄视口' : '宽视口'
        } : undefined;
        feedback.submit(actor,{...values,source,device,imageId:image?.id});
      } catch (error) {
        if (image) await feedbackImages.remove([image.id]).catch(()=>{});
        throw error;
      }
      await render();
      flash('已保存到本机，尚未发送。');
    },control('反馈内容（必填）',area('body','',2000,true)),
      control('类型（选填）',types('')),control('截图（选填）',photo),
      control('联系方式（选填）',input('contact','',160)),
      control('同意记录浏览器类别与视口类型（选填）',consent),
      text('来源：' + (feedbackSource(source) || '直接打开') + ' · V1.6.8','muted')),
    node('h2',{},'我的反馈'),
    list.length ? node('div',{class:'feed'},list.map(row=>{
      const report = ()=>JSON.stringify({type:row.type,body:row.body,contact:row.contact,version:row.version,
        source:row.source,createdAt:row.createdAt,status:row.status,device:row.device},null,2);
      const actions = buttons(button('复制反馈',async()=>{
        try { await navigator.clipboard.writeText(report());flash('已复制，可手动转发。'); }
        catch {
          const copy = area('feedback-copy',report(),4000);
          copy.readOnly = true;
          copy.setAttribute('aria-label','可手动复制的反馈');
          actions.append(copy);
          copy.select();
        }
      }),button('导出反馈',()=>download(new Blob([report()],{type:'application/json'}),'HOPE-反馈.json')),screenshot(row));
      return card(showRow(row),actions);
    })) : text('还没有保存在本机的反馈。','muted'),
    node('details',{class:'feedback-operator'},node('summary',{},'体验模拟处理'),
      text('模拟视图会展示本机各演示身份的反馈。请勿在本机演示中填写真实资料。'),
      button('开启本机模拟处理',()=>{feedbackOperator=true;render(true);})));
}

function back(fallback = '#home') {
  return button('← 返回', () => {
    const entry = history.state;
    if (entry?.parent && entry.actor === repository.identity().id) history.back();
    else navigate(fallback, {replace: true});
  }, {class: 'secondary', 'data-back': ''});
}

function navigate(hash, {replace = false, anchor} = {}) {
  if (hash === location.hash) return;
  const actor = repository.identity().id;
  const prior = history.state?.actor === actor ? history.state : {};
  history.replaceState({...prior, actor, route: location.hash,
    browse: {homeLimit, listView, actionPages, actionQuery, actionKind, partnerQuery},
    scroll: window.scrollY, anchor}, '', location.href);
  history[replace ? 'replaceState' : 'pushState']({actor, route: hash,
    parent: replace ? Boolean(prior.parent) : true, previous: replace ? prior.previous : location.hash}, '', hash);
  restoreNavigation();
}

async function restoreNavigation() {
  const saved = history.state;
  const actor = repository.identity().id;
  const hash = location.hash;
  const entry = saved?.actor === actor && saved.route === hash ? saved : null;
  if (!entry) history.replaceState({actor, route: location.hash}, '', location.href);
  resetList();
  homeLimit = entry?.browse?.homeLimit || 20;
  listView = entry?.browse?.listView || route().actionTab || 'discover';
  actionPages = entry?.browse?.actionPages || 1;
  actionQuery = entry?.browse?.actionQuery || '';
  actionKind = entry?.browse?.actionKind || '';
  partnerQuery = entry?.browse?.partnerQuery || '';
  await render(true);
  if (hash === location.hash && repository.identity().id === actor && !route().focus) {
    window.scrollTo(0, entry?.scroll || 0);
    if (entry?.anchor) document.getElementById(entry.anchor)?.focus({preventScroll: true});
  }
}

let renderId = 0;
let demoEntered = false;
try { demoEntered = sessionStorage.getItem('hope-v168:member') === 'yes'; } catch {}
function startDemo() {
  demoEntered = true;
  try { sessionStorage.setItem('hope-v168:member','yes'); } catch {}
  render(true);
}
function endDemo() {
  feedbackOperator = false;
  demoEntered = false;
  try { sessionStorage.removeItem('hope-v168:member'); } catch {}
  flash('');
  render(true);
}
document.querySelector('#end-demo').addEventListener('click',endDemo);
async function render(focus = false, commentId) {
  const attempt = ++renderId;
  try {
    const current = route();
    const shortcut = document.querySelector('#quick-feedback');
    shortcut.href = '#feedback?from=' + encodeURIComponent(feedbackSourceKey(current.name==='feedback' ? current.source : location.hash));
    shortcut.closest('details').open = false;
    if (current.name !== 'feedback') feedbackOperator = false;
    const publicRoute = visitRoute(location.hash);
    document.querySelector('#demo-account').hidden = !demoEntered;
    document.querySelector('#guide').hidden = !demoEntered;
    document.querySelector('#reset').hidden = !demoEntered;
    if (demoEntered) refreshBadge();
    else document.querySelector('#unread').hidden = true;
    document.querySelectorAll('nav [data-route]').forEach(item => {
      if (item.dataset.route === current.nav) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
    const community = ['home','partners'].includes(current.name);
    const view = publicRoute ? opportunityView(current,{node,text,link,card,button,navigate,flash,demoEntered,startDemo}) :
      current.name === 'missing' ? card(title('找不到这个页面'),link('返回发现','#discover')) :
      !demoEntered ? card(title('进入演示体验'),text('当前使用本机演示身份。继续后会留在你选择的页面。'),
        button('继续使用演示身份',startDemo,{class:'primary'}),link('返回发现','#discover','link')) :
      current.name === 'chat' ? chatView(current.kind,current.id) : current.name === 'home' ? home(current) : current.name === 'actions' ? await discovery() :
      current.name === 'share' ? expressionEditor(current.id) :
      current.name === 'practice' ? practiceEditor(current.id) :
      current.name === 'action' ? await detail(current.id) : current.name === 'action-edit' ? editAction(current.id) : current.name === 'introduce' ? introduce(current.id) :
        current.name === 'partners' ? partners(current.view, current.focus) : current.name === 'conversation' ? conversation(current.id, current.focus) :
        current.name === 'member' ? memberPage(current.id, current.view) : current.name === 'responses' ? myResponses() :
        current.name === 'messages' ? messages() : current.name === 'feedback' ? feedbackView(current.source) : profile(current.view,current.offerType);
    if (attempt !== renderId) return;
    clearImages();
    if (demoEntered && community) {
      if (current.nav === 'partners') {
        const pending = repository.listConnections().received.filter(row => row.status==='pending').length;
        const tabs = [['#partners/connections','我的好友'],['#partners/groups','群聊'],
          ['#partners/received','好友申请' + (pending ? '（'+pending+'）' : '')],['#partners','找伙伴']];
        view.prepend(linkTabs(tabs,current.friends ? '#friends' : current.view ? '#partners/' + current.view : '#partners','好友栏目',true));
        if (current.view === 'received' || ['sent','blocks'].includes(current.view)) {
          view.children[0].after(linkTabs([['#partners/sent','我发出的申请'],['#partners/blocks','已屏蔽']],
            '#partners/' + current.view,'关系管理'));
        }
      } else {
        view.prepend(linkTabs(communityTabs,current.mine ? '#my-expressions' : current.together ? '#together' : '#home','我们栏目',true));
      }
    }
    const needsBack = !community && ((current.name === 'profile' && current.view) ||
      !['opportunities','actions','profile'].includes(current.name));
    if (needsBack &&
        !view.querySelector('[data-back]')) {
      view.prepend(back(current.name === 'chat' ? '#partners/' + (current.kind === 'group' ? 'groups' : 'connections') : current.nav ? '#' + current.nav : '#discover'));
    }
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
    content.replaceChildren(title('暂时无法打开页面'), card(text(error.message || '请刷新后重试。'), back('#home')));
  }
}
function resetList() {
  listView = 'discover';
  actionPages = 1;
}
let identityToastTimer;
const guide = document.querySelector('#guide');
const guideKey = STORAGE_KEY + ':guide-complete';
try {
  if (localStorage.getItem(guideKey) === 'yes') placeGuideInFooter();
} catch { /* The guide remains available if local storage is restricted. */ }
function placeGuideInFooter() {
  guide.open = false;
  document.querySelector('#guide-label').textContent = '体验帮助';
  document.querySelector('footer').prepend(guide);
}
function dismissGuide() {
  placeGuideInFooter();
  try { localStorage.setItem(guideKey, 'yes'); } catch { /* The current page remains usable. */ }
}
for (const id of ['complete-guide', 'skip-guide']) document.getElementById(id).addEventListener('click', dismissGuide);
identity.replaceChildren(...DEMO_IDENTITIES.map(({id, label}) => node('option', {value: id}, label)));
await perform(async () => { identity.value = (await repository.identity()).id; });
identity.addEventListener('change', () => perform(async () => {
  feedbackOperator = false;
  clearImages();
  content.replaceChildren();
  flash('');
  await repository.switchIdentity(identity.value);
  homeLimit = 20;
  resetList();
  partnerQuery = '';
  history.replaceState(null, '', location.hash);
  await restoreNavigation();
  const toast = document.querySelector('#identity-toast');
  toast.textContent = '已切换体验身份。';
  toast.hidden = false;
  clearTimeout(identityToastTimer);
  identityToastTimer = setTimeout(() => {toast.hidden = true;}, 1900);
}));
window.addEventListener('storage', event => {
  if (event.key !== null && event.key !== STORAGE_KEY && event.key !== FEEDBACK_KEY) return;
  clearImages();
  content.replaceChildren();
  perform(async () => {
    identity.value = (await repository.identity()).id;
    await restoreNavigation();
  });
});
window.addEventListener('popstate', () => {
  if (location.hash !== '#content') restoreNavigation();
});
window.addEventListener('hashchange', () => {
  if (location.hash !== '#content' && history.state?.route !== location.hash) restoreNavigation();
});
document.addEventListener('click', event => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  const anchor = event.target.closest('a[href^="#"]');
  if (!anchor) return;
  event.preventDefault();
  if (anchor.hash === '#content') content.focus();
  else navigate(anchor.hash);
});
document.querySelector('#reset').addEventListener('click', () => {
  resetDialog.returnValue = '';
  resetDialog.showModal();
});
resetDialog.addEventListener('close', () => {
  if (resetDialog.returnValue !== 'reset') return;
  perform(async () => {
    await repository.reset();
    feedback.clear();
    const cleared = await Promise.all([attachments.clear(),feedbackImages.clear()]).then(() => true, () => false);
      homeLimit = 20;
    resetList();
    identity.value = (await repository.identity()).id;
    history.replaceState(null, '', '#discover');
    await restoreNavigation();
    flash(cleared ? '已恢复初始演示数据。' : '已恢复初始演示数据，但本机图片暂未清理。', !cleared);
  });
});
history.scrollRestoration = 'manual';
await restoreNavigation();

const viewport = window.visualViewport;
function keyboardLayout() {
  const editing = document.activeElement?.matches('textarea,input:not([type=checkbox]):not([type=file])');
  document.body.classList.toggle('keyboard-open',Boolean(editing && viewport && window.innerHeight - viewport.height > 140));
}
viewport?.addEventListener('resize',keyboardLayout);
document.addEventListener('focusin',keyboardLayout);
document.addEventListener('focusout',()=>requestAnimationFrame(keyboardLayout));
