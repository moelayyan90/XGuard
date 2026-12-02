import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

const owner='moelayyan90/XGuard';
assert.equal(process.env.GITHUB_REPOSITORY,owner);
const token=process.env.GH_TOKEN;assert.ok(token);
const reader={number:650,head:'dde3f99677b0bc29fbe500ee2b7fe16a6f2b859f',merge:'06965dc9d3d5be42b32404c799d30f0695d79f2a'};
const writer={number:651,head:'5ff627d1f106728cfd0dde6c334c167f20b529f1'};
let last='';
function progress(msg){if(msg!==last){console.log(msg);last=msg;}}
async function api(path,method='GET',body){
  const response=await fetch('https://api.github.com/repos/'+owner+path,{method,headers:{authorization:'Bearer '+token,'accept':'application/vnd.github+json','x-github-api-version':'2022-11-28','user-agent':'XGuard-authorized-release-followup'},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('GitHub '+method+' '+path.split('?')[0]+' returned '+response.status);
  return response.status===204 ? null : response.json();
}
const head=async()=>(await api('/git/ref/heads/main')).object.sha;
const tree=async sha=>(await api('/git/commits/'+sha)).tree.sha;
const pr=num=>api('/pulls/'+num);
async function runs(workflow,sha,event){
  const result=await api('/actions/workflows/'+workflow+'.yml/runs?head_sha='+sha+(event?'&event='+event:'')+'&per_page=12');
  return result.workflow_runs.sort((a,b)=>b.id-a.id);
}
async function passed(sha) {
  for(const workflow of ['ci','codeql']){
    const run=(await runs(workflow,sha,'pull_request'))[0];
    if(!run||run.status!=='completed')return false;
    assert.equal(run.conclusion,'success',workflow+' did not pass for '+sha.slice(0,12));
  }
  return true;
}
async function usable(sha) {
  const tag='git-'+sha.slice(0,12);
  for(const origin of ['https://xguardgate.com','https://api.xguardgate.com']){
    const r=await fetch(origin+'/v1/prepaid/config',{headers:{'cache-control':'no-cache','user-agent':'XGuard-Release-Check/1.0','x-xguard-traffic-class':'synthetic'},redirect:'error',signal:AbortSignal.timeout(30000)});
    if(r.status!==200 || r.headers.get('x-xguard-worker-version-tag')!==tag)return false;
    const d=await r.json();if(d.amount_cents!==100||d.units!==1000||d.currency!=='USD')return false;
  }
  return true;
}
const dispatched=new Set();
async function deployed(item,mergedSHA) {
  assert.equal(await tree(mergedSHA),await tree(item.head),'Merged and tested trees differ');
  const releases=await runs('deploy',mergedSHA);
  const good=releases.some(run=>run.conclusion==='success');
  if(good && await usable(mergedSHA))return true;
  if(releases.some(run=>run.status!=='completed'))return false;
  if(releases.some(run=>run.conclusion==='failure'))throw Error('Production release failed; inspect its canary before retrying');
  const push=(await runs('ci',mergedSHA,'push'))[0];
  if(push && push.status!=='completed')return false;
  if(push)assert.equal(push.conclusion,'success','Main CI did not pass');
  if(!good && !dispatched.has(mergedSHA) && await passed(item.head) && await head()===mergedSHA){
    await api('/actions/workflows/deploy.yml/dispatches','POST',{ref:'main'});
    dispatched.add(mergedSHA);progress('Requested the normal release of the verified tree '+mergedSHA.slice(0,12));
  }
  return false;
}
for(let attempt=0;attempt<70;attempt++){
  const current=await head(), currentWriter=await pr(writer.number);
  assert.equal(currentWriter.head.sha,writer.head,'Writer pull request changed');
  if(currentWriter.merged){
    const sha=currentWriter.merge_commit_sha;assert.equal(current,sha,'A subsequent production change requires review');
    if(await deployed(writer,sha)){
      appendFileSync(process.env.GITHUB_OUTPUT,'sha='+sha+'\n');
      console.log('Verified merged writer at both production hosts.');process.exit(0);
    }
    progress('Waiting for writer 8 production deployment.');
  } else {
    const read=await pr(reader.number);
    assert.equal(read.merged,true);assert.equal(read.head.sha,reader.head);assert.equal(read.merge_commit_sha,reader.merge);
    assert.equal(current,reader.merge);assert.equal(currentWriter.draft,false);
    if(await deployed(reader,reader.merge) && await passed(writer.head)){
      assert.equal(await head(),reader.merge);
      try{await api('/pulls/'+writer.number+'/merge','PUT',{sha:writer.head,merge_method:'merge'});}
      catch(error){if(!(await pr(writer.number)).merged)throw error;}
      progress('Merged the verified prepaid writer after the reader reached production.');
    } else progress('Waiting for reader 8 production and writer pull-request checks.');
  }
  await wait(30000);
}
throw Error('GitHub has not completed the verified release within this run.');
