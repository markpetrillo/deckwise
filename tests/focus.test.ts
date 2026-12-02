import {test} from "node:test";
import assert from "node:assert/strict";
import {emptyData,validate,deleteSession,restoreSession,sequenceResult,type Attempt,type Session,type Direction,type AnswerFormat,mappingModel,summary} from "../src/core";
import {weakestMappings,weakestDrillOrder,focusPrompt,drillSummary,recheckOutcome} from "../src/focus";
import {sequenceRuns} from "../src/reporting";
const now=50*86400000;
function answer(position:number,direction:Direction="number-card",format:AnswerFormat="direct-recall",correct=true,ms=1000):Attempt {
 return {id:direction+format+position,sessionId:"history",position,direction,answerFormat:format,at:now-600000,firstCorrect:correct,wrong:correct?0:1,hint:false,revealed:false,elapsedMs:ms,interrupted:false,recentExposure:false,finalResult:correct?"correct":"corrected"};
}
test("weakest five isolate formats and directions and exclude unobserved mappings",()=>{
 const attempts=[answer(1,"number-card","direct-recall",false),answer(2,"number-card","direct-recall",true,8000),
  answer(3),answer(4,"card-number","direct-recall",false),answer(5,"number-card","multiple-choice",false)];
 const picks=weakestMappings(attempts,["number-card"],"direct-recall",3,now);
 assert.deepEqual(picks.map(p=>p.position),[1,2,3]);
 assert.ok(picks.every(p=>p.direction==="number-card"));
 assert.deepEqual(weakestMappings(attempts,["number-card"],"multiple-choice",3,now).map(p=>p.position),[5]);
 assert.deepEqual(weakestMappings([],["number-card"],"direct-recall",3,now),[]);
});
test("new weakest plans shuffle each round, enforce repeat spacing and reproduce the saved questions",()=>{
 for(let size=1;size<=8;size++){
  for(let seed=1;seed<=25;seed++){
   let state=seed;
   const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
   const order=weakestDrillOrder(size,random);
   const mappings=Array.from({length:size},(_,i)=>({position:i+1,direction:"number-card" as const}));
   const plan={mappings,order,target:size*3,elapsedMs:0,completed:false};
   assert.equal(order.length,plan.target);
   for(let i=0;i<order.length;i++){
    assert.equal(focusPrompt(plan,i),mappings[order[i]]);
    const gap=Math.min(3,Math.floor(size/2));
    assert.ok(!order.slice(Math.max(0,i-gap),i).includes(order[i]));
    if(i%size===0){
     assert.equal(new Set(order.slice(i,i+size)).size,size);
     if(i>0 && size>=3)assert.notEqual(order[i],order[i-size]);
    }
   }
  }
 }
});
test("a shuffled plan and its attempt order survive backup, deletion and restore",()=>{
 const d=emptyData();
 const mappings=[1,2,3].map(position=>({position,direction:"number-card" as const}));
 const order=weakestDrillOrder(3,()=>0.3);
 d.sessions=[{id:"history",startedAt:now-1000,endedAt:now,mode:"number-card",duration:0,answerFormat:"direct-recall",
   focus:{kind:"weakest",mappings,order,target:9,completed:true,elapsedMs:1000}}];
 d.attempts=order.map((choice,i)=>({...answer(mappings[choice].position),id:"a"+i}));
 assert.deepEqual(validate(d),d);
 assert.equal(deleteSession(d,"history"),true);assert.deepEqual(validate(d),d);
 assert.equal(restoreSession(d,"history"),true);assert.deepEqual(validate(d),d);
 for(const change of [
  (x:typeof d)=>x.sessions[0].focus!.order!.pop(),
  (x:typeof d)=>x.sessions[0].focus!.order![1]=x.sessions[0].focus!.order![0],
  (x:typeof d)=>x.sessions[0].focus!.order![0]=99,
  (x:typeof d)=>x.attempts[0].position=x.attempts[1].position,
  (x:typeof d)=>x.attempts.pop()
 ]){
  const bad=structuredClone(d);change(bad);assert.throws(()=>validate(bad));
 }
});
test("delayed recheck counts distinguish independent recall, timing eligibility and untested mappings",()=>{
 const attempts=[
  answer(1),{...answer(2),elapsedMs:3000},{...answer(3),elapsedMs:3001},
  {...answer(4),interrupted:true},{...answer(5),elapsedMs:121000},
  {...answer(6),hint:true},{...answer(7),firstCorrect:false,revealed:true},
  {...answer(8),firstCorrect:false,finalResult:"corrected" as const},
  {...answer(9),recentExposure:true}
 ];
 const original=structuredClone(attempts);
 assert.deepEqual(recheckOutcome(attempts,3),{tested:8,recalled:5,timed:3,withinTarget:2,recent:1});
 assert.deepEqual(recheckOutcome([],3),{tested:0,recalled:0,timed:0,withinTarget:0,recent:0});
 assert.deepEqual(attempts,original);
});
test("legacy focused mapping cycles preserve separate skills and give all five three spaced turns",()=>{
 const mappings=Array.from({length:5},(_,i)=>({position:i+1,direction:"card-number" as const}));
 const plan={mappings,target:15,elapsedMs:0,completed:false};
 const sequence=Array.from({length:15},(_,i)=>focusPrompt(plan,i));
 assert.deepEqual(sequence.slice(0,5),mappings);assert.deepEqual(sequence.slice(5,10),mappings);
 for(let p=1;p<=5;p++)assert.equal(sequence.filter(m=>m.position===p).length,3);
});
test("focused sessions survive backups and recoverable deletion without qualifying as full-deck bests",()=>{
 const d=emptyData();
 const s:Session={id:"drill",mode:"sequence-forward",answerFormat:"direct-recall",startedAt:now-3000,endedAt:now,duration:0,
  focus:{mappings:[{position:1,direction:"sequence-forward"},{position:2,direction:"sequence-backward"}],target:6,elapsedMs:3000,completed:true}};
 d.sessions=[s];d.attempts=Array.from({length:6},(_,i)=>({...answer(i%2+1,i%2?"sequence-backward":"sequence-forward"),id:"a"+i,sessionId:"drill"}));
 assert.deepEqual(validate(d),d);assert.equal(sequenceResult(s,d.attempts).complete,false);
 assert.deepEqual(sequenceRuns(d.sessions,d.attempts,"sequence","direct-recall","all",now),[]);
 assert.equal(deleteSession(d,"drill"),true);assert.equal(restoreSession(d,"drill"),true);assert.deepEqual(validate(d),d);
});
test("malformed focus plans and answers outside the selected mappings are rejected",()=>{
 const d=emptyData();d.sessions=[{id:"drill",mode:"card-number",answerFormat:"direct-recall",startedAt:now,endedAt:null,duration:0,
  focus:{mappings:[{position:1,direction:"card-number"}],target:3,elapsedMs:0,completed:false}}];
 assert.deepEqual(validate(d),d);
 const mutations=[(x:any)=>x.sessions[0].focus.target=52,(x:any)=>x.sessions[0].focus.mappings=[],
  (x:any)=>x.sessions[0].focus.mappings[0].direction="sequence-forward",(x:any)=>x.sessions[0].focus.elapsedMs=-1,
  (x:any)=>x.attempts=[{...answer(2,"card-number"),sessionId:"drill"}]];
 for(const change of mutations){const bad=structuredClone(d);change(bad);assert.throws(()=>validate(bad));}
});

test('drill feedback includes repetitions but preserves first misses, assistance and timing exclusions',()=>{
 const attempts=[
  {...answer(1),id:'clean',recentExposure:false,elapsedMs:1000},
  {...answer(1),id:'repeat',recentExposure:true,elapsedMs:3000},
  {...answer(1),id:'interrupted',recentExposure:true,interrupted:true,elapsedMs:8000},
  {...answer(1),id:'hint',recentExposure:true,hint:true,elapsedMs:1000},
  {...answer(1),id:'revealed',recentExposure:true,firstCorrect:false,revealed:true,elapsedMs:1000},
  {...answer(1),id:'corrected',recentExposure:true,firstCorrect:false,wrong:1,elapsedMs:4000,finalResult:'corrected' as const},
  {...answer(1),id:'outlier',recentExposure:true,elapsedMs:150000},
  {...answer(1),id:'zero',recentExposure:true,elapsedMs:0}
 ];
 const before=structuredClone(attempts),model=mappingModel(attempts,1,'number-card',3,now);
 const result=drillSummary(attempts);
 assert.equal(result.practice.accuracy,62.5);assert.equal(result.practice.medianMs,2000);assert.equal(result.practice.timedCount,2);
 assert.equal(result.practice.wrong,2);assert.equal(result.practice.hints,1);
 assert.equal(result.independent.eligibleTotal,1);assert.equal(result.independent.recent,7);assert.equal(result.independent.medianMs,1000);
 assert.deepEqual(result.independent,summary(attempts));assert.deepEqual(attempts,before);
 assert.deepEqual(mappingModel(attempts,1,'number-card',3,now),model);
 const empty=drillSummary([]);assert.equal(empty.practice.eligibleTotal,0);assert.equal(empty.practice.medianMs,null);
});
