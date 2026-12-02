import {test,expect} from '@playwright/test';
const nodes=[{id:'fixture-a',key:'Example / A',name:'US A',subscription:'Example',source_id:1,delay_ms:100,status:'verified',model:'fixture',checked_at:'2026-01-01T00:00:00Z',selected:true},{id:'fixture-b',key:'Example / B',name:'Japan B',subscription:'Example',source_id:1,delay_ms:20,status:'location_restricted',model:'fixture',checked_at:'2026-01-01T00:00:00Z',selected:false}];
test.beforeEach(async({page})=>{let auth=false;await page.route('**/api/**',async route=>{const path=new URL(route.request().url()).pathname;const method=route.request().method();let data:unknown={};if(path==='/api/auth/status')data={initialized:true};else if(path==='/api/login'){auth=true;data={ok:true}}else if(!auth){await route.fulfill({status:401,json:{error:'authentication required'}});return}else if(path==='/api/status')data={version:'0.3.0',running:true,nodes:2,sources:1,verified:1,selected:'Example / A',port:7900,active_jobs:0};else if(path==='/api/nodes')data=nodes;else if(path==='/api/sources'&&method==='GET')data=[{id:1,name:'Example',count:2,remote:true,updated_at:'2026-01-01T00:00:00Z'}];else if(path==='/api/slots/usage')data=[];else if(path==='/api/slots/status')data=[{name:'agy1',port:7901,node:'Example / A',current_node:'Example / B',home:'/var/lib/agy-profiles/agy1',controller_available:true,listening:true,credential:'present',process_observable:true,sessions:0,daemons:1,proxy_mismatches:0}];else if(path==='/api/slots')data=[];else if(path==='/api/jobs')data=[];else if(path==='/api/settings')data={core:'mihomo',agy:'agy',model:'fixture',port:7900,controller_port:17901,proxy_bind:'127.0.0.1',jobs:4,timeout:40,probe_url:'https://example.test'};else if(path==='/api/events'){await route.fulfill({status:200,contentType:'text/event-stream',body:': heartbeat\n\n'});return}else data={ok:true};await route.fulfill({json:data})});await page.goto('/');await page.getByLabel('管理员账号').fill('admin');await page.getByLabel('登录密码',{exact:true}).fill('fixture-password');await page.getByRole('button',{name:'进入控制台'}).click();await expect(page.getByRole('heading',{name:'工作空间总览'})).toBeVisible()});
test('filters verified nodes and opens import dialog',async({page})=>{await page.getByRole('link',{name:'代理节点',exact:true}).click();await expect(page.locator('tbody tr')).toHaveCount(2);await page.getByRole('button',{name:'仅可用',exact:true}).click();await expect(page.locator('tbody tr')).toHaveCount(1);await page.getByRole('link',{name:'订阅管理',exact:true}).click();await page.getByRole('button',{name:'导入订阅',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();await page.getByRole('button',{name:'YAML 配置',exact:true}).click();await expect(page.getByLabel('Clash / Mihomo 配置')).toBeVisible()});
test('mobile dashboard stays within viewport',async({page})=>{await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);await page.getByRole('button',{name:'Open navigation'}).click();await expect(page.getByRole('link',{name:'设置',exact:true})).toBeVisible();await page.getByRole('link',{name:'设置',exact:true}).click();await expect(page.getByRole('heading',{name:'设置',exact:true})).toBeVisible()});

test('shows live node separately from saved selection and AGY daemon status',async({page})=>{
 await expect(page.getByText('AGY 运行中',{exact:true})).toBeVisible();
 await page.getByRole('link',{name:'AGY 账号',exact:true}).click();
 const card=page.locator('.profile-status-card');
 await expect(card.getByText('Example / B',{exact:true})).toBeVisible();
 await expect(card.getByText('Example / A',{exact:true})).toBeVisible();
 await expect(card.getByText('会话 0 · 后台服务 1')).toBeVisible();
 await expect(card.getByText('已保存（有效性未检测）')).toBeVisible();
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('node rows show multiple account exits, distinguish default and filter by account',async({page})=>{
 await page.route('**/api/slots/status',route=>route.fulfill({json:['agy1','agy2'].map((name,i)=>({name,port:7901+i,node:'Example / A',current_node:'Example / B',home:`/var/lib/agy-profiles/${name}`,controller_available:true,listening:true,credential:'present',process_observable:true,sessions:0,daemons:1,proxy_mismatches:0}))}));
 await page.reload();
 await page.getByRole('link',{name:'代理节点',exact:true}).click();
 const rowA=page.locator('tbody tr').filter({has:page.getByRole('button',{name:'US A',exact:true})});
 const rowB=page.locator('tbody tr').filter({has:page.getByRole('button',{name:'Japan B',exact:true})});
 await expect(rowA.getByText('默认出口 · 7900',{exact:true})).toBeVisible();
 await expect(rowA.locator('.node-endpoints').getByText('agy1 · 7901',{exact:true})).toHaveCount(0);
 await expect(rowB.locator('.node-endpoints').getByText('agy1 · 7901',{exact:true})).toBeVisible();
 await expect(rowB.locator('.node-endpoints').getByText('agy2 · 7902',{exact:true})).toBeVisible();
 await expect(rowB.getByRole('combobox',{name:'将 Japan B 分配给出口',exact:true})).toBeVisible();
 await page.getByLabel('筛选使用出口').selectOption('agy2');
 await expect(page.locator('tbody tr')).toHaveCount(1);
 await expect(rowB).toBeVisible();
});

test('node rows label saved account bindings as unknown when controller is unavailable',async({page})=>{
 await page.route('**/api/slots/status',route=>route.fulfill({json:[{name:'agy2',port:7902,node:'Example / B',current_node:'',controller_available:false,listening:false}]}));
 await page.reload();
 await page.getByRole('link',{name:'代理节点',exact:true}).click();
 await expect(page.getByText('agy2 · 7902（已配置，状态未知）',{exact:true})).toBeVisible();
});


test('switches agy2 only from a node row and submits verification jobs for both accounts',async({page})=>{
 const profiles=['agy1','agy2'].map((name,i)=>({name,port:7901+i,node:'Example / B',current_node:'Example / B',credential:'present',controller_available:true,listening:true}));
 await page.route('**/api/slots/status',route=>route.fulfill({json:profiles}));
 const switches: {url:string,body:unknown}[]=[];
 await page.route('**/api/slots/*/select',route=>{switches.push({url:route.request().url(),body:route.request().postDataJSON()});return route.fulfill({json:{ok:true}})});
 const jobs: {profile:string,ids:string[]}[]=[];
 await page.route('**/api/jobs',route=>{if(route.request().method()==='POST')jobs.push(route.request().postDataJSON());return route.fulfill({json:route.request().method()==='POST'?{id:'test'}:[]})});
 await page.reload();
 await page.getByRole('link',{name:'代理节点',exact:true}).click();
 await expect(page.getByLabel('切换目标',{exact:true})).toHaveCount(0);
 const row=page.locator('tbody tr').filter({has:page.getByRole('button',{name:'US A',exact:true})});
 await expect(row.getByRole('combobox',{name:'将 US A 分配给出口'}).locator('option')).toHaveCount(4);
 await row.getByRole('combobox',{name:'将 US A 分配给出口'}).selectOption('slot:agy2');
 await expect.poll(()=>switches.length).toBe(1);
 expect(switches[0].url).toContain('/slots/agy2/select');
 expect(switches[0].body).toEqual({node:'Example / A'});
 await expect(row.getByRole('combobox',{name:'将 US A 分配给出口'})).toHaveValue('');
 await row.getByRole('combobox',{name:'将 US A 分配给出口'}).selectOption('slot:agy1');
 await expect.poll(()=>switches.length).toBe(2);
 expect(switches[1].url).toContain('/slots/agy1/select');
 const assigned=page.getByRole('combobox',{name:'将 Japan B 分配给出口'});
 await expect(assigned.locator('option[value="slot:agy2"]')).toBeDisabled();
 await row.getByRole('button',{name:'验证此节点',exact:true}).click();
 const dialog=page.getByRole('dialog');
 await dialog.getByLabel('agy2',{exact:true}).check();
 await dialog.getByRole('button',{name:'开始验证',exact:true}).click();
 await expect.poll(()=>jobs.length).toBe(2);
 expect(jobs.map(j=>j.profile)).toEqual(['agy1','agy2']);
 expect(jobs.every(j=>j.ids.length===1 && j.ids[0]==='fixture-a')).toBe(true);
});


test('shows per-profile local token counters and distinguishes missing usage',async({page})=>{
 await page.route('**/api/slots/usage',route=>route.fulfill({json:[{name:'agy1',status:'partial',input:12345,output:678,cache_read:9000,cache_write:0,thinking:50,files:10,records:12,measured:11,missing:1,errors:0,duplicates:0,checked_at:'2026-11-25T08:00:00Z'},{name:'agy2',status:'unavailable',files:0,records:0,measured:0,missing:0,errors:0,duplicates:0,checked_at:'2026-11-25T08:00:00Z'}]}));
 await page.getByRole('link',{name:'AGY 账号',exact:true}).click();
 await page.getByRole('tab',{name:/Token 用量/}).click();
 const usage=page.locator('section').filter({has:page.getByRole('heading',{name:'Token 用量 · 本机历史',exact:true})});
 await expect(usage.getByText('12,345',{exact:true})).toBeVisible();
 await expect(usage.getByText('9,000 / 0',{exact:true})).toBeVisible();
 await expect(usage.getByText('部分记录可统计',{exact:true})).toBeVisible();
 await expect(usage.getByText('无法读取',{exact:true})).toBeVisible();
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('shows logged-in account email and auth method across profile views without breaking verification labels',async({page})=>{
 const profiles=[
  {name:'agy1',port:7901,node:'Example / A',current_node:'Example / A',home:'/var/lib/agy-profiles/agy1',controller_available:true,listening:true,credential:'present',account_email:'alice.long.account@example.com',auth_method:'consumer',process_observable:true,sessions:1,daemons:0,proxy_mismatches:0},
  {name:'agy2',port:7902,node:'Example / B',current_node:'Example / B',home:'/var/lib/agy-profiles/agy2',controller_available:true,listening:true,credential:'present',account_email:'bob@corp.example',auth_method:'enterprise',process_observable:true,sessions:0,daemons:0,proxy_mismatches:0},
  {name:'agy3',port:7903,node:'',current_node:'REJECT',home:'/var/lib/agy-profiles/agy3',controller_available:true,listening:true,credential:'missing',process_observable:true,sessions:0,daemons:0,proxy_mismatches:0},
 ];
 await page.route('**/api/slots/status',route=>route.fulfill({json:profiles}));
 await page.route('**/api/slots/usage',route=>route.fulfill({json:[{name:'agy1',status:'available',input:100,output:20,cache_read:0,cache_write:0,thinking:0,files:1,records:1,measured:1,missing:0,errors:0,duplicates:0,checked_at:'2026-11-25T08:00:00Z'}]}));
 await page.reload();
 await expect(page.getByText('alice.long.account@example.com',{exact:true})).toBeVisible();
 await expect(page.getByText('个人版',{exact:true})).toBeVisible();
 await expect(page.getByText('bob@corp.example',{exact:true})).toBeVisible();
 await expect(page.getByText('企业版',{exact:true})).toBeVisible();
 await expect(page.getByText('未登录',{exact:true})).toBeVisible();

 await page.getByRole('link',{name:'AGY 账号',exact:true}).click();
 await page.getByRole('tab',{name:/Token 用量/}).click();
 const usage=page.locator('section').filter({has:page.getByRole('heading',{name:'Token 用量 · 本机历史',exact:true})});
 await expect(usage.getByText('alice.long.account@example.com',{exact:true})).toBeVisible();

 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 await page.setViewportSize({width:1280,height:800});

 await page.getByRole('link',{name:'代理节点',exact:true}).click();
 await page.getByRole('button',{name:'验证节点',exact:true}).click();
 const dialog=page.getByRole('dialog');
 await expect(dialog.getByText('bob@corp.example',{exact:true})).toBeVisible();
 await dialog.getByLabel('agy2',{exact:true}).check();
 await expect(dialog.getByLabel('agy2',{exact:true})).toBeChecked();
});

test('instant click-to-probe updates latency without creating jobs and supports optional job toggle',async({page})=>{
 const probed: string[]=[];
 const createdJobs: {type:string,ids:string[]}[]=[];
 await page.route('**/api/nodes/*/probe',async route=>{
  const id=new URL(route.request().url()).pathname.split('/')[3];
  probed.push(id);
  await route.fulfill({json:{id,delay_ms:48,probed_at:'2026-11-25T23:30:00Z',ok:true}});
 });
 await page.route('**/api/jobs',async route=>{
  if(route.request().method()==='POST'){
   createdJobs.push(route.request().postDataJSON());
   await route.fulfill({status:202,json:{id:'job-1'}});
   return;
  }
  await route.fulfill({json:[]});
 });

 await page.getByRole('link',{name:'代理节点',exact:true}).click();
 await page.getByRole('button',{name:'立即测速 US A',exact:true}).click();
 await expect.poll(()=>probed).toEqual(['fixture-a']);
 const rowA=page.locator('tbody tr').filter({has:page.getByRole('button',{name:'US A',exact:true})});
 await expect(rowA.getByText('48')).toBeVisible();
 expect(createdJobs).toHaveLength(0);

 // Multi-select direct probe (default, no job created)
 await page.getByLabel('选择所有可见节点').check();
 await page.getByRole('button',{name:'测速',exact:true}).click();
 await expect.poll(()=>probed.length).toBe(3);
 expect(createdJobs).toHaveLength(0);

 // Toggle "后台任务" to preserve background job submission
 await page.getByLabel('后台任务').check();
 await page.getByRole('button',{name:'任务测速',exact:true}).click();
 await expect.poll(()=>createdJobs.length).toBe(1);
 expect(createdJobs[0].type).toBe('probe');
 expect(createdJobs[0].ids).toEqual(['fixture-b','fixture-a']);
});

test('mobile iOS layout renders zero-overflow node cards, >=16px inputs, and bottom tab bar',async({page})=>{
 await page.route('**/api/nodes/*/probe',async route=>{
  const id=new URL(route.request().url()).pathname.split('/')[3];
  await route.fulfill({json:{id,delay_ms:65,probed_at:'2026-11-25T23:30:00Z',ok:true}});
 });
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('navigation',{name:'快捷导航'}).getByRole('button',{name:'节点',exact:true}).click();
 await expect(page.locator('.node-mobile-card')).toHaveCount(2);
 await expect(page.locator('.data-table')).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 const inputSize=await page.getByLabel('搜索节点').evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
 expect(inputSize).toBeGreaterThanOrEqual(16);
 await page.getByRole('button',{name:'立即测速 US A',exact:true}).click();
 await expect(page.locator('.node-mobile-card').filter({hasText:'US A'}).getByText('65')).toBeVisible();
});

test('command palette searches nodes and triggers instant probe',async({page})=>{
 const probed: string[]=[];
 await page.route('**/api/nodes/*/probe',async route=>{
  const id=new URL(route.request().url()).pathname.split('/')[3];
  probed.push(id);
  await route.fulfill({json:{id,delay_ms:77,probed_at:'2026-11-25T23:30:00Z',ok:true}});
 });
 await page.getByRole('button',{name:'快捷搜索',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'快捷命令面板'});
 await expect(dialog).toBeVisible();
 await dialog.getByLabel('命令搜索').fill('Japan');
 await dialog.getByRole('button',{name:/Japan B/}).click();
 await expect.poll(()=>probed).toEqual(['fixture-b']);
});

test('multi-account slots list only verified nodes sorted by latency and allow inline probing',async({page})=>{
 const probed: string[]=[];
 await page.route('**/api/slots',route=>route.fulfill({json:[{name:'agy1',port:7901,node:'Example / A'}]}));
 await page.route('**/api/nodes/*/probe',async route=>{
  const id=new URL(route.request().url()).pathname.split('/')[3];
  probed.push(id);
  await route.fulfill({json:{id,delay_ms:36,probed_at:'2026-11-26T01:00:00Z',ok:true}});
 });
 await page.getByRole('link',{name:'设置',exact:true}).click();
 const combobox=page.locator('#profiles-slots [role="combobox"]').first();
 await expect(combobox).toBeVisible();
 await expect(combobox).toContainText('US A');
 await expect(combobox).toContainText('100ms');

 // Open searchable combobox and verify only verified nodes appear
 await combobox.click();
 const listbox=page.getByRole('listbox');
 await expect(listbox).toBeVisible();
 const optionTexts=await listbox.getByRole('option').allTextContents();
 expect(optionTexts.some(t=>t.includes('US A')&&t.includes('100 ms'))).toBe(true);
 expect(optionTexts.some(t=>t.includes('Japan B'))).toBe(false);

 // Typing in filter input narrows the options cleanly
 const filterInput=page.getByLabel('过滤节点');
 await filterInput.fill('no-such-node-xyz');
 await expect(listbox.getByText('没有匹配的已验证节点')).toBeVisible();
 await filterInput.fill('美国');
 await expect(listbox.getByRole('option',{name:/US A/})).toBeVisible();
 await listbox.getByRole('option',{name:/US A/}).click();
 await expect(listbox).toHaveCount(0);

 const probeBtn=page.locator('#profiles-slots .slot-probe-btn').first();
 await expect(probeBtn).toContainText('100 ms');
 await probeBtn.click();
 await expect.poll(()=>probed).toEqual(['fixture-a']);
 await expect(probeBtn).toContainText('36 ms');
});

test('tasks render as aligned HTML table and open details in a dialog',async({page})=>{
 const job={id:'job-modal-1',type:'test',profile:'agy1',status:'succeeded',total:1,completed:1,passed:1,model:'fixture',concurrency:4,sources:['Example'],error:'',created_at:'2026-11-26T01:00:00Z',finished_at:'2026-11-26T01:00:05Z'};
 await page.route('**/api/jobs',route=>route.fulfill({json:[job]}));
 await page.route('**/api/jobs/job-modal-1',route=>route.fulfill({json:{job,items:[{node_id:'fixture-a',name:'US A',subscription:'Example',state:'verified',ok:true,delay_ms:80,attempts:[{ok:true,status:'success',seconds:1.2,response:'hi'}]}]}}));
 await page.getByRole('link',{name:'测试任务',exact:true}).click();
 await expect(page.locator('table.tasks-table tbody tr.task-card')).toHaveCount(1);
 await page.getByRole('button',{name:'详情',exact:true}).click();
 const dialog=page.getByRole('dialog');
 await expect(dialog).toBeVisible();
 await expect(dialog.getByText('US A',{exact:true})).toBeVisible();
 await dialog.getByRole('button',{name:'关闭',exact:true}).click();
 await expect(dialog).toHaveCount(0);
});

test('subscriptions support viewing current YAML config and editing source settings',async({page})=>{
 const updates: Array<Record<string,unknown>>=[];
 await page.route('**/api/sources/1',async route=>{
  if(route.request().method()==='GET'){
   await route.fulfill({json:{id:1,name:'Example',url:'https://sub.example.test/link',exclude_pattern:'Expire',remote:true,count:2,updated_at:'2026-01-01T00:00:00Z',content:'proxies:\n  - name: US A\n    type: vless\n    server: 1.1.1.1\n    port: 443\n'}});
   return;
  }
  if(route.request().method()==='PUT'){
   updates.push(JSON.parse(route.request().postData()||'{}'));
   await route.fulfill({json:{ok:true}});
   return;
  }
  await route.continue();
 });
 await page.getByRole('link',{name:'订阅管理',exact:true}).click();
 await page.getByRole('button',{name:'配置与编辑 Example',exact:true}).click();
 const dialog=page.getByRole('dialog');
 await expect(dialog).toBeVisible();
 await expect(dialog.getByLabel('来源名称')).toHaveValue('Example');
 await expect(dialog.getByLabel('订阅链接')).toHaveValue('https://sub.example.test/link');

 // Switch to YAML config viewer tab
 await dialog.getByRole('button',{name:'当前节点配置 YAML',exact:true}).click();
 await expect(dialog.getByText('proxies:')).toBeVisible();
 await expect(dialog.getByText('https://sub.example.test/link')).toBeVisible();

 // Switch back to edit tab and save updated name + regex
 await dialog.getByRole('button',{name:'编辑订阅',exact:true}).click();
 await dialog.getByLabel('来源名称').fill('Renamed Airport');
 await dialog.getByLabel('排除节点名称（正则表达式，可选）').fill('Expire|Traffic');
 await dialog.getByRole('button',{name:'仅保存配置',exact:true}).click();
 await expect.poll(()=>updates.length).toBe(1);
 expect(updates[0]).toMatchObject({
  name:'Renamed Airport',
  url:'https://sub.example.test/link',
  exclude_pattern:'Expire|Traffic',
  refresh:false,
 });
});

test('AGY accounts page switches tabs cleanly and preserves queried model quota across tab switches',async({page})=>{
 const queried: string[]=[];
 const saved: Record<string,unknown>={};
 await page.route('**/api/slots/*/quota',async route=>{
  const name=new URL(route.request().url()).pathname.split('/')[3];
  if(route.request().method()==='GET'){
   await route.fulfill({json:saved[name]??null});
   return;
  }
  queried.push(name);
  const payload={
   name,
   email:'alice@example.com',
   plan_tier:'pro',
   checked_at:'2026-11-26T03:45:00Z',
   freshness:'unconfirmed',
   quota:{
    'gemini-3-pro':{remaining_fraction:0.85,reset_time:'2026-11-26T08:00:00Z',reset_in_seconds:7200},
    'claude-sonnet':{remaining_fraction:0.15,reset_time:'2026-11-26T06:00:00Z',reset_in_seconds:1800},
   },
  };
  saved[name]=payload;
  await route.fulfill({json:payload});
 });

 await page.getByRole('link',{name:'AGY 账号',exact:true}).click();
 await expect(page.getByRole('tab',{name:/账号与服务/})).toHaveAttribute('aria-selected','true');
 await expect(page.locator('#profiles-overview')).toBeVisible();
 await expect(page.locator('#profiles-quota')).toHaveCount(0);

 // Switch to Quota tab and query agy1
 await page.getByRole('tab',{name:/剩余额度/}).click();
 await expect(page.locator('#profiles-quota')).toBeVisible();
 await page.getByRole('button',{name:'查询额度',exact:true}).click();
 await expect.poll(()=>queried).toEqual(['agy1']);
 await expect(page.getByText('85%',{exact:true})).toBeVisible();
 await expect(page.getByText('15%',{exact:true})).toBeVisible();
 await expect(page.getByText('pro',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'重新查询',exact:true})).toBeVisible();

 // Switch away to Endpoints tab and back to Quota tab: cached result remains visible
 await page.getByRole('tab',{name:/端口分配/}).click();
 await expect(page.locator('#profiles-slots')).toBeVisible();
 await page.getByRole('tab',{name:/剩余额度/}).click();
 await expect(page.getByText('85%',{exact:true})).toBeVisible();

 // Settings page also switches cleanly across tabs while keeping form edits
 await page.getByRole('link',{name:'设置',exact:true}).click();
 await expect(page.getByRole('tab',{name:/多账号出口/})).toHaveAttribute('aria-selected','true');
 await page.getByRole('tab',{name:/运行环境/}).click();
 await expect(page.getByLabel('默认模型 ID')).toHaveValue('fixture');
 await page.getByLabel('默认模型 ID').fill('gemini-3-pro');
 await page.getByRole('tab',{name:/代理入口/}).click();
 await expect(page.getByLabel('代理端口')).toHaveValue('7900');
 await page.getByRole('tab',{name:/运行环境/}).click();
 await expect(page.getByLabel('默认模型 ID')).toHaveValue('gemini-3-pro');
});
