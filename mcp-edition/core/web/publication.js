/* Publish the shared administrator draft and inspect bounded recovery history. */
const publicationState={name:'',busy:false,generation:0,preview:null,attempt:null,retryable:false,history:[]};
const publicationStyle=document.createElement('style');
publicationStyle.textContent=`
#btnPublication[hidden],#publicationDialog[hidden],#publicationDialog [hidden]{display:none}
#publicationDialog .rm-review-body{width:min(800px,100%);min-width:0;max-width:100%;max-height:calc(100dvh - 24px);overflow-wrap:anywhere}
#publicationDialog .rm-review-card,#publicationDialog .rm-review-head>*{min-width:0;max-width:100%;box-sizing:border-box}
#publicationDialog button{white-space:normal;overflow-wrap:anywhere;max-width:100%;box-sizing:border-box}
#publicationDialog input[type=checkbox]{width:22px;height:22px;margin:0}
#publicationDialog label span{min-width:0}
.rm-publication-options{display:flex;flex-wrap:wrap;gap:8px}
.rm-publication-options button{margin:0;text-align:left}
.rm-publication-detail{padding:8px 0;border-bottom:1px solid #8886}
.rm-publication-detail h4{margin:6px 0}
.rm-publication-context{white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0;padding:6px 8px;background:#8881;border-radius:6px}
#publicationDraftGuide{display:flex;gap:8px;align-items:center;flex-wrap:wrap;overflow-wrap:anywhere}
#publicationDraftGuide[hidden]{display:none}
#publicationDraftGuide button{min-height:40px}
@media(max-width:600px){#publicationDialog .rm-review-body{max-height:calc(100dvh - 8px);padding:10px}
#publicationDialog .rm-review-card{padding:10px}}
.rm-publication-summary{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 16px}
.rm-publication-summary dt,.rm-publication-summary dd{margin:0;overflow-wrap:anywhere}
.rm-publication-check{display:flex;gap:8px;align-items:flex-start;margin-top:12px}
.rm-publication-check input{flex:none;margin-top:5px}
#publicationDialog label,#publicationDialog button{min-height:44px}
#publicationDialog .rm-publication-history{overflow-wrap:anywhere}
#publicationDialog .rm-publication-issue{margin:8px 0;overflow-wrap:anywhere}
`;
document.head.append(publicationStyle);
const publicationEntry=document.createElement('button');
publicationEntry.id='btnPublication';publicationEntry.className='btn';publicationEntry.type='button';
publicationEntry.textContent='发布与回滚';publicationEntry.hidden=true;
publicationEntry.style.cssText='min-height:44px;margin-top:8px';
$('#btnReview').after(publicationEntry);
const publicationDialog=document.createElement('div');
publicationDialog.id='publicationDialog';publicationDialog.className='rm-review';publicationDialog.hidden=true;
publicationDialog.innerHTML=`<section class="rm-review-body" role="dialog" aria-modal="true" aria-labelledby="publicationTitle">
<div class="rm-review-head"><strong id="publicationTitle">发布与回滚</strong><button id="publicationClose" class="btn" type="button">关闭</button></div>
<p id="publicationBook"></p>
<p>发布会将本书整份共享草稿切换为正式正文，并迁移目录、批注和阅读进度。请先处理下方的定位异常。</p>
<div class="rm-review-head"><button id="publicationPreview" class="btn" type="button">校验共享草稿</button><button id="publicationHistoryRefresh" class="btn" type="button">刷新恢复记录</button></div>
<p id="publicationMessage" role="status" aria-live="polite"></p>
<article id="publicationPreviewCard" class="rm-review-card" hidden>
<h3 id="publicationPreviewTitle"></h3><div id="publicationSummary"></div><div id="publicationIssues"></div>
<label id="publicationAcknowledgeLabel" class="rm-publication-check"><input id="publicationAcknowledge" type="checkbox" aria-describedby="publicationConfirmHint"><span id="publicationAcknowledgeText"></span></label>
<p id="publicationConfirmHint" role="status" aria-live="polite"></p>
<button id="publicationConfirm" class="btn primary" type="button" disabled>确认发布</button>
<button id="publicationRetry" class="btn" type="button" hidden>重试本次确认</button>
</article>
<h3>短期恢复记录</h3><p>仅可选择允许清理的旧恢复材料。清理不会改动当前正文，但选中材料清理后无法再用于回滚。</p>
<div id="publicationHistory" class="rm-publication-history"></div>
<button id="publicationCleanupPreview" class="btn" type="button" disabled>预览清理所选旧记录</button>
</section>`;
document.body.append(publicationDialog);

function publicationNode(tag,text,cls=''){
  const node=document.createElement(tag);node.textContent=text;if(cls)node.className=cls;return node;
}
function publicationButton(text,fn,available=true){
  const button=publicationNode('button',text,'btn');button.type='button';button.dataset.publicationEnabled=available?'1':'0';button.onclick=fn;return button;
}
function publicationCount(value){return Number.isSafeInteger(value)&&value>=0?value.toLocaleString():'—';}
function publicationBytes(value){
  if(!Number.isFinite(value)||value<0)return '未知大小';
  return value>=1024*1024?(value/(1024*1024)).toFixed(2)+' MiB':Math.ceil(value/1024)+' KiB';
}
function publicationRequestId(){
  const suffix=typeof crypto.randomUUID==='function'?crypto.randomUUID():Date.now().toString(36)+'_'+Math.random().toString(36).slice(2);
  return 'publication_'+suffix;
}
function publicationSelectedIds(){
  return [...$('#publicationHistory').querySelectorAll('input[data-publication-id]:checked')].map(node=>node.dataset.publicationId);
}
function publicationSync(){
  const busy=publicationState.busy,preview=publicationState.preview;
  publicationDialog.setAttribute('aria-busy',String(busy));
  for(const node of publicationDialog.querySelectorAll('button,input'))node.disabled=busy||node.dataset.publicationEnabled==='0';
  $('#publicationConfirm').disabled=busy||!preview?.valid||!preview.canCommit||!$('#publicationAcknowledge').checked;
  $('#publicationAcknowledge').disabled=busy||!preview?.valid||!preview.canCommit;
  $('#publicationRetry').hidden=!publicationState.retryable||!publicationState.attempt;
  $('#publicationRetry').disabled=busy||!publicationState.retryable||!publicationState.attempt;
  $('#publicationCleanupPreview').disabled=busy||!publicationSelectedIds().length;
  publicationEntry.disabled=busy;
  // Disabling the focused control during a request moves focus to the document.
  // Put it back inside the modal when requests finish so Escape/Tab stay local.
  if(!busy&&!publicationDialog.hidden&&!publicationDialog.contains(document.activeElement))$('#publicationClose').focus();
}
function publicationInvalidate(message=''){
  if(publicationState.preview)publicationState.preview.valid=false;
  $('#publicationAcknowledge').checked=false;
  if(message){$('#publicationMessage').textContent=message;$('#publicationConfirmHint').textContent=message;}
  publicationSync();
}
function refreshPublicationControls(){
  publicationEntry.hidden=!canManageLibrary||!state.book;
  if(!publicationDialog.hidden&&(!canManageLibrary||!state.book||state.book.name!==publicationState.name)){
    publicationInvalidate('书籍或权限已变化，请重新打开后校验。');
    if(!publicationState.busy)publicationClose();
  }
}
async function publicationApi(path,data){
  let response;
  try{
    response=await fetchAuth(path,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  }catch(cause){const error=Error('连接中断，请检查网络后重试。');error.retryable=true;throw error;}
  let result;
  try{result=await response.json();}
  catch(cause){const error=Error('未收到完整结果，请重新校验当前状态。');error.status=response.status;error.retryable=response.ok||response.status>=500;throw error;}
  if(!response.ok||!result||result.ok!==true){
    const error=Error(typeof result?.error==='string'?result.error:'发布请求失败');
    error.status=response.status;error.retryable=response.status>=500;throw error;
  }
  return result;
}
function publicationClose(){
  if(publicationState.busy)return;
  publicationDialog.hidden=true;publicationState.generation++;navigationOpen=false;
  $('#btnLib').focus();
}
$('#publicationClose').onclick=publicationClose;
publicationDialog.addEventListener('keydown',event=>{
  event.stopPropagation();
  if(event.key==='Escape'){publicationClose();return;}
  if(event.key==='Tab'){
    const nodes=[...publicationDialog.querySelectorAll('button,input,[tabindex]')].filter(node=>!node.disabled&&node.getClientRects().length);
    const first=nodes[0],last=nodes[nodes.length-1];
    if(first&&event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    else if(last&&!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  }
});
publicationEntry.onclick=async()=>{
  if(publicationState.busy||!canManageLibrary||!state.book)return;
  if(draftDirty()){toast('请先保存当前草稿输入，再打开发布与回滚。',5000);return;}
  if(!await closeDraftEditor())return;
  closePanels();navigationOpen=true;clearTimeout(saveTimer);saveTimer=null;
  // Stop speech only after suppressing its normal final progress save.
  if(tts.state!=='idle')ttsStopInternal(true);
  if(publicationState.name!==state.book.name){
    publicationState.name=state.book.name;publicationState.preview=null;publicationState.attempt=null;publicationState.retryable=false;
    $('#publicationPreviewCard').hidden=true;
  }
  $('#publicationBook').textContent='书籍：'+publicationState.name;
  publicationDialog.hidden=false;$('#publicationClose').focus();
  await publicationLoadHistory();
};
$('#publicationPreview').onclick=()=>publicationPreview('publish');
$('#publicationHistoryRefresh').onclick=()=>publicationLoadHistory();
$('#publicationAcknowledge').onchange=publicationSync;
$('#publicationConfirm').onclick=()=>publicationCommit(false);
$('#publicationRetry').onclick=()=>publicationCommit(true);
$('#publicationCleanupPreview').onclick=()=>publicationPreview('cleanup');

async function publicationLoadHistory(){
  if(publicationState.busy)return;
  const generation=++publicationState.generation;publicationState.busy=true;publicationSync();
  try{
    const result=await publicationApi('/api/publication/history?'+new URLSearchParams({name:publicationState.name}));
    if(generation!==publicationState.generation)return;
    if(!Array.isArray(result.items))throw Error('恢复记录格式无效，请刷新重试。');
    const selected=new Set(publicationSelectedIds());publicationState.history=result.items;
    $('#publicationHistory').replaceChildren();
    if(!result.items.length)$('#publicationHistory').append(publicationNode('p','暂无恢复记录。'));
    for(const row of result.items){
      const card=publicationNode('article','','rm-review-card');card.dataset.publicationId=String(row.publication_id);
      const action=row.action==='rollback'?'回滚':'发布';
      card.append(publicationNode('h4',action+' · '+(row.created_at||'时间未知')),
        publicationNode('p','记录：'+row.publication_id+' · 状态：'+row.status+' · '+publicationBytes(row.bytes),'rm-review-meta'));
      if(row.can_rollback===true)card.append(publicationButton('校验回滚影响',()=>publicationPreview('rollback',row.publication_id)));
      if(row.can_cleanup===true){
        const label=publicationNode('label','','rm-publication-check'),input=document.createElement('input');
        input.type='checkbox';input.dataset.publicationId=String(row.publication_id);input.checked=selected.has(String(row.publication_id));
        input.onchange=()=>{
          if(publicationState.preview?.action==='cleanup')publicationInvalidate('清理选择已变化，请重新预览。');
          publicationSync();
        };
        label.append(input,publicationNode('span','选择这份旧恢复材料进行清理'));card.append(label);
      }
      $('#publicationHistory').append(card);
    }
    if(!publicationState.preview)$('#publicationMessage').textContent='请先校验共享草稿，或选择一条恢复记录校验回滚影响。';
  }catch(error){publicationInvalidate(error.message+' 已有摘要仍保留，请重新校验后确认。');}
  finally{publicationState.busy=false;publicationSync();}
}
const publicationIssueText = {
  point_overlap: '原保存位置的文字已被删除或替换。',
  point_quote_changed: '保存位置附近的文字已变化，暂时无法定位。',
  old_progress_anchor_mismatch: '原保存位置与正文不一致，请该读者重新保存位置后校验。',
  unverified_progress: '原保存位置缺少可靠的定位信息，请该读者重新保存位置后校验。',
  missing_progress_offset: '此阅读记录缺少位置，请该读者重新保存位置后校验。',
  progress_length_mismatch: '阅读记录里的正文长度与正式正文不符，请该读者重新保存位置。',
  invalid_offset: '原位置超出正文范围或落在字符中间。',
  old_quote_mismatch: '原记录中的文字和正式正文对不上。',
  new_quote_mismatch: '此记录对应的文字在新版正文中已变化。',
  range_overlap: '草稿修改了这条划线覆盖的文字。请调整草稿，保留原划线及关联批注。',
  insertion_inside_range: '草稿在划线中间插入了文字。请调整草稿，保留原划线及关联批注。',
  unresolved_chapters: '目录项原来的位置已被修改，请确认新标题或重新绑定。',
  chapter_heading_changed: '草稿修改了章节标题，请核对目录名称和跳转位置。',
  chapter_origin_unverified: '旧章节标题和定位原文对不上，请核对草稿中的位置。',
  base_revision_mismatch: '正式正文版本已变，草稿保留。请先核对正式版和草稿来源。',
  operation_before_mismatch: '草稿编辑与上一版正文不一致。请重新打开草稿，核对相关修改。',
  invalid_draft: '草稿或目录数据有误。请检查草稿和备份。',
  candidate_validation_failed: '正文或目录无法通过校验，请先检查草稿及目录。',
  invalid_progress_record: '阅读记录的位置或版本无效，请该读者在正式版重新保存位置。',
  invalid_tts_offset: '朗读位置无效，请该读者在正式版重新保存朗读位置。',
  navigation_version_mismatch: '正式目录和正文的版本不一致，请刷新后核对。',
};
function publicationRenderIssue(issue, preview) {
  const card = publicationNode('div', '', 'rm-publication-detail');
  const text = publicationIssueText[issue.code] || '这条记录无法可靠定位，请核对原记录与草稿。';
  const subject = issue.chapter_title || (issue.reader_id ? issue.reader_id + ' 的' + issue.position_kind :
    issue.record_id?.startsWith('progress:') ? issue.record_id.slice(9).replace(/:tts$/, '') + ' 的阅读记录' :
    issue.original_text ? '划线' : '');
  if (subject) card.append(publicationNode('h4', subject));
  card.append(publicationNode('p', text, 'rm-review-issue rm-publication-issue'));
  if (issue.original_text) card.append(publicationNode('p', '原文 · ' + issue.original_text, 'rm-publication-context'));
  if (issue.chapter_id || issue.current_text) {
    card.append(publicationNode('p', '草稿中的文字 · ' + (issue.current_text || '定位处没有可核对的文字'), 'rm-publication-context'));
  }
  if (typeof issue.edit_before === 'string' && typeof issue.edit_after === 'string') {
    card.append(publicationNode('p', '相关修改 · ' + (issue.edit_before || '（空）') +
      ' → ' + (issue.edit_after || '（已删除）'), 'rm-publication-context'));
  }
  if (preview.action === 'publish' && issue.chapter_id) {
    const buttons = publicationNode('div', '', 'rm-publication-options');
    if (Number.isSafeInteger(issue.draft_offset))
      buttons.append(publicationButton('定位到草稿', () => publicationLocate(issue, preview)));
    if (issue.new_title)
      buttons.append(publicationButton('确认章节名为「' + issue.new_title + '」', () => publicationResolveIssue(issue, preview, 'rename')));
    buttons.append(publicationButton('重新绑定章节', () => publicationLocate(issue, preview, true)));
    if (issue.can_undo)
      buttons.append(publicationButton('撤销相关修改', () => publicationResolveIssue(issue, preview, 'undo')));
    else if (issue.operation_id)
      card.append(publicationNode('p', '这次修改已有关联步骤，或关联已通过的校对。可直接重新绑定章节。'));
    card.append(buttons);
  }
  if (Number.isSafeInteger(issue.old_offset)) card.append(publicationNode('p', '原位置 ' + issue.old_offset));
  if (preview.action === 'publish' && issue.resolution_id && Array.isArray(issue.options)){
    const buttons = publicationNode('div', '', 'rm-publication-options');
    for (const option of issue.options){
      const label = option.action === 'reset' ? '重置到书首' : '移到最近有效位置';
      const button = publicationButton(label + '（' + option.offset + '）' +
        (option.excerpt ? ' · ' + option.excerpt : ''), () => {
          publicationPreview('publish', '', {...preview.choices, [issue.resolution_id]:option.action});
        });
      button.dataset.resolution = option.action;
      buttons.append(button);
    }
    card.append(buttons);
  }
  if (preview.action === 'publish' && !issue.chapter_id) {
    const buttons = publicationNode('div', '', 'rm-publication-options');
    if (Number.isSafeInteger(issue.draft_offset))
      buttons.append(publicationButton('定位到草稿', () => publicationLocate(issue, preview)));
    if (issue.can_undo)
      buttons.append(publicationButton('撤销相关修改', () => publicationResolveIssue(issue, preview, 'undo')));
    if (buttons.childElementCount) card.append(buttons);
  }
  return card;
}
let publicationChapterBinding = null;
const publicationDraftGuide = publicationNode('div', '', '');
publicationDraftGuide.id = 'publicationDraftGuide';
publicationDraftGuide.hidden = true;
$('#draftBanner').append(publicationDraftGuide);

function publicationClearBinding(){
  publicationChapterBinding = null;
  publicationDraftGuide.hidden = true;
}

async function publicationRecheck(choices={}){
  publicationClearBinding();
  await publicationEntry.onclick();
  if (!publicationDialog.hidden) await publicationPreview('publish', '', choices);
}

async function publicationLocate(issue, preview, bind=false){
  if (publicationState.busy || !preview.valid) return;
  publicationState.busy = true;
  publicationSync();
  try {
    const query = new URLSearchParams({name:publicationState.name});
    if (Number.isSafeInteger(issue.draft_offset)) query.set('offset', issue.draft_offset);
    const draft = await publicationApi('/api/draft?' + query);
    if (draft.draft_revision !== preview.result.draft_revision || draft.book_revision !== preview.result.base_revision)
      throw Error('草稿或目录已变化，请重新校验。');
    publicationState.busy = false;
    publicationInvalidate();
    publicationClose();
    state.book = {...draft, chars:draft.total_units, progress:{}};
    notesCache.list=[];notesCache.name='';notesCache.revision='';
    applyDraftView(draft);
    if (Number.isSafeInteger(issue.draft_offset)) await jumpTo(issue.draft_offset, issue.current_text, true);
    publicationChapterBinding = bind ? {issue, name:draft.name, revision:draft.draft_revision, choices:preview.choices} : null;
    const instruction = bind ? '选中新的章节标题，再点「绑定到此章节」' :
      issue.chapter_title ? '已定位到草稿中的「' + issue.chapter_title + '」' : '已定位到草稿中的相关文字';
    publicationDraftGuide.replaceChildren(publicationNode('span', instruction),
      publicationButton('返回发布校验', () => publicationRecheck(preview.choices)));
    publicationDraftGuide.hidden = false;
  } catch (error) {
    publicationInvalidate(error.message);
  } finally {
    publicationState.busy = false;
    publicationSync();
  }
}

async function publicationResolveIssue(issue, preview, action){
  if (publicationState.busy || !preview.valid) return;
  if (action === 'undo' && !confirm('撤销此次草稿修改，并恢复修改前的文字？')) return;
  publicationState.busy = true;
  publicationInvalidate('正在处理定位异常并重新校验…');
  try {
    const result = await publicationApi('/api/publication/resolve-issue', {
      name:publicationState.name, preview_digest:preview.digest, issue_id:issue.chapter_id || issue.record_id,
      action, progress_resolutions:preview.choices
    });
    if (state.book?.isDraft) {
      const draft = await publicationApi('/api/draft?' + new URLSearchParams({name:publicationState.name}));
      applyDraftView(draft);
    }
    publicationAcceptPreview(result, 'publish', '', [], result.progress_resolutions || {});
  } catch (error) {
    publicationInvalidate(error.message + ' 请重新校验。');
  } finally {
    publicationState.busy = false;
    publicationSync();
  }
}

async function publicationReturnToDraft(){
  publicationClose();
  try { await enterDraft(); }
  catch (error) { toast(error.message, 6000); }
}
function publicationRenderPreview(preview){
  const result=preview.result;$('#publicationPreviewCard').hidden=false;
  $('#publicationSummary').replaceChildren();$('#publicationIssues').replaceChildren();
  $('#publicationAcknowledge').checked=false;
  if(preview.action==='cleanup'){
    $('#publicationPreviewTitle').textContent='清理影响';
    $('#publicationSummary').append(publicationNode('p','将清理 '+publicationCount(result.count)+' 份旧恢复材料，释放约 '+publicationBytes(result.bytes)+'。当前正文、批注和阅读进度保留。'));
    $('#publicationAcknowledgeText').textContent='我确认清理以上旧恢复材料，清理后无法再用它们回滚。';
    $('#publicationConfirm').textContent='确认清理旧恢复材料';
  }else{
    const rollback=preview.action==='rollback',summary=result.summary||{};
    $('#publicationPreviewTitle').textContent=rollback?'回滚影响':'整份共享草稿发布影响';
    const list=document.createElement('dl');list.className='rm-publication-summary';
    const rows=[['正文长度',publicationCount(summary.old_units)+' → '+publicationCount(summary.new_units)],
      ['草稿编辑',publicationCount(summary.edit_count)],['划线',publicationCount(summary.highlight_count)],
      ['批注',publicationCount(summary.annotation_count)],['阅读进度',publicationCount(summary.progress_count)],
      ['目录项',publicationCount(summary.chapter_count) + (summary.pending_chapters ? '，另有 ' + summary.pending_chapters + ' 项待绑定' : '')]];
    for(const [label,count] of rows)list.append(publicationNode('dt',label),publicationNode('dd',count));
    $('#publicationSummary').append(list);
    const issues=Array.isArray(result.issues)?result.issues:[],total=Number.isSafeInteger(result.issues_total)?result.issues_total:issues.length;
    const details = $('#publicationIssues');
    const moves = Array.isArray(summary.progress_relocations) ? summary.progress_relocations : [];
    if (moves.length) {
      details.append(publicationNode('h4', '待发布的位置调整'));
      for (const move of moves) details.append(publicationNode('p', move.reader_id + ' 的' + move.position_kind +
        ' · ' + move.old_offset + ' → ' + move.offset + (move.action === 'reset' ? '（重置到书首）' : '') +
        (move.excerpt ? ' · ' + move.excerpt : '')));
      details.append(publicationButton('撤销位置调整', () => publicationPreview('publish')));
    }
    details.append(publicationNode('p', '定位异常 ' + publicationCount(total) + ' 项' +
      (total ? '。处理完后即可确认。' : '。')));
    for (const issue of issues.slice(0,100)) details.append(publicationRenderIssue(issue, preview));
    if (total > issues.length) details.append(publicationNode('p', '还有其他异常，处理后重新校验即可查看。'));
    if (!rollback && issues.some(issue => !issue.resolution_id && !issue.chapter_id))
      details.append(publicationButton('返回草稿处理', publicationReturnToDraft));
    $('#publicationAcknowledgeText').textContent=rollback?'我已核对影响，确认回滚正文并迁移当前批注和阅读进度。':'我已核对影响，确认发布本书整份共享草稿。';
    $('#publicationConfirm').textContent=rollback?'确认回滚':'确认发布整份草稿';
  }
  $('#publicationAcknowledgeLabel').hidden=false;
  const blockers=Array.isArray(result.blockers)?result.blockers:[];
  const reason=blockers.map(item=>item.message).filter(message=>typeof message==='string').join(' ');
  const messages = [];
  if (reason) messages.push(reason);
  if (result.issues_total) messages.push('有定位异常，请使用上方的处理入口。');
  const message=preview.canCommit?'校验完成。请核对摘要，再勾选确认。':messages.join(' ')||'本次操作暂不能确认，请重新校验。';
  $('#publicationMessage').textContent=message;
  $('#publicationConfirmHint').textContent=message;
  publicationSync();
}
function publicationAcceptPreview(result, action, publicationId, ids, choices){
  const digest=action==='cleanup'?result.digest:result.preview_digest;
  if(typeof digest!=='string'||!digest||(action!=='cleanup'&&(result.action!==action||typeof result.can_commit!=='boolean'))){
    throw Error('校验结果格式无效，请重新校验。');
  }
  publicationState.preview={action,publicationId,ids,digest,result,choices,valid:true,canCommit:action==='cleanup'?result.count>0:result.can_commit};
  publicationState.attempt=null;publicationState.retryable=false;
  publicationRenderPreview(publicationState.preview);
}
async function publicationPreview(action,publicationId='',choices={}){
  if(publicationState.busy||!canManageLibrary||state.book?.name!==publicationState.name)return;
  const ids=action==='cleanup'?publicationSelectedIds():[];
  if(action==='cleanup'&&!ids.length)return;
  publicationState.busy=true;publicationInvalidate('正在校验影响…');
  try{
    const payload={name:publicationState.name};
    if(action==='publish' && Object.keys(choices).length)payload.progress_resolutions=choices;
    if(action==='rollback')payload.publication_id=publicationId;
    if(action==='cleanup')payload.publication_ids=ids;
    const result=await publicationApi('/api/publication/'+(action==='publish'?'preview':action==='rollback'?'rollback-preview':'cleanup-preview'),payload);
    publicationAcceptPreview(result, action, publicationId, ids, choices);
  }catch(error){publicationInvalidate(error.message+' 已有摘要仍保留，请重新校验。');}
  finally{publicationState.busy=false;publicationSync();}
}
async function publicationCommit(retry){
  if(publicationState.busy||!canManageLibrary||state.book?.name!==publicationState.name)return;
  const preview=publicationState.preview;
  if(retry){if(!publicationState.retryable||!publicationState.attempt)return;}
  else{
    if(!preview?.valid||!preview.canCommit||!$('#publicationAcknowledge').checked)return;
    const payload={name:publicationState.name},action=preview.action;
    if(action==='cleanup')Object.assign(payload,{publication_ids:[...preview.ids],confirm_digest:preview.digest});
    else{
      Object.assign(payload,{preview_digest:preview.digest,request_id:publicationRequestId()});
      if(action==='publish' && Object.keys(preview.choices).length)payload.progress_resolutions=preview.choices;
      if(action==='rollback')payload.publication_id=preview.publicationId;
    }
    publicationState.attempt={action,payload,path:'/api/publication/'+(action==='publish'?'commit':action==='rollback'?'rollback':'cleanup')};
  }
  const attempt=publicationState.attempt;publicationState.busy=true;publicationState.retryable=false;
  publicationInvalidate('正在确认，请勿重复操作…');
  let result;
  try{result=await publicationApi(attempt.path,attempt.payload);}
  catch(error){
    publicationState.retryable=error.retryable===true;
    const message=error.message+(publicationState.retryable?' 上次确认结果尚未确定；可重试本次确认，或重新校验当前状态。':'');
    $('#publicationMessage').textContent=message;
    $('#publicationConfirmHint').textContent=message;
  }
  if(!result){publicationState.busy=false;publicationSync();return;}
  publicationState.attempt=null;publicationState.retryable=false;publicationState.preview=null;
  $('#publicationPreviewCard').hidden=true;
  if(attempt.action==='cleanup'){
    publicationState.busy=false;publicationSync();toast('所选旧恢复材料已清理，当前正文和阅读记录保留。',5000);
    await publicationLoadHistory();return;
  }
  const name=publicationState.name,label=attempt.action==='rollback'?'回滚':'发布';
  publicationDialog.hidden=true;publicationState.generation++;closePanels();navigationOpen=true;
  try{
    if(typeof publicationRefreshBook!=='function')throw Error('正式阅读界面尚未就绪');
    await publicationRefreshBook(name);
    toast(label+'已完成；当前为临时阅读位置，请按需设置续读点。',6000);
  }catch(error){toast(label+'已完成，但正文刷新失败：'+error.message+'。请刷新页面后核对正式版本。',9000);}
  finally{navigationOpen=false;publicationState.busy=false;publicationSync();refreshPublicationControls();}
}
refreshPublicationControls();
