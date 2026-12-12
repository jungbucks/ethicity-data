// 첫 화면부터 한 저장 슬롯으로 완주한다. 달리기는 공개된 테스트용 수집 훅으로 단축한다.
import assert from 'node:assert/strict';
import {openGame,passExam} from './browser.mjs';
const pickups = {
 tutorial:{dog:5,cat:5},
 m1:{umbrella_open:3,umbrella_folded:3,wallet_closed:3,wallet_open:3,phone_front:3,phone_back:3},
 m2:{can_drink:2,can_tin:2,pet_clear:2,pet_crushed:2,vinyl_bag:2,pack_milk:2,paper_news:2,trash_misc:2,battery_aa:2},
 m3:{station_now:2,station_rain:2,market_now:2,market_old:1,market_eve_old:2,river_now:2,river_night:2,crossing_now:2,crossing_rain:2},
 m4:{neat_data:1,neat_algo:1,neat_ai:1,neat_ml:1,cur_ai:2,cur_algo:2,alt_ai:2,alt_data:2,alt_ml:2,scrawl_ml:2}
};
const {browser,page,errors}=await openGame({viewport:{width:375,height:812},noPick:true});
page.setDefaultTimeout(18000);
try {
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.locator('#btn-start').click();
 for(const [id,bag] of Object.entries(pickups)){
  await page.locator('#btn-skip').click();
  await page.locator('#btn-run').waitFor();
  assert.equal(await page.evaluate(()=>DR.App.state.mission),id);
  if(id==='m2'){
   await page.reload();await page.locator('#btn-continue').click();
   await page.locator('#btn-run').waitFor();
   assert.equal(await page.evaluate(()=>DR.App.state.mission),id);
  }
  if(id==='tutorial')await page.evaluate(()=>{
    const create=DR.RunFeedback.create;
    DR.RunFeedback.create=(...args)=>{
      DR.RunFeedback.create=create;
      return window.feedbackProbe=create(...args);
    };
  });
  await page.locator('#btn-run').click();
  if(id==='tutorial')await page.locator('#btn-goal-start').click();
  await page.waitForFunction(()=>DR.Run.peek().running);
  if(id==='tutorial')assert.deepEqual(await page.evaluate(()=>{
    const cards=DR.Run.course().items.filter(x=>x.kind==='card');
    const take=x=>window.feedbackProbe.take(x,DR.Run.peek().t);
    cards.slice(0,3).forEach(take);
    const label=()=>document.querySelector('.catch-streak')?.textContent;
    const first=label();
    window.feedbackProbe.damage(DR.Run.peek().t);
    cards.slice(3,7).forEach(take);
    return [first,document.querySelector('.damage-flash b').textContent,label()];
  }),['연속 3장','불에 맞음 · 연속 3장 종료','최고 4장']);
  await page.evaluate(c=>{DR.App.debugFill(c);DR.Run.finishNow();},bag);
  if(id==='tutorial')await passExam(page);
  else {
   await page.locator('#btn-submit').click();
   await page.locator('#btn-confirm').click();
  }
  await page.waitForFunction(tutorial=>{
   const app=DR.App;
   if(tutorial && app.state.mission==='m1')return true;
   if(app.screen==='outro')return true;
   const choices=document.querySelectorAll('.screen:not([hidden]) .ch-choice');
   if(choices.length>1 && choices[0].getAttribute('aria-pressed')==='true'){
    choices[1].click();
    document.querySelector('#ch-compare summary').click();
    if(!document.querySelector('#ch-compare p').innerText.trim())throw Error('missing initial feedback');
    window.comparedMission=app.state.mission;
    return false;
   }
   const selectors=['#btn-skip','#btn-next','#btn-cv-skip','#btn-cv-next','#btn-gd-skip','#btn-gd-next','#btn-gr-skip','#btn-gr-next','#btn-city-next','#btn-ch-done','#btn-ch-next','.ch-choice','.ch-concept'];
   for(const selector of selectors){
    const b=document.querySelector('.screen:not([hidden]) '+selector);
    if(b && !b.disabled && b.getClientRects().length){b.click();break;}
   }
   return false;
  },id==='tutorial',{polling:100,timeout:22000});
  if(id!=='tutorial')assert.equal(await page.evaluate(()=>window.comparedMission),id);
  console.log('completed',id);
  if(id!=='tutorial' && id!=='m4')await page.locator('#btn-next-mission').click();
 }
 assert.equal(await page.evaluate(()=>DR.App.cityCount()),5);
 const award=page.locator('#screen-outro .cc-award');
 await award.waitFor();
 assert.match(await award.innerText(),/데이터 러너 자격증/);
 assert.equal(await page.evaluate(()=>localStorage.getItem('ethicity.passport.v1.data')),'1');
 await page.reload();await page.locator('#btn-continue').click();
 // 재접속하면 의뢰인 대화와 감독관 마무리 대화가 각각 재생된다.
 for(let n=0;n<2;n++)await page.locator('#btn-skip').click();
 await award.waitFor();
 await page.locator('#screen-outro .cc-cta').click();
 await page.locator('#screen-outro .completion-certificate input').fill('테스트');
 page.once('dialog',d=>d.accept());
 await page.locator('#screen-outro button[type=submit]').click();
 const [file]=await Promise.all([page.waitForEvent('download'),page.locator('#screen-outro .cc-download').click()]);
 assert.match(file.suggestedFilename(),/^data-DAT-.+\.png$/);
 assert.equal(await file.failure(),null);
 await page.locator('#btn-again').click();
 await page.locator('#screen-title .cc-download').waitFor();
 assert.equal(await page.evaluate(async()=> (await GameCertificate.get()).name),'테스트');
 assert.deepEqual(errors,[]);
 console.log('PASS mobile linear flow, reload, passport and certificate');
} catch(e) {
 console.log(await page.evaluate(()=>[DR.App.screen,DR.App.state?.mission,document.querySelector('.screen:not([hidden])')?.innerText?.slice(-320),[...document.querySelectorAll('button')].filter(b=>b.getClientRects().length).map(b=>b.id)]),errors);
 throw e;
} finally {await browser.close();}
