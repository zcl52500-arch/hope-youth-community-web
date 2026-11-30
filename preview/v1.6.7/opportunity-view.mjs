import {scenes, discoveryScenes, featuredOpportunityIds, listOpportunities, getOpportunity, opportunityStatuses} from './opportunities.mjs';

export function opportunityView(current, {node, text, link, card, button, navigate, flash, demoEntered, startDemo}) {
  const screen = node('div',{class:'opportunities'});
  const heading = label => node('h1',{},label);
  const search = () => {
    const input = node('input',{name:'q',type:'search','aria-label':'搜索机会',placeholder:'搜机会或感兴趣的事',value:current.query || '',maxlength:80});
    return node('form',{class:'op-search',onsubmit(event) { event.preventDefault(); navigate('#find?q=' + encodeURIComponent(input.value.trim())); }},
      input,node('button',{type:'submit',class:'primary'},'搜索'));
  };
  const demo = text('演示机会 · 仅用于体验，无法真实报名','op-note');
  const href = id => '#opportunity/' + id;
  const shareOpportunity = (row, showStatus = false) => {
    const url = new URL(location.pathname + href(row.id), location.origin).href;
    const manual = node('input',{'aria-label':'机会分享链接',value:url,readonly:'',hidden:''});
    const fallback = node('p',{hidden:'',role:'status'},'无法自动复制，请长按下方链接手动复制。');
    const payload = {title: row.title, text: 'HOPE 学堂 · 演示机会', url};
    const panel = node('div',{hidden:''},
      showStatus ? node('p',{},link('打开机会详情',href(row.id),'secondary'),' 后，可通过微信右上角转发。')
        : text('在微信中，可用右上角菜单发送给朋友或分享到朋友圈。'),
      text('对方可以直接打开这条演示机会，无法真实报名。','op-note'),
      button('复制链接',async () => {
        try {
          await navigator.clipboard.writeText(url);
          flash('链接已复制，可以转发。');
        } catch {
          fallback.hidden = false;
          manual.hidden = false;
          manual.focus();
          manual.select();
        }
      }),fallback,manual);
    function showOptions() {
      panel.hidden = !panel.hidden;
      options.setAttribute('aria-expanded', String(!panel.hidden));
    }
    const share = button(showStatus ? '分享' : '分享机会',async () => {
      try {
        if (typeof navigator.share === 'function' &&
            (typeof navigator.canShare !== 'function' || navigator.canShare(payload))) {
          await navigator.share(payload);
          return;
        }
      } catch (error) {
        if (error?.name === 'AbortError') return;
      }
      if (panel.hidden) showOptions();
    },{class:'op-share-label'});
    const options = button('分享选项',showOptions,{'aria-expanded':'false',class:'op-share-options'});
    return node('div',{class:'op-share'},node('div',{class:'op-share-bar'},
      showStatus ? node('span',{class:'op-note'},'演示 · ' + opportunityStatuses[row.status]) : null,
      share,options),panel);
  };
  const tile = row => node('article',{class:'card op-card'},
    text(row.value,'op-value'),node('h3',{},link(row.title,href(row.id))),
    text(row.description,'op-task'),
    text([row.requirements,row.time,row.capacity].filter(Boolean).join(' · '),'op-meta'),
    shareOpportunity(row, true));
  const list = rows => rows.length ? node('div',{class:'op-list'},rows.map(tile)) : text('没有找到符合条件的机会。','muted');
  const section = (label,rows) => node('section',{class:'op-section'},node('h2',{},label),list(rows));

  if (current.name === 'opportunities') {
    const rows = listOpportunities();
    screen.append(node('section',{class:'op-intro'},heading('最近有什么可以试试的？'),
      text('看看最近的机会、资源和活动招募。'),demo),
      node('div',{class:'scene-grid'},discoveryScenes.map(([id,label,icon]) => node('a',{href:'#scene/' + id},
        node('span',{'aria-hidden':'true'},icon),label))),
      section('最近的机会',featuredOpportunityIds.map(getOpportunity)),
      node('p',{class:'op-deadline'},'即将截止 · ',link(rows[0].title,href(rows[0].id),'link')),
      node('section',{class:'op-section op-demand'},node('h2',{},'你也可以来这里……'),
        node('div',{class:'op-need-grid'},
          link('有个想法，寻求支持','#profile/offers/help'),
          link('想找个搭子','#partners'),
          link('想体验一种工作','#profile/offers/try'),
          link('想学点什么','#profile/offers/learn')),
        text('需求表达原型：可以记录想法或让共同体伙伴发现；暂未接入受理与安排。','op-note')),
      node('section',{class:'op-section'},node('h2',{},'接下来可以做什么？'),
        node('div',{class:'buttons'},link('去「我们」认识伙伴','#partners','link'),link('去「一起行动」看看','#actions','link'))));
  } else if (current.name === 'opportunity-search') {
    screen.append(heading('搜索机会'),search(),demo,list(listOpportunities({query:current.query})));
  } else if (current.name === 'scene' || current.name === 'interest-space') {
    const scene = scenes.find(([id])=>id===current.id);
    screen.append(heading(scene ? scene[1] : '找不到这个场景'),demo);
    if (scene) {
      screen.append(list(listOpportunities({scene:scene[0]})));
      if (scene[0]==='interests') screen.append(link(current.name==='scene' ? '进入摄影与影像兴趣空间' : '找交流伙伴',
        current.name==='scene' ? '#interest-space/interests' : '#partners','primary'));
    }
  } else {
    const row = getOpportunity(current.id);
    if (!row) { screen.append(heading('机会不存在或暂不可见')); return screen; }
    screen.append(heading(row.title),demo,card(
      node('h2',{},'你可以获得什么'),text(row.value,'op-value'),text(row.description),
      node('dl',{class:'op-facts'},
        [['提供方',row.provider],['状态',opportunityStatuses[row.status]],['时间',row.time],['地点',row.place],['权益',row.benefit],['条件',row.requirements],['名额',row.capacity],['截止',row.deadline],['咨询',row.contact],['后续',row.followUp]]
          .filter(([,value])=>value).map(([label,value])=>node('div',{},node('dt',{},label),node('dd',{},value)))),
      shareOpportunity(row),
      node('details',{},node('summary',{},'参与方式'),
        demoEntered ? text('这是演示机会。实际参与方式须由机会提供方确认，原型不会提交报名。')
          : node('div',{},text('进入本机演示后，仍在这条机会页面。'),button('继续使用演示身份',startDemo,{class:'primary'}))),
      row.actionId ? node('section',{},node('h2',{},'相关行动'),text('看看同伴如何围绕这个主题自主开展实践。'),link('查看相关行动','#action/' + row.actionId,'link')) : null));
  }
  return screen;
}
