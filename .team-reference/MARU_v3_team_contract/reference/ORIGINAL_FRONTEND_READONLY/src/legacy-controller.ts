// @ts-nocheck
// Transitional TypeScript module. Legacy DOM logic has not yet been migrated to typed React state.
// Compatibility layer for interactive logic from the original single-file HTML.
// Gradually migrate individual features to React hooks as the backend is implemented.

const images={"card1": "data:image/jpeg;base64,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", "card2": "data:image/jpeg;base64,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", "card3": "data:image/jpeg;base64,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", "art1": "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBAUEBAYFBQUGBgYHCQ4JCQgICRINDQoOFRIWFhUSFBQXGiEcFxgfGRQUHScdHyIjJSUlFhwpLCgkKyEkJST/2wBDAQYGBgkICREJCREkGBQYJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCT/wAARCAApACsDASIAAhEBAxEB/8QAGQAAAwEBAQAAAAAAAAAAAAAABQYHBAgC/8QALhAAAQMDAwEHAgcAAAAAAAAAAQACAwQFEQYSITEHEyIyQVGRFnEkYYOUoaOx/8QAFwEBAQEBAAAAAAAAAAAAAAAAAgADAf/EABoRAAIDAQEAAAAAAAAAAAAAAAABAhESITH/2gAMAwEAAhEDEQA/AOpyeOEiag1DezdpqagmFNDA7ZwwOLz7klPgSxPb2vudS/HmkJRkKIuOvupmjm4nP5xNQut1hqmnzi4f1NT3La43s8oygVfYI5A4gxn7OCztmiSYkVHaNqyMkC54/Rahr+1HWTXEC7j9u1Fb1ZWwF2APlKE8OyVzS08FVsso6ic7AQJ9SwV8wJ5DyjpGVO7tcXQX2tbuwBKQnPwEPRqutSyKyXCbgmOllf8ADCVAdOdrNrrY2U01E+JzYS/f3gO4j0wqpV3N1ZbKqkBP4iF8O70G5pGf5Ueg7E7VQxAOmgc8DG7a8n/UNco1jx2eKDXtJqHVtHRwQGFxjm3Auz0ARqrY01D+fVAaLQFBpu7x3OkMXfRhwyGu5B69StNTcCZ3nlcKzqTplRfV9xdbtU18dUx0ZdKXx7uA9p6Ee6s7kpa589H9nLWStGMXTJr9SNcMCQfKzzXlr85kHynGH0Wk9EMj0Sm5XVuHeMfKVZrsO9d4m9fdXaXqsL/MVZLR/9k=", "art2": "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBAUEBAYFBQUGBgYHCQ4JCQgICRINDQoOFRIWFhUSFBQXGiEcFxgfGRQUHScdHyIjJSUlFhwpLCgkKyEkJST/2wBDAQYGBgkICREJCREkGBQYJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCT/wAARCAAqACsDASIAAhEBAxEB/8QAHAAAAQUBAQEAAAAAAAAAAAAACAIEBQYJAwcA/8QAMxAAAQMCBAMFBQkAAAAAAAAAAQACBAMRBQYhMQcSkxMUFkHRUVVhcYMVIiQ0NUSCosH/xAAWAQEBAQAAAAAAAAAAAAAAAAABAAL/xAAXEQEBAQEAAAAAAAAAAAAAAAAAAREC/9oADAMBAAIRAxEAPwApybbrw7PvEnGm5qnYZBnvhR4NTsQ2iQHPIGpcf8XuD9QUK2eozjxFx92usxyLcMmrHRzxmV4/XZ5/muvjDMx2x2f1FAwIx5QeYj5qSi0qUhnMyvSI+BWdaPPF+Zvfs/qJXjHMnvyf1Ewr06bHcoq03OtewOqi6swsqOaANCpCiOgKGTO8mi3P+ONJFxLcibcL3HwQd8TpxjcScw/et+OeE9Dlb40ij3Z5BGjHH+pVLyfnONRo93mNZTIa93aO2uNh8ym8bHHspWdUDQRbU6pjHh4JHZYMc8+1z1ky5UxAzhTxPG3GmxzGGg4gOFrFSL6we4u5t9VVD9nRarqsVvZVC0t5r30KQ7HC08oN7ed1WqDkJte/sQQceouOZd4n41Vl4dJbGnVzIiV20y5lWmQNiPMHQjyRwOXJwBNjtut2MM4xi82p+3ldJ3oltnYiRdsWYfov9Fo2AANAviTbcow6zlGIYgL80SYfov8ARc3YhNJ/Jy+i/wBFoy46pQ2Vi1//2Q==", "art3": "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBAUEBAYFBQUGBgYHCQ4JCQgICRINDQoOFRIWFhUSFBQXGiEcFxgfGRQUHScdHyIjJSUlFhwpLCgkKyEkJST/2wBDAQYGBgkICREJCREkGBQYJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCT/wAARCAAqACsDASIAAhEBAxEB/8QAGgABAAIDAQAAAAAAAAAAAAAACAQFAAECA//EADQQAAIBAgMFBQQLAAAAAAAAAAECAwAEBQYRBxIxktETISJBgRQyUZEmM1NUYWRxgoOisf/EABYBAQEBAAAAAAAAAAAAAAAAAAECAP/EABkRAQEAAwEAAAAAAAAAAAAAAAABAhESIf/aAAwDAQACEQMRAD8AU5PEUedpe1DNsecr/C8KxBsNsrCTsVWFVLSEDvZmI+QpCSNprpRZz9CzbQMeP5xqMjG4to+eTxzJen0XpUqPaDnbzzDen0XpUGzshIBvLVgcOigiMkrpHGvFnOgH6moU3JtBznud2YL0H9vSobbRc7hj9JL7+vSpsuGbo8S6edQHskDnw0gpyA2oNG/OlsrZ3xtj53bGkgzBdaOGdptM8Y0vwumpyGLytY0TSqHOuYXw2SK1jOiyRb2jLqpOv+jSrq3cnQDvNVmYcrW2PyRSz3EqNEu6Anu6efrU31cunvlnEGvcKZ2Zn0lIBY6+VSHUlz3VGwzCbfArRra2llZGbfPaNrofwrHuyGI1Q1p5BSlZQaNW0q2vsNz3ihubWeKK5m7WGQRkrIhHEEUl60VDHRgCB8auzaZdCtBiARQBHKP426VkmK6D3JeRulKnsY/s0+VcPbwnjFHyijk9CXcYsSD4JORulVcmJnfPhk5G6UxRa25P1EXIK69jtvu8PIK3Lbf/2Q==", "art4": "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBAUEBAYFBQUGBgYHCQ4JCQgICRINDQoOFRIWFhUSFBQXGiEcFxgfGRQUHScdHyIjJSUlFhwpLCgkKyEkJST/2wBDAQYGBgkICREJCREkGBQYJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCT/wAARCAAqACsDASIAAhEBAxEB/8QAHQAAAgICAwEAAAAAAAAAAAAABQgDBAEHAAIGCf/EADIQAAEDAwEEBwcFAAAAAAAAAAECAwQABREGBxIhkxMVIjFx0dJBRFRhg5GhFBclM0L/xAAWAQEBAQAAAAAAAAAAAAAAAAABAAL/xAAWEQEBAQAAAAAAAAAAAAAAAAAAARH/2gAMAwEAAhEDEQA/AGoNaU2gbSdSxtTy7fapIgRIa+i7LaVKcVjiSVA/YVuhSynNLzrNaTrS8gj3lQopiWPtH1kodq8rP0G/TVn9wdX9/W6uS36aCBLTDK3jkJQN4gDNSsSY0hG83v4xnimgibm0jWDY4XdXIb9NUV7T9ZhR/mlj6DXpofLlMJWhvCypat0cMAeNDnAnfPaqWGrKQrINLZrx9Let7yM90pVMkpR44FKjtKkqRr+/DOAJahTRHa53QR7LMczncaJ/IoXZ9ZMNwlq6MKdCeyhSt0E+NDZbi50B+GolKX0FBV7QPl9qoQ9OW9lsJcckL8XTWa1Ll0bkamjzL3FabWO2vgAc+yrbksb6uPtrzaLHb4c9qbHW4FtHISpWQancuWFq7P5qit07RHf4UnO2tVwsW0m8iXDfbblPdPHc6NRQ6hQHFJAx8iKcZVRKjMyeDzLboT3b6QcfetWMykLTeHnP8PcpflWF3OSkcGn+Uvyp9Rb4Y7ojA+mKz+hiH3VjlijFpAnLxIx/U/yl+VVFXV4qJ6J7kr8q+g/V8P4SPyxXOr4fwkflirDr/9k="};
const seedArt=[{id:1,name:'작품 01',kind:'회화',x:14,y:33,w:6,h:24,rot:0},{id:2,name:'작품 02',kind:'영상',x:48,y:19,w:16,h:10,rot:0},{id:3,name:'작품 03',kind:'설치',x:75,y:64,w:14,h:10,rot:0},{id:4,name:'작품 04',kind:'회화',x:87,y:34,w:6,h:24,rot:0},{id:5,name:'작품 05',kind:'조각',x:21,y:66,w:6,h:9,rot:0,circle:true},{id:6,name:'작품 06',kind:'조각',x:60,y:52,w:6,h:9,rot:0,circle:true},{id:7,name:'작품 07',kind:'회화',x:39,y:8,w:11,h:3,rot:0},{id:8,name:'작품 08',kind:'회화',x:69,y:8,w:11,h:3,rot:0},{id:9,name:'작품 09',kind:'설치',x:34,y:42,w:4,h:6,rot:0,circle:true},{id:10,name:'작품 10',kind:'회화',x:12,y:8,w:11,h:3,rot:0},{id:11,name:'작품 11',kind:'회화',x:91,y:82,w:10,h:3,rot:0},{id:12,name:'작품 12',kind:'회화',x:47,y:83,w:9,h:3,rot:0}];
const deep=x=>JSON.parse(JSON.stringify(x));
const initialLayouts=()=>({A:deep(seedArt),B:deep(seedArt).map((a,i)=>({...a,x:Math.min(91,Math.max(9,a.x+(i%3-1)*8)),y:Math.min(90,Math.max(8,a.y+(i%4-1)*6))})),C:deep(seedArt).map((a,i)=>({...a,x:Math.min(91,Math.max(9,a.x+(i%4-1)*6)),y:Math.min(90,Math.max(8,a.y+(i%3-1)*9))}))});
const defaultState=()=>({title:'졸업전시',layout:'A',layouts:initialLayouts(),currentShowId:'ex1',shows:[{id:'ex1',title:'졸업전시',layout:'A',layouts:initialLayouts(),compareLayouts:['A','B','C'],visibility:'private'},{id:'ex2',title:'빛의 기록',layout:'A',layouts:{A:deep(seedArt).slice(0,7)},compareLayouts:['A'],visibility:'private'},{id:'ex3',title:'공간과 기억',layout:'A',layouts:{A:deep(seedArt).slice(0,9)},compareLayouts:['A'],visibility:'private'}],compareLayouts:['A','B','C'],visitorCount:100,repetitions:10,minStay:30,maxStay:70,arrivalRate:60});
let state;try{state=JSON.parse(localStorage.getItem('maru-demo-v2'))||defaultState()}catch{state=defaultState()}
// 이전 버전의 로컬 작업도 전시 하나로 옮겨 보관
if(!state.shows){const old=state;state=defaultState();state.shows[0]={id:'ex1',title:old.title||'졸업전시',layout:old.layout||'A',layouts:old.layouts||initialLayouts(),compareLayouts:['A','B','C'].filter(k=>old.layouts?.[k])};state.currentShowId='ex1';}
// 이미 저장된 이전 프로토타입 데이터에도 공개 상태와 실험 조건을 적용한다.
if(state.currentUserId===undefined)state.currentUserId='demo-owner';
state.accountProfiles=state.accountProfiles||{'demo-owner':{name:'MARU 사용자',email:'maru@email.com'}};
if(!state.accountProfiles['demo-owner'])state.accountProfiles['demo-owner']={name:'MARU 사용자',email:'maru@email.com'};
if(state.accountProfiles['demo-owner'].email==='owner@maru.demo')state.accountProfiles['demo-owner'].email='maru@email.com';
state.shows.forEach(sh=>{sh.ownerId=sh.ownerId||'demo-owner';if(!Array.isArray(sh.approvalRequests))sh.approvalRequests=[];if(!['public','private'].includes(sh.visibility))sh.visibility='private';if(!Array.isArray(sh.members))sh.members=[];if(sh.finalLayout && !(sh.finalLayout in (sh.layouts||{})))sh.finalLayout=null;if(!sh.finalLayout && sh.visibility==='public')sh.visibility='private';});
if(!Number.isFinite(Number(state.repetitions)))state.repetitions=10;
if(!Number.isFinite(Number(state.minStay)))state.minStay=30;
if(!Number.isFinite(Number(state.maxStay)))state.maxStay=70;
if(!Number.isFinite(Number(state.arrivalRate)))state.arrivalRate=60;
const currentShow=()=>state.shows.find(x=>x.id===state.currentShowId)||state.shows[0];
const ownerOf=sh=>sh.ownerId||'demo-owner';
const isOwner=sh=>ownerOf(sh||currentShow())===state.currentUserId;
const currentMember=sh=>(sh||currentShow()).members?.find(m=>m.id===state.currentUserId);
const currentPermission=sh=>isOwner(sh)?'owner':(currentMember(sh)?.permission||'none');
const canEdit=sh=>['owner','edit'].includes(currentPermission(sh));
const permissionName=sh=>({owner:'최고 관리자',edit:'편집·실행',view:'조회 전용',none:'참여 권한 없음'})[currentPermission(sh||currentShow())];
const userName=id=>state.accountProfiles?.[id]?.name||(id==='demo-owner'?'MARU 사용자':(state.shows.flatMap(s=>s.members||[]).find(m=>m.id===id)?.name||state.shows.find(s=>s.ownerId===id)?.ownerName||'사용자'));
function renderAccount(){
 const id=state.currentUserId,profile=id?state.accountProfiles?.[id]:null,logged=!!id;
 el('accountLoggedIn').hidden=!logged;el('accountLoggedOut').hidden=logged;
 el('accountBtn').textContent=logged?(profile?.name||userName(id)).trim().charAt(0).toUpperCase()||'M':'↪';
 el('accountBtn').setAttribute('aria-label',logged?'내 계정 열기':'로그인 메뉴 열기');
 if(logged){const name=profile?.name||userName(id),email=profile?.email||'미등록';
 el('accountDisplayName').textContent=name;el('accountDisplayEmail').textContent=email;
 el('accountInfoName').textContent=name;el('accountInfoEmail').textContent=email;
 el('accountAvatar').textContent=name.trim().charAt(0).toUpperCase()||'M';}
}
// Backward-compatible hook called after member/owner changes
function renderDemoAccounts(){renderAccount();}
function openAccountLogin(){el('accountMenu').hidden=true;el('accountLoginOverlay').hidden=false;el('authEmail').focus()}
function closeAccountLogin(){el('accountLoginOverlay').hidden=true}
function accountSignIn(email,name){
 email=email.trim().toLowerCase();name=name.trim()||(email==='maru@email.com'?'MARU 사용자':'');if(!email||!name)return;
 // Demo identities are recognized by invitation email, but there is no server authentication.
 const member=state.shows.flatMap(sh=>sh.members||[]).find(m=>m.email?.trim().toLowerCase()===email);
 const owner=state.shows.find(sh=>sh.ownerEmail?.trim().toLowerCase()===email);
 const known=Object.entries(state.accountProfiles||{}).find(([,v])=>v.email?.trim().toLowerCase()===email);
 const id=email==='maru@email.com'?'demo-owner':(known?.[0]||(member?.id)||(owner?.ownerId)||('demo-'+email.replace(/[^a-z0-9]/g,'_')));
 state.accountProfiles[id]={name,email};state.currentUserId=id;
 localStorage.setItem('maru-demo-v2',JSON.stringify(state));closeAccountLogin();renderAccount();home();renderMembers();renderFinalControls();renderSimulation();switchView('home');toast(name+'님, 로그인했습니다 (데모)');
}
function accountSignOut(){
 state.currentUserId=null;localStorage.setItem('maru-demo-v2',JSON.stringify(state));
 el('accountMenu').hidden=true;visitorExhibition=null;renderAccount();home();renderMembers();renderFinalControls();renderSimulation();switchView('home');toast('로그아웃했습니다');
}
function switchDemoUser(id){if(!id)return;state.currentUserId=id;localStorage.setItem('maru-demo-v2',JSON.stringify(state));renderAccount();home();renderMembers();renderFinalControls();renderSimulation();if(activeView==='editor'&&!canEdit())switchView('gallery');}

function syncShow(){const sh=currentShow();sh.title=state.title;sh.layout=state.layout;sh.layouts=state.layouts;sh.compareLayouts=state.compareLayouts;}
function openManageDrawer(){const drawer=el('manageDrawer'),shade=el('manageDrawerBackdrop');if(!drawer||!shade)return;drawer.hidden=false;shade.hidden=false;renderMembers();el('manageDrawerClose')?.focus();}
function closeManageDrawer(){const drawer=el('manageDrawer'),shade=el('manageDrawerBackdrop');if(drawer)drawer.hidden=true;if(shade)shade.hidden=true;}
function openShow(id,view='editor'){syncShow();const sh=state.shows.find(x=>x.id===id);if(!sh)return;state.currentShowId=id;state.title=sh.title;state.layout=sh.layout;state.layouts=sh.layouts;state.compareLayouts=(sh.compareLayouts||[]).filter(k=>k in sh.layouts);selected=state.layouts[state.layout]?.[0]?.id||null;compareMode=false;save();home();switchView(view);}
function nextLayoutKey(){let i=0;while(true){let n=i++,name='';do{name=String.fromCharCode(65+n%26)+name;n=Math.floor(n/26)-1}while(n>=0);if(!(name in state.layouts))return name}}
const layoutKeys=()=>Object.keys(state.layouts);
const esc=(x)=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const permissionLabel=p=>p==='edit'?'편집·실행':'조회 전용';
function renderManagementOverview(){
 const sh=currentShow(), idx=Math.max(0,state.shows.findIndex(x=>x.id===sh.id));
 const cover=el('manageCover');if(!cover)return;
 cover.style.backgroundImage='url("'+(sh.poster||images['card'+((idx%3)+1)])+'")';
 cover.setAttribute('aria-label',sh.title+' 전시 썸네일');
 const nameInput=el('manageExhibitionName');if(document.activeElement!==nameInput)nameInput.value=sh.title;
 const visibility=sh.visibility==='public'?'공개':'비공개';
 el('manageOverviewStatus').textContent=visibility;
 el('manageOverviewStatus').className='tag '+(sh.visibility==='public'?'status-public':'status-private');
 const desc=el('manageDescription');if(document.activeElement!==desc)desc.value=sh.description||'';
 el('manageDescriptionCount').textContent=desc.value.length+' / 400';
 el('manageInfoVisibility').textContent=visibility;
 el('manageInfoRole').textContent=permissionName(sh);
 el('manageInfoLayouts').textContent=Object.keys(sh.layouts||{}).length+'개'+(sh.finalLayout?' · 최종 '+sh.finalLayout+'안':' · 미확정');
 el('manageInfoArtworks').textContent=new Set(Object.values(sh.layouts||{}).flat().map(a=>a.id)).size+'점';
 el('manageInfoMembers').textContent=((sh.members||[]).length+1)+'명';
 document.querySelectorAll('#showCards [data-home-show]').forEach(c=>{const active=c.dataset.homeShow===sh.id;c.classList.toggle('is-managing',active);c.setAttribute('aria-selected',String(active))});
}
function renderApprovalLists(){
 const sh=currentShow(),requests=sh.approvalRequests||[];
 const html=requests.length?requests.slice().reverse().map(req=>{
 const label=req.status==='pending'?'검토 대기':req.status==='approved'?'승인됨':'반려됨';
 const controls=isOwner(sh)&&req.status==='pending'&&sh.visibility!=='public'?`<div class="approval-actions"><button class="button" data-request-approve="${esc(req.id)}">승인하고 최종 확정</button><button class="button secondary" data-request-reject="${esc(req.id)}">반려</button></div>`:'';
 return `<div class="approval-row"><b>${esc(req.layout)}안 추천 · ${esc(userName(req.from))}</b> <small>${label}</small><p>${esc(req.opinion||'의견 없음')}</p>${req.response?`<small>최고 관리자 의견: ${esc(req.response)}</small>`:''}${controls}</div>`;
 }).join(''):'<p class="hint">접수된 승인 요청이 없습니다.</p>';
 for(const id of ['manageApprovalList','resultApprovalList']){const list=el(id);if(!list)continue;list.innerHTML=html;
 list.querySelectorAll('[data-request-approve]').forEach(b=>b.onclick=()=>resolveRequest(b.dataset.requestApprove,true));
 list.querySelectorAll('[data-request-reject]').forEach(b=>b.onclick=()=>resolveRequest(b.dataset.requestReject,false));}
}
function resolveRequest(id,accept){const sh=currentShow();if(!isOwner(sh)||sh.visibility==='public'){toast('최고 관리자만 비공개 전시의 요청을 결정할 수 있습니다');return;}
 const req=(sh.approvalRequests||[]).find(r=>r.id===id);if(!req||req.status!=='pending')return;
 const response=prompt(accept?'승인 의견을 입력하세요 (선택)':'반려 이유를 입력하세요 (선택)','');if(response===null)return;
 if(accept){if(!(req.layout in sh.layouts)){toast('삭제된 시안은 승인할 수 없습니다');return;}sh.finalLayout=req.layout;}
 req.status=accept?'approved':'rejected';req.response=response.trim();req.reviewedBy=state.currentUserId;req.reviewedAt=Date.now();save();renderFinalControls();renderManagementOverview();renderApprovalLists();home();toast(accept?req.layout+'안을 최종 시안으로 확정했습니다':'승인 요청을 반려했습니다');}
function transferOwnership(memberId){const sh=currentShow();if(!isOwner(sh)){toast('최고 관리자만 권한을 이양할 수 있습니다');return;}
 const member=sh.members.find(m=>m.id===memberId);if(!member)return;
 if(!confirm(member.name+'에게 최고 관리자 권한을 이양할까요? 이양 후에는 최종 시안 결정과 공개 설정을 변경할 수 없습니다.'))return;
 const prior=sh.ownerId;const priorName=sh.ownerName||userName(prior);sh.ownerName=member.name;sh.ownerId=member.id;sh.members=sh.members.filter(m=>m.id!==member.id);
 if(prior==='demo-owner'){if(!sh.members.some(m=>m.id===prior))sh.members.push({id:prior,name:'MARU 사용자',email:'demo@maru.local',permission:'edit'});}
 else if(!sh.members.some(m=>m.id===prior))sh.members.push({id:prior,name:priorName,email:'former-owner@maru.local',permission:'edit'});
 save();renderDemoAccounts();renderMembers();renderFinalControls();home();toast(member.name+'에게 최고 관리자 권한을 이양했습니다');}
function renderMembers(){
 const sh=currentShow(),role=permissionName(sh);const bar=el('editorRoleBar');if(bar)bar.textContent='내 권한 · '+role+' · '+sh.title;
 const members=sh.members||[];const ownerName=sh.ownerName||userName(ownerOf(sh));
 const list=el('inviteMemberList');if(list){
 list.innerHTML=`<div class="invite-row"><div class="invite-identity"><b>${esc(ownerName)}</b><small>전시 최고 관리자</small></div><span class="invite-permission">최고 관리자</span></div>`+members.map(m=>`<div class="invite-row" data-member="${esc(m.id)}"><div class="invite-identity"><b>${esc(m.name)}</b><small>${esc(m.email)}</small></div>${isOwner(sh)?`<select aria-label="${esc(m.name)} 권한 변경" data-member-permission="${esc(m.id)}"><option value="edit" ${m.permission==='edit'?'selected':''}>편집·실행</option><option value="view" ${m.permission==='view'?'selected':''}>조회 전용</option></select><button class="owner-transfer" type="button" data-transfer-owner="${esc(m.id)}">최고 관리자 이양</button><button class="invite-remove" type="button" data-member-remove="${esc(m.id)}">제거</button>`:`<span class="invite-permission">${permissionLabel(m.permission)}</span>`}</div>`).join('');
 list.querySelectorAll('[data-member-permission]').forEach(sel=>sel.onchange=()=>{if(!isOwner(sh))return;const m=sh.members.find(x=>x.id===sel.dataset.memberPermission);if(m){m.permission=sel.value;save();renderMembers();toast(m.name+' 권한을 '+permissionLabel(m.permission)+'으로 변경했습니다')}});
 list.querySelectorAll('[data-member-remove]').forEach(btn=>btn.onclick=()=>{if(!isOwner(sh))return;const m=sh.members.find(x=>x.id===btn.dataset.memberRemove);if(m&&confirm(m.name+'을(를) 제거할까요?')){sh.members=sh.members.filter(x=>x.id!==m.id);save();renderMembers();toast('참여자 제거 완료')}});
 list.querySelectorAll('[data-transfer-owner]').forEach(btn=>btn.onclick=()=>transferOwnership(btn.dataset.transferOwner));
 }
 if(el('openInvite'))el('openInvite').disabled=!isOwner(sh);
 const countEl=el('manageMemberCount');if(countEl)countEl.textContent='('+(members.length+1)+'명)';
 renderManagementOverview();renderApprovalLists();renderDemoAccounts();
 const avatars=el('showParticipants'),pop=el('participantsPopover');if(avatars&&pop){const count=members.length+1;avatars.setAttribute('aria-label','참여자 '+count+'명 보기');avatars.querySelector('.editor-avatar-stack').innerHTML='<span class="person-avatar me" title="최고 관리자">★</span>'+members.slice(0,3).map((m,i)=>`<span class="person-avatar ${i%2?'p3':'p2'}" title="${esc(m.name)}">${esc(m.name[0]||'?')}</span>`).join('');avatars.querySelector('.editor-member-count').textContent='+'+count;pop.querySelector('.member-popover-title').innerHTML='참여자 <span class="online-count">'+count+'명</span><span class="live-pill">● 데모</span>';pop.querySelector('.editor-participants').innerHTML=`<div class="participant"><span class="person-avatar me">★</span><span><b>${esc(ownerName)}</b><small>최고 관리자</small></span></div>`+members.map(m=>`<div class="participant"><span class="person-avatar p2">${esc(m.name[0]||'?')}</span><span><b>${esc(m.name)}</b><small>${permissionLabel(m.permission)}</small></span></div>`).join('');}
}
let selected=3,activeView='home',compareMode=false,search='',drag=null;
const el=id=>document.getElementById(id),artworks=()=>state.layouts[state.layout]||[],save=()=>{syncShow();localStorage.setItem('maru-demo-v2',JSON.stringify(state))};
let toastTimeout;function toast(msg){el('toast').textContent=msg;el('toast').classList.add('on');clearTimeout(toastTimeout);toastTimeout=setTimeout(()=>el('toast').classList.remove('on'),2600)}
let visitorExhibition=null;
let pendingVisitorExhibition=null;
function openExternalExhibition(id){
 const show=(window.maruExternalExhibitions||[]).find(x=>x.id===id);
 if(!show)return;
 visitorExhibition=show;
 pendingVisitorExhibition=null;
 navSection='other';
 switchView('gallery');
}
function closeExternalExhibition(){el('visitorExhibitionOverlay').hidden=true;pendingVisitorExhibition=null;}
function switchView(name){if(name==='gallery'&&navSection==='my')visitorExhibition=null;if(name==='editor' && !visitorExhibition && !canEdit()){toast('이 계정에는 편집 권한이 없습니다');name='gallery';}if(name==='editor' && !visitorExhibition && currentShow().visibility==='public'){toast('공개 중인 전시는 편집할 수 없습니다. 먼저 비공개로 전환하세요.');name='gallery';}if(name!=='gallery'){visitorExhibition=null;document.body.classList.remove('maru-visitor-mode');}if(name!=='myshows')closeManageDrawer();activeView=name;document.querySelectorAll('.view').forEach(x=>x.classList.toggle('active',x.id==='view-'+name));updateNavigation(name);el('pageTitle').textContent=(name==='simulation' ? (compareMode ? '결과 분석' : '시뮬레이션') : ({home:'전시 목록',myshows:'내 전시 관리',editor:'전시 편집',gallery:'3D 전시 보기',previsit:'사전 관람 분석',installation:'설치안 출력'})[name]);if(name==='editor'){renderEditor();renderMembers()};if(name==='myshows')renderMembers();if(name==='gallery')renderGallery();if(name==='simulation')renderSimulation();if(name==='previsit')renderPrevisit();if(name==='installation')renderInstallation();window.scrollTo({top:0,behavior:'smooth'})}
let navSection='my';
function updateNavigation(name){
  document.querySelectorAll('.navbtn[data-view]').forEach(x=>x.classList.remove('active'));
  const parent=el('myShowsMenu');
  parent.classList.toggle('active',navSection==='my');
  el('browseMenu').classList.toggle('active',navSection==='other');
  if(navSection==='my' && name!=='home'){
    const target=document.querySelector('.nav-subitem[data-view="'+name+'"]'+(name==='simulation'?(compareMode?'[data-compare]':':not([data-compare])'):''));
    target?.classList.add('active');
  } else if(navSection==='my' && name==='myshows'){
    document.querySelector('.nav-subitem[data-view="myshows"]')?.classList.add('active');
  }
}
function openMySubmenu(){el('myShowsSubmenu').classList.remove('closed');el('myShowsMenu').setAttribute('aria-expanded','true')}
el('logoHome').addEventListener('click',()=>{navSection='other';switchView('home')});
el('myShowsMenu').addEventListener('click',()=>{
  // 상위 메뉴는 펼치기/접기만 수행합니다. 페이지 이동은 하위 '전시 관리'에서만 처리합니다.
  const submenu=el('myShowsSubmenu');
  const isClosed=submenu.classList.toggle('closed');
  el('myShowsMenu').setAttribute('aria-expanded',String(!isClosed));
});
el('browseMenu').addEventListener('click',()=>{navSection='other';switchView('home');setTimeout(()=>el('othershows').scrollIntoView({behavior:'smooth',block:'start'}),100)});
document.querySelectorAll('.nav-subitem[data-view]').forEach(x=>x.addEventListener('click',()=>{
  navSection='my';openMySubmenu();if(x.dataset.compare!==undefined){compareMode=true}else if(x.dataset.view==='simulation'){compareMode=false}
  switchView(x.dataset.view);
  if(x.dataset.scroll)setTimeout(()=>el(x.dataset.scroll).scrollIntoView({behavior:'smooth',block:'start'}),100);
  if(x.dataset.compare!==undefined)renderSimulation();
}));
// 선택 작품 설정을 접으면 협업 채팅이 편집 패널의 남은 높이를 사용합니다.
el('toggleArtDetails').addEventListener('click',()=>{
  const panel=el('artworkDetailsPanel');
  const collapsed=panel.classList.toggle('collapsed');
  const btn=el('toggleArtDetails');
  btn.textContent=collapsed?'＋ 펼치기':'− 축소';
  btn.setAttribute('aria-expanded',String(!collapsed));
  btn.title=collapsed?'선택 작품 설정 펼치기':'선택 작품 설정 접기';
});
function home(){
 // 홈에서 개별 시안이 아니라 사용자가 참여 중인 전시 프로젝트를 나열합니다.
 const participation = el('participatingShows');
 if(participation){
   const mine=state.currentUserId?state.shows.filter(sh=>currentPermission(sh)!=='none'):[];
   participation.innerHTML = mine.length ? mine.map(sh=>{
     const userRole = permissionName(sh);
     const desc = isOwner(sh) ? '내가 관리하는 전시' : '참여 중인 전시';
     return `<button type="button" class="participating-item" data-participating-show="${esc(sh.id)}"><span class="participating-symbol">▣</span><span class="participating-details"><b>${esc(sh.title)}</b><small>${desc} · ${sh.visibility==='public'?'공개':'비공개'} · 시안 ${Object.keys(sh.layouts||{}).length}개</small></span><span class="participating-role ${currentPermission(sh) === 'view'?'viewer':''}">${userRole}</span></button>`;
   }).join('') : '<div class="participating-empty">아직 참여 중인 전시가 없습니다. 새 전시를 만들어 시작해보세요.</div>';
   participation.querySelectorAll('[data-participating-show]').forEach(node=>node.addEventListener('click',()=>{navSection='my';openMySubmenu();openShow(node.dataset.participatingShow, state.shows.find(sh=>sh.id===node.dataset.participatingShow)?.myRole==='view'?'gallery':'editor')}));
 }
 el('showCards').innerHTML=state.shows.map((sh,i)=>`<div class="show-card" role="button" tabindex="0" aria-label="${esc(sh.title)} 전시 관리 정보 보기" data-home-show="${esc(sh.id)}"><div class="cover" style="background-image:url('${sh.poster||images['card'+((i%3)+1)]}')"></div><div class="meta"><b>${esc(sh.title)}</b><span class="tag ${sh.visibility==='public'?'status-public':'status-private'}">${sh.visibility==='public'?'공개':'비공개'}</span><small>시안 ${Object.keys(sh.layouts).length}개 · 작품 ${sh.layouts[sh.layout]?.length||0}점</small><button class="status-switch" type="button" data-toggle-status="${esc(sh.id)}" ${!isOwner(sh)?'disabled title="최고 관리자만 공개 여부를 변경할 수 있습니다"':''}>${sh.visibility==='public'?'비공개로 전환':'공개로 전환'}</button></div></div>`).join('');
 document.querySelectorAll('[data-home-show]').forEach(x=>{x.onclick=()=>{openShow(x.dataset.homeShow,'myshows');openManageDrawer()};x.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();x.click()}}});
 document.querySelectorAll('[data-toggle-status]').forEach(x=>x.onclick=e=>{e.stopPropagation();const sh=state.shows.find(v=>v.id===x.dataset.toggleStatus);if(!sh)return;if(!isOwner(sh)){toast('공개 여부는 최고 관리자만 변경할 수 있습니다');return;}if(sh.visibility==='public'){sh.visibility='private';save();home();renderEditor();renderFinalControls();toast(sh.title+' 전시를 비공개로 변경했습니다');return;}if(!sh.finalLayout || !(sh.finalLayout in sh.layouts)){pendingPublishShowId=sh.id;showPublishFinalDialog(sh);return;}sh.visibility='public';save();home();renderEditor();renderFinalControls();if(activeView==='editor')switchView('gallery');toast(sh.title+' 전시를 공개했습니다 · 최종 '+sh.finalLayout+'안')});
   // 관람 가능한 전시: 타인이 관리하는 공개 샘플 전시만 노출합니다.
  // 현재 데모에서는 원격 백엔드가 없으므로 샘플 데이터로 구현합니다.
  const externalExhibitions=[
    {id:'external-01',title:'현대미술 기획전',description:'현대미술 작가들의 회화와 조각을 한자리에서 감상하는 전시입니다.',manager:'MARU Lab',image:images.card1,layout:'최종 확정안',lighting:'전시 관리자 설정'},
    {id:'external-02',title:'미디어아트 특별전',description:'빛과 움직임, 디지털 매체를 활용한 작품을 만나보세요.',manager:'Digital Arts',image:images.card2,layout:'최종 확정안',lighting:'전시 관리자 설정'},
    {id:'external-03',title:'자연과 예술전',description:'자연의 질감과 색채를 탐구하는 작품들로 구성된 전시입니다.',manager:'Nature Studio',image:images.card3,layout:'최종 확정안',lighting:'전시 관리자 설정'},
    {id:'external-04',title:'공간 실험전',description:'공간 속 작품 배치와 관람 동선에 주목하는 실험적 전시입니다.',manager:'Space Collective',image:images.card1,layout:'최종 확정안',lighting:'전시 관리자 설정'}
  ];
  window.maruExternalExhibitions=externalExhibitions;
  el('otherCards').innerHTML=externalExhibitions.map((show,i)=>`<button type="button" class="mini-card" data-external="${show.id}" aria-label="${esc(show.title)} 상세 정보"><div class="mini-photo" style="background-image:url('${show.image}')"></div><div class="mini-label"><strong class="mini-title">${esc(show.title)}</strong><span class="mini-host">개최 · ${esc(show.manager)}</span></div></button>`).join('');
  document.querySelectorAll('[data-external]').forEach(node=>node.onclick=()=>openExternalExhibition(node.dataset.external));
 renderMembers();
}
function setLayout(l){if(currentShow().visibility==='public' && l!==state.layout){toast('공개 중에는 시안을 변경할 수 없습니다. 비공개 전환 후 변경하세요.');return;}if(!(l in state.layouts))return;state.layout=l;selected=state.layouts[l]?.[0]?.id||null;save();refreshLayoutControls();home()}
function renderEditor(){refreshLayoutControls();const isPublic=currentShow().visibility==='public';['addLayout','copyLayout','deleteLayout','addArt','layoutSelect'].forEach(id=>{if(el(id))el(id).disabled=isPublic;});el('editorShowTitle').textContent=state.title+' · 전시 편집 · 2D 평면도';el('artCount').textContent=`(${artworks().length})`;el('artList').innerHTML=artworks().filter(a=>a.name.includes(search)).map(a=>`<div class="art-item ${a.id===selected?'active':''}" data-art="${a.id}"><div class="art-thumb" style="background-image:url('${images['art'+(((a.id-1)%4)+1)]}')"></div><div><b>${esc(a.name)}</b><small>${esc(a.kind)} · ${((a.w||8)/8).toFixed(1)} × ${((a.h||8)/8).toFixed(1)} m</small></div></div>`).join('');document.querySelectorAll('[data-art]').forEach(x=>x.onclick=()=>{selected=Number(x.dataset.art);renderEditor()});const floor=el('floor');floor.querySelectorAll('.piece').forEach(x=>x.remove());artworks().forEach(a=>{const item=document.createElement('div');item.className='piece'+(a.circle?' circle':'')+(a.id===selected?' selected':'');item.dataset.id=a.id;item.style.cssText=`left:${a.x}%;top:${a.y}%;width:${a.w}%;height:${a.h}%;transform:translate(-50%,-50%) rotate(${a.rot}deg)`;item.title=a.name+(isPublic?' · 공개 중 편집 불가':' · 드래그해서 이동');item.textContent=(a.w>9&&a.h>6)?a.id:'';item.addEventListener('pointerdown',ev=>{if(currentShow().visibility==='public'){toast('공개 중에는 작품을 이동할 수 없습니다');return;}ev.preventDefault();selected=a.id;drag={id:a.id,startX:ev.clientX,startY:ev.clientY};item.setPointerCapture(ev.pointerId);renderDetails();floor.querySelectorAll('.piece').forEach(p=>p.classList.toggle('selected',Number(p.dataset.id)===selected));});item.addEventListener('pointermove',ev=>{if(!drag||drag.id!==a.id)return;const rect=floor.getBoundingClientRect();a.x=Math.min(95,Math.max(5,(ev.clientX-rect.left)/rect.width*100));a.y=Math.min(94,Math.max(6,(ev.clientY-rect.top)/rect.height*100));item.style.left=a.x+'%';item.style.top=a.y+'%';renderDetails(false);});item.addEventListener('pointerup',()=>{if(drag){drag=null;save();renderEditor();toast('작품 위치가 저장됐습니다')}});floor.appendChild(item)});renderDetails()}
function renderDetails(allowFocus=true){const a=artworks().find(x=>x.id===selected);if(!a){el('details').innerHTML='<div class="empty">작품을 선택하세요</div>';return;}const old=document.activeElement;const fieldFocus=allowFocus&&old&&old.dataset&&old.dataset.field?{name:old.dataset.field,start:old.selectionStart}:null;el('details').innerHTML=`<div class="preview"><div class="art-thumb" style="background-image:url('${images['art'+(((a.id-1)%4)+1)]}')"></div><span>${esc(a.name)}<small style="display:block;color:#999">${a.kind}</small></span></div><label class="fieldlabel" for="editArtworkName">작품 이름</label><input id="editArtworkName" class="search" maxlength="80" style="width:100%;box-sizing:border-box;margin-bottom:12px" value="${esc(a.name)}"/><label class="fieldlabel">위치 (m)</label><div class="fields"><input data-field="x" type="number" step=".1" value="${(a.x*.12).toFixed(2)}" placeholder="X"><input data-field="y" type="number" step=".1" value="${(a.y*.08).toFixed(2)}" placeholder="Z"></div><label class="fieldlabel">크기 (m)</label><div class="fields"><input data-field="w" type="number" step=".1" min=".2" value="${(a.w*.12).toFixed(2)}" placeholder="W"><input data-field="h" type="number" step=".1" min=".2" value="${(a.h*.08).toFixed(2)}" placeholder="H"></div><div class="field"><label class="fieldlabel">회전 (°)</label><input data-field="rot" type="number" value="${a.rot}"></div><button class="button danger" style="width:100%" id="deleteArt">▤ 현재 시안에서 작품 삭제</button><div class="notice">삭제하면 현재 시안에서만 제거됩니다. 다른 시안의 같은 작품은 유지돼요.</div><div class="notice">위치는 12 × 8m 평면도 기준으로 저장됩니다.</div>`;if(currentShow().visibility==='public'){el('details').querySelectorAll('input,button').forEach(input=>input.disabled=true);}
el('editArtworkName').onchange=e=>{if(currentShow().visibility==='public')return;const name=e.target.value.trim();if(!name){e.target.value=a.name;toast('작품 이름을 입력해주세요');return;}a.name=name;save();renderEditor();home();toast('작품 이름을 수정했습니다')};el('details').querySelectorAll('[data-field]').forEach(inp=>inp.onchange=()=>{if(currentShow().visibility==='public')return;const n=Number(inp.value);if(!Number.isFinite(n))return;const k=inp.dataset.field;a[k]=k==='x'?Math.min(95,Math.max(5,n/12*100)):k==='y'?Math.min(94,Math.max(6,n/8*100)):k==='w'?Math.min(80,Math.max(2,n/12*100)):k==='h'?Math.min(80,Math.max(2,n/8*100)):n;save();renderEditor()});el('deleteArt').onclick=()=>{if(currentShow().visibility==='public'){toast('공개 중에는 작품을 삭제할 수 없습니다');return;}if(!confirm(a.name+'을(를) 현재 배치안에서 삭제할까요?'))return;state.layouts[state.layout]=artworks().filter(x=>x.id!==a.id);selected=artworks()[0]?.id||null;save();renderEditor();home();toast('선택한 작품을 삭제했습니다')};if(fieldFocus){const input=el('details').querySelector(`[data-field="${fieldFocus.name}"]`);input?.focus()}}
function renderGallery(){
 if(visitorExhibition){
  document.body.classList.add('maru-visitor-mode');
  el('galleryTitle').textContent=visitorExhibition.title;
  el('gallerySubtitle').textContent=visitorExhibition.description||'전시 소개가 없습니다.';
  el('galleryLayout').textContent=visitorExhibition.layout;el('galleryFinalLayout').textContent=visitorExhibition.layout;
  el('galleryArtCount').textContent='전시 관람';
  el('viewer').classList.toggle('tinted',visitorExhibition.lighting==='따뜻한 조명');
  const visual=el('viewer').querySelector('.viewer-image');
  if(visual)visual.style.backgroundImage=`url("${visitorExhibition.image}")`;
  el('derivedPlan').hidden=true;
 }else{
  document.body.classList.remove('maru-visitor-mode');
  el('galleryTitle').textContent=state.title;
  el('gallerySubtitle').textContent=currentShow().description||'전시 입장 전 전시 공간을 확인하는 미리보기입니다.';
  el('galleryLayout').textContent=state.layout+'안';el('galleryFinalLayout').textContent=currentShow().finalLayout?currentShow().finalLayout+'안':'미확정';el('viewer').classList.toggle('tinted',currentShow().finalLighting==='따뜻한 조명');
  el('galleryArtCount').textContent=artworks().length+'점';
  const visual=el('viewer').querySelector('.viewer-image');
  if(visual)visual.style.backgroundImage='';
 }
}
function drawHeat(layout=state.layout,canvas=null){const c=canvas||el('heatmap'),ctx=c.getContext('2d'),W=c.width,H=c.height;ctx.clearRect(0,0,W,H);ctx.fillStyle='#fff4e7';ctx.fillRect(0,0,W,H);ctx.strokeStyle='#647086';ctx.lineWidth=15;ctx.strokeRect(8,8,W-16,H-16);ctx.fillStyle='#fdfdff';ctx.fillRect(W*.40,H-17,W*.20,20);const currentArtworks=state.layouts[layout]||[];const points=currentArtworks.filter(a=>a.w>4&&a.h>5).slice(0,9);const off=document.createElement('canvas');off.width=W;off.height=H;const o=off.getContext('2d');points.forEach((p,i)=>{const x=p.x/100*W,y=p.y/100*H;const radius=70+state.visitorCount/12;const g=o.createRadialGradient(x,y,3,x,y,radius);g.addColorStop(0,`rgba(255,83,74,${.35+(i%3)*.1})`);g.addColorStop(.30,'rgba(248,223,95,.45)');g.addColorStop(.65,'rgba(94,225,209,.33)');g.addColorStop(1,'rgba(87,160,255,0)');o.fillStyle=g;o.fillRect(x-radius,y-radius,radius*2,radius*2)});ctx.globalAlpha=.9;ctx.drawImage(off,0,0);ctx.globalAlpha=1;ctx.strokeStyle='#69728a';ctx.lineWidth=4;ctx.strokeRect(12,12,W-24,H-24);ctx.fillStyle='#5e5b70';currentArtworks.forEach(a=>{ctx.fillStyle=a.circle?'#d9bda2':'#ecc7a0';ctx.strokeStyle='#b18b6a';ctx.lineWidth=2;let x=W*a.x/100,y=H*a.y/100,w=Math.max(8,a.w/100*W),h=Math.max(8,a.h/100*H);if(a.circle){ctx.beginPath();ctx.arc(x,y,Math.max(5,w*.35),0,Math.PI*2);ctx.fill();ctx.stroke()}else{ctx.fillRect(x-w/2,y-h/2,w,h);ctx.strokeRect(x-w/2,y-h/2,w,h)}});ctx.fillStyle='#525b6b';ctx.font='bold 14px sans-serif';ctx.fillText('출입구',W*.46,H-25)}
function drawBasePlan(ctx,W,H,layout){
 ctx.clearRect(0,0,W,H);ctx.fillStyle='#f1f4fb';ctx.fillRect(0,0,W,H);ctx.strokeStyle='#77819c';ctx.lineWidth=Math.max(4,W*.014);ctx.strokeRect(8,8,W-16,H-16);
 ctx.fillStyle='#fff';ctx.fillRect(W*.42,H-12,W*.16,18);
 (state.layouts[layout]||[]).forEach(a=>{const x=a.x/100*W,y=a.y/100*H,w=Math.max(7,a.w/100*W),h=Math.max(7,a.h/100*H);ctx.fillStyle='#c9a98b';ctx.strokeStyle='#9b7557';ctx.lineWidth=2;if(a.circle){ctx.beginPath();ctx.arc(x,y,Math.max(5,w*.32),0,Math.PI*2);ctx.fill();ctx.stroke()}else{ctx.fillRect(x-w/2,y-h/2,w,h);ctx.strokeRect(x-w/2,y-h/2,w,h)}});
}
function demoRoute(layout){
 const arts=(state.layouts[layout]||[]).slice().sort((a,b)=>a.x-b.x||a.y-b.y).slice(0,9);
 return [{x:50,y:96},...arts.map(a=>({x:Math.max(10,Math.min(90,a.x)),y:Math.max(10,Math.min(90,a.y))})),{x:50,y:96}];
}
function drawSimulationPath(layout,canvas){
 const ctx=canvas.getContext('2d'),W=canvas.width,H=canvas.height;drawBasePlan(ctx,W,H,layout);
 const path=demoRoute(layout);ctx.save();ctx.strokeStyle='#a66a43';ctx.lineWidth=Math.max(2,W/160);ctx.lineJoin='round';ctx.lineCap='round';ctx.beginPath();path.forEach((p,i)=>{const x=p.x/100*W,y=p.y/100*H;i?ctx.lineTo(x,y):ctx.moveTo(x,y)});ctx.stroke();path.forEach((p,i)=>{ctx.beginPath();ctx.arc(p.x/100*W,p.y/100*H,i===0?5:3,0,Math.PI*2);ctx.fillStyle=i===0?'#a6855e':'#a66a43';ctx.fill()});ctx.restore();
 if(path.length===2){ctx.fillStyle='#6a6680';ctx.font='14px sans-serif';ctx.textAlign='center';ctx.fillText('작품이 없어 경로를 구성할 수 없습니다',W/2,H/2)}
}
function drawObservedPath(sessions,layout,canvas){
 const ctx=canvas.getContext('2d'),W=canvas.width,H=canvas.height;drawBasePlan(ctx,W,H,layout);
 if(!sessions.length){ctx.fillStyle='#736f85';ctx.font='16px sans-serif';ctx.textAlign='center';ctx.fillText('동의한 이동 기록이 없습니다',W/2,H/2);return;}
 sessions.forEach((session,i)=>{const pts=session.positions||[];if(!pts.length)return;ctx.strokeStyle=['#a66a43','#c18b5b','#dc7e45','#b67b4a'][i%4];ctx.lineWidth=3;ctx.globalAlpha=.68;ctx.beginPath();pts.forEach((p,j)=>{const x=p.x/100*W,y=p.y/100*H;j?ctx.lineTo(x,y):ctx.moveTo(x,y)});ctx.stroke();ctx.globalAlpha=1;});
}
function drawObservedHeat(sessions,layout,canvas){
 const ctx=canvas.getContext('2d'),W=canvas.width,H=canvas.height;drawBasePlan(ctx,W,H,layout);
 const pts=sessions.flatMap(s=>s.positions||[]);if(!pts.length){ctx.fillStyle='#736f85';ctx.font='16px sans-serif';ctx.textAlign='center';ctx.fillText('동의한 이동 기록이 없습니다',W/2,H/2);return;}
 const off=document.createElement('canvas');off.width=W;off.height=H;const o=off.getContext('2d');pts.forEach(p=>{const x=p.x/100*W,y=p.y/100*H,r=Math.max(18,W*.065),g=o.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,'rgba(234,65,64,.2)');g.addColorStop(.5,'rgba(246,185,53,.12)');g.addColorStop(1,'rgba(70,175,239,0)');o.fillStyle=g;o.fillRect(x-r,y-r,2*r,2*r)});ctx.drawImage(off,0,0);
}
function calcStats(l){
 const list=state.layouts[l]||[];
 const spread=list.reduce((sum,a)=>sum+Math.hypot(a.x-50,a.y-50),0)/Math.max(1,list.length);
 const n=Number(state.visitorCount)||100, repeats=Math.max(1,Number(state.repetitions)||10);
 const averageStay=(Number(state.minStay)+Number(state.maxStay))/2;
 const arrivalPerSecond=(Number(state.arrivalRate)||60)/3600;
 const smooth=1+0.04/Math.sqrt(repeats);
 // 화면 데모용 근삿값: 실제 에이전트 시뮬레이션/반복 실행 결과가 아님.
 return {time:(averageStay*(.76+spread/240)*smooth).toFixed(1),coverage:Math.min(97,Math.max(36,92-spread*.22-(n/90)-arrivalPerSecond*12)).toFixed(1),distance:(39+spread*.62+list.length*.42).toFixed(1),hotspots:Math.max(0,Math.round(n/90+arrivalPerSecond*20+16/Math.max(1,spread)))};
}
function renderSimulation(){el('simShowTitle').textContent=state.title+' · 시뮬레이션 결과';el('visitors').value=state.visitorCount;el('repetitions').value=state.repetitions;el('minStay').value=state.minStay;el('maxStay').value=state.maxStay;el('arrivalRate').value=state.arrivalRate;let keys=layoutKeys();state.compareLayouts=(state.compareLayouts||[]).filter(k=>keys.includes(k)).slice(0,3);el('simLayoutTabs').innerHTML=keys.map(l=>`<button data-layout="${esc(l)}" class="${!compareMode&&l===state.layout?'active':''}">${esc(l)}안</button>`).join('')+'<button id="compareBtn" class="'+(compareMode?'active':'')+'" '+(state.compareLayouts.length<2?'disabled title="시안 2개 이상을 선택하세요"':'')+'>비교 분석</button>';document.querySelectorAll('#simLayoutTabs [data-layout]').forEach(b=>b.onclick=()=>{setLayout(b.dataset.layout);compareMode=false;navSection='my';updateNavigation('simulation');el('pageTitle').textContent='시뮬레이션';renderSimulation()});el('compareBtn').onclick=()=>{if(state.compareLayouts.length<2||state.compareLayouts.length>3){toast('비교할 시안을 2개 또는 3개 선택해주세요');return;}compareMode=true;navSection='my';openMySubmenu();switchView('simulation');};el('comparePickList').innerHTML=keys.map(l=>`<label class="compare-option"><input type="checkbox" value="${esc(l)}" ${state.compareLayouts.includes(l)?'checked':''} ${(!state.compareLayouts.includes(l)&&state.compareLayouts.length===3)?'disabled':''}><span>${esc(l)}안</span><small>작품 ${state.layouts[l].length}점</small></label>`).join('');document.querySelectorAll('#comparePickList input').forEach(input=>input.onchange=()=>{let l=input.value;if(input.checked){if(state.compareLayouts.length>=3){input.checked=false;return;}state.compareLayouts.push(l)}else{state.compareLayouts=state.compareLayouts.filter(x=>x!==l);if(compareMode){compareMode=false;updateNavigation('simulation');el('pageTitle').textContent='시뮬레이션'}}save();renderSimulation()});el('singleSim').style.display=compareMode?'none':'block';el('compareSim').style.display=compareMode?'block':'none';if(compareMode){el('compareHeading').textContent=state.compareLayouts.map(l=>l+'안').join(' · ')+' 배치안 비교';el('compareCards').innerHTML=state.compareLayouts.map(l=>{const st=calcStats(l);return `<div class="panel compare-card"><div style="display:flex;justify-content:space-between"><b>${esc(l)}안</b><span class="badge">작품 ${state.layouts[l].length}점</span></div><div class="compare-row"><span>평균 감상 시간</span><b>${st.time}초</b></div><div class="compare-row"><span>작품 평균 관람률</span><b>${st.coverage}%</b></div><div class="compare-row"><span>평균 이동 거리</span><b>${st.distance}m</b></div><div class="compare-row"><span>혼잡 지점</span><b>${st.hotspots}곳</b></div><div class="compare-mini-title">관람 이동경로 <small>데모 시각화</small></div><canvas class="compare-mini-path" data-compare-path="${esc(l)}" width="350" height="200" aria-label="${esc(l)}안 이동경로"></canvas><div class="compare-mini-title">관람 동선 히트맵 <small>데모 시각화</small></div><canvas class="compare-mini-heatmap" data-compare-heat="${esc(l)}" width="350" height="200" role="img" aria-label="${esc(l)}안 관람 동선 히트맵"></canvas><div class="compare-heat-legend"><span>낮음</span><span class="gradient"></span><span>높음</span></div><button class="button secondary" data-open-layout="${esc(l)}" style="width:100%;margin-top:20px">${esc(l)}안 자세히 보기</button></div>`}).join('');document.querySelectorAll('[data-compare-heat]').forEach(c=>drawHeat(c.dataset.compareHeat,c));document.querySelectorAll('[data-compare-path]').forEach(c=>drawSimulationPath(c.dataset.comparePath,c));document.querySelectorAll('[data-open-layout]').forEach(x=>x.onclick=()=>{setLayout(x.dataset.openLayout);compareMode=false;navSection='my';switchView('simulation')})}else{const st=calcStats(state.layout);el('heatLayout').textContent=state.layout;el('metrics').innerHTML=[['♧','평균 감상 시간',st.time,'초'],['◎','작품 평균 관람률',st.coverage,'%'],['♧','이동 거리(평균)',st.distance,'m'],['♧','혼잡 지점',st.hotspots,'곳']].map(q=>`<div class="panel metric"><span class="metric-ico">${q[0]}</span><span><small>${q[1]}</small><b>${q[2]}</b> ${q[3]}</span></div>`).join('');drawHeat()}}
renderFinalControls();
el('backToSim').onclick=()=>{compareMode=false;navSection='my';openMySubmenu();switchView('simulation')};el('runSim').onclick=()=>{if(!canEdit()){toast('시뮬레이션 실행은 편집·실행 권한이 필요합니다');return;}
 const getNum=(id)=>Number(el(id).value);
 const count=getNum('visitors'),rep=getNum('repetitions'),minimum=getNum('minStay'),maximum=getNum('maxStay'),rate=getNum('arrivalRate');
 if(![count,rep,minimum,maximum,rate].every(Number.isInteger)||count<1||count>10000||rep<1||rep>1000||minimum<1||maximum<minimum||maximum>86400||rate<1||rate>10000){toast('입력값을 확인하세요. 최대 감상 시간은 최소 감상 시간 이상이어야 합니다.');return}
 state.visitorCount=count;state.repetitions=rep;state.minStay=minimum;state.maxStay=maximum;state.arrivalRate=rate;
 save();renderSimulation();toast('실험 조건을 적용해 데모 결과를 갱신했습니다');
};
function refreshLayoutControls(){const select=el('layoutSelect');select.innerHTML=layoutKeys().map(l=>`<option value="${esc(l)}">${esc(l)}안</option>`).join('');select.value=state.layout;el('deleteLayout').disabled=layoutKeys().length<=1;}
el('addLayout').onclick=()=>{if(!canEdit()){toast('편집 권한이 없습니다');return;}if(currentShow().visibility==='public'){toast('공개 중에는 시안을 수정할 수 없습니다. 비공개로 전환하세요.');return;}const key=nextLayoutKey();state.layouts[key]=[];state.layout=key;selected=null;save();home();renderEditor();toast(key+'안을 빈 전시장으로 생성했습니다')};
el('copyLayout').onclick=()=>{if(!canEdit()){toast('편집 권한이 없습니다');return;}if(currentShow().visibility==='public'){toast('공개 중에는 시안을 수정할 수 없습니다. 비공개로 전환하세요.');return;}const origin=state.layout;const key=nextLayoutKey();state.layouts[key]=deep(state.layouts[origin]);state.layout=key;selected=artworks()[0]?.id||null;save();home();renderEditor();toast(origin+'안을 '+key+'안으로 복사했습니다')};
el('deleteLayout').onclick=()=>{if(!canEdit()){toast('편집 권한이 없습니다');return;}if(currentShow().visibility==='public'){toast('공개 중에는 시안을 수정할 수 없습니다. 비공개로 전환하세요.');return;}if(layoutKeys().length<=1){toast('전시에는 최소 1개의 시안이 필요합니다');return;}const key=state.layout;if(!confirm(key+'안을 삭제할까요? 이 시안의 작품 배치가 삭제됩니다.'))return;delete state.layouts[key];if(currentShow().finalLayout===key){currentShow().finalLayout=null;currentShow().visibility='private';toast('최종 시안을 삭제하여 전시가 비공개로 전환됐습니다');}state.compareLayouts=state.compareLayouts.filter(l=>l!==key);state.layout=layoutKeys()[0];selected=artworks()[0]?.id||null;compareMode=false;save();home();renderEditor();toast(key+'안을 삭제했습니다')};
el('layoutSelect').onchange=e=>{if(currentShow().visibility==='public'){e.target.value=state.layout;toast('공개 중에는 시안을 바꿀 수 없습니다');return;}setLayout(e.target.value);renderEditor()};el('artSearch').oninput=e=>{search=e.target.value;renderEditor()};function openAddArtModal(){if(currentShow().visibility==='public'){toast('공개 중인 전시는 작품을 추가할 수 없습니다');return;}const ids=Object.values(state.layouts).flat().map(a=>a.id);const id=Math.max(0,...ids)+1;el('newArtName').value='작품 '+String(id).padStart(2,'0');el('newArtType').value='회화';el('addArtModal').hidden=false;el('newArtName').focus();}
function closeAddArtModal(){el('addArtModal').hidden=true;}
function addArt(name,kind){if(currentShow().visibility==='public')return;const ids=Object.values(state.layouts).flat().map(a=>a.id),id=Math.max(0,...ids)+1;const circle=['조각','설치'].includes(kind);artworks().push({id,name,kind,x:50,y:50,w:circle?7:12,h:circle?9:10,rot:0,circle});selected=id;search='';el('artSearch').value='';save();renderEditor();closeAddArtModal();home();toast(kind+' 작품이 목록에 추가됐습니다');}
el('addArt').onclick=openAddArtModal;
el('addArtForm').onsubmit=e=>{e.preventDefault();const name=el('newArtName').value.trim(),kind=el('newArtType').value;if(!name)return;addArt(name,kind);};
el('closeAddArt').onclick=closeAddArtModal;el('cancelAddArt').onclick=closeAddArtModal;
el('addArtModal').onclick=e=>{if(e.target===el('addArtModal'))closeAddArtModal();};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!el('addArtModal').hidden)closeAddArtModal();});
el('visitorExhibitionClose').onclick=closeExternalExhibition;
el('visitorExhibitionOverlay').addEventListener('click',e=>{if(e.target===el('visitorExhibitionOverlay'))closeExternalExhibition()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!el('visitorExhibitionOverlay').hidden)closeExternalExhibition()});
el('visitorExhibitionEnter').onclick=()=>{
 if(!pendingVisitorExhibition)return;
 visitorExhibition=pendingVisitorExhibition;
 closeExternalExhibition();
 navSection='other';
 switchView('gallery');
};
el('editor3d').onclick=()=>switchView('gallery');el('galleryToEditor').onclick=()=>{if(!visitorExhibition)switchView('editor')};el('galleryToSim').onclick=()=>{if(!visitorExhibition)switchView('simulation')};el('shareBtn').onclick=()=>{navigator.clipboard?.writeText(location.href).then(()=>toast('현재 HTML 주소가 복사됐습니다. 실제 협업은 서버 연결 필요')).catch(()=>toast('프로토타입은 백엔드 연결이 필요합니다'))};el('zoomBtn').onclick=()=>toast('평면도 확대/축소는 실제 편집기 구현에서 연결할 수 있어요');el('newShow').onclick=()=>{let n=prompt('새 전시 이름을 입력하세요','새로운 전시');if(n&&n.trim()){syncShow();const id='ex'+Date.now();state.shows.push({id,title:n.trim(),layout:'A',layouts:{A:[]},compareLayouts:['A'],visibility:'private'});openShow(id);toast('새로운 전시를 만들었습니다')}};el('homeBrowseBtn').onclick=()=>el('othershows').scrollIntoView({behavior:'smooth',block:'start'});el('homeCreateBtn').onclick=()=>el('newShow').click();el('homeManageBtn').onclick=()=>{navSection='my';openMySubmenu();switchView('myshows')};el('notif').onclick=()=>toast('새로운 알림이 없습니다');el('resetBtn').onclick=()=>{if(confirm('데모 데이터를 초기화하시겠습니까?')){state=defaultState();selected=3;save();home();switchView('home');toast('데모 데이터 초기화 완료')}};el('viewMode').onclick=()=>{el('viewMode').classList.add('active');el('editMode').classList.remove('active');toast('관람 모드')};el('editMode').onclick=()=>{el('editMode').classList.add('active');el('viewMode').classList.remove('active');toast('3D 편집은 추후 연결 예정입니다')};el('lightBtn').onclick=()=>{if(visitorExhibition)return;const sh=currentShow();sh.finalLighting=sh.finalLighting==='따뜻한 조명'?'기본 조명':'따뜻한 조명';el('viewer').classList.toggle('tinted',sh.finalLighting==='따뜻한 조명');save();toast('전시 조명: '+sh.finalLighting+' (시연 효과)')};el('fullscreenBtn').onclick=()=>{let v=el('viewer');if(document.fullscreenElement)document.exitFullscreen?.();else v.requestFullscreen?.()};el('sendChat').onclick=sendChat;el('chatInput').addEventListener('keydown',e=>{if(e.key==='Enter')sendChat()});function sendChat(){let value=el('chatInput').value.trim();if(!value)return;const div=document.createElement('div');div.className='bubble';div.innerHTML='<b>나</b>';div.append(document.createTextNode(value));el('chatlog').appendChild(div);el('chatInput').value='';el('chatlog').scrollTop=el('chatlog').scrollHeight;toast('로컬 데모 채팅입니다. 다른 기기로 전송되지는 않습니다')}
el('manageDrawerClose').onclick=closeManageDrawer;
el('manageDrawerBackdrop').onclick=closeManageDrawer;
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!el('manageDrawer').hidden&&el('inviteModal').hidden){closeManageDrawer()}});
el('manageDescription').addEventListener('input',e=>{const sh=currentShow();sh.description=e.target.value;el('manageDescriptionCount').textContent=e.target.value.length+' / 400';save()});
el('manageGoEditor').onclick=()=>{if(currentShow().visibility==='public'){toast('공개 중인 전시는 편집할 수 없습니다. 먼저 비공개로 전환하세요.');return;}switchView('editor')};
el('manageGoGallery').onclick=()=>switchView('gallery');
el('openInvite').onclick=()=>{el('inviteTargetInfo').textContent='초대할 전시: '+state.title;el('inviteForm').reset();el('inviteModal').hidden=false;el('inviteName').focus()};
function closeInviteModal(){el('inviteModal').hidden=true}
el('closeInvite').onclick=closeInviteModal;el('cancelInvite').onclick=closeInviteModal;el('inviteModal').onclick=e=>{if(e.target===el('inviteModal'))closeInviteModal()};
el('invitePermission').onchange=()=>{el('permissionExplain').textContent=el('invitePermission').value==='edit'?'작품·시안을 편집하고 시뮬레이션을 실행할 수 있습니다.':'전시 편집 내용과 시뮬레이션 결과만 조회할 수 있습니다.'};
el('inviteForm').onsubmit=e=>{e.preventDefault();const name=el('inviteName').value.trim(),email=el('inviteEmail').value.trim().toLowerCase(),permission=el('invitePermission').value;if(!name||!email)return;const sh=currentShow();if(!isOwner(sh)){toast('최고 관리자만 참여자를 초대할 수 있습니다');return;}sh.members=sh.members||[];if(sh.members.some(m=>m.email.toLowerCase()===email)){toast('이미 초대 목록에 있는 이메일입니다');return}sh.members.push({id:'member_'+Date.now()+'_'+sh.members.length,name,email,permission});save();renderMembers();closeInviteModal();toast(name+'을(를) '+permissionLabel(permission)+' 권한으로 초대 목록에 추가했습니다')};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!el('inviteModal').hidden)closeInviteModal()});
el('accountBtn').onclick=()=>{const menu=el('accountMenu');menu.hidden=!menu.hidden;el('accountBtn').setAttribute('aria-expanded',String(!menu.hidden))};el('accountLoginOpen').onclick=openAccountLogin;el('accountLogoutBtn').onclick=accountSignOut;el('authClose').onclick=closeAccountLogin;el('accountLoginOverlay').addEventListener('click',e=>{if(e.target===el('accountLoginOverlay'))closeAccountLogin()});el('accountLoginForm').addEventListener('submit',e=>{e.preventDefault();accountSignIn(el('authEmail').value,el('authName').value)});document.addEventListener('click',e=>{if(!e.target.closest('.account-wrap')){el('accountMenu').hidden=true;el('accountBtn').setAttribute('aria-expanded','false')}});

// 새 전시 초기 설정: 이미지 도면으로부터 간단한 수평/수직 벽선 검출
let draftPlanSegments=[];let draftPlanFilename='';let planImageURL=null;
function openCreateShow(){if(!state.currentUserId){openAccountLogin();toast('전시를 만들려면 로그인하세요');return;}el('createShowOverlay').hidden=false;el('createShowForm').reset();el('createShowPreview').hidden=true;draftPlanSegments=[];draftPlanFilename='';el('createShowName').focus();}
function closeCreateShow(){el('createShowOverlay').hidden=true;if(planImageURL){URL.revokeObjectURL(planImageURL);planImageURL=null;}}
function drawPlanOverlay(){const layer=el('floorWallLayer');if(!layer)return;layer.replaceChildren();const sh=currentShow();(sh.floorPlan?.segments||[]).forEach(w=>{const div=document.createElement('div');div.className='maru-wall-line';if(w.orientation==='h'){div.style.left=w.x+'%';div.style.top=w.y+'%';div.style.width=w.length+'%';div.style.height='5px'}else{div.style.left=w.x+'%';div.style.top=w.y+'%';div.style.width='5px';div.style.height=w.length+'%'}layer.appendChild(div)});}
function drawDerivedPlan(){const sh=currentShow(),panel=el('derivedPlan'),svg=el('derivedPlanSvg');if(!panel||!svg)return;const walls=sh.floorPlan?.segments||[];panel.hidden=walls.length===0;svg.replaceChildren();const ns='http://www.w3.org/2000/svg';function line(x1,y1,x2,y2,color,width){const e=document.createElementNS(ns,'line');for(const [k,v] of Object.entries({x1,y1,x2,y2,stroke:color,'stroke-width':width,'stroke-linecap':'round'}))e.setAttribute(k,v);svg.appendChild(e)};line(5,5,395,5,'#77728d',5);line(5,5,5,255,'#77728d',5);line(395,5,395,255,'#77728d',5);line(5,255,161,255,'#77728d',5);line(239,255,395,255,'#77728d',5);walls.forEach(w=>{const x=5+w.x*3.9,y=5+w.y*2.5,l=w.length;if(w.orientation==='h')line(x,y,x+l*3.9,y,'#a17856',5);else line(x,y,x,y+l*2.5,'#a17856',5)});}
function extractAxisWalls(img){const c=document.createElement('canvas');c.width=240;c.height=Math.max(120,Math.min(240,Math.round(img.naturalHeight/img.naturalWidth*240)));const ctx=c.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);const {data}=ctx.getImageData(0,0,c.width,c.height),W=c.width,H=c.height;const dark=(x,y)=>{const i=(y*W+x)*4;return data[i]*.299+data[i+1]*.587+data[i+2]*.114<125};const raw=[];for(let y=5;y<H-5;y+=3){let start=-1;for(let x=4;x<W-3;x++){const black=dark(x,y)&&dark(x,Math.min(H-1,y+1));if(black&&start<0)start=x;if((!black||x===W-4)&&start>=0){if(x-start>=W*.12)raw.push({orientation:'h',x:Math.round(start/W*1000)/10,y:Math.round(y/H*1000)/10,length:Math.round((x-start)/W*1000)/10});start=-1}}}for(let x=5;x<W-5;x+=3){let start=-1;for(let y=4;y<H-3;y++){const black=dark(x,y)&&dark(Math.min(W-1,x+1),y);if(black&&start<0)start=y;if((!black||y===H-4)&&start>=0){if(y-start>=H*.12)raw.push({orientation:'v',x:Math.round(x/W*1000)/10,y:Math.round(start/H*1000)/10,length:Math.round((y-start)/H*1000)/10});start=-1}}}raw.sort((a,b)=>b.length-a.length);const selected=[];for(const w of raw){if(selected.length>=36)break;const same=selected.some(z=>z.orientation===w.orientation&&Math.abs(z.x-w.x)<(w.orientation==='h'?9:3)&&Math.abs(z.y-w.y)<(w.orientation==='v'?9:3)&&Math.abs(z.length-w.length)<20);if(!same)selected.push(w)}return selected;}
function drawCreationWalls(){const canvas=el('createPlanCanvas'),ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);ctx.strokeStyle='#8f6147';ctx.lineWidth=4;draftPlanSegments.forEach(w=>{ctx.beginPath();ctx.moveTo(w.x/100*canvas.width,w.y/100*canvas.height);ctx.lineTo((w.x+(w.orientation==='h'?w.length:0))/100*canvas.width,(w.y+(w.orientation==='v'?w.length:0))/100*canvas.height);ctx.stroke()})}
async function readCreatePlan(file){if(!file)return;if(!/^image\/(png|jpeg|webp)$/.test(file.type)){toast('PNG/JPG/WEBP 도면 이미지만 지원합니다');return}if(file.size>8*1024*1024){toast('8MB 이하 도면을 선택하세요');return}if(planImageURL)URL.revokeObjectURL(planImageURL);planImageURL=URL.createObjectURL(file);const img=el('createPlanImage');el('createShowPreview').hidden=false;el('createPlanStatus').textContent='도면 벽선 분석 중…';try{await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=planImageURL});draftPlanSegments=extractAxisWalls(img);draftPlanFilename=file.name;drawCreationWalls();el('createPlanStatus').textContent=draftPlanSegments.length?'수평·수직 벽선 '+draftPlanSegments.length+'개 후보 인식 · 보라색 선을 확인해 주세요':'벽선을 감지하지 못했습니다. 빈 전시장으로 생성되므로 편집이 필요합니다.';}catch{draftPlanSegments=[];el('createPlanStatus').textContent='파일을 읽지 못했습니다. 다른 이미지를 선택해 주세요.';}}
el('newShow').onclick=openCreateShow;el('homeCreateBtn').onclick=openCreateShow;
el('createShowClose').onclick=closeCreateShow;el('createShowCancel').onclick=closeCreateShow;el('createShowOverlay').addEventListener('click',e=>{if(e.target===el('createShowOverlay'))closeCreateShow()});
el('createShowPlan').addEventListener('change',e=>readCreatePlan(e.target.files[0]));
const planDrop=el('createShowDrop');planDrop.addEventListener('dragover',e=>{e.preventDefault();planDrop.classList.add('dragover')});planDrop.addEventListener('dragleave',()=>planDrop.classList.remove('dragover'));planDrop.addEventListener('drop',e=>{e.preventDefault();planDrop.classList.remove('dragover');readCreatePlan(e.dataTransfer.files[0])});
el('createPlanClear').onclick=()=>{draftPlanSegments=[];draftPlanFilename='';el('createShowPlan').value='';el('createShowPreview').hidden=true;};
el('createShowForm').addEventListener('submit',e=>{e.preventDefault();const name=el('createShowName').value.trim();if(!name)return;syncShow();const id='ex'+Date.now();state.shows.push({id,title:name,layout:'A',layouts:{A:[]},compareLayouts:['A'],visibility:'private',ownerId:state.currentUserId,members:[],approvalRequests:[],description:'',floorPlan:{filename:draftPlanFilename,segments:structuredClone(draftPlanSegments)}});closeCreateShow();openShow(id);toast('전시를 생성했습니다. 인식된 벽선을 검토해 주세요.');});
// 전시 카드 포스터 업로드: 가로 2 : 세로 3 중앙 크롭 후 로컬 데이터로 저장
el('managePosterUpload').addEventListener('change',async e=>{
 const file=e.target.files?.[0];e.target.value='';if(!file)return;
 const sh=currentShow();
 if(!canEdit(sh)){toast('전시 포스터를 수정할 권한이 없습니다');return;}
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)){toast('JPG, PNG, WebP 이미지만 업로드할 수 있습니다');return;}
 if(file.size>8*1024*1024){toast('이미지 크기는 8MB 이하여야 합니다');return;}
 try{
  const bitmap=await createImageBitmap(file);
  const c=document.createElement('canvas');c.width=600;c.height=900;
  const cx=c.getContext('2d');const scale=Math.max(600/bitmap.width,900/bitmap.height);
  const w=bitmap.width*scale,h=bitmap.height*scale;
  cx.fillStyle='#f8f6f2';cx.fillRect(0,0,600,900);
  cx.drawImage(bitmap,(600-w)/2,(900-h)/2,w,h);bitmap.close?.();
  const poster=c.toDataURL('image/jpeg',0.78),before=sh.poster;
  sh.poster=poster;
  try{save()}catch(err){sh.poster=before;toast('브라우저 저장 용량이 부족합니다. 더 작은 이미지를 사용해 주세요.');return;}
  home();renderManagementOverview();toast('전시 포스터가 변경됐습니다');
 }catch(err){toast('이미지를 처리하지 못했습니다. 다른 파일을 선택해 주세요.');}
});
el('managePosterReset').addEventListener('click',()=>{
 const sh=currentShow();if(!canEdit(sh)){toast('포스터 변경 권한이 없습니다');return;}
 delete sh.poster;save();home();renderManagementOverview();toast('기본 포스터로 복원했습니다');
});
el('manageExhibitionName').addEventListener('change',e=>{const title=e.target.value.trim();const sh=currentShow();if(!canEdit(sh)){toast('전시 이름 변경 권한이 없습니다');e.target.value=sh.title;return;}if(!title){e.target.value=sh.title;toast('전시 이름은 비워둘 수 없습니다');return}sh.title=title;state.title=title;save();home();renderMembers();renderEditor();renderGallery();renderManagementOverview();toast('전시 이름이 변경됐습니다');});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!el('createShowOverlay').hidden)closeCreateShow()});
// 기존 렌더러를 감싸 전시별 도면 벽선이 전환될 때마다 갱신
const nativeRenderEditor=renderEditor;renderEditor=function(){nativeRenderEditor();drawPlanOverlay();};
const nativeRenderGallery=renderGallery;renderGallery=function(){nativeRenderGallery();drawDerivedPlan();};

// 최종 시안 결정 / 게시 공개 보호
let pendingPublishShowId=null;
function renderFinalControls(){const sh=currentShow(),keys=layoutKeys(),role=currentPermission(sh),sel=el('finalLayoutSelect'),btn=el('confirmFinalLayout');
 sel.innerHTML=keys.map(k=>`<option value="${esc(k)}">${esc(k)}안 · 작품 ${sh.layouts[k].length}점</option>`).join('');sel.value=(sh.finalLayout&&keys.includes(sh.finalLayout))?sh.finalLayout:state.layout;
 sel.disabled=sh.visibility==='public'||!canEdit(sh);btn.disabled=sh.visibility==='public'||!canEdit(sh);
 btn.textContent=role==='owner'?'이 시안으로 최종 결정':'최종 시안 승인 요청 보내기';
 el('finalLayoutOpinion').style.display=role==='edit'?'block':'none';
 el('finalLayoutStatus').textContent=sh.finalLayout?'확정: '+sh.finalLayout+'안'+(sh.visibility==='public'?' · 공개 중':' · 비공개'):'최종 시안 미확정';
 renderApprovalLists();
}
el('confirmFinalLayout').onclick=()=>{const sh=currentShow(),key=el('finalLayoutSelect').value,role=currentPermission(sh);
 if(sh.visibility==='public'){toast('공개 중에는 최종 시안을 변경할 수 없습니다');return;}
 if(!(key in sh.layouts))return;
 if(role==='owner'){sh.finalLayout=key;save();renderFinalControls();renderGallery();home();toast('최종 시안을 '+key+'안으로 확정했습니다');return;}
 if(role==='edit'){const opinion=el('finalLayoutOpinion').value.trim();if(!opinion){toast('최고 관리자에게 전달할 추천 이유를 입력해 주세요');el('finalLayoutOpinion').focus();return;}
 sh.approvalRequests.push({id:'req_'+Date.now(),from:state.currentUserId,layout:key,opinion,status:'pending',createdAt:Date.now()});el('finalLayoutOpinion').value='';save();renderFinalControls();toast(key+'안 승인 요청을 최고 관리자에게 전달했습니다 (로컬 데모)');return;}
 toast('최종 시안 추천은 편집 권한이 있는 참여자만 가능합니다');};
function showPublishFinalDialog(sh){el('publishFinalSelect').innerHTML=Object.keys(sh.layouts).map(k=>`<option value="${esc(k)}">${esc(k)}안 · 작품 ${sh.layouts[k].length}점</option>`).join('');el('publishFinalSelect').value=sh.layout in sh.layouts?sh.layout:Object.keys(sh.layouts)[0];el('publishFinalOverlay').hidden=false;el('publishFinalSelect').focus();}
function closePublishFinalDialog(){el('publishFinalOverlay').hidden=true;pendingPublishShowId=null;}
el('publishFinalClose').onclick=closePublishFinalDialog;el('publishFinalCancel').onclick=closePublishFinalDialog;el('publishFinalOverlay').onclick=e=>{if(e.target===el('publishFinalOverlay'))closePublishFinalDialog();};
el('publishFinalConfirm').onclick=()=>{const sh=state.shows.find(x=>x.id===pendingPublishShowId);if(!sh)return;if(!isOwner(sh)){toast('최고 관리자만 최종 시안을 확정하고 공개할 수 있습니다');return;}const key=el('publishFinalSelect').value;if(!(key in sh.layouts))return;sh.finalLayout=key;sh.visibility='public';closePublishFinalDialog();save();home();renderGallery();toast(sh.title+' · '+key+'안을 최종 확정하고 공개했습니다');};
// 전체 화면 관람 모드: 설정과 메뉴가 없는 별도 관람 창. Fullscreen API가 실패해도 뷰포트를 가득 채움.
let immersiveSource=null;
function enterImmersive(){const source=visitorExhibition||currentShow();immersiveSource=source;const name=source.title||state.title;el('immersiveTitle').textContent=name;const final=visitorExhibition?(source.layout||'최종 확정안'):(source.finalLayout?source.finalLayout+'안':state.layout+'안 (미리보기)');el('immersiveSubtitle').textContent='선택된 배치: '+final+' · 조명과 배치는 관람 중 변경할 수 없습니다';const art=el('immersiveScene');art.style.backgroundImage=visitorExhibition?`linear-gradient(90deg,#090914c9,#09091418),url("${source.image}")`:'';art.style.filter=(source.finalLighting||source.lighting)==='따뜻한 조명'?'sepia(.3) saturate(1.1)':'none';el('immersiveExhibition').hidden=false;document.body.style.overflow='hidden';el('immersiveExit').focus();el('immersiveExhibition').requestFullscreen?.().catch(()=>{});}
function exitImmersive(){if(document.fullscreenElement===el('immersiveExhibition'))document.exitFullscreen?.().catch(()=>{});el('immersiveExhibition').hidden=true;document.body.style.overflow='';finishPathSession();immersiveSource=null;}
el('galleryEnter').onclick=openPathConsent;el('immersiveExit').onclick=exitImmersive;
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!el('immersiveExhibition').hidden)exitImmersive();if(!el('publishFinalOverlay').hidden)closePublishFinalDialog();}});
document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement&&!el('immersiveExhibition').hidden){/* 전체 화면 해제 시 창 모드에서도 관람 화면 유지 */}});


// 관람 동선 수집: 사용자가 명시적으로 동의한 입장 세션에 한함.
let activePathSession=null;
const consentEl=()=>el('pathConsentModal');
function openPathConsent(){el('pathConsentCheck').checked=false;el('pathConsentEnter').disabled=true;consentEl().hidden=false;el('pathConsentCheck').focus();}
function closePathConsent(){consentEl().hidden=true;}
el('pathConsentCheck').addEventListener('change',()=>{el('pathConsentEnter').disabled=!el('pathConsentCheck').checked;});
el('pathConsentCancel').onclick=closePathConsent;
el('pathConsentClose').onclick=closePathConsent;
consentEl().addEventListener('click',e=>{if(e.target===consentEl())closePathConsent();});
el('pathConsentEnter').onclick=()=>{
 if(!el('pathConsentCheck').checked)return;
 const show=visitorExhibition||currentShow();
 const layout=visitorExhibition?(show.layout||'최종안'):(show.finalLayout||state.layout);
 activePathSession={id:'visit_'+Date.now()+'_'+Math.random().toString(36).slice(2,7),showId:show.id||'external',showTitle:show.title,layout,startedAt:Date.now(),finishedAt:null,positions:[{x:50,y:70,t:0}],source:'consented-demo-wasd'};
 closePathConsent();enterImmersive();renderPathDot();
};
function renderPathDot(){const pt=activePathSession?.positions.at(-1);if(!pt)return;el('pathDot').style.left=pt.x+'%';el('pathDot').style.top=pt.y+'%';}
function finishPathSession(){if(!activePathSession)return;activePathSession.finishedAt=Date.now();
 const show=state.shows.find(x=>x.id===activePathSession.showId);
 // 데모용 외부 전시의 기록도 분석 화면에서 확인할 수 있도록 별도 저장합니다.
 if(show){if(!Array.isArray(show.visitSessions))show.visitSessions=[];show.visitSessions.push(activePathSession);}
 else {if(!Array.isArray(state.externalVisitSessions))state.externalVisitSessions=[];state.externalVisitSessions.push(activePathSession);}
 activePathSession=null;save();
}
document.addEventListener('keydown',e=>{
 if(!activePathSession||el('immersiveExhibition').hidden)return;
 const move={w:[0,-3],arrowup:[0,-3],s:[0,3],arrowdown:[0,3],a:[-3,0],arrowleft:[-3,0],d:[3,0],arrowright:[3,0]}[e.key.toLowerCase()];
 if(!move)return;e.preventDefault();const last=activePathSession.positions.at(-1);
 const x=Math.min(96,Math.max(4,last.x+move[0])),y=Math.min(96,Math.max(4,last.y+move[1]));
 activePathSession.positions.push({x,y,t:Math.round((Date.now()-activePathSession.startedAt)/1000)});renderPathDot();
});
function previsitSamples(sh){return Array.isArray(sh.visitSessions)?sh.visitSessions:[];}
function renderPrevisit(){
 const sh=currentShow(),sess=previsitSamples(sh),layoutKeysNow=Object.keys(sh.layouts||{});
 const selected=el('previsitLayout');const previous=selected.value;
 selected.innerHTML=layoutKeysNow.map(k=>`<option value="${esc(k)}">${esc(k)}안</option>`).join('');selected.value=layoutKeysNow.includes(previous)?previous:(sh.finalLayout||sh.layout||layoutKeysNow[0]);
 const matching=sess.filter(v=>v.layout===selected.value),allPoints=matching.flatMap(x=>x.positions||[]),avg=(arr)=>arr.length?arr.reduce((a,b)=>a+b,0)/arr.length:0;
 const duration=matching.map(v=>Math.max(0,(v.finishedAt-v.startedAt)/1000));
 const moves=matching.map(v=>Math.max(0,(v.positions||[]).length-1));
 el('previsitSummary').innerHTML=[['동의한 총 관람 세션',sess.length,'건'],['선택 시안 관람 세션',matching.length,'건'],['기록된 이동 좌표',allPoints.length,'개']].map(x=>`<div class="previsit-stat"><small>${x[0]}</small><b>${x[1]} ${x[2]}</b></div>`).join('');
 el('previsitSessionList').textContent=matching.length?`최근 세션: ${matching.slice(-4).map(v=>new Date(v.startedAt).toLocaleString('ko-KR')+' · '+Math.max(0,(v.positions||[]).length-1)+'회 이동').join(' / ')}`:'선택한 시안의 동의한 관람 기록이 아직 없습니다.';
 const predicted=calcStats(selected.value);
 const formatObserved=(val,unit)=>matching.length?val.toFixed(1)+unit:'기록 없음';
 el('previsitComparison').innerHTML=`<div class="previsit-crow"><small>지표</small><small>관람 기록</small><small>시뮬레이션 데모</small></div><div class="previsit-crow"><span>평균 체류 시간</span><strong>${formatObserved(avg(duration),'초')}</strong><strong>${predicted.time}초</strong></div><div class="previsit-crow"><span>평균 이동 횟수</span><strong>${formatObserved(avg(moves),'회')}</strong><strong>비교 불가</strong></div><div class="previsit-crow"><span>관람한 세션 수</span><strong>${matching.length}건</strong><strong>가상 ${state.visitorCount}명</strong></div><p class="hint">관람 시간의 정의와 행동 모델이 다르므로 두 체류 시간 값을 직접 예측 정확도로 해석하면 안 됩니다.</p>`;
 drawHeat(selected.value,el('previsitSimHeat'));
 drawObservedPath(matching,selected.value,el('previsitPath'));drawObservedHeat(matching,selected.value,el('previsitHeat'));drawSimulationPath(selected.value,el('previsitSimPath'));
}
function selectedInstallationLayout(){
 return el('installationLayoutSelect').value;
}
function renderInstallation(){
 const sh=currentShow(),select=el('installationLayoutSelect');
 const keys=Object.keys(sh.layouts||{});
 const previous=select.dataset.exhibitionId===sh.id?select.value:null;
 select.innerHTML=keys.map(key=>`<option value="${esc(key)}">${esc(key)}안${key===sh.finalLayout?' (최종 확정)':''}</option>`).join('');
 select.value=keys.includes(previous)?previous:(keys.includes(sh.finalLayout)?sh.finalLayout:(keys.includes(sh.layout)?sh.layout:keys[0]));
 select.dataset.exhibitionId=sh.id;
 const ready=keys.length>0;
 select.disabled=!ready;
 el('previsitDecisionStatus').textContent=ready
   ? '선택한 '+select.value+'안의 설치 자료를 다운로드합니다.'+(select.value===sh.finalLayout?' 현재 최종 확정된 시안입니다.':'')
   : '출력 가능한 시안이 없습니다.';
 el('previsitDownload').disabled=!ready;
 el('previsitReport').disabled=!ready;
}
el('installationLayoutSelect').onchange=renderInstallation;
function drawPrevisitHeat(sessions){const c=el('previsitHeat'),ctx=c.getContext('2d'),W=c.width,H=c.height;ctx.clearRect(0,0,W,H);ctx.fillStyle='#eef0f9';ctx.fillRect(0,0,W,H);ctx.strokeStyle='#8587a9';ctx.lineWidth=10;ctx.strokeRect(8,8,W-16,H-16);ctx.lineWidth=2;
 sessions.forEach((session,i)=>{const points=session.positions||[];ctx.strokeStyle=['#6e43e8','#18a69a','#dc7e45','#5587e5'][i%4];ctx.globalAlpha=.5;ctx.beginPath();points.forEach((p,j)=>{const x=p.x/100*W,y=p.y/100*H;j?ctx.lineTo(x,y):ctx.moveTo(x,y)});ctx.stroke();ctx.globalAlpha=1;});
 if(!sessions.length){ctx.fillStyle='#77768b';ctx.font='16px sans-serif';ctx.textAlign='center';ctx.fillText('동의한 관람객의 이동 기록이 아직 없습니다',W/2,H/2);}
}
el('previsitLayout').onchange=renderPrevisit;
el('previsitBackEditor').onclick=()=>{if(!canEdit()||currentShow().visibility==='public'){toast('비공개 상태의 편집 권한이 있어야 수정할 수 있습니다');return;}navSection='my';openMySubmenu();switchView('editor');};
function downloadText(filename,content,mime){const blob=new Blob([content],{type:mime}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function exportLayoutCSV(){const sh=currentShow(),key=selectedInstallationLayout();if(!key||!sh.layouts[key]){toast('출력할 시안을 선택해 주세요');return;}const art=sh.layouts[key]||[];const header=['artwork_id','name','type','x_percent','y_percent','width_percent','height_percent','rotation_degrees'];const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"';const rows=[header.join(','),...art.map(a=>[a.id,a.name,a.kind,a.x,a.y,a.w,a.h,a.rot].map(quote).join(','))];downloadText('MARU_'+sh.id+'_'+key+'_installation.csv','\uFEFF'+rows.join('\r\n'),'text/csv;charset=utf-8');}
el('previsitDownload').onclick=exportLayoutCSV;
el('previsitReport').onclick=()=>{const sh=currentShow(),key=selectedInstallationLayout();if(!key||!sh.layouts[key]){toast('출력할 시안을 선택해 주세요');return;}const observations=previsitSamples(sh);const report={exhibition:sh.title,layout:key,generatedAt:new Date().toISOString(),note:'MARU HTML prototype. Visitor paths are consented WASD demo movements; simulation is illustrative.',simulationSettings:{visitorCount:state.visitorCount,repetitions:state.repetitions,minStaySeconds:state.minStay,maxStaySeconds:state.maxStay,arrivalsPerHour:state.arrivalRate},demoSimulation:calcStats(key),consentedSessionCount:observations.length,consentedMovementCount:observations.filter(x=>x.layout===key).reduce((a,x)=>a+Math.max(0,x.positions.length-1),0)};downloadText('MARU_'+sh.id+'_'+key+'_summary.json',JSON.stringify(report,null,2),'application/json;charset=utf-8');};

// 현재 활성 전시의 데이터를 복원
{const sh=currentShow();state.title=sh.title;state.layout=sh.layout in sh.layouts?sh.layout:Object.keys(sh.layouts)[0];state.layouts=sh.layouts;state.compareLayouts=(sh.compareLayouts||[]).filter(k=>k in sh.layouts);}
home();setLayout(state.layout);renderEditor();renderGallery();

// 편집 화면의 참여 작가 아바타를 누르면 명단 표시
const memberTrigger=document.getElementById('showParticipants');
const memberPopover=document.getElementById('participantsPopover');
memberTrigger.addEventListener('click',()=>{const next=memberPopover.hidden;memberPopover.hidden=!next;memberTrigger.setAttribute('aria-expanded',String(next));});
document.addEventListener('click',e=>{if(!e.target.closest('.editor-member-wrap')){memberPopover.hidden=true;memberTrigger.setAttribute('aria-expanded','false');}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){memberPopover.hidden=true;memberTrigger.setAttribute('aria-expanded','false');}});

renderAccount();

export {};
