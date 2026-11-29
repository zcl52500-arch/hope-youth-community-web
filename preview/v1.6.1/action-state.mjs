export const ACTION_PHASES = {idea: '酝酿', preparing: '筹备', active: '进行', ended: '已结束', cancelled: '已取消', withdrawn: '已撤回'};
export const RECRUITMENT = {open: '招募中', full: '人数已满', paused: '暂停招募', stopped: '停止招募'};

export function participants(action) {
  return [...(action.management?.organizerAttends === false ? [] : [action.creator]),
    ...Object.keys(action.members).filter(id => id !== action.creator && action.members[id].status === 'active')];
}

export function actionState(action) {
  const phase = action.management?.phase || (['ended', 'cancelled'].includes(action.micro?.status) ? action.micro.status : 'idea');
  const closed = ['ended', 'cancelled', 'withdrawn'].includes(phase);
  const limit = action.management?.limit ?? null;
  const count = participants(action).length;
  const remaining = limit === null ? null : Math.max(0, limit - count);
  const recruitment = closed ? 'stopped' : action.management?.paused ? 'paused' : remaining === 0 ? 'full' : 'open';
  return {phase, closed, limit, count, remaining, recruitment, revision: action.events?.[0]?.id || '', organizerAttends: action.management?.organizerAttends !== false};
}

export function requireRecruitment(action) {
  const {recruitment} = actionState(action);
  if (recruitment !== 'open') throw Object.assign(Error(RECRUITMENT[recruitment] + '，目前无法加入。'), {status: 409});
}
