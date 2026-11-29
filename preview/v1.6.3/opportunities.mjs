export const scenes = [
  ['work','兼职与报酬','💼'], ['volunteer','志愿与学分','🤝'],
  ['career','企业与职业','🏢'], ['interests','兴趣活动','🎨'],
  ['skills','学习与技能','🛠️'], ['practice','社会实践','🌱'],
  ['companions','寻找搭子','🧭'], ['funding','想法与资助','💡']
];

export const discoveryScenes = scenes.filter(([id]) => id !== 'companions');

const example = (id, scene, title, value, description, extra = {}) => ({
  id, scene, title, value, description, provider:'HOPE 学堂情境示例',
  visibility:'public', status:'open', ...extra
});
const catalog = [
  example('learning-stories','work','写一篇「我是怎么在网上学会它的」','模拟稿酬 ¥80／篇','从一次卡住又学会的经历写起，交一篇 500 字左右的小故事。',{time:'约 2 小时',requirements:'有一段自己的自学经历',capacity:'4 个名额',status:'closing'}),
  example('campus-photo','work','给周末小市集拍一组照片','模拟报酬 ¥120／场','拍摊位、物件和现场气氛，活动后挑选并交付 12 张照片。',{time:'周六上午 · 2 小时',requirements:'会用手机拍清楚的照片',capacity:'2 个名额'}),
  example('community-volunteer','volunteer','周六陪小朋友读一本绘本','模拟志愿时长 2 小时 · 学分待确认','两人一组读绘本、带一个小游戏，现场有人带你熟悉流程。',{time:'周六下午 · 2 小时',requirements:'愿意耐心听小朋友说话',capacity:'6 个名额'}),
  example('business-visit','career','跟着咖啡店店长看一班','体验排班、备货与接待顾客','从开店备货看到午间忙时，结束后可问店长一个你关心的问题。',{status:'closing',time:'周六上午 · 3 小时',requirements:'对门店工作好奇，无需经验',capacity:'8 个名额'}),
  example('photo-meet','interests','带一张相片来聊聊校园','认识也喜欢拍照的同学','可以带手机照片，也可以只来听。',{actionId:'demo-action-1',place:'校园公共空间',time:'周五傍晚 · 1 小时'}),
  example('editing-lab','skills','把手机素材剪成一分钟短片','练习视频剪辑，学会选镜头、加字幕和导出','带一段虚构或有授权的素材，一起试着剪出一段能分享的小片。',{actionId:'demo-action-3',time:'周三晚 · 90 分钟',requirements:'带手机即可',capacity:'8 个名额'}),
  example('neighborhood-map','practice','走一遍社区，把难走的路画出来','练习走访，做一张好用的社区地图','从公交站到社区服务点，记下推车或轮椅不容易通过的地方。',{actionId:'demo-action-2',time:'周日下午 · 2 小时',requirements:'能完成约 1 公里步行',capacity:'6 个名额'}),
  example('photo-walk','companions','找个搭子，傍晚在校园走一圈','有人一起散步、拍照和交换照片','设备不限，时间和路线可以一起商量。',{actionId:'demo-action-1',status:'full'}),
  example('small-show','funding','想办一场小展览？先聊聊场地和材料','模拟支持：展板借用＋¥300 材料预算','带一张草图或说说想展示什么，一起估算需要的空间和材料。',{time:'交流约 30 分钟',requirements:'有一个想试的小点子',capacity:'3 组'}),
  example('bike-fix','interests','一起把骑了三年的旧车修顺','学会补胎和简单调刹车','带车或来打下手，可以用现场工具练一次。',{time:'周日下午 · 1 小时',requirements:'工具可借，无需经验',capacity:'5 个名额'}),
  example('study-hour','companions','下课后找个搭子自习一小时','一起专注一小时，结束时互相交流','带上自己的任务，到点自行结束。',{status:'paused'}),
  example('poster-lab','funding','给社团做一块能循环使用的招牌','练习选材料并借用工具','一起试着做一块搬得动、能重复使用的招牌。',{status:'ended'})
];

export const featuredOpportunityIds = ['campus-photo','community-volunteer','business-visit','neighborhood-map','bike-fix','small-show'];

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
