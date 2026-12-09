import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import React from 'react';
import { transformWithOxc } from 'vite';

test('public Leaderboard route displays online standings, handles refresh/empty/errors, and cancels on navigation', {timeout:10000},async t=>{
  const dom = new JSDOM('<!doctype html><div id="root"></div>',{url:'http://localhost/leaderboard'});
  const keys=['window','document','HTMLElement','Event','MouseEvent','IS_REACT_ACT_ENVIRONMENT','fetch'];
  const previous=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of keys.slice(0,5))globalThis[key]=dom.window[key];
  globalThis.IS_REACT_ACT_ENVIRONMENT=true;
  const requests=[];
  globalThis.fetch=(url,options={})=>{
    if(url==='/api/user/me')return Promise.resolve(new Response('{}',{status:401}));
    assert.equal(url,'/api/leaderboard');
    return new Promise((resolve,reject)=>{
      requests.push({options,respond:(data,status=200)=>resolve(new Response(JSON.stringify(data),{status}))});
      options.signal?.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true});
    });
  };
  const {createRoot}=await import('react-dom/client');
  const router=await import('react-router-dom');
  const root=createRoot(document.getElementById('root'));
  t.after(()=>{
    React.act(()=>root.unmount());
    dom.window.close();
    for(const[key,descriptor]of previous){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
  });
  async function compile(file,name,dependencies){
    const source=(await readFile(new URL(file,import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replace(`export function ${name}`,`function ${name}`).replace(`export default function ${name}`,`function ${name}`);
    const compiled=await transformWithOxc(source,`${name}.jsx`,{jsx:{runtime:'classic'}});
    return new Function(...Object.keys(dependencies),compiled.code+`\nreturn ${name};`)(...Object.values(dependencies));
  }
  const Leaderboard=await compile('./leaderboard.jsx','Leaderboard',{React});
  const stub=()=>React.createElement('p',null,'Other page');
  const App=await compile('../app.jsx','App',{React,...router,Leaderboard,Login:stub,Play:stub,Profile:stub,About:stub});
  async function waitFor(check,message){for(let i=0;i<200;i++){if(check())return;await React.act(async()=>{await new Promise(resolve=>setTimeout(resolve,5));});}assert.fail(message);}
  function button(label){const found=[...document.querySelectorAll('button')].find(item=>item.textContent===label);assert.ok(found);assert.equal(found.disabled,false);React.act(()=>found.click());}
  React.act(()=>root.render(React.createElement(App)));
  await waitFor(()=>requests.length===1,'Public route loads without login');
  assert.ok(document.body.textContent.includes('Loading online leaderboard...'));
  assert.equal(document.querySelector('a[href="/leaderboard"]').textContent,'Leaderboard');
  await React.act(async()=>requests[0].respond([
    {rank:1,displayName:'Alex',wins:4},{rank:1,displayName:'Blair',wins:4},{rank:3,displayName:'Casey',wins:2},
  ]));
  await waitFor(()=>document.querySelectorAll('tbody tr').length===3,'Ranks displayed');
  assert.ok(document.body.textContent.includes('Tied for the lead'));
  assert.ok(document.body.textContent.includes('Alex, Blair'));
  assert.ok(document.body.textContent.includes("The top 20 players by online wins."));
  assert.deepEqual([...document.querySelectorAll('tbody th')].map(cell=>cell.textContent),['#1','#1','#3']);
  button('Refresh');
  await waitFor(()=>requests.length===2,'Refresh requests current standings');
  await React.act(async()=>requests[1].respond([]));
  await waitFor(()=>document.body.textContent.includes('No online wins yet'),'Empty state displayed');
  button('Refresh');
  await waitFor(()=>requests.length===3,'Refresh starts');
  await React.act(async()=>requests[2].respond({msg:'Unavailable'},503));
  await waitFor(()=>document.querySelector('[role="alert"]'),'Failure displayed');
  button('Try Again');
  await waitFor(()=>requests.length===4,'Retry starts');
  await React.act(async()=>requests[3].respond([{rank:1,displayName:'Winner',wins:1}]));
  await waitFor(()=>document.body.textContent.includes('Leading the board'),'Retry succeeds');
  button('Refresh');
  await waitFor(()=>requests.length===5,'Pending refresh starts');
  React.act(()=>document.querySelector('a[href="/about"]').dispatchEvent(new MouseEvent('click',{bubbles:true,button:0})));
  await waitFor(()=>requests[4].options.signal.aborted,'Navigation cancels the pending request');
  assert.ok(document.body.textContent.includes('Other page'));
});
