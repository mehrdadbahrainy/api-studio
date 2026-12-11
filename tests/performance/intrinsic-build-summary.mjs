import {readFile} from 'node:fs/promises';
import {stats,writePerformance} from './report.mjs';
const periods=[['before',1],['after',2],['after',3],['before',4]];
const metrics=['collapse.domMs','collapse.twoRafMs','collapse.TaskDuration','collapse.ScriptDuration','collapse.LayoutDuration','collapse.RecalcStyleDuration','expand.domMs','expand.twoRafMs','expand.TaskDuration','expand.ScriptDuration','expand.LayoutDuration','expand.RecalcStyleDuration'];
const summary={},values={};
for(const size of [13,503,2000]){
 const reports=[];
 for(const [arm,period] of periods){
  const x=JSON.parse(await readFile('test-results/performance/intrinsic-build-'+period+'-'+arm+'-'+size+'.json','utf8'));
  if(x.arm!==arm||x.period!==period||x.size!==size||x.pageErrors!==0||x.geometry?.length!==2)throw Error('Invalid matched report '+size+'/'+period);
  for(const g of x.geometry){
   if(g.visibility!==(arm==='before'?'visible':'auto')||!(arm==='before'?g.intrinsic==='none':/^(?:auto )?22px$/.test(g.intrinsic))||g.rows?.length!==size||g.rows.some(r=>r[1]!==38))throw Error('Incorrect build CSS or row geometry '+size+'/'+period);
  }
  const declarations=x.geometry[0].declarations;
  if(!Array.isArray(declarations)||(arm==='after'?!declarations.some(d=>d.intrinsic==='22px'&&d.visibility==='auto'):declarations.some(d=>d.intrinsic||d.visibility==='auto')))throw Error('Missing matching production declaration evidence '+size+'/'+period);
  for(const key of metrics){
   const samples=x.measurements?.[key]?.samplesMs;
   if(!Array.isArray(samples)||samples.length!==30||samples.some(v=>!Number.isFinite(v)||v<0))throw Error('Invalid measured series '+key);
  }
  reports.push(x);
 }
 const signature=g=>JSON.stringify({height:g.height,viewport:g.viewport,width:g.width,offset:g.offset,rows:g.rows});
 const reference=signature(reports[0].geometry[0]);
 if(reports.some(r=>r.geometry.some(g=>signature(g)!==reference)))throw Error('Production build geometry differs at size '+size);
 if(reports.some(r=>r.cpuModel!==reports[0].cpuModel||r.browser!==reports[0].browser||r.runId!==reports[0].runId||r.node!==reports[0].node))throw Error('Unmatched runtime metadata');
 const byMetric={};
 for(const key of metrics){
  const m=reports.map(r=>stats(r.measurements[key].samplesMs));
  const before=[m[0],m[3]],after=[m[1],m[2]];
  const pooled=a=>stats(a.flatMap(s=>s.samplesMs));
  const b=pooled(before),a=pooled(after);
  // Two independent order-pair observations, not 60 independent machine runs.
  const ratio=(n,d)=>d>0?n/d:null;
  byMetric[key]={before:{median:b.medianMs,p95:b.p95Ms},after:{median:a.medianMs,p95:a.p95Ms},periodMedians:m.map(s=>s.medianMs),periodP95:m.map(s=>s.p95Ms),pairMedianRatios:[ratio(m[1].medianMs,m[0].medianMs),ratio(m[2].medianMs,m[3].medianMs)],pairP95Ratios:[ratio(m[1].p95Ms,m[0].p95Ms),ratio(m[2].p95Ms,m[3].p95Ms)],beforeMedianSpread:Math.max(...before.map(s=>s.medianMs))-Math.min(...before.map(s=>s.medianMs)),afterMedianSpread:Math.max(...after.map(s=>s.medianMs))-Math.min(...after.map(s=>s.medianMs))};
  values[size+'.'+key+'.before']=b.samplesMs;values[size+'.'+key+'.after']=a.samplesMs;
 }
 summary[size]={geometryEqual:true,cpu:reports[0].cpuModel,browser:reports[0].browser,metrics:byMetric};
}
await writePerformance('intrinsic-build-matched-summary',values,{summary,periodOrder:periods.map(([a])=>a),decision:'Diagnostic only. Geometry/sample integrity are hard checks. No latency thresholds inferred from one runner; period pairs are not independent runners, and no significance claims.'});
