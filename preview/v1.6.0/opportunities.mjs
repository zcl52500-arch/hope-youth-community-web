export const scenes = [
  ['work','兼职与报酬','💼'], ['volunteer','志愿与学分','🤝'],
  ['career','企业与职业','🏢'], ['interests','兴趣与活动','🎨'],
  ['skills','学习与技能','🛠️'], ['practice','社会实践','🌱'],
  ['companions','寻找搭子','🧭'], ['funding','想法与资助','💡']
];

const example = (id, scene, title, value, description, extra = {}) => ({
  id, scene, title, value, description, provider:'HOPE 学堂情境示例',
  visibility:'public', status:'open', ...extra
});
const catalog = [
  example('learning-stories','work','互联网学习故事征集','把一次网上自学经历写成可分享的故事','从一次遇到困难又学会了新东西的经历开始。可以先准备几句话，和同伴商量如何整理。',{benefit:'报酬待确认',time:'示例：一个周末',status:'closing'}),
  example('campus-photo','work','校园摄影协作','练习现场拍摄和交付照片','用一组照片记录校园日常，可以先从一处熟悉的角落开始。',{benefit:'报酬待确认'}),
  example('community-volunteer','volunteer','社区阅读陪伴','练习陪伴阅读与活动协作','在实践者指导下，为小组阅读准备材料和简短活动。',{benefit:'志愿时长及学分待确认',status:'full'}),
  example('business-visit','career','企业业务体验日','观察一个真实业务问题如何被解决','从访谈、岗位观察和讨论开始，记录自己好奇的问题。',{status:'closing',time:'示例：周六下午'}),
  example('photo-meet','interests','校园光影分享会','带一张照片，交换彼此看见的校园','可以带手机拍摄的作品，也可以只来听听。',{actionId:'demo-action-1',place:'示例：校园公共空间'}),
  example('editing-lab','skills','从零剪好一段短片','完成一个可回看的一分钟剪辑','带一段虚构或有授权的素材，与同伴练习选镜头、加字幕和导出。',{actionId:'demo-action-3'}),
  example('neighborhood-map','practice','社区无障碍观察','练习在地观察和记录','从一条日常步行路线出发，记录可以改善的指引。',{actionId:'demo-action-2',status:'paused'}),
  example('photo-walk','companions','找摄影散步搭子','结伴走一段校园路线并交换照片','设备不限，可以先约短程，时间地点由参与者商量。',{actionId:'demo-action-1'}),
  example('small-show','funding','校园小展览资源咨询','梳理场地、材料和可求助的资源','带着一个还没成形的展览点子，聊聊可以先做哪一步。',{benefit:'资助或场地支持待确认',status:'ended'})
];

export const opportunityStatuses = {open:'招募中',closing:'即将截止',full:'已满员',paused:'暂停',ended:'已结束'};
export function listOpportunities({scene, query = ''} = {}) {
  const keyword = query.trim().toLowerCase();
  return catalog.filter(row => row.visibility === 'public' && (!scene || row.scene === scene) &&
    [row.title,row.value,row.description,scenes.find(([id]) => id === row.scene)[1]].some(value => value.toLowerCase().includes(keyword)))
    .map(row => ({...row}));
}
export function getOpportunity(id) {
  return listOpportunities().find(row => row.id === id);
}
export function visitRoute(hash) {
  if (hash === '' || hash === '#discover') return {name:'opportunities',nav:'discover'};
  if (hash === '#find' || hash.startsWith('#find?')) return {name:'opportunity-search',nav:'discover',query:new URLSearchParams(hash.split('?')[1]).get('q') || ''};
  const match = /^#(opportunity|scene|interest-space)\/([a-z0-9-]+)$/.exec(hash);
  if (match) return {name:match[1],id:match[2],nav:'discover'};
  return null;
}
