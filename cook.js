// Maintain the order of the recipe while letting other dishes use free equipment.
export function station(text,previous='Prep'){
 if(/microwave/i.test(text))return 'Microwave'
 if(/^Simmer .* in the pot/i.test(text))return 'Pot'
 if(/^Whisk /i.test(text))return 'Prep'
 if(/rice cooker/i.test(text))return 'Rice cooker'
 if(/air[- ]?fry/i.test(text))return 'Air fryer'
 if(/pan[- ]?fry|in (?:a |the )?(?:wide |clean |dry )?pan|sear |brown diced|skillet/i.test(text))return 'Pan'
 if(/cook edamame|cook (?:the )?pasta|couscous|boil|steam /i.test(text))return 'Pot'
 if(/pack |serve |refrigerate|thermometer|drizzle|chill/i.test(text))return 'Prep'
 if(/simmer|cook|fold in|add |stir |heat/i.test(text)&&['Pan','Pot'].includes(previous))return previous
 return 'Prep'
}
export function workflow(r){
 let last='Prep'
 return r.steps.flatMap(text=>{
  // Separate sequential operations requiring different equipment.
  const parts=text.split(/(?<=\.)\s+(?=(?:Steam |Pan-fry |Air-fry |Cook edamame |Mix yogurt |Stir yogurt |Pack |Serve ))/i)
  return parts.map(s=>{
   last=station(s,last)
   const m=s.match(/\b(\d+)(?:[–-]\d+)?\s*min(?:utes?)?\b/i)
   return {text:s,station:last,minutes:m?+m[1]:null}
  })
 })
}
export function cookingBoard(recipes,batches,progress){
 const occupied=new Set()
 const rows=batches.map(([id,q])=>{
  const steps=workflow(recipes[id]),step=Math.min(steps.length,progress[id]?.step||0)
  return {id,q,items:recipes[id].items,steps,step,current:steps[step],timer:progress[id]?.end||0,active:progress[id]?.active}
 })
 for(const r of rows)if(r.active&&r.current)occupied.add(r.current.station)
 for(const r of rows)r.busy=!r.active&&r.current?.station!=='Prep'&&occupied.has(r.current?.station)
 return rows
}

export function sharedBases(rows){
 const groups=new Map()
 for(const row of rows){
  if(row.step||row.active)continue
  const txt=row.current?.text||''
  const key=/^Cook pasta according to (?:the|its) packet\./i.test(txt)?'pasta':/^Cook rice in the rice cooker(?: according to its instructions)?\.$/i.test(txt)?row.items.find(([k])=>['rice','wi470852'].includes(k))?.[0]:null
  if(!key||!row.items.some(([id])=>id===key))continue
  if(!groups.has(key))groups.set(key,[])
  groups.get(key).push(row)
 }
 return [...groups].filter(([,group])=>group.length>1)
}
