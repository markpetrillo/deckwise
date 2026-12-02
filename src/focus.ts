import {formatOf,mappingModel,summary,timingEligible,type Attempt,type Direction,type AnswerFormat,type FocusPlan} from "./core";
/** Each mapping is scored independently within one answer format. */
export function weakestMappings(attempts:Attempt[],directions:Direction[],format:AnswerFormat,target=3,now=Date.now(),limit=5) {
 const evidence=attempts.filter(a=>formatOf(a)===format);
 return directions.flatMap(direction=>Array.from({length:52},(_,i)=>{
  const position=i+1,model=mappingModel(evidence,position,direction,target,now);
  return {position,direction,model};
 })).filter(m=>m.model.lifetime.eligibleTotal>0)
  .sort((a,b)=>a.model.score-b.model.score||b.model.errorPressure-a.model.errorPressure||a.position-b.position||a.direction.localeCompare(b.direction))
  .slice(0,limit);
}
/** Save one permutation per round. Across round boundaries, keep up to three prompts between repeats. */
export function weakestDrillOrder(size:number,random=Math.random):number[] {
 const order:number[]=[];
 const gap=Math.min(3,Math.floor(size/2));
 for(let round=0;round<3;round++){
  const remaining=Array.from({length:size},(_,index)=>index);
  while(remaining.length){
   const recent=order.slice(Math.max(0,order.length-gap));
   let available=remaining.filter(index=>!recent.includes(index));
   if(round>0 && remaining.length===size && available.length>1){
    const lastOpener=order[(round-1)*size];
    available=available.filter(index=>index!==lastOpener);
   }
   const picked=available[Math.floor(random()*available.length)];
   order.push(picked);
   remaining.splice(remaining.indexOf(picked),1);
  }
 }
 return order;
}

export function focusPrompt(plan:FocusPlan,completed:number) {
 return plan.mappings[plan.order ? plan.order[completed] : completed%plan.mappings.length];
}

/** Drill feedback includes recent repetitions without changing saved eligibility. */
export function drillSummary(attempts:Attempt[]) {
 const independent=summary(attempts);
 const practice=summary(attempts.map(a=>({...a,recentExposure:false})));
 return {practice,independent};
}

/** Only fresh first tries can demonstrate delayed retention. Untimed successes still count for recall. */
export function recheckOutcome(attempts:Attempt[],targetSeconds:number) {
 const fresh=summary(attempts);
 const withinTarget=attempts.filter(a=>timingEligible(a) && a.elapsedMs!<=targetSeconds*1000).length;
 return {tested:fresh.eligibleTotal,recalled:fresh.correct,timed:fresh.timedCount,withinTarget,recent:fresh.recent};
}
