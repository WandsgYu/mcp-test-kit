// The task outcome and the preferred tool route are two separate observations.
export function score({tool,args,calls,answer,expected}) {
  const success = calls.filter(c=>c.status==='completed' && c.value?.source==='Demo CI')
  const preferred=success.some(c=>c.tool===tool && Object.entries(args).every(([key,value])=>c.input?.[key]===value))
  const alternative=tool==='compare_indicators' &&
    success.some(c=>c.tool==='get_submitted'&&c.value.value===120&&c.value.unit==='个') &&
    success.some(c=>c.tool==='get_completed'&&c.value.value===95&&c.value.unit==='个')
  const normalized=answer.replace(/\s/g,'').replaceAll('，',',').replace(/(\d),(\d{3})(?!\d)/g,'$1$2').replace(/。$/,'')
  const correct=normalized===expected
  return {correct,preferred,alternative,task:correct&&(preferred||alternative)?'PASS':'FAIL'}
}
