export const FEEDBACK_VERSION = 'V1.6.6';
export const FEEDBACK_KEY = 'hope-youth-community-web:preview:v1.6.6:feedback';
export const FEEDBACK_TYPES = ['功能建议','使用不便','发现Bug','新的想法','其他'];
export const FEEDBACK_STATES = ['已提交','已收到','处理中','已采纳','已完成','暂不采纳'];

const sources = {
  '': '发现', discover:'发现', find:'搜索', scene:'机会分类', opportunity:'机会详情',
  'interest-space':'兴趣空间', home:'广场', together:'我们一起做过的事', friends:'好友动态', 'my-expressions':'我发布的',
  partners:'伙伴', member:'成员详情', introduce:'添加伙伴', conversation:'动态详情',
  share:'分享一下', actions:'一起行动', action:'行动详情', 'action-edit':'编辑行动',
  create:'发起行动', practice:'发起行动', profile:'个人主页', messages:'消息', responses:'我的回应'
};
export function feedbackSourceKey(hash) {
  const key = hash.slice(1).split(/[/?]/)[0];
  return Object.hasOwn(sources,key) ? '#' + key : '#';
}
export function feedbackSource(hash) {
  return sources[feedbackSourceKey(hash).slice(1)];
}
function clean(value, limit, required = false) {
  const result = typeof value === 'string' ? value.trim() : '';
  if (result.length > limit || (required && !result)) throw Error('请检查反馈内容及文字长度。');
  return result;
}
export function createFeedbackStore(storage = globalThis.localStorage) {
  const read = () => JSON.parse(storage.getItem(FEEDBACK_KEY) || '[]');
  function write(rows) {
    try { storage.setItem(FEEDBACK_KEY,JSON.stringify(rows)); }
    catch { throw Error('无法保存本机反馈，请检查浏览器存储权限或剩余空间。'); }
  }
  function lookup(rows,id,actor,mode) {
    if (!actor && !mode) throw Error('请先进入演示体验。');
    const row = rows.find(item=>item.id===id && (mode || item.actor===actor));
    if (!row) throw Error('这条反馈目前不可见。');
    return row;
  }
  return {
    submit(actor, input) {
      if (!actor) throw Error('请先进入演示体验。');
      const rows = read();
      if (rows.length >= 100) throw Error('本机反馈已达到 100 条上限，请先导出并使用体验设置重置演示数据。');
      const item = {id:globalThis.crypto.randomUUID(),actor,type:FEEDBACK_TYPES.includes(input.type) ? input.type : '',
        body:clean(input.body,2000,true),contact:clean(input.contact,160),source:feedbackSource(input.source || '') || '直接打开',
        version:FEEDBACK_VERSION,createdAt:new Date().toISOString(),status:FEEDBACK_STATES[0],history:[],
        imageId:input.imageId || null};
      if (input.deviceConsent && input.device) item.device = {browser:clean(input.device.browser,80),screen:clean(input.device.screen,24)};
      write([item,...rows]);
      return item.id;
    },
    listOwn(actor) { return read().filter(row=>actor && row.actor===actor).map(({history,...row})=>({...row,
      history:history.map(({note,...entry})=>entry)})); },
    listOperator(demoMode) {
      if (demoMode !== true) throw Error('请先开启本机模拟处理。');
      return read();
    },
    review(id,input,demoMode) {
      if (demoMode !== true) throw Error('请先开启本机模拟处理。');
      if (!FEEDBACK_STATES.includes(input.status)) throw Error('请选择处理状态。');
      const rows = read();
      const row = lookup(rows,id,null,true);
      row.status = input.status;
      row.type = FEEDBACK_TYPES.includes(input.type) ? input.type : '';
      row.history.push({status:row.status,at:new Date().toISOString(),note:clean(input.note,600),reply:clean(input.reply,600)});
      write(rows);
    },
    clear() { storage.removeItem(FEEDBACK_KEY); }
  };
}
