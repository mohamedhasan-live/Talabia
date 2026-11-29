'use strict';
/*
 * HRMS (1.7.421+): the section الموارد البشرية and its screens, against a stand-in server (the real server's rules are
 * tested in the database: see HRMS.md, tests). Checks that each screen draws from what the server returns, that the
 * file's tabs show and save through the right functions with the whole record (nothing cleared), that a state change
 * offers only the allowed steps, and that pay data is not shown when the server sends none.
 *   node tools/test-hrms.js
 */
const { runReal, check } = require('./real-app');
runReal(async (ev) => {
  const J = (x) => JSON.stringify(x);
  const r = JSON.parse(await ev(`(async function(){ accountsOn=function(){ return true }; S.desktop=true; var calls=window.__calls=[], payNone=false;
    var emps=[{id:"e1",est_id:"est-main",branch:"كانوليه النرجس",full_name:"أحمد علي",employee_no:"E1001",job_title:"كاشير",status:"active",hire_date:"2025-03-01",department_id:"d2",position_id:"p1",gender:"m",birth_date:"1995-04-02",address:"الرياض"},{id:"e2",est_id:"est-main",branch:"كانوليه الحمراء",full_name:"سارة محمد",status:"probation",hire_date:"2026-11-10",manager_id:"e1"},{id:"e3",est_id:"est-main",branch:"كانوليه الحمراء",full_name:"خالد",status:"archived"}];
    var org={departments:[{id:"d1",est_id:"est-main",kind:"administration",name:"العمليات"},{id:"d2",est_id:"est-main",kind:"department",name:"المبيعات",parent_id:"d1"}],positions:[{id:"p1",est_id:"est-main",title:"كاشير",department_id:"d2"}]};
    hrmRpc=function(fn,a){ calls.push([fn,a]); var R={platform_hr_list:emps,platform_hr_org:org,platform_hr_dashboard:{total:2,new_30:1,by_status:{active:1,probation:1,archived:1},by_branch:{"كانوليه الحمراء":1,"كانوليه النرجس":1},by_department:{},by_position:{},probation_ending:[],contracts_ending:[],ids_ending:[],payroll:null},
      platform_hr_file:{employee:emps[0],pay:window.__payNone?null:{basic:4000,housing:1000,transport:500},contracts:[],assignments:[],status_log:[],documents:[],reports:[]}}; return Promise.resolve({ok:true,data:R[fn]||{id:"e9"}}) };
    var out={};
    S.tab="hrdash"; render(); await __w(400); out.tiles=document.querySelectorAll("#view .hrTile").length; out.payCard=!!document.querySelector("#view .hrPayKpi");
    S.tab="hremps"; HRM.st=""; render(); await __w(300); out.rows=document.querySelectorAll("#view .hrRow").length;
    document.querySelector('#view .hrRow[data-hremp="e1"] td:nth-child(2)').click(); await __w(300); out.tabs=Array.prototype.map.call(document.querySelectorAll("#view .hrSec"),function(b){ return b.id.slice(4) }); out.ftabs=document.querySelectorAll("#view .hrFTab").length; out.shown=document.querySelectorAll("#view .hrSec:not([hidden])").length;
    document.querySelector('#view .hrFHero [data-hrfe="job"]').click(); await __w(200); out.forms=Array.prototype.map.call(document.querySelectorAll('#alModal .hrForm[data-part]'),function(f){ return f.dataset.part }); out.drawer=!!document.querySelector('#alModal.hrDrawer');
    document.querySelector('#alModal [data-hrfe2="personal"]').click(); await __w(100); calls.length=0; document.querySelector('#alModal .hrForm[data-part="personal"] .hrSave').click(); await __w(300);
    out.saveFns=calls.map(function(c){ return c[0] }); var prof=(calls.filter(function(c){ return c[0]==="platform_hr_profile_save" })[0]||[])[1]; out.kept=prof?prof.p_d.birth_date+"|"+prof.p_d.address+"|"+prof.p_d.gender:"";
    document.getElementById("hrStatusBtn").click(); await __w(200); out.next=Array.prototype.map.call(document.querySelectorAll('#alModal select[data-f="to"] option'),function(o){ return o.value }); alClose();
    window.__payNone=true; HRM.file={}; HRM.tab="over"; render(); await __w(300); out.tabsNoPay=Array.prototype.map.call(document.querySelectorAll("#view .hrSec"),function(b){ return b.id.slice(4) });
    HRM.emp=null; S.tab="hrorg"; render(); await __w(300); out.nodes=document.querySelectorAll("#view table.hrT tbody tr").length+"|"+(HRM.org&&HRM.org.positions||[]).length;
    return JSON.stringify(out) })()`));
  check('the dashboard draws its figures from the server (a figure of 0 is left out: total, working, new and on probation here), and no pay card when the server sends no pay figures', r.tiles === 4 && !r.payCard, J(r));
  check('the employees list hides the archived unless asked', r.rows === 2, J(r));
  check('the file: a read-only summary, pay when the server sends pay, one tab at a time; the job, personal and identity forms in a side drawer', ['sum','pay','contracts','docs','history'].every(k => r.tabs.indexOf(k) >= 0) && r.tabs.indexOf('personal') < 0 && r.ftabs >= 5 && r.shown < r.tabs.length && J(r.forms) === J(['job','personal','official']) && r.drawer, J(r));
  check('saving a tab sends the base record and the whole profile, keeping what other tabs hold', r.saveFns[0] === 'platform_hr_upsert' && r.saveFns.indexOf('platform_hr_profile_save') > 0 && r.kept === '1995-04-02|الرياض|m', J(r));
  check('a state change offers only the allowed steps from نشط', J(r.next) === J(['on_leave','suspended','resigned','terminated']), J(r.next));
  check('no pay tab when the server sends no pay', r.tabsNoPay.indexOf('pay') < 0, J(r.tabsNoPay));
  // 1.7.473 (owner edit 9): the departments are in الأقسام والمجموعات; this screen is المسميات الوظيفية, a line per title
  check('المسميات الوظيفية lists every title, a line each', /^(\d+)\|\1$/.test(r.nodes) && r.nodes !== '0|0', J(r));
  // phase 3: attendance and the weekly schedule (stand-in server)
  const a = JSON.parse(await ev(`(async function(){ var calls=window.__calls; var day=ymd(today());
    var att={days:[{employee_id:"e1",work_date:day,branch:"كانوليه النرجس",state:"late",scheduled_min:420,worked_min:495,late_min:25,early_min:0,overtime_min:75,short_min:0,first_in:new Date().toISOString(),last_out:null,flags:[],approved:false},{employee_id:"e2",work_date:day,branch:"كانوليه الحمراء",state:"incomplete",scheduled_min:420,worked_min:0,flags:["missing_out"],approved:false}],schedules:[{employee_id:"e1",work_date:day,shift_id:"s1",off:false,start_at:new Date().toISOString(),end_at:new Date().toISOString(),break_minutes:60}],punches:[]};
    var keep=hrmRpc; hrmRpc=function(fn,a){ calls.push([fn,a]); if(fn==="platform_hr_shifts") return Promise.resolve({ok:true,data:{shifts:[{id:"s1",name:"صباحي",start_time:"09:00:00",end_time:"17:00:00",break_minutes:60},{id:"s2",name:"ليلي",start_time:"22:00:00",end_time:"06:00:00",break_minutes:30}],holidays:[]}});
      if(fn==="platform_hr_attendance") return Promise.resolve({ok:true,data:att}); if(fn==="platform_hr_schedule_set") return Promise.resolve({ok:true,data:{set:a.p_rows.length-1,refused:[{row:a.p_rows[0],why:"تتعارض مع وردية يوم مجاور"}]}}); return keep(fn,a) };
    var out={}; HRA.from=HRA.to=day; HRA.data=null; S.tab="hratt"; render(); await __w(400);
    out.rows=document.querySelectorAll("#view .hraRow").length; out.states=Array.prototype.map.call(document.querySelectorAll("#view .hraRow .alPill"),function(p){ return p.textContent.trim() });
    document.querySelectorAll("#view .hraSel")[0].click(); calls.length=0; document.getElementById("hraAppr").click(); await __w(200); out.appr=calls.filter(function(c){ return c[0]==="platform_hr_att_approve" }).map(function(c){ return c[1].p_rows.length+"|"+c[1].p_approve });
    S.tab="hrsched"; HRA.sch=null; render(); await __w(400); out.shifts=document.querySelectorAll("#view .hraShift").length; out.cells=document.querySelectorAll("#view .hraCell").length;
    var c=document.querySelector('#view .hraCell'); c.value="s2"; c.dispatchEvent(new Event("change",{bubbles:true})); await __w(100); var c2=document.querySelectorAll('#view .hraCell')[1]; c2.value="off"; c2.dispatchEvent(new Event("change",{bubbles:true})); await __w(100);
    calls.length=0; document.getElementById("hraSave").click(); await __w(900); var sc=calls.filter(function(x){ return x[0]==="platform_hr_schedule_set" })[0]; out.sent=sc?sc[1].p_rows.map(function(r){ return r.shift_id||(r.off?"off":"clear") }):[]; out.kept=Object.keys(HRA.edits).length; out.note=!!document.querySelector("#view .fitNote");
    hrmRpc=keep; return JSON.stringify(out) })()`));
  check('attendance: one row per day from the server, with its state', a.rows === 2 && a.states.join(',') === 'متأخر,تسجيل ناقص', J(a));
  check('attendance: approving the selected days sends them', a.appr[0] === '1|true', J(a.appr));
  check('schedule: the shifts and a cell per employee and day', a.shifts === 2 && a.cells === 14, J(a));
  check('schedule: the changed cells are sent; a refused one stays to fix and is named', J(a.sent) === J(['s2','off']) && a.kept === 1 && a.note, J(a));
  // phase 4: requests, leave balances, settings (stand-in server)
  const q = JSON.parse(await ev(`(async function(){ var calls=[]; var keep=hrmRpc;
    var reqs=[{id:"r1",no:7,kind:"leave",employee_id:"e2",employee:"سارة محمد",branch:"كانوليه الحمراء",status:"pending",step:1,steps:[{who:"manager"},{who:"hr"}],payload:{type_name:"سنوية",from:"2026-12-01",to:"2026-12-03",days:3},submitted_at:"2026-11-22T08:00:00Z",can_decide:true,overdue:true,trail:[{who:"employee",decision:"submitted",at:"2026-11-22T08:00:00Z"},{who:"manager",decision:"skipped",note:"لا مدير مباشر بحساب",at:"2026-11-22T08:00:00Z"}]}];
    hrmRpc=function(fn,a){ calls.push([fn,a]); var R={platform_hr_requests:reqs,platform_hr_leave_types:[{id:"t1",name:"سنوية",paid:true,pay_pct:100,annual_days:21,uses_balance:true,source_note:"نظام العمل"}],platform_hr_balances:[{employee_id:"e1",type_id:"t1",opening:21,adjust:0,taken:3,balance:18}],platform_hr_flows:[{kind:"leave",name:"الإجازات",steps:[{who:"manager"},{who:"hr"}],escalate_days:3}],
      platform_hr_shifts:{shifts:[],holidays:[{day:"2026-12-02",name:"اليوم الوطني"}],settings:[]},platform_hr_request_decide:{status:"approved"}}; return R[fn]!==undefined?Promise.resolve({ok:true,data:R[fn]}):keep(fn,a) };
    HRQ.list={}; HRQ.types=null; HRQ.bal=null; HRQ.flows=null; HRA.shifts=null; var out={};
    HRQ.view="todo"; S.tab="hrreq"; render(); await __w(400); out.rows=document.querySelectorAll("#view .hrInboxI").length; out.late=!!document.querySelector("#view .hrqLate"); out.btns=document.querySelectorAll("#view .hrqDo").length;
    calls.length=0; document.querySelector('#view .hrqDo[data-d="approved"]').click(); await __w(300); out.decide=calls.filter(function(c){ return c[0]==="platform_hr_request_decide" }).map(function(c){ return c[1].p_decision });
    var kp=window.prompt; window.prompt=function(){ return "" }; calls.length=0; HRQ.list={}; render(); await __w(300); document.querySelector('#view .hrqDo[data-d="rejected"]').click(); await __w(200); out.rejectNoReason=calls.filter(function(c){ return c[0]==="platform_hr_request_decide" }).length; window.prompt=kp;
    S.tab="hrleave"; render(); await __w(400); out.bal=(document.querySelector("#view .hrT tbody td b.num")||{}).textContent;
    S.tab="hrset"; render(); await __w(400); out.setCards=document.querySelectorAll("#view .card").length; out.flowTxt=(document.querySelectorAll("#view .hrT")[1]||{}).textContent;
    hrmRpc=keep; return JSON.stringify(out) })()`));
  check('requests: the waiting request shows with its overdue mark and its three decisions', q.rows === 1 && q.late && q.btns === 3, J(q));
  check('requests: approving sends the decision; rejecting without a reason sends nothing', J(q.decide) === J(['approved']) && q.rejectNoReason === 0, J(q));
  check('leave: the balance table shows the ledger balance', q.bal === '18', J(q));
  check('settings: leave types, flows, attendance rules and holidays', q.setCards >= 4 && /المدير المباشر ← الموارد البشرية/.test(q.flowTxt), J(q));
  // phase 5: payroll runs, lines, one-off items, advances (stand-in server)
  const p = JSON.parse(await ev(`(async function(){ var calls=[]; var keep=hrmRpc, kc=window.confirm; window.confirm=function(){ return true };
    var run={id:"run1",no:3,est_id:"est-main",period:"2026-11",branch:null,status:"draft",totals:{employees:1,earnings:8450,deductions:533.33,net:7916.67,no_pay_data:2}};
    var line={id:"l1",employee:"أحمد علي",employee_no:"E1001",branch:"كانوليه النرجس",basic:6000,earnings:8450,deductions:533.33,net:7916.67,pay_method:"bank",iban:"SA00",bank:"بنك",items:[{kind:"earning",code:"basic",label:"الراتب الأساسي",amount:6000},{kind:"earning",code:"overtime",label:"عمل إضافي 4 ساعة",amount:150,basis:"أجر الساعة 25 × 1.5"},{kind:"deduction",code:"absence",label:"غياب 1 يوم",amount:200},{kind:"deduction",code:"advance",label:"قسط سلفة",amount:333.33}],inputs:{notes:[]}};
    hrmRpc=function(fn,a){ calls.push([fn,a]); var R={platform_hr_payroll_runs:[run,{id:"run0",no:2,period:"2026-10",status:"cancelled",totals:{}}],platform_hr_payroll_lines:{run:run,lines:[line]},platform_hr_payroll_compute:run,platform_hr_payroll_step:null,
      platform_hr_pay_board:{adjustments:[{id:"a1",employee:"أحمد علي",period:"2026-11",kind:"deduction",label:"جزاء تأخير",amount:50,reason:"لائحة",status:"pending"}],advances:[{id:"v1",employee:"أحمد علي",kind:"advance",amount:1000,installments:3,paid:333.33,left:666.67,next:"2027-01",status:"active"}],rules:[{key:"overtime",country:"SA",value:{factor:1.5},source:"نظام العمل",valid_from:"2026-01-01",verified:false}]},platform_hr_adjust_decide:null}; return fn in R?Promise.resolve({ok:true,data:R[fn]}):keep(fn,a) };
    hrpReset(); HRP.run=null; HRP.tab="runs"; var out={}; S.tab="hrpay"; render(); await __w(400);
    out.runs=document.querySelectorAll("#view .hrpRow").length; document.querySelector("#view .hrpRow").click(); await __w(400);
    out.lines=document.querySelectorAll("#view .hrpSlip").length; out.net=(document.querySelector("#view .hrKpis div:nth-child(3) b")||{}).textContent;
    var pr=null, kd=window.desktop&&window.desktop.docOut; hrpPrint=(function(o){ return function(h){ pr=h } })(hrpPrint); document.querySelector("#view .hrpSlip").click(); await __w(100); out.slip=pr&&/صافي الراتب/.test(pr)&&/أجر الساعة 25/.test(pr)&&/قسط سلفة/.test(pr);
    calls.length=0; document.querySelector('#view [data-hrps="approve"]').click(); await __w(300); out.step=calls.filter(function(c){ return c[0]==="platform_hr_payroll_step" }).map(function(c){ return c[1].p_run+"|"+c[1].p_action });
    HRP.tab="adj"; HRP.run=null; render(); await __w(400); out.adj=document.querySelectorAll("#view .hrpAdjD").length; calls.length=0; document.querySelector('#view .hrpAdjD[data-a="1"]').click(); await __w(300); out.dec=calls.filter(function(c){ return c[0]==="platform_hr_adjust_decide" }).map(function(c){ return c[1].p_id+"|"+c[1].p_approve });
    HRP.tab="adv"; render(); await __w(300); out.adv=(document.querySelector("#view .hrT tbody tr")||{}).textContent; out.settle=document.querySelectorAll("#view .hrpSettle").length;
    HRP.tab="rules"; render(); await __w(300); out.rule=/غير موثقة/.test((document.querySelector("#view .hrT")||{}).textContent);
    window.confirm=kc; hrmRpc=keep; return JSON.stringify(out) })()`));
  check('payroll: cancelled runs are hidden; a run opens its lines and totals from the server', p.runs === 1 && p.lines === 1 && /7,?916/.test(p.net), J(p));
  check('payroll: the payslip shows every item with its basis and the net', p.slip === true, J(p));
  check('payroll: approving sends the run and the step', J(p.step) === J(['run1|approve']), J(p));
  check('payroll: a pending item waits for approval and approving sends it', p.adj === 2 && J(p.dec) === J(['a1|true']), J(p));
  check('payroll: advances show paid and left with early settlement; unverified rules are marked', /666/.test(p.adv) && p.settle === 1 && p.rule, J(p));
  // phase 6: assets, cases, offboarding (stand-in server)
  const x = JSON.parse(await ev(`(async function(){ var calls=[]; var keep=hrmRpc, kc=window.confirm, kp=window.prompt; window.confirm=function(){ return true }; window.prompt=function(){ return "" };
    var off={id:"o1",employee:"أحمد علي",employee_no:"E1001",branch:"كانوليه النرجس",reason:"resignation",last_day:"2026-11-22",status:"open",open_custody:1,open_advances:0,pay_hidden:false,
      checklist:[{key:"custody",label:"استلام كل العهد",done:false},{key:"attendance",label:"اعتماد الحضور",done:true},{key:"interview",label:"مقابلة",optional:true,done:false}],
      settlement:{years:7.01,service_days:2558,start:"2019-11-22",wage:8000,share:0.6667,award:24044.94,leave_days:0,leave_pay:0,advances_owed:0,net:24044.94,notes:["القاعدة غير موثقة مع النص الرسمي: المبلغ تقدير يراجع"]}};
    hrmRpc=function(fn,a){ calls.push([fn,a]); var R={platform_hr_assets:[{id:"a1",name:"لابتوب",category:"device",status:"assigned",holder:{employee:"أحمد علي",given_on:"2026-11-01"},history:[{employee:"أحمد علي",given_on:"2026-11-01"}]},{id:"a2",name:"جوال",category:"phone",status:"available",history:[]}],
      platform_hr_cases:[{id:"c1",no:4,employee:"أحمد علي",kind:"violation",title:"تأخير",occurred_on:"2026-11-20",status:"open",mine:false},{id:"c2",no:5,employee:"أحمد علي",kind:"reward",title:"أفضل موظف",status:"decided",decision:"مكافأة",amount:300,adjustment_id:"j1",adjustment_status:"pending"}],
      platform_hr_offboarding:[off],platform_hr_offboard_check:null,platform_hr_custody:null,platform_hr_offboard_step:null}; return fn in R?Promise.resolve({ok:true,data:R[fn]}):keep(fn,a) };
    hrxReset(); HRX.oSel=null; var out={};
    S.tab="hrassets"; render(); await __w(400); out.give=document.querySelectorAll("#view .hrxGive").length; out.back=document.querySelectorAll("#view .hrxBack").length;
    document.querySelector("#view .hrxBack").click(); await __w(100); document.querySelector('#alModal select[data-f="state"]').value="damaged"; calls.length=0; document.querySelector("#alModal #hrxRF button[type=submit]").click(); await __w(200); out.noNote=!document.querySelector("#alModal .plErr").hidden&&!calls.some(function(c){ return c[0]==="platform_hr_custody" }); alClose();
    S.tab="hrcases"; render(); await __w(400); out.dec=document.querySelectorAll("#view .hrxDec").length; out.pend=/بانتظار اعتماد الرواتب/.test(document.querySelector("#view .hrT").textContent);
    S.tab="hroff"; render(); await __w(400); out.rows=document.querySelectorAll("#view .hrxORow").length; document.querySelector("#view .hrxORow").click(); await __w(300);
    out.ck=document.querySelectorAll("#view .hrxCkB").length; out.late=/1 عهدة مع الموظف/.test(document.querySelector("#view .hrxCk").textContent); out.net=/24,044\\.94/.test(document.querySelector("#view").textContent); out.note=/تقدير يراجع/.test(document.querySelector("#view").textContent);
    calls.length=0; document.querySelector('#view .hrxCkB[data-k="custody"]').click(); await __w(200); out.check=calls.filter(function(c){ return c[0]==="platform_hr_offboard_check" }).map(function(c){ return c[1].p_key+"|"+c[1].p_done });
    calls.length=0; document.querySelector('#view [data-hrxo="approve"]').click(); await __w(200); out.step=calls.filter(function(c){ return c[0]==="platform_hr_offboard_step" }).map(function(c){ return c[1].p_id+"|"+c[1].p_action });
    window.confirm=kc; window.prompt=kp; hrmRpc=keep; HRX.oSel=null; return JSON.stringify(out) })()`));
  check('assets: give on the free one, take back on the held one; a damaged return without a note sends nothing', x.give === 1 && x.back === 1 && x.noNote, J(x));
  check('cases: an open case offers a decision; a decided amount shows waiting for payroll approval', x.dec === 1 && x.pend, J(x));
  check('offboarding: the checklist, what is still open, the settlement and its estimate note', x.rows === 1 && x.ck === 3 && x.late && x.net && x.note, J(x));
  check('offboarding: ticking and approving send the right calls', J(x.check) === J(['custody|true']) && J(x.step) === J(['o1|approve']), J(x));
  // phase 7: recruitment, performance, training (stand-in server)
  const y = JSON.parse(await ev(`(async function(){ var calls=[]; var keep=hrmRpc, kc=window.confirm, kp=window.prompt; window.confirm=function(){ return true };
    hrmRpc=function(fn,a){ calls.push([fn,a]); var R={platform_hr_jobs:[{id:"j1",title:"كاشير",branch:"كانوليه النرجس",openings:1,status:"open",stages:{applied:2,offer:1,rejected:1}}],
      platform_hr_candidates:[{id:"k1",full_name:"مرشح أ",stage:"applied",events:[]},{id:"k2",full_name:"مرشح ب",stage:"offer",rating:4,events:[{kind:"stage",to_stage:"offer",at:"2026-11-20T10:00:00Z"}]},{id:"k3",full_name:"مرشح ج",stage:"rejected",events:[]}],
      platform_hr_cycles:[{id:"y1",name:"نصف سنوي",period_from:"2026-07-01",period_to:"2026-12-31",scale_max:5,criteria:["الالتزام","الجودة"],status:"open",counts:{pending:1,reviewed:1},avg:4}],
      platform_hr_reviews:{cycle:{id:"y1",status:"open",scale_max:5,criteria:["الالتزام","الجودة"]},reviews:[{id:"r1",employee_id:"e1",employee:"أحمد علي",status:"self_done",self_scores:{"الالتزام":4,"الجودة":4},mine:false,goals:[{title:"متوسط الفاتورة",target:45,actual:41}]},{id:"r2",employee_id:"e9",employee:"أنا",status:"reviewed",score:4.5,mine:true,goals:[]}]},
      platform_hr_trainings:[{id:"t1",title:"سلامة الغذاء",kind:"internal",skill:"سلامة الغذاء",status:"running",enrolled:[{employee_id:"e1",employee:"أحمد علي",status:"enrolled"}]}],
      platform_hr_skills:{skills:[{employee_id:"e1",employee:"أحمد علي",skill:"سلامة الغذاء",level:2}],required:[],expiring:[{employee:"أحمد علي",training:"سلامة الغذاء",expires_on:"2026-12-30"}]},
      platform_hr_candidate_move:null,platform_hr_candidate_hire:{employee_id:"e7"},platform_hr_review_save:{score:4},platform_hr_enrol:{done:1,refused:[]}}; return fn in R?Promise.resolve({ok:true,data:R[fn]}):keep(fn,a) };
    hrtReset(); HRT.job=null; HRT.cyc=null; HRT.tr=null; HRT.ttab="list"; var out={};
    S.tab="hrrecruit"; render(); await __w(400); out.jobs=document.querySelectorAll("#view .hrtJob").length; document.querySelector("#view .hrtJob").click(); await __w(400);
    out.cols=document.querySelectorAll("#view .hrtCol").length; out.cards=Array.prototype.map.call(document.querySelectorAll("#view .hrtCol"),function(c){ return c.querySelectorAll(".hrtCand").length }).join(",");
    document.querySelector('#view .hrtCand[data-id="k2"]').click(); await __w(100); out.hireBtn=!!document.querySelector("#alModal [data-hrthire]");
    window.prompt=function(){ return "" }; calls.length=0; document.querySelector('#alModal [data-hrtmv="rejected"]').click(); await __w(100); out.rejectNoReason=calls.filter(function(c){ return c[0]==="platform_hr_candidate_move" }).length;
    window.prompt=function(){ return "2026-12-01" }; calls.length=0; document.querySelector("#alModal [data-hrthire]").click(); await __w(200); out.hire=calls.filter(function(c){ return c[0]==="platform_hr_candidate_hire" }).map(function(c){ return c[1].p_id+"|"+c[1].p_start }); alClose();
    S.tab="hrperf"; HRT.job=null; render(); await __w(400); out.cycles=document.querySelectorAll("#view .hrtCyRow").length; document.querySelector("#view .hrtCyRow").click(); await __w(400);
    out.mgrBtn=document.querySelectorAll('#view [data-hrtrv="mgr"]').length; out.ackBtn=document.querySelectorAll('#view [data-hrtrv="ack"]').length; out.goal=/41 \\/ 45/.test(document.querySelector("#view .hrT").textContent);
    document.querySelector('#view [data-hrtrv="mgr"]').click(); await __w(100); calls.length=0; document.querySelector("#alModal #hrtRF button[type=submit]").click(); await __w(100); out.partial=calls.length===0&&!document.querySelector("#alModal .plErr").hidden;
    Array.prototype.forEach.call(document.querySelectorAll("#alModal [data-crit]"),function(s){ s.value="4" }); document.querySelector("#alModal #hrtRF button[type=submit]").click(); await __w(200); var rs=calls.filter(function(c){ return c[0]==="platform_hr_review_save" })[0]; out.scores=rs?J(rs[1].p_scores):"";
    S.tab="hrtrain"; HRT.cyc=null; render(); await __w(400); out.trains=document.querySelectorAll("#view .hrtTRow").length; document.querySelector("#view .hrtTRow").click(); await __w(300);
    window.prompt=function(){ return "88" }; calls.length=0; document.querySelector('#view [data-hrten="complete"]').click(); await __w(200); var en=calls.filter(function(c){ return c[0]==="platform_hr_enrol" })[0]; out.enrol=en?en[1].p_action+"|"+en[1].p_score+"|"+en[1].p_employees.join(","):"";
    HRT.tr=null; HRT.ttab="skills"; render(); await __w(400); out.matrix=(document.querySelector("#view .hrtLv")||{}).textContent; out.exp=/30\\/12\\/2026|2026-12-30/.test(document.querySelector("#view").textContent);
    function J(o){ return JSON.stringify(o) } window.confirm=kc; window.prompt=kp; hrmRpc=keep; HRT.ttab="list"; return JSON.stringify(out) })()`));
  check('recruitment: jobs, then a board of six stages with each candidate in its column', y.jobs === 1 && y.cols === 6 && y.cards === '1,0,0,1,0,1', J(y));
  check('recruitment: hiring is offered at the offer stage and sends the start date; rejecting without a reason sends nothing', y.hireBtn && y.rejectNoReason === 0 && J(y.hire) === J(['k2|2026-12-01']), J(y));
  check('performance: a manager rates others, the employee acknowledges his own; goals show actual against target', y.cycles === 1 && y.mgrBtn === 1 && y.ackBtn === 1 && y.goal, J(y));
  check('performance: a partial rating sends nothing; a full one sends every criterion', y.partial && y.scores === J({'الالتزام':4,'الجودة':4}), J(y));
  check('training: completing sends the action, score and employee; the skills matrix and expiring certificates show', y.trains === 1 && y.enrol === 'complete|88|e1' && y.matrix === '2' && y.exp, J(y));
  // phase 8: my page, my team, alerts, reports, audit, employees import (stand-in server)
  const z = JSON.parse(await ev(`(async function(){ var calls=[]; var keep=hrmRpc;
    var me={linked:true,employee:{full_name:"أحمد علي",status:"active",branch:"كانوليه النرجس",job_title:"كاشير",manager:"سارة"},balances:[{type:"سنوية",balance:18}],requests:[{no:3,kind:"leave",status:"pending",payload:{type_name:"سنوية",from:"2026-12-01",to:"2026-12-03"}}],
      payslips:[{run:{period:"2026-10",status:"paid"},line:{employee:"أحمد علي",net:7916.67,earnings:8450,deductions:533.33,items:[{kind:"earning",label:"الراتب الأساسي",amount:6000}]}}],custody:[{name:"لابتوب",code:"L1",given_on:"2026-11-01"}],cases:[],reviews:[],trainings:[],days:[{date:"2026-11-21",state:"late",late:12,worked:470}]};
    hrmRpc=function(fn,a){ calls.push([fn,a]); var R={platform_hr_me:me,platform_hr_team:{linked:true,team:[{id:"e2",full_name:"سارة محمد",branch:"كانوليه الحمراء",status:"probation",probation_end:"2026-12-01",today:{state:"present"}}],pending:[{no:9,kind:"advance",employee:"سارة محمد",payload:{}}],reviews:[]},
      platform_hr_alerts:[{kind:"paper",level:"low",employee:"سارة",employee_id:"e2",what:"الجواز",date:"2026-12-30"},{kind:"request",level:"high",employee:"أحمد",employee_id:"e1",what:"طلب رقم 3 متأخر في الاعتماد",date:"2026-11-15"}],
      platform_hr_report:[{branch:"كانوليه النرجس",department:"-",status:"active",count:4}],platform_hr_audit:[{at:"2026-11-22T08:00:00Z",actor:"المالك",action:"payroll_approve",entity:"payroll_run",details:{net:1000}}],platform_hr_upsert:{id:"n1"}}; return fn in R?Promise.resolve({ok:true,data:R[fn]}):keep(fn,a) };
    hrvReset(); var out={};
    S.tab="hrme"; render(); await __w(400); out.cards=document.querySelectorAll("#view .hrvCard").length; out.bal=/18/.test(document.querySelector("#view .hrvCard").textContent);
    var pr=null, kpr=hrpPrint; hrpPrint=function(h){ pr=h }; document.querySelector("#view .hrvSlip").click(); await __w(50); hrpPrint=kpr; out.slip=!!pr&&/7,916\\.67/.test(pr);
    S.tab="hrteam"; render(); await __w(400); out.team=document.querySelectorAll("#view .hrT:not(.hrtWk) tbody tr").length; out.pending=/بانتظار قرارك \\(1\\)/.test(document.querySelector("#view").textContent);
    HRAL.scope="all"; HRAL.tile=""; S.tab="hralerts"; render(); await __w(400); out.first=(document.querySelector("#view .hralT tbody tr")||{}).textContent;   /* 1.7.489: the alerts board */
    S.tab="hrreports"; HRV.rk="headcount"; render(); await __w(400); out.rep=(document.querySelector("#view .hrT tbody td:nth-child(4)")||{}).textContent; var rc=calls.filter(function(c){ return c[0]==="platform_hr_report" })[0]; out.repArgs=rc?rc[1].p_kind+"|"+!!rc[1].p_from+"|"+!!rc[1].p_to:"";
    S.tab="hraudit"; render(); await __w(400); out.audit=/اعتماد مسيرة/.test(document.querySelector("#view .hrT").textContent);
    HRM.emps=[{id:"e1",full_name:"أحمد علي",branch:"كانوليه النرجس",status:"active"}]; var P=hrvParse([["الاسم","الفرع","المسمى","تاريخ المباشرة"],["خالد","كانوليه النرجس","كاشير","2026-12-01"],["أحمد علي","كانوليه النرجس","",""],["سعيد","فرع مجهول","",""],["خالد","كانوليه النرجس","",""],["","","",""]]);
    out.imp=P.rows.map(function(r){ return r.errs.length?r.errs.join("+"):"ok" });
    HRV.imp=P; S.tab="hremps"; render(); await __w(200); hrvImportWin(); hrvPrev(); calls.length=0; document.getElementById("hrvDoImp").click(); await __w(400); out.ups=calls.filter(function(c){ return c[0]==="platform_hr_upsert" }).map(function(c){ return c[1].p_emp.full_name+"|"+c[1].p_emp.status });
    hrmRpc=function(fn,a){ if(fn==="platform_hr_insights") return Promise.resolve({ok:true,data:[{kind:"setup",seen:"7 موظف بلا مدير مباشر",why:"س",do:"حدد المدير",tab:"hremps"},{kind:"attendance",employee:"سارة",employee_id:"e2",seen:"تأخر 5 مرات",why:"نمط",do:"راجع الوردية",tab:"hratt"}]}); if(fn==="platform_hr_alerts") return Promise.resolve({ok:true,data:[]}); return keep(fn,a) };
    hrvReset(); HRAL.insOpen=true; S.tab="hralerts"; render(); await __w(400); out.ins=document.querySelectorAll("#view .hrvInsI").length; out.insOpen=document.querySelectorAll("#view .hrvInsI [data-gotab]").length;
    hrmRpc=keep; HRM.emps=null; return JSON.stringify(out) })()`));
  check('suggestions: each shows what was seen, why and what to do, with a link to the screen, and nothing is sent', z.ins === 2 && z.insOpen === 2, J(z));
  // 1.7.429: complete files in one table (stand-in server)
  const w = JSON.parse(await ev(`(async function(){ var calls=[]; var keep=hrmRpc;
    hrmRpc=function(fn,a){ calls.push([fn,a]); if(fn==="platform_hr_gaps") return Promise.resolve({ok:true,data:[{id:"e1",full_name:"أحمد",branch:"ب1",manager_id:null,start_date:"2025-01-01",basic:null,housing:null,transport:null},{id:"e2",full_name:"سارة",branch:"ب1",manager_id:"e1",start_date:"2025-02-01",basic:5000,housing:1000,transport:300}]});
      if(fn==="platform_hr_quick_fill") return Promise.resolve({ok:true,data:{saved:1,refused:[]}}); return keep(fn,a) };
    HRF.rows=null; HRF.ed={}; HRF.only=true; HRF.refused=[]; var out={}; S.tab="hrfill"; render(); await __w(400);
    out.rows=document.querySelectorAll("#view .hrfT tbody tr").length; out.btnOff=document.getElementById("hrfSave").disabled;
    var set=function(k,v){ var el=document.querySelector('#view tr[data-id="e1"] .hrfIn[data-k="'+k+'"]'); el.value=v; el.dispatchEvent(new Event("change",{bubbles:true})) };
    set("manager_id","e2"); await __w(50); set("basic","4500"); await __w(50); set("start_date","2025-01-01"); await __w(50);
    calls.length=0; document.getElementById("hrfSave").click(); await __w(300); var q=calls.filter(function(c){ return c[0]==="platform_hr_quick_fill" })[0]; out.sent=q?JSON.stringify(q[1].p_rows):"";
    hrmRpc=keep; return JSON.stringify(out) })()`));
  check('complete files: only rows with gaps by default; only the changed fields are sent', w.rows === 1 && w.btnOff && w.sent === JSON.stringify([{id:'e1',manager_id:'e2',basic:'4500'}]), J(w));
  // 1.7.430: contracts (stand-in server)
  const k = JSON.parse(await ev(`(async function(){ var calls=[]; var keep=hrmRpc, kc=window.confirm, kp=window.prompt; window.confirm=function(){ return true }; window.prompt=function(){ return "" };
    hrmRpc=function(fn,a){ calls.push([fn,a]); var R={platform_hr_contracts:[{id:"c1",employee:"أحمد",nationality:"سعودي",branch:"ب1",contract_no:"C-2026-0001",contract_type:"fixed",start_date:"2026-01-01",end_date:"2026-12-31",state:"active",status:"active",days_left:39,salary:5000,version:1,job_title:"كاشير",hours_week:48,probation_days:90},{id:"c2",employee:"سارة",contract_no:"C-2026-0002",start_date:"2026-02-01",state:"draft",status:"draft",version:1}],
      platform_hr_templates:[{id:"t1",name:"قالبنا",active:true,body:"العقد {{رقم_العقد}} للموظف {{الاسم}} براتب {{الراتب}} و{{حقل_مجهول}}"}],platform_hr_contract_step:{}}; return fn in R?Promise.resolve({ok:true,data:R[fn]}):keep(fn,a) };
    hrcReset(); HRC.tab="list"; HRC.st=""; var out={}; S.tab="hrcontracts"; render(); await __w(400);
    out.rows=document.querySelectorAll("#view .hrT tbody tr").length; var sc=document.querySelector('#view [data-hrcst="soon"]'); out.soon=!!sc&&/تنتهي قريبا/.test(sc.textContent)&&sc.querySelector("b").textContent==="1"; out.soonT=sc?sc.textContent:"";
    out.draftBtns=document.querySelectorAll('#view [data-hrcs="activate"]').length; out.renew=document.querySelectorAll('#view [data-hrcs="renew"]').length;
    calls.length=0; document.querySelector('#view [data-hrcs="end"]').click(); await __w(100); out.endNoReason=calls.filter(function(c){ return c[0]==="platform_hr_contract_step" }).length;
    var pr=null, kpr=hrpPrint; hrpPrint=function(h){ pr=h }; document.querySelector('#view .hrcPr[data-id="c1"]').click(); await __w(50); hrpPrint=kpr; out.print=pr&&/C-2026-0001/.test(pr)&&/أحمد/.test(pr)&&/5,000\\.00/.test(pr)&&/\\{\\{حقل_مجهول\\}\\}/.test(pr);
    calls.length=0; document.querySelector('#view [data-hrcs="renew"]').click(); await __w(200); out.step=calls.filter(function(c){ return c[0]==="platform_hr_contract_step" }).map(function(c){ return c[1].p_id+"|"+c[1].p_action });
    window.confirm=kc; window.prompt=kp; hrmRpc=keep; return JSON.stringify(out) })()`));
  check('contracts: list, ending soon count, activate on drafts, renew on running; ending without a reason sends nothing', k.rows === 2 && k.soon && k.draftBtns === 1 && k.renew === 1 && k.endNoReason === 0, J(k));
  check('contracts: printing fills the template fields (unknown ones left visible) and renewing sends the step', k.print === true && J(k.step) === J(['c1|renew']), J(k));
  // 1.7.431: employee documents over the existing store (stand-in server)
  const dd = JSON.parse(await ev(`(async function(){ var calls=[]; var keep=hrmRpc; var D=function(n){ var x=new Date(); x.setDate(x.getDate()+n); return ymd(x) };
    hrmRpc=function(fn,a){ calls.push([fn,a]); var R={platform_doc_list:[{id:"d1",employee_id:"e1",type_id:"t1",type_name:"الإقامة",ref_no:"2345",expiry_date:D(-3),files:[],version:1,status:"active",renewal_date:"2025-01-01"},{id:"d2",employee_id:"e1",type_id:"t2",type_name:"الجواز",expiry_date:D(20),files:[{id:"f"}],version:2,status:"active"},{id:"d3",employee_id:"e2",type_id:"t1",type_name:"الإقامة",expiry_date:D(200),files:[],version:1,status:"active"}],
      platform_doc_types:[{id:"t1",scope:"employee",name:"الإقامة"},{id:"t2",scope:"employee",name:"الجواز"},{id:"t9",scope:"establishment",name:"السجل التجاري"}],platform_doc_upsert:{id:"d1"},platform_doc_renew:{id:"d1"},platform_hr_list:[{id:"e1",full_name:"أحمد",status:"active"},{id:"e2",full_name:"سارة",status:"active"}]}; return fn in R?Promise.resolve({ok:true,data:R[fn]}):keep(fn,a) };
    hrdReset(); HRD.types=null; HRD.f=""; HRD.emp=""; HRM.emps=null; var out={}; S.tab="hrdocs"; render(); await __w(400);
    out.rows=document.querySelectorAll("#view .hrT tbody tr").length; out.chips=Array.prototype.map.call(document.querySelectorAll("#view [data-hrdf] b"),function(b){ return b.textContent }).join(",");
    document.querySelector('#view .hrdEd[data-id="d1"]').click(); await __w(100); out.types=document.querySelectorAll('#alModal select[data-f="type_id"] option').length;
    calls.length=0; document.querySelector("#alModal #hrdF button[type=submit]").click(); await __w(200); var u=calls.filter(function(c){ return c[0]==="platform_doc_upsert" })[0]; out.up=u?(u[1].p_d.id+"|"+u[1].p_d.owner_kind+"|"+u[1].p_d.renewal_date+"|"+J(u[1].p_d.alert_days)):"";
    document.querySelector('#view .hrdRen[data-id="d1"]').click(); await __w(100); calls.length=0; document.querySelector("#alModal #hrdRF button[type=submit]").click(); await __w(100); out.renNoDate=calls.length===0&&!document.querySelector("#alModal .plErr").hidden; alClose();
    function J(o){ return JSON.stringify(o) } hrmRpc=keep; HRM.emps=null; return JSON.stringify(out) })()`));
  check('documents: all employee documents, counts for expired / ending soon (60 days) / without a file; only employee types offered', dd.rows === 3 && dd.chips === '3,1,1,2' && dd.types === 3, J(dd));
  check('documents: editing keeps the owner kind, the renewal date and the alert days; renewing needs the new date', dd.up === 'd1|employee|2025-01-01|[60,30,7]' && dd.renNoDate, J(dd));
  // 1.7.432: closing a leave year (stand-in server)
  const ye = JSON.parse(await ev(`(async function(){ var calls=[]; var keep=hrmRpc, kc=window.confirm; window.confirm=function(){ return true };
    hrmRpc=function(fn,a){ calls.push([fn,a]); if(fn==="platform_hr_leave_close_year") return Promise.resolve({ok:true,data:a.p_apply?{rows:[],applied:1}:{rows:[{employee:"أحمد",type:"سنوية",balance:12,carry:5,expire:7,done:false},{employee:"سارة",type:"سنوية",balance:3,carry:3,expire:0,done:true}],applied:0}}); return keep(fn,a) };
    var out={}; hryWin(); document.getElementById("hryPrev").click(); await __w(200); out.rows=document.querySelectorAll("#hryBox tbody tr").length; out.doBtn=(document.getElementById("hryDo")||{}).textContent||"";
    document.getElementById("hryDo").click(); await __w(200); out.calls=calls.filter(function(c){ return c[0]==="platform_hr_leave_close_year" }).map(function(c){ return c[1].p_year+"|"+c[1].p_apply });
    window.confirm=kc; hrmRpc=keep; return JSON.stringify(out) })()`));
  // 1.7.433: self punch, team chart, audit filters, offer letter (stand-in server)
  const ba = JSON.parse(await ev(`(async function(){ var calls=[]; var keep=hrmRpc;
    hrmRpc=function(fn,a){ calls.push([fn,a]); var R={platform_hr_me:{linked:true,employee:{id:"e1",full_name:"أحمد",status:"active"},balances:[],requests:[],payslips:[],custody:[],cases:[],reviews:[],trainings:[],days:[]},platform_hr_punch:{},
      platform_hr_list:[{id:"m",full_name:"المدير",status:"active"},{id:"a",full_name:"أ",status:"active",manager_id:"m"},{id:"b",full_name:"ب",status:"active",manager_id:"a"},{id:"c",full_name:"ج",status:"active"},{id:"x",full_name:"مؤرشف",status:"archived",manager_id:"m"}],
      platform_hr_audit:[{at:"2026-11-22T08:00:00Z",actor:"المالك",action:"status",employee:"أحمد"},{at:"2026-11-22T08:00:00Z",actor:"سارة",action:"pay",employee:"خالد"}],platform_hr_templates:[]}; return fn in R?Promise.resolve({ok:true,data:R[fn]}):keep(fn,a) };
    var out={}; hrvReset(); S.tab="hrme"; render(); await __w(400); out.pk=document.querySelectorAll("#view [data-hrvpk]").length; calls.length=0; document.querySelector('#view [data-hrvpk="in"]').click(); await __w(200);
    var p=calls.filter(function(c){ return c[0]==="platform_hr_punch" })[0]; out.punch=p?p[1].p_employee+"|"+p[1].p_kind+"|"+p[1].p_at+"|"+p[1].p_source+"|"+p[1].p_lat:"";
    HRM.emps=null; S.tab="hrchart"; render(); await __w(400); out.tree=document.querySelectorAll("#view .hrch .hrchN").length; out.flat=document.querySelectorAll("#view .hrchFlat .hrchN").length; out.nested=document.querySelectorAll("#view .hrch .hrchKids .hrchKids .hrchN").length;
    S.tab="hraudit"; HRV.aa=""; HRV.aq=""; render(); await __w(400); out.all=document.querySelectorAll("#view .hrT tbody tr").length; HRV.aq="خالد"; render(); await __w(50); out.byEmp=document.querySelectorAll("#view .hrT tbody tr").length; HRV.aq=""; HRV.aa="status"; render(); await __w(50); out.byAct=document.querySelectorAll("#view .hrT tbody tr").length; HRV.aa="";
    HRT.jobs=[{id:"j1",title:"كاشير",branch:"ب1",salary_from:4000}]; HRT.cands={j1:[{id:"k1",job_id:"j1",full_name:"مرشح",stage:"offer",events:[]}]}; HRC.tpl=null; var pr=null, kpr=hrpPrint; hrpPrint=function(h){ pr=h };
    hrtCandWin(HRT.cands.j1[0]); document.querySelector("#alModal [data-hrtoffer]").click(); await __w(50); document.querySelector("#alModal #hrtOF button[type=submit]").click(); await __w(300); hrpPrint=kpr; out.offer=!!pr&&/مرشح/.test(pr)&&/كاشير/.test(pr)&&/4,000\\.00/.test(pr);
    hrmRpc=keep; HRM.emps=null; return JSON.stringify(out) })()`));
  check('self punch: four buttons; a press sends the employee, the kind, no time, portal and no location', ba.pk === 4 && ba.punch === 'e1|in|null|portal|null', J(ba));
  check('team chart: managers with their reports nested, the rest listed, archived left out', ba.tree === 3 && ba.nested === 1 && ba.flat === 1, J(ba));
  check('audit filters: by employee or actor, and by action', ba.all === 2 && ba.byEmp === 1 && ba.byAct === 1, J(ba));
  check('offer letter: printed from the starter text with the candidate, the job and the salary', ba.offer, J(ba));
  // 1.7.434: employee cards, month card, contract card (stand-in server)
  const bb = JSON.parse(await ev(`(async function(){ var keep=hrmRpc;
    hrmRpc=function(fn,a){ var R={platform_hr_list:[{id:"e1",full_name:"أحمد علي",status:"active",branch:"ب1"},{id:"e2",full_name:"سارة",status:"active",branch:"ب2"},{id:"e3",full_name:"قديم",status:"archived"}],platform_hr_org:{departments:[],positions:[]},
      platform_hr_board:[{id:"e1",today:"in",month:{scored:true,score:94,days:1}},{id:"e2",today:"absent",month:{scored:false}}],
      platform_hr_me:{linked:true,in_today:false,month:{days:3,worked_h:24,overtime_h:1,short_h:0.5,absent:1,scored:true,score:93.5},employee:{id:"e1",full_name:"أحمد",status:"active"},balances:[],requests:[],payslips:[],custody:[],cases:[],reviews:[],trainings:[],days:[]},
      platform_hr_file:{employee:{id:"e1",full_name:"أحمد علي",status:"active"},contracts:[{contract_no:"C-2026-0003",status:"active",contract_type:"fixed",start_date:"2026-01-01",end_date:"2026-12-31"}],assignments:[],status_log:[],documents:[],reports:[]}}; return fn in R?Promise.resolve({ok:true,data:R[fn]}):keep(fn,a) };
    var out={}; HRM.emps=null; HRM.emp=null; HRM.st=""; HRM.br=""; HRM.q=""; HRB.data=null; HRB.view="cards"; S.tab="hremps"; render(); await __w(500);
    out.cards=document.querySelectorAll("#view .hrbCard").length; out.kpi=Array.prototype.map.call(document.querySelectorAll("#view .hrbKpis b"),function(b){ return b.textContent }).join(","); out.score=/94\\.0/.test(document.querySelector("#view .hrbGrid").textContent); out.noTable=!document.querySelector("#view table.hrT");
    document.querySelector('#view .hrbCard[data-hremp="e1"]').click(); await __w(400); out.con=/C-2026-0003/.test((document.querySelector("#view .hrbCon")||{}).textContent||"");
    HRM.emp=null; HRB.view="table"; render(); await __w(200); out.table=!!document.querySelector("#view table.hrT");
    hrvReset(); S.tab="hrme"; render(); await __w(400); out.month=(document.querySelector("#view .hrvMonth")||{}).textContent||""; out.fixBtn=!!document.querySelector('#view .hrvMonth [data-hrqnew="att_fix"]');
    hrmRpc=keep; HRM.emps=null; HRM.emp=null; return JSON.stringify(out) })()`));
  check('employee cards: one per working employee, today counts, the month score; the table stays a choice', bb.cards === 2 && bb.kpi === '2,1,1,0' && bb.score && bb.noTable && bb.table, J(bb));
  check('file overview shows the running contract; my page shows the month and the missing punch today with a fix request', bb.con && /لم تسجل حضورك اليوم/.test(bb.month) && /93\.5/.test(bb.month) && bb.fixBtn, J(bb));
  // 1.7.435: new request kinds, daily rating, photos, introduction letter (stand-in server)
  const cc = JSON.parse(await ev(`(async function(){ var calls=[]; var keep=hrmRpc, kp=window.prompt;
    var me={linked:true,in_today:true,photo:"data:image/png;base64,iVBORw0KGgo=",month:{},employee:{id:"e1",full_name:"أحمد علي",status:"active",job_title:"كاشير",start_date:"2025-01-01"},balances:[],payslips:[{run:{period:"2026-10"},line:{earnings:8450}}],custody:[],cases:[],reviews:[],trainings:[],days:[],requests:[{id:"r9",no:9,kind:"letter",status:"approved",payload:{to:"البنك",include_salary:"yes"}}]};
    hrmRpc=function(fn,a){ calls.push([fn,a]); var R={platform_hr_me:me,platform_hr_templates:[],platform_hr_team:{linked:true,team:[{id:"e2",full_name:"سارة",status:"active",rated_today:3}],pending:[],reviews:[]},platform_hr_rate_day:null,platform_hr_leave_types:[],platform_hr_list:[]}; return fn in R?Promise.resolve({ok:true,data:R[fn]}):keep(fn,a) };
    var out={}; hrvReset(); S.tab="hrme"; render(); await __w(400); out.reqBtns=Array.prototype.map.call(document.querySelectorAll("#view .hrvReqs [data-hrqnew]"),function(b){ return b.dataset.hrqnew }).join(","); out.photo=!!document.querySelector("#view .hrMeHead img.hrbAv");
    var pr=null, kpr=hrpPrint; hrpPrint=function(h){ pr=h }; document.querySelector('#view [data-hrvletter="r9"]').click(); await __w(300); hrpPrint=kpr; out.letter=!!pr&&/البنك/.test(pr)&&/أحمد علي/.test(pr)&&/8,450\\.00/.test(pr);
    hrqNewWin("encash"); await __w(50); out.encash=!!document.querySelector('#alModal input[data-f="days"]'); alClose(); hrqNewWin("raise"); await __w(50); out.raise=!!document.querySelector('#alModal input[data-f="new_basic"]'); alClose();
    hrqNewWin("ticket"); await __w(50); out.ticket=!!document.querySelector('#alModal input[data-f="travel_date"]'); alClose(); hrqNewWin("letter"); await __w(50); out.letterF=!!document.querySelector('#alModal input[data-f="to"]'); alClose();
    S.tab="hrteam"; render(); await __w(400); out.stars=document.querySelectorAll("#view .hrbStar").length; out.on=document.querySelectorAll("#view .hrbStar.on").length;
    window.prompt=function(){ return "" }; calls.length=0; document.querySelector('#view [data-hrbrate="2"]').click(); await __w(100); out.lowNoReason=calls.filter(function(c){ return c[0]==="platform_hr_rate_day" }).length;
    window.prompt=function(){ return "ممتاز" }; document.querySelector('#view [data-hrbrate="5"]').click(); await __w(200); var rr=calls.filter(function(c){ return c[0]==="platform_hr_rate_day" })[0]; out.rate=rr?rr[1].p_emp+"|"+rr[1].p_stars+"|"+rr[1].p_note:"";
    window.prompt=kp; hrmRpc=keep; return JSON.stringify(out) })()`));
  check('my page: request buttons for ticket, encashment, raise, letter and fix; my photo; an approved letter prints with the addressee and the last salary', cc.reqBtns === 'leave,advance,ticket,encash,raise,letter,att_fix,shift_swap,exit' && cc.photo && cc.letter, J(cc));
  check('new request forms ask for days, the new basic, the travel date and the addressee', cc.encash && cc.raise && cc.ticket && cc.letterF, J(cc));
  check('daily rating: five stars per person with today shown; a low rating needs a reason; a rating sends employee, stars and note', cc.stars === 5 && cc.on === 3 && cc.lowNoReason === 0 && cc.rate === 'e2|5|ممتاز', J(cc));
  // 1.7.436: half-and-half score, people not rated today, face photos and their review, salary certificate (stand-in server)
  const fz = JSON.parse(await ev(`(async function(){ var calls=[]; var keep=hrmRpc, kp=window.prompt;
    var me={linked:true,in_today:true,unrated_today:2,face:{registered:false},month:{},employee:{id:"e1",full_name:"أحمد",status:"active",job_title:"كاشير",start_date:"2025-01-01"},balances:[],custody:[],cases:[],reviews:[],trainings:[],days:[],
      payslips:[{run:{period:"2026-10"},line:{earnings:8150,items:[{kind:"earning",code:"basic",label:"الراتب الأساسي",amount:6000},{kind:"earning",code:"housing",label:"بدل السكن",amount:1500},{kind:"earning",code:"overtime",label:"إضافي",amount:150},{kind:"deduction",code:"absence",label:"غياب",amount:200}]}}],
      requests:[{id:"r5",no:5,kind:"letter",status:"approved",payload:{to:"السفارة",ltype:"salary"}}]};
    hrmRpc=function(fn,a){ calls.push([fn,a]); var R={platform_hr_me:me,platform_hr_templates:[],platform_hr_team:{linked:true,team:[{id:"e2",full_name:"سارة",status:"active"},{id:"e3",full_name:"خالد",status:"active",rated_today:4},{id:"e4",full_name:"مجاز",status:"active",on_leave:true}],pending:[],reviews:[]},
      platform_hr_punch_photos:[{punch_id:"p1",employee_id:"e2",employee:"سارة",kind:"in",at:"2026-11-22T06:00:00Z",photo:"data:image/png;base64,AA",ref:"data:image/png;base64,BB"},{punch_id:"p2",employee_id:"e1",employee:"أحمد",kind:"in",at:"2026-11-22T06:00:00Z",photo:"data:image/png;base64,AA"}],platform_hr_punch_review:null,
      platform_hr_board:[{id:"e1",today:"in",month:{scored:true,score:99,rated_days:1,rating:80,total:89.5}}],platform_hr_list:[{id:"e1",full_name:"أحمد",status:"active"}],platform_hr_org:{departments:[],positions:[]}}; return fn in R?Promise.resolve({ok:true,data:R[fn]}):keep(fn,a) };
    var out={}; hrvReset(); HRF_PH.list=null; S.tab="hrme"; render(); await __w(400); out.unBanner=/لديك 2 من فريقك/.test(document.querySelector("#view").textContent); out.faceBtn=!!document.getElementById("hrfpEnroll"); out.salBtn=!!document.querySelector("#view [data-hrvsal]");
    var pr=null, kpr=hrpPrint; hrpPrint=function(h){ pr=h }; document.querySelector('#view [data-hrvletter="r5"]').click(); await __w(300); hrpPrint=kpr; out.cert=!!pr&&/شهادة راتب/.test(pr)&&/بدل السكن/.test(pr)&&/7,500\\.00/.test(pr)&&!/إضافي/.test(pr);
    document.querySelector("#view [data-hrvsal]").click(); await __w(100); out.ltype=(document.querySelector('#alModal select[data-f="ltype"]')||{}).value; alClose();
    S.tab="hrteam"; render(); await __w(400); out.un=(document.querySelector("#view .hrfUn")||{}).textContent||""; out.rev=document.querySelectorAll("#view .hrfRevI").length;
    HRM.emps=null; HRM.emp=null; HRB.data=null; HRB.view="cards"; S.tab="hremps"; render(); await __w(500); out.tot=(document.querySelector("#view .hrbTot")||{}).textContent||""; out.sub=(document.querySelector("#view .hrbSub")||{}).textContent||""; HRB.view="table";
    window.prompt=kp; hrmRpc=keep; HRM.emps=null; return JSON.stringify(out) })()`));
  check('my page: the count of my team not rated today, face print registration offered, salary certificate preset', fz.unBanner && fz.faceBtn && fz.salBtn && fz.ltype === 'salary', J(fz));
  check('salary certificate lists the fixed pay of the last approved payslip without overtime', fz.cert, J(fz));
  check('my team: who is not rated today (not those on leave); no stored photos to review any more', /سارة/.test(fz.un) && !/خالد|مجاز/.test(fz.un) && fz.rev === 0, J(fz));
  check('employee card: the monthly score is the half-and-half total with both parts shown', /89\.5/.test(fz.tot) && /99\.0/.test(fz.sub) && /80\.0/.test(fz.sub), J(fz));
  // 1.7.438: resignation and swap forms, my items and clearance, reschedule, policy suggestion, team week, dashboard bars
  const mo = JSON.parse(await ev(`(async function(){ var calls=[]; var keep=hrmRpc;
    var me={linked:true,in_today:true,month:{},employee:{id:"e1",full_name:"أحمد",status:"active"},colleagues:[{id:"e2",full_name:"سارة"}],balances:[],payslips:[],custody:[],cases:[],reviews:[],trainings:[],days:[],requests:[],
      my_items:[{period:"2026-11",kind:"earning",label:"مكافأة",amount:300,status:"approved"},{period:"2026-11",kind:"deduction",label:"جزاء",amount:50,status:"pending"}],my_exit:{status:"open",last_day:"2026-12-12",checklist:[{label:"استلام العهد",done:true},{label:"تسوية السلف",done:false}]}};
    hrmRpc=function(fn,a){ calls.push([fn,a]); var R={platform_hr_me:me,platform_hr_leave_types:[],platform_hr_policy_count:1,platform_hr_policies:[{id:"pl1",title:"التأخر",first_action:"تنبيه",second_action:"إنذار كتابي",third_action:"خصم",active:true}],
      platform_hr_team:{linked:true,team:[{id:"e2",full_name:"سارة",status:"active",week:[{day:ymd(today()),off:false,start:new Date().toISOString(),end:new Date().toISOString()},{day:ymd(addDays(today(),1)),off:true}]}],pending:[],reviews:[]},
      platform_hr_cases:[{id:"c1",no:3,employee_id:"e2",employee:"سارة",kind:"violation",title:"التأخر",status:"investigating",policy_id:"pl1"}],platform_hr_dashboard:{total:3,by_status:{active:2,suspended:1},by_branch:{"ب1":2,"ب2":1},by_department:{},by_position:{},probation_ending:[],contracts_ending:[],ids_ending:[]}}; return fn in R?Promise.resolve({ok:true,data:R[fn]}):keep(fn,a) };
    var out={}; hrvReset(); S.tab="hrme"; render(); await __w(400); var tx=document.querySelector("#view").textContent; out.items=/بدلاتي وخصوماتي/.test(tx)&&/مكافأة/.test(tx); out.exit=/مخالصتي/.test(tx)&&/1 \\/ 2/.test(tx);
    hrqNewWin("shift_swap"); await __w(50); out.swapOpts=document.querySelectorAll('#alModal select[data-f="with_employee"] option').length; alClose(); hrqNewWin("exit"); await __w(50); out.exitF=!!document.querySelector('#alModal input[data-f="last_day"]'); alClose();
    HRX.cases=null; S.tab="hrcases"; render(); await __w(400); out.polBtn=!!document.getElementById("hrpolOpen"); document.querySelector("#view .hrxDec").click(); await __w(300); out.sug=(document.getElementById("hrpolSug")||{}).textContent||""; alClose();
    HRV.team=null; S.tab="hrteam"; render(); await __w(400); out.week=document.querySelectorAll("#view .hrtWk th").length; out.rest=/راحة/.test((document.querySelector("#view .hrtWk")||{}).textContent||"");
    HRM.dash=null; S.tab="hrdash"; render(); await __w(400); out.bars=document.querySelectorAll("#view .hrdBar").length;
    hrmRpc=keep; return JSON.stringify(out) })()`));
  check('my page: my one-off items and my clearance progress; swap offers my colleagues; resignation asks the last day', mo.items && mo.exit && mo.swapOpts === 2 && mo.exitF, J(mo));
  check('cases: the policy catalogue button, and the decision shows the second-time action', mo.polBtn && /إنذار كتابي/.test(mo.sug) && /2/.test(mo.sug), J(mo));
  check('my team shows the week; the dashboard draws bars by branch and state', mo.week === 8 && mo.rest && mo.bars >= 4, J(mo));
  // 1.7.439: colleagues' review and the training budget
  const pe = JSON.parse(await ev(`(async function(){ var calls=[]; var keep=hrmRpc;
    var me={linked:true,in_today:true,month:{},employee:{id:"e1",full_name:"أحمد",status:"active"},balances:[],payslips:[],custody:[],cases:[],reviews:[],trainings:[],days:[],requests:[]};
    hrmRpc=function(fn,a){ calls.push([fn,a]); var R={platform_hr_me:me,platform_hr_peer_list:[{cycle_id:"y1",cycle:"نصف سنوي",criteria:["أ","ب"],scale_max:5,employee_id:"e2",employee:"سارة",done:false}],platform_hr_peer_save:null,
      platform_hr_training_budget:{year:2026,budget:1000,spent:1200},platform_hr_trainings:[]}; return fn in R?Promise.resolve({ok:true,data:R[fn]}):keep(fn,a) };
    var out={}; hrvReset(); HRPEER.list=null; S.tab="hrme"; render(); await __w(400); out.peer=!!document.querySelector("#view [data-hrpeer]");
    document.querySelector("#view [data-hrpeer]").click(); await __w(50); calls.length=0; document.querySelector("#alModal #hrpeerF button[type=submit]").click(); await __w(50); out.partial=calls.length===0;
    Array.prototype.forEach.call(document.querySelectorAll("#alModal [data-crit]"),function(s){ s.value="4" }); document.querySelector("#alModal #hrpeerF button[type=submit]").click(); await __w(200); var p=calls.filter(function(c){ return c[0]==="platform_hr_peer_save" })[0]; out.sent=p?p[1].p_emp+"|"+JSON.stringify(p[1].p_scores):"";
    HRBUD.d=null; HRT.trains=null; HRT.tr=null; HRT.ttab="list"; S.tab="hrtrain"; render(); await __w(400); out.over=/تجاوز الميزانية/.test((document.querySelector("#view .hrbud")||{}).textContent||"");
    hrmRpc=keep; return JSON.stringify(out) })()`));
  check('colleagues review: offered on my page; every criterion needed; sends the colleague and scores', pe.peer && pe.partial && pe.sent === 'e2|{"أ":4,"ب":4}', J(pe));
  check('training budget shows spent against budget and flags going over', pe.over, J(pe));
  check('leave year close: preview first, then apply only what is not closed yet', ye.rows === 2 && /\(1\)/.test(ye.doBtn) && ye.calls.length === 2 && /\|false$/.test(ye.calls[0]) && /\|true$/.test(ye.calls[1]), J(ye));
  check('my page: balances, requests, payslip, last days and custody from the server; the payslip prints with halalas', z.cards >= 5 && z.bal && z.slip, J(z));
  check('my team: direct reports and what waits for my decision', z.team === 1 && z.pending, J(z));
  check('alerts: the urgent one comes first', /متأخر/.test(z.first), J(z));
  check('reports: the chosen report and period are asked of the server and drawn', z.rep === '4' && z.repArgs === 'headcount|true|true', J(z));
  check('audit: actions show by name', z.audit, J(z));
  check('import: every row is checked (existing name, unknown branch, duplicate in file, empty rows skipped); only the clean rows are created, as new', J(z.imp) === J(['ok','موجود بنفس الاسم','فرع غير معروف','مكرر في الملف']) && J(z.ups) === J(['خالد|new']), J(z));
  // 1.7.449: the file's second half — attendance, balances, requests, payslips, custody, cases, reviews, training
  const ff = JSON.parse(await ev(`(async function(){ var keep=hrmRpc; var acc0=S.cloud&&S.cloud.access;
    var e1={id:"e1",est_id:"est-main",branch:"كانوليه النرجس",full_name:"أحمد علي",employee_no:"E1001",job_title:"كاشير",status:"active",hire_date:"2025-03-01"};
    var att={days:[{employee_id:"e1",work_date:ymd(today()),state:"late",scheduled_min:420,worked_min:495,late_min:25,overtime_min:75,first_in:new Date().toISOString(),last_out:new Date().toISOString(),approved:true},{employee_id:"e2",work_date:ymd(today()),state:"absent",approved:false}],schedules:[],punches:[]};
    hrmRpc=function(fn,a){ var R={
      platform_hr_file:{employee:e1,pay:null,contracts:[],assignments:[],status_log:[],documents:[],reports:[]},
      platform_hr_attendance:att,
      platform_hr_leave_types:[{id:"t1",name:"سنوية",uses_balance:true}],
      platform_hr_balances:[{employee_id:"e1",type_id:"t1",opening:21,adjust:0,taken:3,balance:18},{employee_id:"e2",type_id:"t1",balance:5}],
      platform_hr_requests:[{id:"r1",no:7,kind:"leave",employee_id:"e1",employee:"أحمد علي",status:"approved",steps:[],payload:{type_name:"سنوية",from:"2026-12-01",to:"2026-12-03",days:3},submitted_at:"2026-11-22T08:00:00Z"},{id:"r2",no:8,kind:"advance",employee_id:"e2",status:"pending",steps:[],payload:{amount:500}}],
      platform_hr_payroll_runs:[{id:"run1",period:"2026-10",status:"approved"},{id:"run2",period:"2026-09",status:"draft"}],
      platform_hr_payroll_lines:{run:{},lines:[{employee_id:"e1",earnings:5500,deductions:100,net:5400},{employee_id:"e2",earnings:1,deductions:0,net:1}]},
      platform_hr_assets:[{id:"a1",name:"آيفون",code:"PH-1",status:"assigned",holder:{employee_id:"e1",given_on:"2026-01-05"},history:[]}],
      platform_hr_cases:[{id:"c1",no:3,employee_id:"e1",kind:"violation",title:"التأخر المتكرر",status:"decided",decision:"إنذار كتابي",occurred_on:"2026-10-01"},{id:"c2",no:4,employee_id:"e2",kind:"reward",title:"أخرى",status:"open"}],
      platform_hr_cycles:[{id:"y1",name:"نصف سنوي",status:"closed",period_from:"2026-01-01",period_to:"2026-06-30"}],
      platform_hr_reviews:{cycle:{},reviews:[{employee_id:"e1",status:"acknowledged",score:4.2},{employee_id:"e2",status:"pending"}]},
      platform_hr_trainings:[{id:"tr1",title:"سلامة الغذاء",provider:"داخلي",enrolled:[{employee_id:"e1",status:"completed",score:90,completed_on:"2026-05-01",expires_on:"2027-05-01"}]}]}; return fn in R?Promise.resolve({ok:true,data:R[fn]}):keep(fn,a) };
    HRM.file={}; HRM.emp="e1"; HRFB.att={}; HRQ.list={}; HRQ.types=null; HRQ.bal=null; HRP.runs=null; HRP.lines={}; HRX.assets=null; HRX.cases=null; HRT.cycles=null; HRT.revs={}; HRT.trains=null;
    var out={}; S.tab="hremps"; render(); await __w(900);
    out.jump=Array.prototype.map.call(document.querySelectorAll("#view .hrSec"),function(b){ return b.id.slice(4) });
    var txt=function(id){ return (document.getElementById(id)||{}).textContent||"" };
    out.att=document.querySelectorAll("#view #hrS_att .hrT tbody tr").length===1&&/متأخر/.test(txt("hrS_att"));
    out.leave=/سنوية/.test(txt("hrS_leave"))&&/18/.test(txt("hrS_leave"));
    out.req=document.querySelectorAll("#view #hrS_requests tbody tr").length===1&&/إجازة/.test(txt("hrS_requests"));
    out.pay=/2026-10/.test(txt("hrS_payslips"))&&/5,400/.test(txt("hrS_payslips"));
    out.cust=/آيفون/.test(txt("hrS_custody"));
    out.case=document.querySelectorAll("#view #hrS_cases tbody tr").length===1&&/إنذار كتابي/.test(txt("hrS_cases"));
    out.rev=/4.2/.test(txt("hrS_reviews"));
    out.train=/سلامة الغذاء/.test(txt("hrS_train"));
    var adm0=amAdmin; amAdmin=function(){ return false }; S.cloud.access={perms:{"hr.view":true,"hr.att.view":true}}; HRM.file={}; render(); await __w(500);
    out.noPay=!document.getElementById("hrS_payslips");
    amAdmin=adm0; S.cloud.access=acc0; hrmRpc=keep; HRM.file={}; HRM.emp=null; return JSON.stringify(out) })()`));
  check('the file carries the person\'s whole working life: attendance, balances, requests, payslips, custody, cases, reviews, training — in that order', J(ff.jump) === J(['sum','att','leave','requests','payslips','custody','cases','reviews','train','contracts','docs','history']), J(ff.jump));
  check('each part shows only his own rows, from the same function its screen reads', ff.att && ff.leave && ff.req && ff.pay && ff.cust && ff.case && ff.rev && ff.train, J(ff));
  check('payslips are not offered to whoever may not see pay', ff.noPay, J(ff));
  // 1.7.453: the employees list sorts, pages and acts on several at once (stand-in server)
  const sp = JSON.parse(await ev(`(async function(){ var calls=[]; var keep=hrmRpc; var E=[]; for(var i=1;i<=30;i++) E.push({id:"x"+i,est_id:"est-main",full_name:"موظف "+i,employee_no:"E"+(1000+i),branch:"ب1",status:"active"});
    hrmRpc=function(fn,a){ calls.push([fn,a]); var R={platform_hr_list:E,platform_hr_org:{departments:[],positions:[]},platform_hr_status:{ok:1}}; return fn in R?Promise.resolve({ok:true,data:R[fn]}):keep(fn,a) };
    var out={}; HRM.emps=null; HRM.emp=null; HRM.st=""; HRM.br=""; HRM.q=""; HRM.sel={}; HRM.page=1; HRM.sk=null; HRB.view="table"; S.tab="hremps"; render(); await __w(400);
    out.rows=document.querySelectorAll("#view .hrRow").length; out.pager=!!document.querySelector("#view .hrPager");
    document.querySelector('#view [data-hrsort="no"]').click(); await __w(50); document.querySelector('#view [data-hrsort="no"]').click(); await __w(50); out.first=(document.querySelector("#view .hrRow td:nth-child(2)")||{}).textContent;
    document.querySelector('#view [data-hrpage="2"]').click(); await __w(50); out.p2=document.querySelectorAll("#view .hrRow").length;
    var c=document.querySelectorAll("#view .hrSel"); c[0].click(); await __w(50); document.querySelectorAll("#view .hrSel")[1].click(); await __w(50); out.stillList=!HRM.emp; out.bulk=!!document.getElementById("hrBulkSt");
    document.getElementById("hrBulkSt").click(); await __w(50); document.querySelector('#alModal select[data-f="to"]').value="on_leave"; calls.length=0; document.querySelector("#alModal #hrBulkF button[type=submit]").click(); await __w(300);
    out.sent=calls.filter(function(x){ return x[0]==="platform_hr_status" }).map(function(x){ return x[1].p_to }).join(",");
    hrmRpc=keep; HRM.emps=null; HRM.sel={}; HRM.page=1; HRM.sk=null; return JSON.stringify(out) })()`));
  check('employees: 25 a page with a pager; sorting by number both ways; page 2 holds the rest', sp.rows === 25 && sp.pager && sp.first === 'E1030' && sp.p2 === 5, J(sp));
  check('employees: ticking rows does not open a file; a state change for the chosen sends one call per employee', sp.stillList && sp.bulk && sp.sent === 'on_leave,on_leave', J(sp));
  // 1.7.454: the dashboard's scope narrows every figure from the same records; the movement report draws joined / left
  const ds = JSON.parse(await ev(`(async function(){ var keep=hrmRpc; var E=[{id:"a",full_name:"أ",branch:"ب1",status:"active",start_date:"2020-01-01"},{id:"b",full_name:"ب",branch:"ب1",status:"probation",start_date:"2020-01-01"},{id:"c",full_name:"ج",branch:"ب2",status:"active",start_date:"2020-01-01"}];
    hrmRpc=function(fn,a){ var R={platform_hr_list:E,platform_hr_org:{departments:[],positions:[]},platform_hr_dashboard:{total:3,new_30:0,by_status:{active:2,probation:1},by_branch:{"ب1":2,"ب2":1},by_department:{},by_position:{},probation_ending:[],contracts_ending:[],ids_ending:[{id:"c",name:"ج",kind:"id",date:ymd(today())}]},platform_hr_requests:[],platform_hr_report:[{branch:"ب1",joined:1,left:1,headcount_end:2}]}; return Promise.resolve({ok:true,data:fn in R?R[fn]:null}) };
    var out={}; HRM.dash=null; HRM.emps=null; HRDB.f={br:"",dep:"",brand:""}; Object.keys(HRDB).forEach(function(k){ if(/^mvp?\|/.test(k)) delete HRDB[k] }); S.tab="hrdash"; render(); await __w(700); render(); await __w(300);
    out.all=(document.querySelector('#view .hrTile[data-hrgo="all"] b')||{}).textContent; out.trend=/الالتحاق والترك/.test(document.getElementById("view").textContent);
    var s=document.getElementById("hrdFBr"); s.value="ب1"; s.dispatchEvent(new Event("change",{bubbles:true})); await __w(300);
    out.scoped=(document.querySelector('#view .hrTile[data-hrgo="all"] b')||{}).textContent; out.docs=document.querySelectorAll("#view .hrdAttI").length;
    document.querySelector('#view .hrTile[data-hrgo="all"]').click(); await __w(300); out.listBr=HRM.br; out.tab=S.tab;
    hrmRpc=keep; HRM.dash=null; HRM.emps=null; HRDB.f={br:"",dep:"",brand:""}; HRM.br=""; return JSON.stringify(out) })()`));
  check('dashboard scope: a branch narrows the figures and the list it opens; the year shows joined and left', ds.all === '3' && ds.scoped === '2' && ds.docs === 0 && ds.listBr === 'ب1' && ds.tab === 'hremps' && ds.trend, J(ds));
  // 1.7.455: payroll reads months in Arabic, compares with the previous run, and opens a line in a side drawer
  const pr = JSON.parse(await ev(`(async function(){ var keep=hrmRpc; var r1={id:"r1",no:2,period:"2026-10",branch:null,status:"draft",totals:{employees:1,earnings:5000,deductions:0,net:5000}}, r0={id:"r0",no:1,period:"2026-09",branch:null,status:"paid",totals:{employees:1,earnings:4000,deductions:0,net:4000}};
    hrmRpc=function(fn,a){ var R={platform_hr_payroll_runs:[r1,r0],platform_hr_payroll_lines:{run:r1,lines:[{id:"l1",employee:"أحمد",basic:4000,earnings:5000,deductions:0,net:5000,items:[{kind:"earning",label:"الراتب الأساسي",amount:4000},{kind:"earning",label:"بدل السكن",amount:1000}],inputs:{notes:[]}}]}}; return Promise.resolve({ok:true,data:fn in R?R[fn]:null}) };
    hrpReset(); HRP.tab="runs"; HRP.run=null; var out={}; S.tab="hrpay"; render(); await __w(400);
    out.month=/أكتوبر 2026/.test(document.getElementById("view").textContent); out.picker=!!document.getElementById("hrpPerM");
    HRP.run="r1"; render(); await __w(400); out.delta=/25% عن الشهر السابق/.test(document.getElementById("view").textContent.replace(/\s+/g," "));
    document.querySelector("#view .hrpLine td").click(); await __w(100); var m=document.getElementById("alModal"); out.drawer=!!m&&m.classList.contains("hrDrawer")&&/بدل السكن/.test(m.textContent); alClose();
    hrmRpc=keep; hrpReset(); HRP.run=null; return JSON.stringify(out) })()`));
  check('payroll: months in Arabic with an Arabic month picker; the change against the previous run; a line opens its detail at the side', pr.month && pr.picker && pr.delta && pr.drawer, J(pr));
  // 1.7.458: the file's actions row; a branch missing from this device's list stays chosen (a save never clears it); attendance per employee
  const fa = JSON.parse(await ev(`(async function(){ var keep=hrmRpc; var e1={id:"e1",est_id:"est-main",branch:"فرع ليس في القائمة",full_name:"أحمد",status:"active"};
    hrmRpc=function(fn,a){ var R={platform_hr_list:[e1],platform_hr_org:{departments:[],positions:[]},platform_hr_file:{employee:e1,pay:null,contracts:[],assignments:[],status_log:[],documents:[],reports:[]},
      platform_hr_attendance:{days:[{employee_id:"e1",work_date:ymd(today()),state:"late",late_min:10,worked_min:400},{employee_id:"e1",work_date:ymd(addDays(today(),-1)),state:"present",worked_min:480}],schedules:[],punches:[]}}; return Promise.resolve({ok:true,data:fn in R?R[fn]:null}) };
    var out={}; HRM.emps=null; HRM.file={}; HRM.emp="e1"; HRM.ftab="over"; S.tab="hremps"; render(); await __w(500);
    out.acts=document.querySelectorAll("#view .hrFHero .hrMenuL > *").length; hrFEditWin("job"); await __w(100); out.branch=(document.querySelector('#alModal .hrForm[data-part="job"] [data-f="branch"]')||{}).value; alClose();
    HRM.emp=null; HRA.from=ymd(addDays(today(),-6)); HRA.to=ymd(today()); HRA.view="emp"; HRA.data=null; S.tab="hratt"; render(); await __w(500);
    var row=document.querySelector("#view .hrT tbody tr"); out.sum=row?row.textContent.replace(/\s+/g," "):"";
    HRA.view="days"; HRA.from=HRA.to=ymd(today()); hrmRpc=keep; HRM.emps=null; HRM.file={}; return JSON.stringify(out) })()`));
  check('file: one menu of actions; an unknown branch stays chosen in the edit drawer; attendance sums each employee over a period', fa.acts >= 3 && fa.branch === 'فرع ليس في القائمة' && /أحمد/.test(fa.sum) && /2 من 2/.test(fa.sum), J(fa));
  // 1.7.461: KAYO's own confirmation window in place of the browser's — a reason is asked in the page and the action runs with it
  const ak = JSON.parse(await ev(`(async function(){ var calls=[]; var keep=hrmRpc;
    var reqs=[{id:"r1",no:7,kind:"leave",employee_id:"e2",employee:"سارة",status:"pending",step:0,steps:[{who:"hr"}],payload:{type_name:"سنوية",from:"2026-12-01",to:"2026-12-02",days:2},submitted_at:new Date().toISOString(),can_decide:true,trail:[]}];
    hrmRpc=function(fn,a){ calls.push([fn,a]); var R={platform_hr_requests:reqs,platform_hr_request_decide:{status:"rejected"},platform_hr_list:[],platform_hr_leave_types:[]}; return Promise.resolve({ok:true,data:fn in R?R[fn]:null}) };
    var out={native:/native code/.test(Function.prototype.toString.call(window.prompt))}; HRQ.list={}; HRQ.view="todo"; HRQ.st=""; S.tab="hrreq"; render(); await __w(400);
    document.querySelector('#view .hrqDo[data-d="rejected"]').click(); await __w(80); out.win=!!document.getElementById("hrAskM"); out.before=calls.filter(function(c){ return c[0]==="platform_hr_request_decide" }).length;
    var inp=document.querySelector("#hrAskM .hrAskIn"); inp.value="رصيد غير كاف"; document.querySelector("#hrAskM form").dispatchEvent(new Event("submit",{cancelable:true})); await __w(300);
    var d=calls.filter(function(c){ return c[0]==="platform_hr_request_decide" })[0]; out.sent=d?d[1].p_decision+"|"+d[1].p_note:""; out.closed=!document.getElementById("hrAskM");
    hrmRpc=keep; HRQ.list={}; return JSON.stringify(out) })()`));
  check('confirmation window: a reject asks for the reason in KAYO\'s own window, then sends it once', ak.native && ak.win && ak.before === 0 && ak.sent === 'rejected|رصيد غير كاف' && ak.closed, J(ak));
  // 1.7.462: the architecture — one map of places; each account lands on its screen; one approvals box; one quick search;
  // the journey in the file; alerts to whoever acts on them, once
  console.log('  [time] before architecture', new Date().toISOString());
  const ar = JSON.parse(await ev(`(async function(){ var calls=[]; var keep=hrmRpc, adm0=amAdmin, acc0=S.cloud.access;
    var emps=[{id:"e1",est_id:"est-main",branch:"كانوليه النرجس",full_name:"أحمد علي",employee_no:"E1001",status:"active",hire_date:"2025-03-01",start_date:"2025-03-01"},{id:"e2",est_id:"est-main",branch:null,full_name:"سارة محمد",status:"suspended",hire_date:"2026-01-10"},{id:"e3",est_id:"est-main",branch:"كانوليه الحمراء",full_name:"خالد",status:"probation",hire_date:"2026-11-01",probation_end:"2027-02-01"}];
    var reqs=[{id:"q1",no:11,kind:"leave",employee_id:"e1",employee:"أحمد علي",status:"pending",step:0,steps:[{who:"hr"}],payload:{type_name:"سنوية",from:"2026-12-01",to:"2026-12-01",days:1},submitted_at:new Date().toISOString(),can_decide:true,trail:[]},{id:"q2",no:12,kind:"advance",employee_id:"e3",employee:"خالد",status:"pending",step:0,steps:[{who:"hr"}],amount:500,payload:{installments:2},submitted_at:new Date().toISOString(),can_decide:true,trail:[]}];
    var alerts=[{kind:"paper",level:"high",employee_id:"e1",employee:"أحمد علي",what:"الإقامة تنتهي",date:"2026-12-05"},{kind:"paper",level:"high",employee_id:"e1",employee:"أحمد علي",what:"الإقامة تنتهي",date:"2026-12-05"},{kind:"payroll",level:"mid",what:"مسيرة مفتوحة",date:"2026-11-30"}];
    hrmRpc=function(fn,a){ calls.push([fn,a]); var R={platform_hr_list:emps,platform_hr_org:{departments:[],positions:[]},platform_hr_requests:reqs,platform_hr_request_decide:{status:"approved"},platform_hr_alerts:alerts,platform_hr_team:{linked:false,team:[]},
      platform_hr_file:{employee:emps[2],pay:null,contracts:[],assignments:[],status_log:[],documents:[],reports:[]},platform_hr_gaps:[]}; return Promise.resolve({ok:true,data:fn in R?R[fn]:null}) };
    var out={}; HRM.emps=null; HRM.emp=null; HRQ.list={}; HRV.alerts=null; HRV.team=null; S.tab="hremps"; render(); await __w(400);
    out.places=Array.prototype.map.call(document.querySelectorAll('#sideTabs .sbGrp[data-g="hrm"] + .sbGrpBody .sbTab span'),function(s){ return s.textContent }).length;
    out.count=(document.querySelector("#view .hrCountT")||{}).textContent||"";
    out.nobr=/الإدارة العامة/.test(document.getElementById("view").textContent);
    /* the quick search: an employee by his number, a screen by its name, a request by its number */
    HRQ.list={todo:reqs}; var Q=function(){ return document.getElementById("hrQS") }; Q().focus(); await __w(400);
    var typ=async function(x){ var q=Q(); q.value=x; q.dispatchEvent(new Event("input",{bubbles:true})); await __w(60) };
    await typ("E1001"); out.qEmp=(HRQS.res[0]||{}).k+"|"+(HRQS.res[0]||{}).v; out.kept=document.activeElement===Q();
    await typ("الورديات"); out.qScr=(HRQS.res[0]||{}).v;
    await typ("#12"); out.qReq=(HRQS.res[0]||{}).v; await typ(""); Q().blur();
    /* one approvals box: one press approves; ticked ones approved together */
    HRQ.view="todo"; HRQ.sel={}; S.tab="hrreq"; render(); await __w(300); out.cards=document.querySelectorAll("#view .hrInboxI").length;
    calls.length=0; document.querySelector('#view .hrInboxI[data-id="q1"] .hrqDo[data-d="approved"]').click(); await __w(200); var dd=calls.filter(function(c){ return c[0]==="platform_hr_request_decide" }); out.one=dd.length===1&&dd[0][1].p_id==="q1"&&dd[0][1].p_decision==="approved";
    HRQ.list={todo:reqs}; HRQ.sel={q1:true,q2:true}; render(); await __w(100); var kc=window.confirm; window.confirm=function(){ return true }; calls.length=0; document.getElementById("hrqApproveSel").click(); await __w(300); window.confirm=kc;
    out.bulk=calls.filter(function(c){ return c[0]==="platform_hr_request_decide" }).map(function(c){ return c[1].p_id }).join(",");
    /* the journey in the file of someone on probation */
    HRM.emp="e3"; HRM.file={}; HRM.ftab="history"; S.tab="hremps"; render(); await __w(400); out.stages=Array.prototype.map.call(document.querySelectorAll("#view .hrJrS"),function(s){ return s.querySelector(".hrJrH b").textContent+":"+(s.classList.contains("now")?"now":s.classList.contains("done")?"done":"later") }).join(",");
    /* alerts: a paper alert to whoever edits employees, once; payroll only to payroll */
    amAdmin=function(){ return false }; S.cloud.access={perms:{"hr.view":true,"hr.edit":true}}; HRM.emp=null; S.tab="hralerts"; HRAL.scope="all"; HRAL.tile=""; HRV.alerts=null; render(); await __w(300); var AR=Array.prototype.map.call(document.querySelectorAll("#view .hralT tbody tr.hralRow"),function(r){ return r.textContent }); out.alerts=AR.filter(function(x){ return /الإقامة تنتهي/.test(x) }).length+"|"+AR.filter(function(x){ return /مسيرة/.test(x) }).length;   /* the board also lists papers and contracts from the files: the check is on the server alerts */
    /* landing: an employee with only hr.self opening the HR front page lands on بوابتي */
    S.cloud.access={perms:{"hr.self":true}}; S.tab="hrhome"; render(); await __w(200); out.land=S.tab;
    amAdmin=adm0; S.cloud.access=acc0; hrmRpc=keep; HRM.emps=null; HRM.file={}; HRQ.list={}; HRV.alerts=null; S.tab="hrhome"; return JSON.stringify(out) })()`));
  // 1.7.472 (owner edit 8): الهيكل moved to الإدارة, so HR is ten places and بوابتي
  check('the map: HR is ten places and بوابتي in the side menu, one line each (الهيكل is in الإدارة)', ar.places === 11, J(ar));
  check('titles say what a number is made of, and no branch reads الإدارة العامة', /^3 موظفين: 1 نشط/.test(ar.count) && /موقوف/.test(ar.count) && ar.nobr, J(ar));
  check('one quick search finds an employee by his number, a screen by its name and a request by its number', ar.qEmp === 'emp|e1' && ar.qScr === 'hrsched' && ar.qReq === 'q2' && ar.kept, J(ar));
  check('one approvals box: a card per request, one press approves it, the ticked ones are approved together (one call each)', ar.cards === 2 && ar.one && ar.bulk === 'q1,q2', J(ar));
  check('the journey: hiring, probation now, then at work', /^التعيين:done,فترة التجربة:now,على رأس العمل:later/.test(ar.stages), J(ar));
  check('alerts reach whoever acts on them, once: the paper alert once, no payroll alert for an account without payroll', ar.alerts === '1|0', J(ar));
  check('each account lands on its own screen: an employee opening the HR front page is on بوابتي', ar.land === 'hrme', J(ar));
  // PLAN.md stage 6: every role and every branch — where it lands, what its menu offers, and no page error anywhere
  console.log('  [time] before roles', new Date().toISOString());
  const rm = JSON.parse(await ev(`(async function(){ var adm0=amAdmin, acc0=S.cloud.access, br0=S.branchId, keep=hrmRpc, errs=[]; var onErr=function(e){ errs.push(String(e.message||e)) }; window.addEventListener("error",onErr);
    hrmRpc=function(fn,a){ var R={platform_hr_list:[{id:"e1",est_id:"est-main",branch:"كانوليه النرجس",full_name:"أحمد",status:"active"}],platform_hr_org:{departments:[],positions:[]},platform_hr_team:{linked:true,team:[{id:"e1",full_name:"أحمد",status:"active"}],pending:[],reviews:[]},platform_hr_me:{linked:true,employee:{id:"e1",full_name:"أحمد",status:"active"}},platform_hr_requests:[],platform_hr_alerts:[],platform_hr_gaps:[]}; return Promise.resolve({ok:true,data:fn in R?R[fn]:null}) };
    var ROLES={hr:{"hr.view":true,"hr.edit":true,"hr.self":true},manager:{"hr.self":true,"hr.approve.branch":true},employee:{"hr.self":true}}, out={};
    amAdmin=function(){ return false };
    /* waits without timers: past five minutes a hidden window runs a chain of timers once a minute, the stand-in server answers in microtasks */
    var tick=async function(){ for(var i=0;i<30;i++) await null };
    for(var k in ROLES){ S.cloud.access={perms:ROLES[k]}; HRV.team=null; HRV.me=null; S.tab="hrhome"; render(); await tick(); render(); await tick();
      out[k]=S.tab+"|"+Array.prototype.filter.call(document.querySelectorAll('#sideTabs .sbGrp[data-g="hrm"] + .sbGrpBody .sbTab'),function(b){ return true }).length }
    amAdmin=adm0; S.cloud.access=acc0; var seen=1;   /* every branch one by one: tools/test-branches-hr.js (slow: a branch change redraws its forecasts), and the order of every branch: tools/diff-orders.js */
    window.removeEventListener("error",onErr); hrmRpc=keep; HRV.team=null; HRV.me=null; HRM.emps=null; S.tab="home"; render();   /* leave the app as it opens */
    out.branches=seen; out.errs=errs; return JSON.stringify(out) })()`));
  check('every role lands on its screen: HR on the front page, a manager on فريقي, an employee on بوابتي', /^hrhome\|/.test(rm.hr) && /^hrteam\|/.test(rm.manager) && /^hrme\|/.test(rm.employee), J(rm));
  check('a manager and an employee are not offered the HR front page; HR is', +rm.hr.split('|')[1] > +rm.manager.split('|')[1] && +rm.manager.split('|')[1] >= 1 && +rm.employee.split('|')[1] >= 1, J(rm));
  check('no page error for any role (every branch: tools/test-branches-hr.js)', rm.errs.length === 0, J(rm));
  console.log('  [time] end of checks', new Date().toISOString());
});
