import {scenes, listOpportunities, getOpportunity, opportunityStatuses} from './opportunities.mjs';

export function opportunityView(current, {node, text, link, card, button, navigate, flash, recent, demoEntered, startDemo}) {
  const screen = node('div',{class:'opportunities'});
  const heading = label => node('h1',{},label);
  const search = () => {
    const input = node('input',{name:'q',type:'search','aria-label':'搜索机会',placeholder:'搜机会或感兴趣的事',value:current.query || '',maxlength:80});
    return node('form',{class:'op-search',onsubmit(event) { event.preventDefault(); navigate('#find?q=' + encodeURIComponent(input.value.trim())); }},
      input,node('button',{type:'submit',class:'primary'},'搜索'));
  };
  const demo = text('演示机会 · 仅用于体验，无法真实报名','op-note');
  const href = id => '#opportunity/' + id;
  const tile = row => card(node('h3',{},link(row.title,href(row.id))),text(row.value),
    text(opportunityStatuses[row.status] + (row.benefit ? ' · ' + row.benefit : ''),'muted'));
  const list = rows => rows.length ? node('div',{class:'op-list'},rows.map(tile)) : text('没有找到符合条件的机会。','muted');
  const section = (label,rows) => node('section',{class:'op-section'},node('h2',{},label),list(rows));

  if (current.name === 'opportunities') {
    const rows = listOpportunities();
    screen.append(node('section',{class:'op-intro'},heading('最近有什么可以试试的？'),
      text('找点有意思的事，认识一些新朋友，发现更多可能。'),demo),
      node('div',{class:'scene-grid'},scenes.map(([id,label,icon]) => node('a',{href:'#scene/' + id},
        node('span',{'aria-hidden':'true'},icon),label))),
      section('最近的机会',rows.filter(row=>row.status==='open').slice(0,3)),
      section('即将截止',rows.filter(row=>row.status==='closing')),
      node('section',{class:'op-section'},node('h2',{},'共同体近况'),recent()));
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
      node('h2',{},'你可以体验什么'),text(row.value),text(row.description),
      node('dl',{class:'op-facts'},
        [['提供方',row.provider],['状态',opportunityStatuses[row.status]],['时间',row.time],['地点',row.place],['权益',row.benefit],['条件',row.requirements],['名额',row.capacity],['截止',row.deadline],['咨询',row.contact],['后续',row.followUp]]
          .filter(([,value])=>value).map(([label,value])=>node('div',{},node('dt',{},label),node('dd',{},value)))),
      button('复制机会链接',async () => {
        const url = new URL(href(row.id),location.href).href;
        try { await navigator.clipboard.writeText(url); flash('链接已复制。'); }
        catch { const copy = node('input',{'aria-label':'机会分享链接',value:url,readonly:''}); screen.append(copy); copy.select(); }
      }),
      node('details',{},node('summary',{},'参与方式'),
        demoEntered ? text('这是演示机会。实际参与方式须由机会提供方确认，原型不会提交报名。')
          : node('div',{},text('进入本机演示后，仍在这条机会页面。'),button('继续使用演示身份',startDemo,{class:'primary'}))),
      row.actionId ? node('section',{},node('h2',{},'相关行动'),text('看看同伴如何围绕这个主题自主开展实践。'),link('查看相关行动','#action/' + row.actionId,'link')) : null));
  }
  return screen;
}
