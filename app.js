const {useState, useMemo, useEffect, useCallback, useRef} = React;

const TOV_CLASSES = ['Barbarian','Bard','Cleric','Druid','Fighter','Mechanist','Monk','Paladin','Ranger','Rogue','Sorcerer','Theurge','Vanguard','Warlock','Witch','Wizard'];
const TRADITIONS = ['Arcane','Divine','Primordial','Wyrd'];
const SCHOOLS = ['Abjuration','Conjuration','Divination','Enchantment','Evocation','Illusion','Necromancy','Transmutation'];
const SPELL_CLASSES = ['Bard','Cleric','Druid','Paladin','Ranger','Sorcerer','Theurge','Warlock','Witch','Wizard'];
const LEVELS = [0,1,2,3,4,5,6,7,8,9];
const CIRCLE_NAMES = ['Cantrip','1st Circle','2nd Circle','3rd Circle','4th Circle','5th Circle','6th Circle','7th Circle','8th Circle','9th Circle'];
const LVL_SHORT = l => l === 0 ? 'C' : String(l);

// Theurges cast from both the Arcane and Divine lists (PG2), so tag every spell on either list.
SPELLS_DATA.forEach(s=>{
  if(!Array.isArray(s.classes)) s.classes=[];
  if((s.traditions||[]).some(t=>t==='Arcane'||t==='Divine')&&!s.classes.includes('Theurge')) s.classes.push('Theurge');
});

function togArr(arr, val) { return arr.includes(val) ? arr.filter(x=>x!==val) : [...arr, val]; }

// LocalStorage helpers
function loadChars() {
  try { return JSON.parse(localStorage.getItem('tov_characters')||'[]'); } catch { return []; }
}
function saveChars(chars) {
  try { localStorage.setItem('tov_characters', JSON.stringify(chars)); } catch {}
}
// Rename (newName) or remove (newName=null) a spell everywhere a character references it.
function replaceSpellInCharacters(oldName, newName) {
  const fix = a => Array.isArray(a) ? [...new Set(newName ? a.map(x => x === oldName ? newName : x) : a.filter(x => x !== oldName))] : a;
  let changed = false;
  const next = loadChars().map(c => {
    const touched = [c.knownSpells, c.preparedSpells, c.roteSpells, c.roteFreeUsed].some(a => Array.isArray(a) && a.includes(oldName)) || c.masteredSpell === oldName;
    if (!touched) return c;
    changed = true;
    return { ...c, knownSpells: fix(c.knownSpells), preparedSpells: fix(c.preparedSpells), roteSpells: fix(c.roteSpells), roteFreeUsed: fix(c.roteFreeUsed),
      masteredSpell: c.masteredSpell === oldName ? (newName || '') : c.masteredSpell };
  });
  if (changed) { saveChars(next); try { window.dispatchEvent(new Event('tov-characters-changed')); } catch {} }
  return changed;
}
// ── Free vs Pro ─────────────────────────────────────────────────
// Until store purchases (RevenueCat) are wired in, Pro is a developer test switch.
// Open the app once with ?dev=1 to reveal the switch in Settings.
const FREE_LIMITS={characters:1,homebrew:3};
// Testing phase: everyone is Pro by default. Set to false when store purchases go live.
const DEFAULT_PRO=true;
const PRO_FILTER_KEYS=['selSave','selCast'];
const ProContext=React.createContext({isPro:false,openPaywall:()=>{},openSignIn:()=>{},devMode:false,setDevPro:()=>{}});
function useEntitlement(){ return React.useContext(ProContext); }
function loadDevPro(){ try{ const v=localStorage.getItem('tov_dev_pro'); return v===null?null:v==='1'; }catch{ return null; } }
function saveDevPro(v){ try{ localStorage.setItem('tov_dev_pro',v?'1':'0'); }catch{} }
function loadDevMode(){
  try{
    const q=new URLSearchParams(location.search).get('dev');
    if(q==='1') localStorage.setItem('tov_dev','1');
    if(q==='0') localStorage.removeItem('tov_dev');
    return localStorage.getItem('tov_dev')==='1';
  }catch{ return false; }
}
// The Pro offer shown once per launch to Free users, unless they tick "Don't show this again".
function loadHideLaunchOffer(){ try{ return localStorage.getItem('tov_hide_pro_offer')==='1'; }catch{ return false; } }
function saveHideLaunchOffer(v){ try{ if(v) localStorage.setItem('tov_hide_pro_offer','1'); else localStorage.removeItem('tov_hide_pro_offer'); }catch{} }
// ── When Pro ends ───────────────────────────────────────────────
// The player picks one character and three homebrew spells to keep. The rest get frozen:true,
// which an active Pro subscription clears. There is no swapping, but permanently deleting an
// active one opens its place, which can go to something new or to a frozen one.
function isFrozen(x,isPro){ return !isPro&&!!x.frozen; }
function activeCount(list){ return list.filter(x=>!x.frozen).length; }
function needsActiveChoice(chars,isPro){ return !isPro&&activeCount(chars)>FREE_LIMITS.characters; }
function needsReplacement(chars,isPro){ return !isPro&&chars.length>0&&activeCount(chars)===0; }
function needsHomebrewChoice(spells,isPro){ return !isPro&&activeCount(spells)>FREE_LIMITS.homebrew; }
function thaw({frozen,...rest}){ return rest; }
function saveCharsAndNotify(next){ saveChars(next); try{ window.dispatchEvent(new Event('tov-characters-changed')); }catch{} return next; }
function keepOneActive(id){ return saveCharsAndNotify(loadChars().map(c=>c.id===id?thaw(c):{...c,frozen:true})); }
function keepHomebrewActive(ids){ saveHomebrewSpells(loadHomebrewSpells().map(s=>s.frozen||ids.includes(s.id)?s:{...s,frozen:true})); }
function unfreezeAll(){
  const chars=loadChars();
  if(chars.some(c=>c.frozen)) saveCharsAndNotify(chars.map(thaw));
  const spells=loadHomebrewSpells();
  if(spells.some(s=>s.frozen)) saveHomebrewSpells(spells.map(thaw));
}
function freezeButton(label,onClick,{primary=false,disabled=false}={}){
  return React.createElement('button',{type:'button',disabled,onClick,
    style:{width:'100%',marginTop:'10px',padding:'13px',borderRadius:'10px',border:'1px solid '+(primary?'var(--accent)':'var(--border2)'),background:primary?'var(--accent)':'var(--bg3)',color:primary?'var(--bg2)':'var(--text)',
      fontSize:'15px',fontWeight:primary?700:600,fontFamily:'Inter,sans-serif',cursor:disabled?'default':'pointer',opacity:disabled?0.5:1}},label);
}
// Shared layout for the choices below. items: [{id,name,sub}]; max>1 allows several picks.
function FreezeChooser({title,intro,note,items,max=1,confirmLabel,onConfirm,children}){
  const [picks,setPicks]=useState([]);
  const multi=max>1;
  const toggle=id=>setPicks(p=>!multi?[id]:p.includes(id)?p.filter(x=>x!==id):p.length<max?[...p,id]:p);
  const ready=picks.length===max;
  const text=(t,margin,size)=>React.createElement('p',{style:{fontSize:size,color:'var(--text2)',lineHeight:1.5,textAlign:'center',margin}},t);
  return React.createElement('div',{style:{padding:'4px 0 16px'}},
    React.createElement('div',{style:{fontFamily:"'Cinzel',serif",fontSize:'20px',fontWeight:600,color:'var(--text)',textAlign:'center',margin:'8px 0'}},title),
    text(intro,'0 0 16px','14px'),
    React.createElement('div',{role:multi?'group':'radiogroup','aria-label':title},
      items.map(it=>{
        const on=picks.includes(it.id), full=multi&&!on&&picks.length>=max;
        return React.createElement('button',{key:it.id,type:'button',role:multi?'checkbox':'radio','aria-checked':on,disabled:full,className:'char-card',onClick:()=>toggle(it.id),
          style:{width:'100%',textAlign:'left',font:'inherit',color:'inherit',opacity:full?0.5:1,borderColor:on?'var(--accent)':undefined,background:on?'var(--accent-bg)':undefined}},
          React.createElement('div',{className:'char-info'},
            React.createElement('div',{className:'char-name'},it.name),
            it.sub&&React.createElement('div',{className:'char-sub'},it.sub)),
          React.createElement('span',{'aria-hidden':true,style:{width:'22px',height:'22px',borderRadius:multi?'6px':'50%',flexShrink:0,boxSizing:'border-box',border:on?'7px solid var(--accent)':'2px solid var(--border2)'}}));
      })),
    note&&text(note,'14px 0 4px','13px'),
    freezeButton(confirmLabel(items.filter(it=>picks.includes(it.id))),()=>onConfirm(picks),{primary:true,disabled:!ready}),
    children
  );
}
const charChoices=chars=>chars.map(c=>({id:c.id,name:c.name,sub:[(c.classes||[]).join(', '),c.totalLevel>0?`Level ${c.totalLevel}`:null].filter(Boolean).join(' · ')}));
function ChooseActiveCharacter({chars,onChosen}){
  const {openPaywall}=useEntitlement();
  return React.createElement(FreezeChooser,{title:'Choose Your Active Character',items:charChoices(chars.filter(c=>!c.frozen)),
    intro:'Your Pro subscription has ended. A free account includes one character. The others will be frozen until you subscribe again.',
    note:"You can't switch characters later without Pro. Frozen characters are kept, not deleted.",
    confirmLabel:([p])=>p?`Keep ${p.name} Active`:'Select a Character',onConfirm:([id])=>onChosen(keepOneActive(id))},
    freezeButton('Keep All with Pro',()=>openPaywall('frozen')));
}
// Shown once the active character has been deleted and only frozen ones are left.
function ReplaceActiveCharacter({chars,onChosen,onCreate}){
  const {openPaywall}=useEntitlement();
  return React.createElement(FreezeChooser,{title:'Choose Your Next Character',items:charChoices(chars),
    intro:onCreate?'You have no active character. Create a new one, or unfreeze one of these. The rest stay frozen.':'You have no active character. Unfreeze one of these, or create a new one on the Characters tab.',
    note:"You can't switch characters later without Pro.",
    confirmLabel:([p])=>p?`Unfreeze ${p.name}`:'Select a Character to Unfreeze',onConfirm:([id])=>onChosen(keepOneActive(id))},
    onCreate&&freezeButton('Create a New Character',onCreate),
    freezeButton('Unfreeze All with Pro',()=>openPaywall('frozen')));
}
function ChooseActiveHomebrew({spells}){
  const {openPaywall}=useEntitlement();
  const max=FREE_LIMITS.homebrew;
  return React.createElement(FreezeChooser,{title:`Choose ${max} Homebrew Spells`,max,
    items:spells.filter(s=>!s.frozen).map(s=>({id:s.id,name:s.name||'Unnamed Spell',sub:[s.circle||'Cantrip',s.school].filter(Boolean).join(' · ')})),
    intro:`Your Pro subscription has ended. A free account includes ${max} homebrew spells. The others will be frozen until you subscribe again.`,
    note:"You can't switch spells later without Pro. Frozen spells are kept, but your characters can't use them.",
    confirmLabel:p=>p.length<max?`Select ${max-p.length} More`:`Keep These ${max} Active`,onConfirm:keepHomebrewActive},
    freezeButton('Keep All with Pro',()=>openPaywall('frozen')));
}
function ProBadge(){ return React.createElement('span',{className:'pro-badge'},'Pro'); }

const PAYWALL_REASONS={
  characters:`Free includes ${FREE_LIMITS.characters} character. Pro lets you create as many as you like.`,
  frozen:`Free includes ${FREE_LIMITS.characters} character and ${FREE_LIMITS.homebrew} homebrew spells. Subscribe to Pro to unfreeze everything.`,
  homebrew:`Free includes ${FREE_LIMITS.homebrew} homebrew spells. Pro removes the limit.`,
  filters:'Saving Throw and Casting Time filters are part of Pro.',
  print:"Custom fonts, text size, and printing a character's spells in one tap are part of Pro."
};
function PaywallModal({reason,onClose,launch=false}){
  const [hideNext,setHideNext]=useState(false);
  const hideRef=useRef(false);
  const close=()=>{ if(launch&&hideRef.current) saveHideLaunchOffer(true); onClose(); };
  useEffect(()=>pushBack(close),[]);
  const perks=[
    ['Unlimited characters',`Free: ${FREE_LIMITS.characters}`],
    ['Unlimited homebrew spells',`Free: ${FREE_LIMITS.homebrew}`],
    ['Saving Throw & Casting Time filters',''],
    ['Print a character\'s spells in one tap, custom fonts & text size',''],
    ['Cloud sync across your devices','Sign in with email, Google, or Apple']
  ];
  return React.createElement('div',{onClick:close,style:{position:'fixed',inset:0,zIndex:9000,background:'rgba(0,0,0,0.7)',display:'flex',alignItems:'flex-end',justifyContent:'center'}},
    React.createElement('div',{role:'dialog','aria-modal':'true','aria-label':'Valiant Pro',onClick:e=>e.stopPropagation(),
      style:{width:'100%',maxWidth:'480px',background:'var(--bg2)',borderRadius:'20px 20px 0 0',padding:'24px 24px calc(24px + env(safe-area-inset-bottom, 0px))',maxHeight:'85vh',overflowY:'auto',border:'1px solid var(--border2)'}},
      React.createElement('div',{style:{width:'36px',height:'4px',background:'var(--border2)',borderRadius:'2px',margin:'0 auto 18px'}}),
      React.createElement('div',{style:{fontSize:'40px',color:'var(--accent)',textAlign:'center',lineHeight:1,marginBottom:'10px'}},'✦'),
      React.createElement('div',{style:{fontFamily:"'Cinzel',serif",fontSize:'22px',fontWeight:600,color:'var(--text)',textAlign:'center'}},'Valiant Pro'),
      reason&&PAYWALL_REASONS[reason]&&React.createElement('div',{style:{fontSize:'14px',color:'var(--text2)',textAlign:'center',margin:'8px 0 4px',lineHeight:1.5}},PAYWALL_REASONS[reason]),
      React.createElement('div',{style:{margin:'18px 0',display:'flex',flexDirection:'column',gap:'10px'}},
        perks.map(([t,sub])=>React.createElement('div',{key:t,style:{display:'flex',gap:'10px',alignItems:'flex-start'}},
          React.createElement('span',{style:{color:'var(--accent)',fontWeight:700,lineHeight:'20px'}},'✓'),
          React.createElement('div',null,
            React.createElement('div',{style:{fontSize:'14px',color:'var(--text)',lineHeight:'20px'}},t),
            sub&&React.createElement('div',{style:{fontSize:'12px',color:'var(--text3)'}},sub)
          )
        ))
      ),
      React.createElement('div',{style:{fontSize:'13px',color:'var(--text3)',textAlign:'center',marginBottom:'14px'}},'No ads, ever — on Free or Pro.'),
      React.createElement('button',{disabled:true,style:{width:'100%',padding:'13px',borderRadius:'10px',border:'1px solid var(--accent)',background:'var(--accent-bg)',color:'var(--accent)',fontSize:'15px',fontWeight:700,fontFamily:'Inter,sans-serif',opacity:0.7,cursor:'default'}},'Upgrades coming soon'),
      React.createElement('button',{onClick:close,style:{width:'100%',marginTop:'10px',padding:'12px',borderRadius:'10px',border:'1px solid var(--border2)',background:'var(--bg3)',color:'var(--text)',fontSize:'15px',fontWeight:600,fontFamily:'Inter,sans-serif',cursor:'pointer'}},'Not now'),
      launch&&React.createElement('label',{style:{display:'flex',alignItems:'center',justifyContent:'center',gap:'10px',marginTop:'14px',fontSize:'14px',color:'var(--text2)',cursor:'pointer'}},
        React.createElement('input',{type:'checkbox',checked:hideNext,onChange:e=>{hideRef.current=e.target.checked;setHideNext(e.target.checked);},
          style:{width:'20px',height:'20px',accentColor:'var(--accent)',cursor:'pointer',margin:0}}),
        "Don't show this again")
    )
  );
}
function DevProToggle(){
  const {isPro,setDevPro,devMode}=useEntitlement();
  if(!devMode) return null;
  return React.createElement('div',{style:{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'14px 16px',borderBottom:'1px solid var(--border)',gap:'12px'}},
    React.createElement('div',null,
      React.createElement('div',{style:{fontSize:'15px',fontWeight:600,color:'var(--text)'}},'Developer: Pro mode'),
      React.createElement('div',{style:{fontSize:'12px',color:'var(--text3)',marginTop:'2px'}},'Testing only. Open the app with ?dev=0 to hide this.')
    ),
    React.createElement('div',{role:'radiogroup','aria-label':'Plan',style:{display:'flex',background:'var(--bg3)',border:'1px solid var(--border2)',borderRadius:'10px',padding:'3px',gap:'2px',flexShrink:0}},
      [[false,'Free'],[true,'Pro']].map(([v,label])=>React.createElement('button',{key:label,type:'button',role:'radio','aria-checked':isPro===v,onClick:()=>setDevPro(v),
        style:{border:'none',borderRadius:'7px',padding:'6px 12px',fontSize:'13px',fontWeight:600,cursor:'pointer',fontFamily:'Inter,sans-serif',background:isPro===v?'var(--accent)':'transparent',color:isPro===v?'var(--bg2)':'var(--text2)'}},label))
    )
  );
}

function loadHomebrewSpells() {
  try { return JSON.parse(localStorage.getItem('tov_homebrew')||'[]'); } catch { return []; }
}
function saveHomebrewSpells(spells) {
  try { localStorage.setItem('tov_homebrew', JSON.stringify(spells)); } catch {}
  notifyHomebrewChanged();
}
// Homebrew spells can optionally appear in the main spell list, filters and class lists.
function loadHbInList(){ try{ return localStorage.getItem('tov_hb_in_list')==='1'; }catch{ return false; } }
function saveHbInList(v){ try{ localStorage.setItem('tov_hb_in_list',v?'1':'0'); }catch{} notifyHomebrewChanged(); }
function notifyHomebrewChanged(){ try{ window.dispatchEvent(new Event('tov-homebrew-changed')); }catch{} }
function homebrewAsSpells(){ return loadHomebrewSpells().map(s=>({...s,isHomebrew:true,classes:s.classes||[],traditions:s.traditions||[],tags:s.tags||[],saves:s.saves||[],damageTypes:s.damageTypes||[]})); }
function getSpellPool(){ return loadHbInList()?SPELLS_DATA.concat(homebrewAsSpells().filter(s=>!s.frozen)):SPELLS_DATA; }
function useHomebrewVersion(){
  const [v,setV]=useState(0);
  useEffect(()=>{ const f=()=>setV(x=>x+1); window.addEventListener('tov-homebrew-changed',f); return ()=>window.removeEventListener('tov-homebrew-changed',f); },[]);
  return v;
}
function useSpellPool(){ const v=useHomebrewVersion(); return useMemo(getSpellPool,[v]); }

// ── Homebrew import / export ───────────────────────────────────
// Imported files are untrusted: keep only known fields, force types, cap lengths.
const HB_FILE_TYPE='valiant-homebrew-spells';
const HB_MAX_FILE_BYTES=2*1024*1024;
const HB_MAX_SPELLS=500;
function sanitizeHomebrewSpell(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw)) return null;
  const str=(v,max)=>typeof v==='string'?v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,'').trim().slice(0,max):'';
  const list=(v,allowed)=>Array.isArray(v)?[...new Set(v.filter(x=>typeof x==='string'&&(!allowed||allowed.includes(x))))].slice(0,40):[];
  const name=str(raw.name,120);
  if(!name) return null;
  const lvl=Number(raw.level);
  const level=Number.isInteger(lvl)&&lvl>=0&&lvl<=9?lvl:0;
  const components=str(raw.components,300);
  const book=str(raw.book||raw.source,120);
  return {
    name,book,source:book,
    level,circle:CIRCLE_NAMES[level]||'Cantrip',
    traditions:list(raw.traditions,TRADITIONS),
    school:SCHOOLS.includes(raw.school)?raw.school:'',
    isRitual:raw.isRitual===true,
    castingTime:str(raw.castingTime,80),range:str(raw.range,80),duration:str(raw.duration,80),
    components,componentList:components.split(/[\s,]+/).map(s=>s.trim().toUpperCase()).filter(s=>['V','S','M'].includes(s)),
    tags:list(raw.tags),saves:list(raw.saves),damageTypes:list(raw.damageTypes),
    isConcentration:raw.isConcentration===true,
    classes:list(raw.classes),
    description:str(raw.description,20000),
    isHomebrew:true
  };
}
// Hand a file to the user. In the Android/iOS app, browser downloads and web sharing
// don't exist, so the file is written to the app's cache and opened in the native share sheet.
function blobToBase64(blob){
  return new Promise((resolve,reject)=>{
    const r=new FileReader();
    r.onload=()=>resolve(String(r.result).split(',')[1]);
    r.onerror=()=>reject(r.error);
    r.readAsDataURL(blob);
  });
}
function nativeFilePlugins(){
  const cap=window.Capacitor;
  if(!cap||typeof cap.isNativePlatform!=='function'||!cap.isNativePlatform()) return null;
  const {Filesystem,Share}=cap.Plugins||{};
  return Filesystem&&Share?{Filesystem,Share}:null;
}
async function saveOrShareFile(blob,fileName,title){
  const native=nativeFilePlugins();
  if(native){
    const written=await native.Filesystem.writeFile({path:fileName,data:await blobToBase64(blob),directory:'CACHE'});
    try{ await native.Share.share({title,files:[written.uri]}); }
    catch(e){ if(!/cancel/i.test(String(e&&e.message||e))) throw e; }
    return;
  }
  const file=new File([blob],fileName,{type:blob.type});
  // Phones: the share sheet (Save to Files, AirDrop, email...). Desktop: a normal download.
  try{
    if(navigator.canShare&&navigator.canShare({files:[file]})&&/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)){
      await navigator.share({files:[file],title});
      return;
    }
  }catch(e){ if(e&&e.name==='AbortError') return; }
  downloadBlob(blob,fileName);
}
async function exportHomebrewFile(spells){
  const clean=spells.map(sanitizeHomebrewSpell).filter(Boolean);
  const payload={type:HB_FILE_TYPE,version:1,exportedAt:new Date().toISOString(),spells:clean};
  const json=JSON.stringify(payload,null,2);
  const fileName=`valiant-homebrew-${new Date().toISOString().slice(0,10)}.json`;
  try{ await saveOrShareFile(new Blob([json],{type:'application/json'}),fileName,'Homebrew Spells'); }
  catch(e){ alert('Export failed: '+(e&&e.message||e)); }
}
function parseHomebrewFile(text){
  let data;
  try{ data=JSON.parse(text); }catch{ throw new Error("That file isn't a valid spell export."); }
  const rawList=Array.isArray(data)?data:(data&&Array.isArray(data.spells)?data.spells:null);
  if(!rawList) throw new Error('No spells were found in that file.');
  if(rawList.length>HB_MAX_SPELLS) throw new Error(`That file has too many spells (max ${HB_MAX_SPELLS}).`);
  return rawList.map(sanitizeHomebrewSpell).filter(Boolean);
}

function formatDesc(desc) {
  if (!desc) return [];
  return desc.split('\n').map((p,i) => {
    if (!p.trim()) return null;
    if (p.startsWith('• ')) return React.createElement('div',{key:i,className:'bullet'},
      React.createElement('span',{className:'bullet-dot'},'◆ '),
      React.createElement('span',null,p.slice(2))
    );
    return React.createElement('p',{key:i},p);
  }).filter(Boolean);
}

// ── Filter match helpers ────────────────────────────────────────
function matchCastingTime(ct, cat) {
  if (!ct) return false;
  const c = ct.toLowerCase();
  if (cat === '1 Action') return c.startsWith('1 action')||c.startsWith('1 round');
  if (cat === '1 Bonus Action') return c.startsWith('1 bonus action');
  if (cat === '1 Reaction') return c.startsWith('1 reaction');
  if (cat === '1 Minute') return c.startsWith('1 minute');
  if (cat === '10 Minutes') return c.startsWith('10 minutes');
  if (cat === '1 Hour') return c.startsWith('1 hour');
  if (cat === '8+ Hours') return c.startsWith('8 hours')||c.startsWith('12 hours')||c.startsWith('24 hours');
  return false;
}
const RANGE_OPTIONS=['Self','Touch','5–10 ft','30 ft','40–60 ft','90–120 ft','150+ ft / Miles','Sight / Special'];
function rangeBucket(r){
  const v=(r||'').toLowerCase().trim();
  if(v.startsWith('self')) return 'Self';
  if(v.startsWith('touch')) return 'Touch';
  const m=v.match(/^(\d+)\s*(feet|foot|ft|miles?)/);
  if(m){
    const n=parseInt(m[1]);
    if(m[2].startsWith('mile')) return '150+ ft / Miles';
    if(n<=10) return '5–10 ft';
    if(n<=30) return '30 ft';
    if(n<=60) return '40–60 ft';
    if(n<=120) return '90–120 ft';
    return '150+ ft / Miles';
  }
  return 'Sight / Special';
}
function matchRange(r, cat) { return !!r && rangeBucket(r)===cat; }
const DURATION_OPTIONS=['Instantaneous','1 Round','1 Minute','10 Minutes','1 Hour','8 Hours','24 Hours','Days+','Until Dispelled','Special','Concentration'];
function durationBucket(d){
  let v=(d||'').toLowerCase().trim().replace(/^concentration,\s*/,'').replace(/^up to\s*/,'');
  if(v.startsWith('instantaneous')) return 'Instantaneous';
  if(v.startsWith('until')||v.startsWith('permanent')) return 'Until Dispelled';
  if(/\b(days?|weeks?|months?|years?)\b/.test(v)) return 'Days+';
  const m=v.match(/^(\d+)\s*(rounds?|minutes?|hours?)/);
  if(m){
    const n=parseInt(m[1]),u=m[2];
    if(u.startsWith('round')) return '1 Round';
    if(u.startsWith('minute')) return n>=10?'10 Minutes':'1 Minute';
    if(n>=24) return '24 Hours';
    if(n>=8) return '8 Hours';
    return '1 Hour';
  }
  return 'Special';
}
function matchDuration(d, cat) {
  if (!d) return false;
  if (cat === 'Concentration') return d.toLowerCase().startsWith('concentration');
  return durationBucket(d)===cat;
}

const NO_FILTER=[];
function useFiltered(search, rawFilters, isProOverride) {
  const ctx=useEntitlement();
  const isPro=isProOverride!==undefined?isProOverride:ctx.isPro;
  const filters=isPro?rawFilters:{...rawFilters,selSave:NO_FILTER,selCast:NO_FILTER};
  const {selTrad,selLevel,selSchool,selClass,selSub,ritual,selBook,selComp,selTag,selSave,selDmg,selConc,selCast,selRange,selDur} = filters;
  const pool = useSpellPool();
  return useMemo(() => {
    let s = pool;
    if (search.trim()) { const q=search.trim().toLowerCase(); s=s.filter(x=>x.name.toLowerCase().includes(q)); }
    if (selTrad&&selTrad.length) s=s.filter(x=>selTrad.some(t=>x.traditions.includes(t)));
    if (selLevel&&selLevel.length) s=s.filter(x=>selLevel.some(l=>x.level===(l==='Cantrip'?0:parseInt(l))));
    if (selSchool&&selSchool.length) s=s.filter(x=>selSchool.includes(x.school));
    if (selClass&&selClass.length) s=s.filter(x=>selClass.some(c=>x.classes.includes(c)));
    if (selSub&&selSub.length) {
      // Filter by subclass: show spells belonging to subclass domain
      s=s.filter(x=>selSub.some(sub=>{
        const domainSpells=getSubclassSpellTable(sub);
        if(domainSpells) return Object.values(domainSpells).flat().some(n=>n.toLowerCase()===x.name.toLowerCase());
        return false;
      }));
    }
    if (ritual==='ritual') s=s.filter(x=>x.isRitual);
    if (ritual==='noritual') s=s.filter(x=>!x.isRitual);
    if (selBook&&selBook.length) s=s.filter(x=>selBook.some(b=>b==='Homebrew'?!!x.isHomebrew:(!x.isHomebrew&&(x.book||x.source||'').includes(b))));
    if (selComp&&selComp.length) s=s.filter(x=>selComp.every(c=>(x.componentList||[]).includes(c)));
    if (selTag&&selTag.length) s=s.filter(x=>selTag.some(t=>(x.tags||[]).map(tg=>tg.toLowerCase()).includes(t.toLowerCase())));
    if (selSave&&selSave.length) s=s.filter(x=>selSave.some(sv=>(x.saves||[]).some(s2=>s2.toLowerCase()===sv.toLowerCase())));
    if (selDmg&&selDmg.length) s=s.filter(x=>selDmg.some(d=>(x.damageTypes||[]).some(d2=>d2.toLowerCase()===d.toLowerCase())));
    if (selConc==='yes') s=s.filter(x=>x.isConcentration===true);
    if (selConc==='no') s=s.filter(x=>x.isConcentration===false);
    if (selCast&&selCast.length) s=s.filter(x=>selCast.some(c=>matchCastingTime(x.castingTime,c)));
    if (selRange&&selRange.length) s=s.filter(x=>selRange.some(r=>matchRange(x.range,r)));
    if (selDur&&selDur.length) s=s.filter(x=>selDur.some(d=>matchDuration(x.duration,d)));
    return [...s].sort((a,b)=>a.level-b.level||a.name.localeCompare(b.name));
  }, [pool,search,selTrad,selLevel,selSchool,selClass,selSub,ritual,selBook,selComp,selTag,selSave,selDmg,selConc,selCast,selRange,selDur]);
}

// ── SPELL ROW ──
function SpellRow({spell,selected,onClick,onAdd}) {
  return React.createElement('div',{className:`spell-row${selected?' selected':''}`,style:{paddingLeft:'10px',alignItems:'flex-start'}},
    React.createElement('button',{className:'add-spell-btn',onClick:(e)=>{e.stopPropagation();onAdd&&onAdd(spell);}},'+'),
    React.createElement('div',{className:'spell-info',onClick:onClick,style:{cursor:'pointer'}},
      React.createElement('div',{className:'spell-name'},spell.name),
      React.createElement('div',{className:'spell-meta'},spell.school||''),
      spell.isConcentration&&React.createElement('div',{className:'spell-meta',style:{color:'var(--accent)',fontStyle:'italic',overflow:'visible',whiteSpace:'normal'}},'Concentration'),
      (spell.tags&&spell.tags.length>0)&&React.createElement('div',{style:{display:'flex',flexWrap:'wrap',gap:'4px',marginTop:'4px'}},
        spell.tags.map(t=>React.createElement('span',{key:t,style:{fontSize:'10px',fontWeight:600,letterSpacing:'0.06em',textTransform:'uppercase',background:'var(--bg2)',border:'1px solid var(--border2)',borderRadius:'20px',padding:'2px 8px',color:'var(--text2)'}},t))
      )
    ),
    React.createElement('div',{className:'spell-right',onClick:onClick,style:{cursor:'pointer',gap:'6px',alignItems:'center'}},
      spell.isRitual&&React.createElement('span',{className:'ritual-r'},'R'),
      React.createElement('div',{className:'level-badge',style:{marginLeft:'4px'}},LVL_SHORT(spell.level))
    )
  );
}

// ── GROUPED LIST ──
function useCircleVisibility() {
  const [hidden, setHidden] = useState([]);
  return {
    isHidden: level => hidden.includes(level),
    toggle: level => setHidden(previous => togArr(previous, level))
  };
}

function CircleToggle({level, visibility}) {
  const hidden = visibility.isHidden(level);
  const action = hidden ? 'Show' : 'Hide';
  const label = level === 0 ? 'cantrips' : CIRCLE_NAMES[level] + ' spells';
  return React.createElement('button', {
    type:'button', className:'circle-toggle', title:action+' spells',
    'aria-label':action+' '+label, 'aria-expanded':!hidden,
    onClick:()=>visibility.toggle(level)
  }, appIcon(hidden?'show':'hide',18,2));
}

function GroupedList({spells,selected,onSelect,onAddSpell}) {
  const visibility = useCircleVisibility();
  if (!spells.length) return React.createElement('div',{className:'empty-state'},
    React.createElement('div',{className:'empty-icon'},'✦'),
    React.createElement('div',{className:'empty-text'},'No spells match your filters')
  );
  const groups=[]; let cur=null;
  spells.forEach(s=>{
    if(!cur||cur.level!==s.level){cur={level:s.level,spells:[]};groups.push(cur);}
    cur.spells.push(s);
  });
  return React.createElement('div',null,groups.map(group=>
    React.createElement('div',{key:group.level},
      React.createElement('div',{className:'level-header'},
        React.createElement('span',{className:'level-header-name'},CIRCLE_NAMES[group.level]),
        React.createElement('span',{className:'level-header-count'},group.spells.length+' Spells'),
        React.createElement(CircleToggle,{level:group.level,visibility})
      ),
      !visibility.isHidden(group.level)&&group.spells.map(spell=>React.createElement(SpellRow,{
        key:spell.name,spell,selected:selected&&selected.name===spell.name,onClick:()=>onSelect(spell),onAdd:onAddSpell
      }))
    )
  ));
}

// ── DETAIL CONTENT ──
function renderSpellBody(description) {
  if (!description) return [];
  // Split on paragraph breaks (\n) that we now have in the data
  const allParas = description.split('\n').filter(p => p.trim());
  const parts = [];
  let flavorDone = false;
  allParas.forEach((p, i) => {
    const trimmed = p.trim();
    if (!trimmed) return;
    // "At Higher Circles" always gets special treatment
    if (trimmed.startsWith('At Higher Circles')) {
      const body = trimmed.replace(/^At Higher Circles\.?\s*/, '');
      parts.push(React.createElement('div',{key:'higher',className:'spell-higher'},
        React.createElement('span',{className:'spell-higher-label'},'At Higher Circles. '),
        body
      ));
      return;
    }
    // Bullet points
    if (trimmed.startsWith('• ')) {
      parts.push(React.createElement('div',{key:'b'+i,className:'spell-bullet'},
        React.createElement('span',{className:'spell-bullet-dot'},'◆'),
        React.createElement('span',null,trimmed.slice(2))
      ));
      return;
    }
    // First paragraph = flavor text (italic) — typically one short sentence
    if (!flavorDone && i === 0) {
      // Only treat as flavor if it's a single sentence (ends with period, no internal periods suggesting it's the main block)
      const sentenceCount = (trimmed.match(/[.!?](?:\s|$)/g) || []).length;
      if (sentenceCount <= 1) {
        parts.push(React.createElement('p',{key:'flavor',className:'spell-flavor'},trimmed));
        flavorDone = true;
        return;
      }
    }
    // Normal body paragraph
    parts.push(React.createElement('p',{key:'p'+i,className:'spell-body-text'},trimmed));
  });
  return parts;
}

function DetailContent({spell}) {
  if (!spell) return null;
  const CIRCLE_LABEL=['Cantrip','1st-Circle','2nd-Circle','3rd-Circle','4th-Circle','5th-Circle','6th-Circle','7th-Circle','8th-Circle','9th-Circle'];
  const subtitle = [CIRCLE_LABEL[spell.level],...spell.traditions,spell.school?`(${spell.school})`:null].filter(Boolean).join(' ')+(spell.isRitual?' · Ritual':'');
  const field=(label,val)=>val?React.createElement('div',{key:label,className:'spell-field-row'},
    React.createElement('span',{className:'spell-field-label'},label+': '),
    React.createElement('span',{className:'spell-field-val'},val)
  ):null;
  return React.createElement('div',null,
    React.createElement('div',{className:'spell-detail-header'},
      React.createElement('div',{className:'spell-detail-title'},spell.name),
      React.createElement('div',{className:'spell-detail-subtitle'},subtitle)
    ),
    React.createElement('div',{className:'spell-detail-body'},
      field('Casting Time',spell.castingTime),
      field('Range',spell.range),
      field('Components',spell.components),
      field('Duration',spell.duration),
      ...renderSpellBody(spell.description),
      React.createElement('div',{className:'spell-classes-section'},
        React.createElement('div',{className:'classes-lbl'},'Available to'),
        React.createElement('div',{className:'class-chips'},
          spell.classes.map(c=>React.createElement('span',{key:c,className:'class-chip'},c))
        )
      ),
      React.createElement('div',{className:'spell-source-line'},(spell.book||spell.source||'ToV'))
    )
  );
}

// ── FILTER SECTIONS ──
function FilterSections({filters,setFilters}) {
  const {selTrad,selLevel,selSchool,selClass,selSub,ritual,selBook,selComp,selTag,selSave,selDmg,selConc,selCast,selRange,selDur}=filters;
  const {isPro,openPaywall}=useEntitlement();
  useHomebrewVersion();
  const hbOn=loadHbInList();
  const tog=(key,val)=>setFilters(f=>({...f,[key]:togArr(f[key],val)}));
  const sec=(label,items,key,cls='')=>{
    const locked=!isPro&&PRO_FILTER_KEYS.includes(key);
    return React.createElement('div',{className:'d-filter-section m-filter-section'},
      React.createElement('span',{className:'filter-label'},label,locked&&React.createElement(ProBadge)),
      React.createElement('div',{className:'chips'},
        items.map(t=>React.createElement('button',{key:t,
          className:`chip${cls?' '+cls+t.toLowerCase():''}${!locked&&(filters[key]||[]).includes(t)?' on':''}${locked?' locked':''}`,
          'aria-disabled':locked||undefined,
          onClick:()=>locked?openPaywall('filters'):tog(key,t)},t))
      )
    );
  };
  const concSec=React.createElement('div',{className:'d-filter-section m-filter-section'},
    React.createElement('span',{className:'filter-label'},'Concentration'),
    React.createElement('div',{className:'chips'},
      ['Yes','No'].map(v=>React.createElement('button',{key:v,
        className:`chip${selConc===v.toLowerCase()?' on':''}`,
        onClick:()=>setFilters(f=>({...f,selConc:f.selConc===v.toLowerCase()?'':v.toLowerCase()}))
      },v))
    )
  );
  const ritualSec=React.createElement('div',{className:'d-filter-section m-filter-section'},
    React.createElement('span',{className:'filter-label'},'Ritual'),
    React.createElement('div',{className:'chips'},
      React.createElement('button',{className:`chip${ritual==='ritual'?' on':''}`,onClick:()=>setFilters(f=>({...f,ritual:f.ritual==='ritual'?'':'ritual'}))},'Rituals'),
      React.createElement('button',{className:`chip${ritual==='noritual'?' on':''}`,onClick:()=>setFilters(f=>({...f,ritual:f.ritual==='noritual'?'':'noritual'}))},'No Rituals')
    )
  );
  // Dynamic subclasses: only show ones WITH spell tables, filtered by selected classes
  const allSubsForClass = selClass.length > 0
    ? selClass.flatMap(c => SUBCLASSES[c] || [])
    : Object.values(SUBCLASSES).flat();
  const availableSubclasses = [...new Set(allSubsForClass.filter(s => SUBCLASS_SPELLS[s]))];
  const subSec = availableSubclasses.length > 0 ? React.createElement('div',{className:'d-filter-section m-filter-section'},
    React.createElement('span',{className:'filter-label'},'Subclass'),
    React.createElement('div',{className:'chips'},
      availableSubclasses.map(t=>React.createElement('button',{key:t,
        className:`chip${(selSub||[]).includes(t)?' on':''}`,
        onClick:()=>setFilters(f=>({...f,selSub:togArr(f.selSub||[],t)}))
      },t))
    )
  ) : null;
  return React.createElement('div',null,
    sec('Class',SPELL_CLASSES,'selClass'),
    subSec,
    sec('Circle',LEVELS.map(l=>l===0?'Cantrip':String(l)),'selLevel'),
    sec('Tradition',TRADITIONS,'selTrad','t-'),
    sec('School',['Abjuration','Conjuration','Divination','Enchantment','Evocation','Illusion','Necromancy','Transmutation'],'selSchool'),
    sec('Casting Time',['1 Action','1 Bonus Action','1 Reaction','1 Minute','10 Minutes','1 Hour','8+ Hours'],'selCast'),
    sec('Range',RANGE_OPTIONS,'selRange'),
    sec('Duration',DURATION_OPTIONS,'selDur'),
    sec('Components',['V','S','M'],'selComp'),
    sec('Tag',['Damage','Utility','Buff','Control','Debuff','Summon','Healing'],'selTag'),
    sec('Saving Throw',['Strength','Constitution','Dexterity','Wisdom','Charisma','Intelligence'],'selSave'),
    sec('Damage Type',['Acid','Bludgeoning','Cold','Fire','Force','Lightning','Necrotic','Piercing','Poison','Psychic','Radiant','Slashing','Thunder'],'selDmg'),
    concSec,
    ritualSec,
    sec('Book',["Player's Guide 1","Player's Guide 2",...(hbOn?['Homebrew']:[])],'selBook')
  );
}

// ── APP SELECT ──
// Looks like the app's own pickers instead of the phone's built-in dropdown.
// options: [{value,label}]; placeholder is shown when value is empty.
function AppSelect({value,options,onChange,placeholder,title,ariaLabel,invalid}){
  const [open,setOpen]=useState(false);
  useEffect(()=>{ if(open) return pushBack(()=>setOpen(false)); },[open]);
  const current=options.find(o=>String(o.value)===String(value));
  const close=()=>setOpen(false);
  const choose=v=>{ onChange(v); close(); };
  return React.createElement(React.Fragment,null,
    React.createElement('button',{type:'button',className:'create-input','aria-label':ariaLabel,'aria-haspopup':'listbox',onClick:()=>setOpen(true),
      style:{display:'flex',alignItems:'center',gap:'8px',textAlign:'left',cursor:'pointer',borderColor:invalid?'#c04040':undefined}},
      React.createElement('span',{style:{flex:1,color:current?'var(--text)':'var(--text3)'}},current?current.label:placeholder),
      React.createElement('span',{'aria-hidden':true,style:{color:'var(--text3)',fontSize:'18px',lineHeight:1,transform:'rotate(90deg)'}},'›')
    ),
    open&&React.createElement('div',{className:'picker-overlay open',style:{zIndex:9500},onClick:e=>{ if(e.target===e.currentTarget) close(); }},
      React.createElement('div',{className:'picker-sheet',role:'listbox','aria-label':title||ariaLabel},
        React.createElement('div',{className:'picker-topbar'},
          React.createElement('span',{className:'picker-title'},title||placeholder),
          React.createElement('button',{type:'button',className:'picker-close','aria-label':'Close',onClick:close},'×')
        ),
        options.map(o=>{
          const on=String(o.value)===String(value);
          return React.createElement('div',{key:String(o.value),className:'picker-item',role:'option','aria-selected':on,onClick:()=>choose(o.value),
            style:on?{background:'var(--accent-bg)',boxShadow:'inset 3px 0 0 var(--accent)'}:undefined},
            React.createElement('span',{className:'picker-item-name',style:on?{color:'var(--accent)',fontWeight:700}:undefined},o.label),
            on&&React.createElement('span',{className:'picker-check'},'✓')
          );
        })
      )
    )
  );
}

// ── CLASS PICKER ──
function ClassPicker({open,selected,onToggle,onConfirm,onClose}) {
  return React.createElement('div',{className:`picker-overlay${open?' open':''}`,onClick:e=>{if(e.target===e.currentTarget)onClose();}},
    React.createElement('div',{className:'picker-sheet'},
      React.createElement('div',{className:'picker-topbar'},
        React.createElement('span',{className:'picker-title'},'Choose a Class'),
        React.createElement('button',{className:'picker-close',onClick:onClose},'×')
      ),
      TOV_CLASSES.map(cls=>{
        const on=selected.includes(cls);
        return React.createElement('div',{key:cls,className:'picker-item',role:'checkbox','aria-checked':on,onClick:()=>onToggle(cls),
          style:on?{background:'var(--accent-bg)',boxShadow:'inset 3px 0 0 var(--accent)'}:undefined},
          React.createElement('span',{className:'picker-item-name',style:on?{color:'var(--accent)',fontWeight:700}:undefined},cls),
          on&&React.createElement('span',{className:'picker-check'},'✓')
        );
      }),
      React.createElement('button',{className:'picker-confirm',onClick:onConfirm},'Confirm')
    )
  );
}

// Extra choice for subclasses like Draconic (dragon ancestor) and Sacred (celestial/fiendish)
function SubclassOptionPicker({subclass,value,onChange}){
  const cfg=SUBCLASS_OPTIONS[subclass];
  if(!cfg) return null;
  return React.createElement('div',{className:'create-field'},
    React.createElement(AppSelect,{value:value||'',onChange,ariaLabel:cfg.label,title:cfg.label,
      placeholder:`${cfg.label} (choose for origin spells)`,
      options:[...(cfg.defaultOption?[{value:'',label:`${cfg.label}: ${cfg.defaultOption} (default)`}]:[]),
        ...Object.keys(cfg.options).map(o=>({value:o,label:`${cfg.label}: ${o}`}))]})
  );
}

// ── CHARACTER FORM (create + edit) ──
// Every ToV class picks its subclass at 3rd level (PG1 & PG2), so it becomes required from then on.
const SUBCLASS_LEVEL=3;
// Characters store one subclass per class: {Cleric:'Life Domain', Wizard:'Arcanist'}.
// Older characters only have a single "subclass" string, which maps to its class.
function charSubclasses(c){
  if(c&&c.subclasses&&typeof c.subclasses==='object') return c.subclasses;
  const m={};
  if(c&&c.subclass){ const p=SUBCLASS_PARENT[c.subclass]; if(p) m[p]=c.subclass; }
  return m;
}
function charSubclassOption(c,cls){
  if(c&&c.subclassOptions&&typeof c.subclassOptions==='object') return c.subclassOptions[cls]||'';
  return c&&charSubclasses(c)[cls]===c.subclass?(c.subclassOption||''):'';
}
function CharacterForm({character,onClose,onSave}) {
  const isEdit=!!character;
  const init=character||{};
  const [name,setName]=useState(init.name||'');
  const [race,setRace]=useState(init.race||'');
  const [classes,setClasses]=useState(init.classes||[]);
  const [levels,setLevels]=useState(()=>{ const l={}; (init.classes||[]).forEach(c=>{ l[c]=Math.min(20,Math.max(1,parseInt((init.levels||{})[c])||1)); }); return l; });
  const [subs,setSubs]=useState(()=>({...charSubclasses(init)}));
  const [opts,setOpts]=useState(()=>{ const o={}; Object.keys(charSubclasses(init)).forEach(c=>{ o[c]=charSubclassOption(init,c); }); return o; });
  const [pickerOpen,setPickerOpen]=useState(false);
  const [tried,setTried]=useState(false);

  const toggleClass=cls=>{
    if(classes.includes(cls)){
      setClasses(classes.filter(x=>x!==cls));
      const l={...levels}; delete l[cls]; setLevels(l);
      const sb={...subs}; delete sb[cls]; setSubs(sb);
    } else {
      setClasses([...classes,cls]);
      setLevels({...levels,[cls]:levels[cls]||1});
    }
  };
  const lvOf=c=>parseInt(levels[c])||1;
  const step=(cls,d)=>setLevels(l=>({...l,[cls]:Math.min(20,Math.max(1,(parseInt(l[cls])||1)+d))}));
  const totalLevel=classes.reduce((a,c)=>a+lvOf(c),0);
  const needsSub=c=>lvOf(c)>=SUBCLASS_LEVEL&&(SUBCLASSES[c]||[]).length>0;
  const missing=classes.filter(c=>needsSub(c)&&!subs[c]);
  const ready=!!name.trim()&&missing.length===0;
  const classLabel=classes.length?classes.join(', '):null;

  const handleSave=()=>{
    setTried(true);
    if(!ready) return;
    const lv={}, cleanSubs={}, cleanOpts={};
    classes.forEach(c=>{
      lv[c]=lvOf(c);
      if(needsSub(c)&&(SUBCLASSES[c]||[]).includes(subs[c])) cleanSubs[c]=subs[c];
    });
    Object.entries(cleanSubs).forEach(([c,sb])=>{ if(SUBCLASS_OPTIONS[sb]&&opts[c]) cleanOpts[c]=opts[c]; });
    const first=classes.find(c=>cleanSubs[c]);
    const data={name:name.trim(),race:race.trim(),classes,levels:lv,subclasses:cleanSubs,subclassOptions:cleanOpts,
      subclass:first?cleanSubs[first]:'',subclassOption:first?(cleanOpts[first]||''):'',totalLevel};
    onSave(isEdit?{...character,...data}:{id:Date.now(),...data,created:new Date().toISOString()});
    onClose();
  };

  const stepBtn=disabled=>({width:'38px',height:'38px',borderRadius:'50%',border:'1.5px solid '+(disabled?'var(--border2)':'var(--accent)'),background:'transparent',
    color:disabled?'var(--text3)':'var(--accent)',fontSize:'22px',fontWeight:600,lineHeight:1,cursor:disabled?'default':'pointer',display:'flex',alignItems:'center',justifyContent:'center',flexShrink:0,padding:0,fontFamily:'Inter,sans-serif'});
  const classCard=cls=>{
    const lv=lvOf(cls), need=needsSub(cls), bad=tried&&need&&!subs[cls];
    return React.createElement('div',{key:cls,style:{border:'1px solid '+(bad?'#c04040':'var(--border2)'),borderRadius:'12px',padding:'10px 12px',marginBottom:'10px',background:'var(--bg2)'}},
      React.createElement('div',{style:{display:'flex',alignItems:'center',gap:'10px'}},
        React.createElement('div',{style:{flex:1,fontSize:'16px',fontWeight:600,color:'var(--text)'}},cls),
        React.createElement('button',{type:'button','aria-label':'Lower '+cls+' level',disabled:lv<=1,onClick:()=>step(cls,-1),style:stepBtn(lv<=1)},'−'),
        React.createElement('div',{style:{minWidth:'50px',textAlign:'center'}},
          React.createElement('div',{style:{fontSize:'10px',color:'var(--text3)',textTransform:'uppercase',letterSpacing:'0.08em'}},'Level'),
          React.createElement('div',{'aria-live':'polite',style:{fontSize:'20px',fontWeight:700,color:'var(--text)',lineHeight:1.1}},lv)),
        React.createElement('button',{type:'button','aria-label':'Raise '+cls+' level',disabled:lv>=20,onClick:()=>step(cls,1),style:stepBtn(lv>=20)},'+')
      ),
      need&&React.createElement('div',{style:{marginTop:'10px'}},
        React.createElement(AppSelect,{value:subs[cls]||'',ariaLabel:cls+' subclass',invalid:bad,
          title:'Choose '+cls+' Subclass',placeholder:'Choose '+cls+' subclass (required)',
          options:(SUBCLASSES[cls]||[]).map(sb=>({value:sb,label:sb})),
          onChange:v=>{ setSubs(sb=>({...sb,[cls]:v})); setOpts(o=>({...o,[cls]:''})); }}),
        subs[cls]&&React.createElement(SubclassOptionPicker,{subclass:subs[cls],value:opts[cls]||'',onChange:v=>setOpts(o=>({...o,[cls]:v}))})
      ),
      !need&&(SUBCLASSES[cls]||[]).length>0&&React.createElement('div',{style:{fontSize:'12px',color:'var(--text3)',marginTop:'6px'}},'Subclass is chosen at level '+SUBCLASS_LEVEL+'.')
    );
  };

  return React.createElement('div',{className:'create-overlay open'},
    React.createElement('div',{className:'create-topbar'},
      React.createElement('span',{className:'create-title'},isEdit?'Edit Character':'Create Character'),
      React.createElement('button',{className:'create-close',onClick:onClose},'×')
    ),
    React.createElement('div',{className:'create-body'},
      React.createElement('div',{className:'create-field'},
        React.createElement('input',{className:'create-input',placeholder:'Character Name',value:name,onChange:e=>setName(e.target.value),
          style:tried&&!name.trim()?{borderColor:'#c04040'}:undefined})
      ),
      React.createElement('div',{className:'create-field'},
        React.createElement('input',{className:'create-input',placeholder:'Race / Lineage',value:race,onChange:e=>setRace(e.target.value)})
      ),
      // Classes
      React.createElement('div',{className:'create-field'},
        React.createElement('button',{className:'create-select-btn'+(classes.length===0?' placeholder':''),onClick:()=>setPickerOpen(true)},
          React.createElement('span',null,classLabel||'Classes'),
          React.createElement('span',{style:{color:'var(--text3)'}},'›')
        )
      ),
      // One card per class: level stepper + subclass (directly below the class button)
      classes.length>0&&React.createElement('div',{className:'create-field'},
        ...classes.map(classCard),
        React.createElement('div',{style:{fontSize:'13px',color:'var(--text2)',textAlign:'right'}},'Total level: ',React.createElement('b',null,totalLevel))
      ),
      tried&&!ready&&React.createElement('div',{role:'alert',style:{fontSize:'13px',color:'#c04040',margin:'0 0 10px'}},
        !name.trim()?'Enter a character name.':'Choose a subclass for '+missing.join(' and ')+' (level '+SUBCLASS_LEVEL+'+).'),
      React.createElement('button',{className:'create-btn',onClick:handleSave,style:{opacity:ready?1:0.5}},isEdit?'Save Changes':'Create Character')
    ),
    React.createElement(ClassPicker,{open:pickerOpen,selected:classes,onToggle:toggleClass,onConfirm:()=>setPickerOpen(false),onClose:()=>setPickerOpen(false)})
  );
}
function CreateCharacter({onClose,onSave}) { return React.createElement(CharacterForm,{onClose,onSave}); }
function EditCharacter({character,onClose,onSave}) { return React.createElement(CharacterForm,{character,onClose,onSave}); }

// ══════════════════════════════════════════════════════════════
// SPELL SLOT TABLES (from ToV Player's Guide 1 & 2)
// ══════════════════════════════════════════════════════════════
const SUBCLASSES = {
  Barbarian:['Berserker','Wild Fury','Chaos (Barbarian)','Four Winds','Kraken'],
  Bard:['Lore','Victory','Allure','Mockery','Sound'],
  Cleric:['Life Domain','Light Domain','War Domain','Death Domain','Nature Domain','Tempest Domain'],
  Druid:['Leaf','Shifter','Elementalist','Fey','Stoneheart'],
  Fighter:['Spell Blade','Weapon Master','Scrapper','Stunt Archer','Twinblade'],
  Mechanist:['Metallurgist','Spellwright','Cog Augur','Grenadier','Toymaker'],
  Monk:['Flickering Dark','Open Hand','Affliction Eater','Elemental Voice','Seal Guardian'],
  Paladin:['Devotion','Justice','Anathema','Safekeeping','Unbound'],
  Ranger:['Hunter','Pack Master','Arrow Binder','Shadow','Trailblazer'],
  Rogue:['Enforcer','Thief','Con Arcanist','Nightblade','Trapsmith'],
  Sorcerer:['Chaos','Draconic','Abominable','Cyclonic','Sacred'],
  Theurge:['Conduit','Illuminary','Source Spinner'],
  Vanguard:['Bulwark','Herald','Marshal'],
  Warlock:['Fiend','Reaper','Archon','Elemental Regent','Fey Noble'],
  Witch:['Crimson Cord','Night Song','Twilight Soul'],
  Wizard:['Battle Mage','Cantrip Adept','Arcanist','Necromancer','Summoner'],
};
// Subclass spells: auto-known/prepared at cleric level milestone
const SUBCLASS_SPELLS = {
  // ── CLERIC ──
  'Life Domain':{3:['bless','cure wounds','gentle repose','restoration'],5:['mass healing word','revivify'],7:['death ward','guardian of faith'],9:['greater restoration','mass cure wounds']},
  'Light Domain':{3:['burning hands','guiding bolt','moonbeam','scorching ray'],5:['daylight','fireball'],7:['elemental shield','wall of fire'],9:['dispel evil and good','flame strike']},
  'War Domain':{3:['command','magic weapon','shield of faith','warding bond'],5:['fear','spirit guardians'],7:['death ward','guardian of faith'],9:['antilife shell','flame strike']},
  'Death Domain':{3:['bane','cure wounds','gentle repose','ray of enfeeblement'],5:['revivify','speak with dead'],7:['blight','death ward'],9:['antilife shell','mass cure wounds']},
  'Nature Domain':{3:['entangle','moonbeam','speak with animals','spike growth'],5:['conjure animals','plant growth'],7:['blight','conjure woodland beings'],9:['contagion','tree stride']},
  'Tempest Domain':{3:['fog cloud','gust of wind','shatter','thunderwave'],5:['call lightning','lightning bolt'],7:['control water','ice storm'],9:['cone of cold','conjure elemental']},
  // ── DRUID ──
  'Leaf':{3:['barkskin','entangle','goodberry','spike growth'],5:['plant growth','speak with plants'],7:['blight','freedom of movement'],9:['greater hold','tree stride']},
  'Shifter':{3:['alter self','animal friendship','speak with animals'],5:['conjure animals','water breathing'],7:['giant insect','polymorph'],9:['dominate','insect plague']},
  'Elementalist':{3:['acid arrow','burning hands','shatter','thunderwave'],5:['call lightning','fireball'],7:['conjure minor elementals','elemental shield'],9:['cone of cold','conjure elemental']},
  'Fey':{3:['charm','disguise self','misty step','suggestion'],5:['conjure animals','major image'],7:['conjure woodland beings','dimension door'],9:['seeming','tree stride']},
  'Stoneheart':{3:['entangle','circle of stones'],5:['earthen grasp'],7:['stone shape','stoneskin'],9:['wall of stone']},
  // ── PALADIN ──
  'Devotion':{3:['sanctuary'],5:['warding bond'],9:['protection from energy'],13:['stoneskin'],17:['mass cure wounds']},
  'Justice':{3:['pendulum'],5:['misty step'],9:['haste'],13:['greater invisibility'],17:['greater hold']},
  'Anathema':{3:['protection from evil and good'],5:['silence'],9:['protection from energy'],13:['banishment'],17:['mislead']},
  'Safekeeping':{3:['alarm'],5:['warding bond'],9:['nondetection'],13:['resilient sphere'],17:['wall of force']},
  'Unbound':{3:['bane'],5:['detect thoughts'],9:['remove curse'],13:['freedom of movement'],17:['dispel evil and good']},
  // ── RANGER ──
  'Hunter':{3:['protection from evil and good'],5:['misty step'],9:['nondetection'],13:['banishment'],17:['greater hold']},
  'Pack Master':{3:['animal friendship'],5:['wildsense'],9:['spirit guardians'],13:['polymorph'],17:['dominate']},
  'Arrow Binder':{3:['grease'],5:['shatter'],9:['stinger spray'],13:['blight'],15:['cloudkill']},
  'Shadow':{3:['protection from evil and good'],5:['nondetection'],9:['greater invisibility'],13:['mislead']},
  'Trailblazer':{3:['feather fall'],5:['pass without trace'],9:['water breathing'],13:['freedom of movement']},
  // ── WARLOCK ──
  'Fiend':{3:['burning hands','command'],5:['scorching ray','suggestion'],9:['fireball','stinking cloud'],13:['blight','wall of fire'],17:['dominate','flame strike']},
  'Reaper':{3:['false life','shield'],5:['branding smite','spiritual weapon'],9:['haste','vampiric touch'],13:['death ward','phantasmal killer'],17:['antilife shell','cloudkill']},
  'Archon':{3:['sanctuary','shield'],5:['counterspell'],9:['freedom of movement'],13:['dispel evil and good']},
  'Elemental Regent':{3:['burning hands','thunderwave'],5:['heat metal','gust of wind'],9:['fireball','lightning bolt'],13:['wall of fire','stoneskin'],17:['flame strike','cone of cold']},
  'Fey Noble':{3:['faerie fire','hideous laughter'],5:['hold','suggestion'],9:['blink','hypnotic pattern'],13:['confusion','conjure woodland beings'],17:['mislead','modify memory']},
  // ── SORCERER ──
  'Chaos':{3:['misty step','shatter'],5:['blink','hypnotic pattern'],7:['compulsion','polymorph'],9:['seeming','telekinesis'],11:['eyebite','irresistible dance']},
  'Draconic':{3:['command'],5:['elemental blade'],7:['fear'],9:['elemental shield'],11:['dominate']},
  'Abominable':{3:['detect thoughts','ray of enfeeblement'],5:['bestow curse','fear'],7:['black tentacles','confusion'],9:['cloudkill','telepathic bond'],11:['mass suggestion','true seeing']},
  'Cyclonic':{3:['gust of wind','misty step'],5:['call lightning','sleet storm'],7:['control water','ice storm'],9:['cone of cold','flame strike'],11:['freezing sphere','wind walk']},
  'Sacred':{3:['aid','cure wounds'],5:['daylight','mass healing word'],7:['death ward'],9:['dispel evil and good','flame strike'],11:['heal']},
  // ── THEURGE ──
  'Source Spinner':{3:['detect magic'],5:['counterspell'],7:['freedom of movement'],9:['dispel evil and good']},
  // ── WITCH ──
  'Crimson Cord':{3:['cure wounds','inflict wounds']},
  'Night Song':{3:['alter self','command','darkness'],5:['conjure animals','gaseous form'],7:['phantasmal killer','polymorph'],9:['dominate','insect plague']},
  'Twilight Soul':{3:['detect evil and good','misty step']},
};

// Subclasses whose origin spells depend on a choice made at 3rd level.
// Draconic: shared spells (SUBCLASS_SPELLS) + one spell per level from the dragon ancestor row.
// Sacred: the chosen table replaces the default list.
const SUBCLASS_OPTIONS = {
  Draconic: { label:'Dragon ancestor', mode:'add', options:{
    'Black or Copper (Acid)':     {3:['grease'],5:['acid arrow'],7:['stinking cloud'],9:['stone shape'],11:['cloudkill']},
    'Blue or Bronze (Lightning)': {3:['thunderwave'],5:['invisibility'],7:['lightning bolt'],9:['greater invisibility'],11:['conjure elemental']},
    'Brass, Gold, or Red (Fire)': {3:['burning hands'],5:['heat metal'],7:['fireball'],9:['wall of fire'],11:['flame strike']},
    'Green (Poison)':             {3:['entangle'],5:['barkskin'],7:['stinking cloud'],9:['blight'],11:['contagion']},
    'Silver or White (Cold)':     {3:['fog cloud'],5:['hold'],7:['sleet storm'],9:['ice storm'],11:['cone of cold']},
    'Void (Necrotic)':            {3:['inflict wounds'],5:['ray of enfeeblement'],7:['vampiric touch'],9:['blight'],11:['antilife shell']},
    'Yellow (Radiant)':           {3:['guiding bolt'],5:['moonbeam'],7:['daylight'],9:['mass faerie fire'],11:['flame strike']},
  }},
  Sacred: { label:'Origin', mode:'replace', defaultOption:'Celestial', options:{
    'Celestial': {3:['aid','cure wounds'],5:['daylight','mass healing word'],7:['aura of mercy','death ward'],9:['dispel evil and good','flame strike'],11:['heal','righteous fervor']},
    'Fiendish':  {3:['blindness/deafness','inflict wounds'],5:['aura of bane','vampiric touch'],7:['blight','compulsion'],9:['contagion','dispel evil and good'],11:['demonic wings','harm']},
  }},
};
// PG2 optional rule "Domain Origin Spells": a Sacred sorcerer may take a Cleric domain's spells instead.
SUBCLASSES.Cleric.forEach(d=>{ if(SUBCLASS_SPELLS[d]) SUBCLASS_OPTIONS.Sacred.options['Domain: '+d.replace(/ Domain$/,'')]=SUBCLASS_SPELLS[d]; });
function mergeSpellTables(...tables){
  const out={};
  tables.filter(Boolean).forEach(t=>Object.entries(t).forEach(([lv,names])=>{ out[lv]=[...new Set([...(out[lv]||[]),...names])]; }));
  return out;
}
// Spell table for a subclass. option=undefined means "all options" (used by the Subclass filter).
function getSubclassSpellTable(subclass, option){
  const base=SUBCLASS_SPELLS[subclass];
  const cfg=SUBCLASS_OPTIONS[subclass];
  if(!cfg) return base||null;
  const chosen=option===undefined?Object.values(cfg.options):[cfg.options[option||cfg.defaultOption]].filter(Boolean);
  return cfg.mode==='replace'?mergeSpellTables(...chosen):mergeSpellTables(base,...chosen);
}

// Subclass -> its class, and which classes' subclass spells are always PREPARED (vs always KNOWN).
const SUBCLASS_PARENT={};
Object.entries(SUBCLASSES).forEach(([cls,subs])=>subs.forEach(sub=>{ SUBCLASS_PARENT[sub]=cls; }));
const SUBCLASS_SPELLS_PREPARED=['Cleric','Druid','Theurge'];
// Fighter (Spell Blade, PG1) and Rogue (Con Arcanist, PG2) are Arcane third casters from 3rd level.
const THIRD_CASTER_SUBCLASS={Fighter:'Spell Blade',Rogue:'Con Arcanist'};
const THIRD_CASTER_SLOTS=[[],[],[2],[3],[3],[3],[4,2],[4,2],[4,2],[4,3],[4,3],[4,3],[4,3,2],[4,3,2],[4,3,2],[4,3,3],[4,3,3],[4,3,3],[4,3,3,1],[4,3,3,1]]
  .map(r=>[...r,...Array(9-r.length).fill(0)]);
function activeThirdCasters(character){
  return Object.keys(THIRD_CASTER_SUBCLASS).filter(c=>(character.classes||[]).includes(c)&&charSubclasses(character)[c]===THIRD_CASTER_SUBCLASS[c]&&parseInt((character.levels||{})[c]||0)>=3);
}

const SPELL_SLOT_TABLE = {
  Bard:    [[2,0,0,0,0,0,0,0,0],[3,0,0,0,0,0,0,0,0],[4,2,0,0,0,0,0,0,0],[4,3,0,0,0,0,0,0,0],[4,3,2,0,0,0,0,0,0],[4,3,3,0,0,0,0,0,0],[4,3,3,1,0,0,0,0,0],[4,3,3,2,0,0,0,0,0],[4,3,3,3,1,0,0,0,0],[4,3,3,3,2,0,0,0,0],[4,3,3,3,2,1,0,0,0],[4,3,3,3,2,1,0,0,0],[4,3,3,3,2,1,1,0,0],[4,3,3,3,2,1,1,0,0],[4,3,3,3,2,1,1,1,0],[4,3,3,3,2,1,1,1,0],[4,3,3,3,2,1,1,1,1],[4,3,3,3,3,1,1,1,1],[4,3,3,3,3,2,1,1,1],[4,3,3,3,3,2,2,1,1]],
  Cleric:  [[2,0,0,0,0,0,0,0,0],[3,0,0,0,0,0,0,0,0],[4,2,0,0,0,0,0,0,0],[4,3,0,0,0,0,0,0,0],[4,3,2,0,0,0,0,0,0],[4,3,3,0,0,0,0,0,0],[4,3,3,1,0,0,0,0,0],[4,3,3,2,0,0,0,0,0],[4,3,3,3,1,0,0,0,0],[4,3,3,3,2,0,0,0,0],[4,3,3,3,2,1,0,0,0],[4,3,3,3,2,1,0,0,0],[4,3,3,3,2,1,1,0,0],[4,3,3,3,2,1,1,0,0],[4,3,3,3,2,1,1,1,0],[4,3,3,3,2,1,1,1,0],[4,3,3,3,2,1,1,1,1],[4,3,3,3,3,1,1,1,1],[4,3,3,3,3,2,1,1,1],[4,3,3,3,3,2,2,1,1]],
  Druid:   [[2,0,0,0,0,0,0,0,0],[3,0,0,0,0,0,0,0,0],[4,2,0,0,0,0,0,0,0],[4,3,0,0,0,0,0,0,0],[4,3,2,0,0,0,0,0,0],[4,3,3,0,0,0,0,0,0],[4,3,3,1,0,0,0,0,0],[4,3,3,2,0,0,0,0,0],[4,3,3,3,1,0,0,0,0],[4,3,3,3,2,0,0,0,0],[4,3,3,3,2,1,0,0,0],[4,3,3,3,2,1,0,0,0],[4,3,3,3,2,1,1,0,0],[4,3,3,3,2,1,1,0,0],[4,3,3,3,2,1,1,1,0],[4,3,3,3,2,1,1,1,0],[4,3,3,3,2,1,1,1,1],[4,3,3,3,3,1,1,1,1],[4,3,3,3,3,2,1,1,1],[4,3,3,3,3,2,2,1,1]],
  Sorcerer:[[2,0,0,0,0,0,0,0,0],[3,0,0,0,0,0,0,0,0],[4,2,0,0,0,0,0,0,0],[4,3,0,0,0,0,0,0,0],[4,3,2,0,0,0,0,0,0],[4,3,3,0,0,0,0,0,0],[4,3,3,1,0,0,0,0,0],[4,3,3,2,0,0,0,0,0],[4,3,3,3,1,0,0,0,0],[4,3,3,3,2,0,0,0,0],[4,3,3,3,2,1,0,0,0],[4,3,3,3,2,1,0,0,0],[4,3,3,3,2,1,1,0,0],[4,3,3,3,2,1,1,0,0],[4,3,3,3,2,1,1,1,0],[4,3,3,3,2,1,1,1,0],[4,3,3,3,2,1,1,1,1],[4,3,3,3,3,1,1,1,1],[4,3,3,3,3,2,1,1,1],[4,3,3,3,3,2,2,1,1]],
  Theurge: [[2,0,0,0,0,0,0,0,0],[3,0,0,0,0,0,0,0,0],[4,2,0,0,0,0,0,0,0],[4,3,0,0,0,0,0,0,0],[4,3,2,0,0,0,0,0,0],[4,3,3,0,0,0,0,0,0],[4,3,3,1,0,0,0,0,0],[4,3,3,2,0,0,0,0,0],[4,3,3,3,1,0,0,0,0],[4,3,3,3,2,0,0,0,0],[4,3,3,3,2,1,0,0,0],[4,3,3,3,2,1,0,0,0],[4,3,3,3,2,1,1,0,0],[4,3,3,3,2,1,1,0,0],[4,3,3,3,2,1,1,1,0],[4,3,3,3,2,1,1,1,0],[4,3,3,3,2,1,1,1,1],[4,3,3,3,3,1,1,1,1],[4,3,3,3,3,2,1,1,1],[4,3,3,3,3,2,2,1,1]],
  Witch:   [[2,0,0,0,0,0,0,0,0],[3,0,0,0,0,0,0,0,0],[4,2,0,0,0,0,0,0,0],[4,3,0,0,0,0,0,0,0],[4,3,2,0,0,0,0,0,0],[4,3,3,0,0,0,0,0,0],[4,3,3,1,0,0,0,0,0],[4,3,3,2,0,0,0,0,0],[4,3,3,3,1,0,0,0,0],[4,3,3,3,2,0,0,0,0],[4,3,3,3,2,1,0,0,0],[4,3,3,3,2,1,0,0,0],[4,3,3,3,2,1,1,0,0],[4,3,3,3,2,1,1,0,0],[4,3,3,3,2,1,1,1,0],[4,3,3,3,2,1,1,1,0],[4,3,3,3,2,1,1,1,1],[4,3,3,3,3,1,1,1,1],[4,3,3,3,3,2,1,1,1],[4,3,3,3,3,2,2,1,1]],
  Wizard:  [[2,0,0,0,0,0,0,0,0],[3,0,0,0,0,0,0,0,0],[4,2,0,0,0,0,0,0,0],[4,3,0,0,0,0,0,0,0],[4,3,2,0,0,0,0,0,0],[4,3,3,0,0,0,0,0,0],[4,3,3,1,0,0,0,0,0],[4,3,3,2,0,0,0,0,0],[4,3,3,3,1,0,0,0,0],[4,3,3,3,2,0,0,0,0],[4,3,3,3,2,1,0,0,0],[4,3,3,3,2,1,0,0,0],[4,3,3,3,2,1,1,0,0],[4,3,3,3,2,1,1,0,0],[4,3,3,3,2,1,1,1,0],[4,3,3,3,2,1,1,1,0],[4,3,3,3,2,1,1,1,1],[4,3,3,3,3,1,1,1,1],[4,3,3,3,3,2,1,1,1],[4,3,3,3,3,2,2,1,1]],
  Paladin: [[0,0,0,0,0,0,0,0,0],[2,0,0,0,0,0,0,0,0],[3,0,0,0,0,0,0,0,0],[3,0,0,0,0,0,0,0,0],[4,2,0,0,0,0,0,0,0],[4,2,0,0,0,0,0,0,0],[4,3,0,0,0,0,0,0,0],[4,3,0,0,0,0,0,0,0],[4,3,2,0,0,0,0,0,0],[4,3,2,0,0,0,0,0,0],[4,3,3,0,0,0,0,0,0],[4,3,3,0,0,0,0,0,0],[4,3,3,1,0,0,0,0,0],[4,3,3,1,0,0,0,0,0],[4,3,3,2,0,0,0,0,0],[4,3,3,2,0,0,0,0,0],[4,3,3,3,1,0,0,0,0],[4,3,3,3,1,0,0,0,0],[4,3,3,3,2,0,0,0,0],[4,3,3,3,2,0,0,0,0]],
  Ranger:  [[0,0,0,0,0,0,0,0,0],[2,0,0,0,0,0,0,0,0],[3,0,0,0,0,0,0,0,0],[3,0,0,0,0,0,0,0,0],[4,2,0,0,0,0,0,0,0],[4,2,0,0,0,0,0,0,0],[4,3,0,0,0,0,0,0,0],[4,3,0,0,0,0,0,0,0],[4,3,2,0,0,0,0,0,0],[4,3,2,0,0,0,0,0,0],[4,3,3,0,0,0,0,0,0],[4,3,3,0,0,0,0,0,0],[4,3,3,1,0,0,0,0,0],[4,3,3,1,0,0,0,0,0],[4,3,3,2,0,0,0,0,0],[4,3,3,2,0,0,0,0,0],[4,3,3,3,1,0,0,0,0],[4,3,3,3,1,0,0,0,0],[4,3,3,3,2,0,0,0,0],[4,3,3,3,2,0,0,0,0]],
  Warlock: [[1,0,0,0,0,0,0,0,0],[2,0,0,0,0,0,0,0,0],[0,2,0,0,0,0,0,0,0],[0,2,0,0,0,0,0,0,0],[0,0,2,0,0,0,0,0,0],[0,0,2,0,0,0,0,0,0],[0,0,0,2,0,0,0,0,0],[0,0,0,2,0,0,0,0,0],[0,0,0,0,2,0,0,0,0],[0,0,0,0,2,0,0,0,0],[0,0,0,0,3,0,0,0,0],[0,0,0,0,3,0,0,0,0],[0,0,0,0,3,0,0,0,0],[0,0,0,0,3,0,0,0,0],[0,0,0,0,3,0,0,0,0],[0,0,0,0,3,0,0,0,0],[0,0,0,0,4,0,0,0,0],[0,0,0,0,4,0,0,0,0],[0,0,0,0,4,0,0,0,0],[0,0,0,0,4,0,0,0,0]],
};
const MULTICLASS_SLOTS = [
  [2,0,0,0,0,0,0,0,0],[3,0,0,0,0,0,0,0,0],[4,2,0,0,0,0,0,0,0],[4,3,0,0,0,0,0,0,0],
  [4,3,2,0,0,0,0,0,0],[4,3,3,0,0,0,0,0,0],[4,3,3,1,0,0,0,0,0],[4,3,3,2,0,0,0,0,0],
  [4,3,3,3,1,0,0,0,0],[4,3,3,3,2,0,0,0,0],[4,3,3,3,2,1,0,0,0],[4,3,3,3,2,1,0,0,0],
  [4,3,3,3,2,1,1,0,0],[4,3,3,3,2,1,1,0,0],[4,3,3,3,2,1,1,1,0],[4,3,3,3,2,1,1,1,0],
  [4,3,3,3,2,1,1,1,1],[4,3,3,3,3,1,1,1,1],[4,3,3,3,3,2,1,1,1],[4,3,3,3,3,2,2,1,1]
];
const FULL_CASTERS = ['Bard','Cleric','Druid','Sorcerer','Theurge','Witch','Wizard'];
const HALF_CASTERS = ['Paladin','Ranger'];
// Warlock is handled separately (Pact Magic - same slot at max circle)

function calcSpellSlots(character) {
  const classes = character.classes || [], levels = character.levels || {};
  const thirds = activeThirdCasters(character);
  const tableFor = c => thirds.includes(c) ? THIRD_CASTER_SLOTS : SPELL_SLOT_TABLE[c];
  const casterClasses = classes.filter(c => thirds.includes(c) || (SPELL_SLOT_TABLE[c] !== undefined && SPELL_SLOT_TABLE[c] !== null));
  if (!casterClasses.length) return Array(9).fill(0);
  const spellCasters = casterClasses.filter(c => c !== 'Warlock');
  const warlockLevel = parseInt(levels['Warlock'] || 0);

  if (spellCasters.length === 0 && warlockLevel > 0) {
    // Pure warlock
    return SPELL_SLOT_TABLE['Warlock'][Math.min(warlockLevel,20)-1];
  }

  if (spellCasters.length === 1 && warlockLevel === 0) {
    // Single class
    const cls = spellCasters[0];
    const lv = Math.min(parseInt(levels[cls]||0), 20);
    if (lv < 1) return Array(9).fill(0);
    return tableFor(cls)[lv-1];
  }

  // Multiclass: compute combined caster level (third casters count 1/3, rounded down)
  let casterLevel = 0;
  for (const cls of spellCasters) {
    const lv = parseInt(levels[cls]||0);
    if (FULL_CASTERS.includes(cls)) casterLevel += lv;
    else if (HALF_CASTERS.includes(cls)) casterLevel += Math.floor(lv/2);
    else if (thirds.includes(cls)) casterLevel += Math.floor(lv/3);
  }
  casterLevel = Math.min(Math.max(casterLevel, 1), 20);
  const multiSlots = casterLevel > 0 ? [...MULTICLASS_SLOTS[casterLevel-1]] : Array(9).fill(0);

  // Add warlock pact magic on top
  if (warlockLevel > 0) {
    const wSlots = SPELL_SLOT_TABLE['Warlock'][Math.min(warlockLevel,20)-1];
    for (let i=0; i<9; i++) multiSlots[i] += wSlots[i];
  }
  return multiSlots;
}

function maxSpellCircle(character) {
  const slots = calcSpellSlots(character);
  for (let i=8; i>=0; i--) { if (slots[i]>0) return i+1; }
  return 0;
}

// ── CHARACTER DETAIL PAGE ────────────────────────────────────
function CharacterDetail({character, onBack, onUpdate}) {
  const [subTab, setSubTab] = useState('class');
  const [slotsCollapsed, setSlotsCollapsed] = useState(false);
  const [usedSlots, setUsedSlots] = useState(character.usedSlots || Array(9).fill(0));
  const [knownSpells, setKnownSpells] = useState(character.knownSpells || []);
  const [preparedSpells, setPreparedSpells] = useState(character.preparedSpells || []);
  const [spellsPreparedCount, setSpellsPreparedCount] = useState(character.spellsPreparedCount || 0);
  const [spellAttack, setSpellAttack] = useState(character.spellAttack || 0);
  const [spellSaveDC, setSpellSaveDC] = useState(character.spellSaveDC || 0);
  const [editingChar, setEditingChar] = useState(false);
  const [roteSpells, setRoteSpells] = useState(character.roteSpells || []);
  const [roteFreeUsed, setRoteFreeUsed] = useState(character.roteFreeUsed || []); // Spell Mastery free casts spent
  const [pactUsed, setPactUsed] = useState(character.pactMagicUsed || 0);           // Warlock Pact Magic uses spent
  const [masteredSpell, setMasteredSpell] = useState(character.masteredSpell || ''); // Arcanist Mastered Spell
  const [masteredUsed, setMasteredUsed] = useState(character.masteredUsed || 0);
  const [expandedCircle, setExpandedCircle] = useState(null);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [scrollY, setScrollY] = useState(0);
  const [viewingSpell, setViewingSpell] = useState(null);
  const [addingSpell, setAddingSpell] = useState(null);
  const classCircles = useCircleVisibility();
  const knownCircles = useCircleVisibility();
  const preparedCircles = useCircleVisibility();
  const scrollRef = useRef(null);
  const headerContentRef = useRef(null);
  const saveRef = useRef(null);
  const stickyBarRef = useRef(null);
  const [stickyBarH, setStickyBarH] = useState(48);
  useEffect(()=>{
    const el=stickyBarRef.current;
    if(!el) return;
    const obs=new ResizeObserver(([e])=>setStickyBarH(e.contentRect.height));
    obs.observe(el);
    return()=>obs.disconnect();
  },[]);
  const [cdFilterOpen,setCdFilterOpen]=useState(false);
  const [cdConc,setCdConc]=useState('');
  const [cdRitual,setCdRitual]=useState('');
  const [cdCast,setCdCast]=useState('');
  const [cdDmg,setCdDmg]=useState([]);
  const [cdTag,setCdTag]=useState([]);
  const [cdDmgOpen,setCdDmgOpen]=useState(false);
  const [cdTagOpen,setCdTagOpen]=useState(false);
  const [cdDmgAlign,setCdDmgAlign]=useState('right');
  const [cdTagAlign,setCdTagAlign]=useState('right');
  const cdDmgBtnRef=useRef(null);
  const cdTagBtnRef=useRef(null);

  const totalSlots = calcSpellSlots(character);
  const maxCircle = maxSpellCircle(character);
  const classLabel = character.classes.map(c=>{const lv=parseInt(character.levels[c]||0);return lv>0?c+' '+lv:c;}).join(' / ');
  const CIRCLE_NAMES=['Cantrip','1st Circle','2nd Circle','3rd Circle','4th Circle','5th Circle','6th Circle','7th Circle','8th Circle','9th Circle'];

  saveRef.current=(updates)=>{if(onUpdate)onUpdate({...character,usedSlots,knownSpells,preparedSpells,spellsPreparedCount,spellAttack,spellSaveDC,roteSpells,roteFreeUsed,pactMagicUsed:pactUsed,masteredSpell,masteredUsed,...updates});};

  useEffect(()=>{document.body.style.overflow='hidden';return()=>{document.body.style.overflow='';};},[]);
  useEffect(()=>{ if(viewingSpell){ return pushBack(()=>setViewingSpell(null)); } },[!!viewingSpell]);

  // Measure collapsible header content height
  useEffect(()=>{
    if(headerContentRef.current){
      setHeaderHeight(headerContentRef.current.offsetHeight);
    }
  },[slotsCollapsed,spellsPreparedCount,spellAttack,spellSaveDC]);

  const handleScroll=useCallback((e)=>{
    const t=e.target.scrollTop;
    setScrollY(t);
    if(t>20)setExpandedCircle(null);
  },[]);

  const handleListClick=useCallback((e)=>{
    if(!e.target.closest||!e.target.closest('.slot-circle'))setExpandedCircle(null);
  },[]);

  // Auto-apply subclass spells: add to known+prepared if character level qualifies
  const hbVersion=useHomebrewVersion();
  const spellPool=useMemo(getSpellPool,[hbVersion]);
  const subMap=charSubclasses(character);
  const subKey=JSON.stringify(subMap)+'|'+JSON.stringify(character.subclassOptions||{})+'|'+(character.subclassOption||'');
  // One entry per class subclass that grants spells; tables are keyed by levels in that class.
  const subclassGrants=useMemo(()=>Object.entries(subMap).map(([cls,sub])=>{
    const table=getSubclassSpellTable(sub,charSubclassOption(character,cls));
    if(!table) return null;
    const lv=parseInt((character.levels||{})[cls]||0);
    const names=[];
    Object.entries(table).forEach(([minLv,spellNames])=>{
      if(lv>=parseInt(minLv)) spellNames.forEach(n=>{
        const found=SPELLS_DATA.find(s=>s.name.toLowerCase()===n.toLowerCase());
        if(found&&found.level<=maxCircle&&!names.includes(found.name)) names.push(found.name);
      });
    });
    return {cls,sub,prepared:SUBCLASS_SPELLS_PREPARED.includes(cls),spells:names};
  }).filter(Boolean),[subKey,character.levels,maxCircle]);
  const subclassSpells=useMemo(()=>[...new Set(subclassGrants.flatMap(g=>g.spells))],[subclassGrants]);
  const grantOf=n=>subclassGrants.find(g=>g.spells.includes(n))||null;
  const isSubPreparedSpell=n=>subclassGrants.some(g=>g.prepared&&g.spells.includes(n));

  // Merge subclass spells into knownSpells/preparedSpells on mount/change
  useEffect(()=>{
    if(!subclassSpells.length) return;
    let changed=false;
    let nk=[...knownSpells], np=[...preparedSpells];
    subclassSpells.forEach(name=>{
      if(!nk.includes(name)){nk.push(name);changed=true;}
      if(isSubPreparedSpell(name)&&!np.includes(name)){np.push(name);changed=true;}
    });
    if(changed){setKnownSpells(nk);setPreparedSpells(np);saveRef.current({knownSpells:nk,preparedSpells:np});}
  },[subclassSpells.join(',')]);

  const classSpells=useMemo(()=>{
    if(!character.classes.length)return[];
    const thirdArcane=activeThirdCasters(character).length>0;
    return spellPool.filter(s=>((s.classes||[]).some(c=>character.classes.includes(c))||(thirdArcane&&(s.traditions||[]).includes('Arcane')))&&(maxCircle===0?s.level===0:s.level<=maxCircle)).sort((a,b)=>a.level-b.level||a.name.localeCompare(b.name));
  },[character.classes,subKey,character.levels,maxCircle,spellPool]);
  const allDmgTypes=useMemo(()=>{const s=new Set();classSpells.forEach(x=>(x.damageTypes||[]).forEach(d=>s.add(d)));return[...s].sort();},[classSpells]);
  const allTags=useMemo(()=>{const s=new Set();classSpells.forEach(x=>(x.tags||[]).forEach(t=>s.add(t)));return[...s].sort();},[classSpells]);

  const toggleKnown=(n)=>{
    const wasKnown=knownSpells.includes(n);
    if(wasKnown&&subclassSpells.includes(n)){ window.alert(n+' comes from your subclass ('+grantOf(n).sub+'), so it stays on your list.'); return; }
    const nk=wasKnown?knownSpells.filter(x=>x!==n):[...knownSpells,n];
    const np=wasKnown?preparedSpells.filter(x=>x!==n):preparedSpells;
    const nr=wasKnown?roteSpells.filter(x=>x!==n):roteSpells;
    const nf=wasKnown?roteFreeUsed.filter(x=>x!==n):roteFreeUsed;
    const nm=wasKnown&&masteredSpell===n?'':masteredSpell;
    setKnownSpells(nk);setPreparedSpells(np);setRoteSpells(nr);setRoteFreeUsed(nf);setMasteredSpell(nm);
    saveRef.current({knownSpells:nk,preparedSpells:np,roteSpells:nr,roteFreeUsed:nf,masteredSpell:nm});
  };
  const togglePrepared=(n)=>{
    if(!knownSpells.includes(n))return;
    if(preparedSpells.includes(n)&&isSubPreparedSpell(n)){ window.alert(n+' is always prepared from your subclass ('+grantOf(n).sub+').'); return; }
    if(preparedSpells.includes(n)&&n===activeMastered){ window.alert('Your mastered spell is always prepared. Tap "Mastered" first if you want to change it.'); return; }
    if(preparedSpells.includes(n)&&isRote(n)){ window.alert('Rote spells are always prepared. Tap "Rote" first if you want to change it.'); return; }
    const np=preparedSpells.includes(n)?preparedSpells.filter(x=>x!==n):[...preparedSpells,n];
    setPreparedSpells(np);saveRef.current({preparedSpells:np});
  };
  const tapCircle=(circle)=>{
    const idx=circle-1;const total=totalSlots[idx];if(total===0)return;
    if(expandedCircle!==circle){setExpandedCircle(circle);return;}
    if(usedSlots[idx]<total){const n=[...usedSlots];n[idx]++;setUsedSlots(n);saveRef.current({usedSlots:n});}
  };
  const resetSlots=()=>{const n=Array(9).fill(0);setUsedSlots(n);setExpandedCircle(null);setRoteFreeUsed([]);setPactUsed(0);setMasteredUsed(0);saveRef.current({usedSlots:n,roteFreeUsed:[],pactMagicUsed:0,masteredUsed:0});};
  const shortRest=()=>{setRoteFreeUsed([]);setPactUsed(0);saveRef.current({roteFreeUsed:[],pactMagicUsed:0});};

  function groupByLevel(spells){const g=[];let cur=null;spells.forEach(s=>{if(!cur||cur.level!==s.level){cur={level:s.level,spells:[]};g.push(cur);}cur.spells.push(s);});return g;}

  // Homebrew spells a character knows always show here, even if they're hidden from the main list
  const charPool=useMemo(()=>{ const names=new Set(SPELLS_DATA.map(s=>s.name)); return SPELLS_DATA.concat(homebrewAsSpells().filter(h=>!names.has(h.name))); },[hbVersion]);
  const knownObjs=charPool.filter(s=>knownSpells.includes(s.name)).sort((a,b)=>a.level-b.level||a.name.localeCompare(b.name));
  const preparedObjs=charPool.filter(s=>preparedSpells.includes(s.name)).sort((a,b)=>a.level-b.level||a.name.localeCompare(b.name));
  const {isPro,openPaywall}=useEntitlement();
  useEffect(()=>{ if(!isPro) setCdCast(''); },[isPro]);
  const cdActiveCount=(cdConc?1:0)+(cdRitual?1:0)+(cdCast?1:0)+cdDmg.length+cdTag.length;
  const applyDetailFilters=spells=>{let s=spells;if(cdConc==='yes')s=s.filter(x=>x.isConcentration);if(cdConc==='no')s=s.filter(x=>!x.isConcentration);if(cdRitual==='yes')s=s.filter(x=>x.isRitual);if(cdRitual==='no')s=s.filter(x=>!x.isRitual);if(cdCast==='reaction')s=s.filter(x=>x.castingTime&&x.castingTime.toLowerCase().includes('reaction'));if(cdCast==='bonus')s=s.filter(x=>x.castingTime&&x.castingTime.toLowerCase().includes('bonus'));if(cdDmg.length)s=s.filter(x=>cdDmg.some(d=>(x.damageTypes||[]).includes(d)));if(cdTag.length)s=s.filter(x=>cdTag.some(t=>(x.tags||[]).includes(t)));return s;};
  const filteredClass=applyDetailFilters(classSpells);
  const filteredKnown=applyDetailFilters(knownObjs);
  const filteredPrepared=applyDetailFilters(preparedObjs);
  // ── Wizard Rote Spell (PG1): at wizard 5/9/13/17 choose one 1st/2nd/3rd/4th-circle Arcane spell
  // from your spellbook. It is always prepared and doesn't count against spells you can prepare.
  // Spell Mastery (18th): cast each rote spell once at its lowest circle without a slot, per rest.
  const wizardLevel=parseInt(character.levels&&character.levels['Wizard']||0);
  const roteSlots=wizardLevel>=17?[1,2,3,4]:wizardLevel>=13?[1,2,3]:wizardLevel>=9?[1,2]:wizardLevel>=5?[1]:[];
  const canRote=s=>!!s&&character.classes.includes('Wizard')&&roteSlots.includes(s.level)&&(s.traditions||[]).includes('Arcane');
  const activeRote=roteSpells.filter(n=>knownSpells.includes(n)&&canRote(SPELLS_DATA.find(x=>x.name===n)));
  const isRote=n=>activeRote.includes(n);
  const hasSpellMastery=character.classes.includes('Wizard')&&wizardLevel>=18;
  const toggleRote=(spellName,circleLevel)=>{
    let nr=activeRote.slice();
    if(nr.includes(spellName)) nr=nr.filter(n=>n!==spellName);
    else{
      nr=nr.filter(n=>{const sp=SPELLS_DATA.find(x=>x.name===n);return !(sp&&sp.level===circleLevel);});
      nr.push(spellName);
    }
    const np=nr.includes(spellName)&&!preparedSpells.includes(spellName)?[...preparedSpells,spellName]:preparedSpells;
    const nf=roteFreeUsed.filter(n=>nr.includes(n));
    setRoteSpells(nr);setPreparedSpells(np);setRoteFreeUsed(nf);
    saveRef.current({roteSpells:nr,preparedSpells:np,roteFreeUsed:nf});
  };
  const toggleFreeCast=n=>{
    const nf=roteFreeUsed.includes(n)?roteFreeUsed.filter(x=>x!==n):[...roteFreeUsed,n];
    setRoteFreeUsed(nf);saveRef.current({roteFreeUsed:nf});
  };
  const CIRCLE_ORD=['','1st','2nd','3rd','4th'];
  const roteControls=s=>{
    if(!canRote(s)) return null;
    const on=isRote(s.name);
    const chip=(label,active,onClick,title)=>React.createElement('button',{type:'button',title,onClick:e=>{e.stopPropagation();onClick();},
      style:{fontSize:'9px',fontWeight:600,padding:'2px 6px',borderRadius:'6px',cursor:'pointer',whiteSpace:'nowrap',fontFamily:'Inter,sans-serif',lineHeight:'1.3',flexShrink:0,
        border:'1px solid '+(active?'rgba(255,255,255,0.6)':'var(--border2)'),background:active?'#1a3a5c':'transparent',color:active?'#fff':'var(--text2)'}},label);
    return [
      chip(on?'★ Rote':'Make Rote',on,()=>toggleRote(s.name,s.level),on?'Remove rote status':`Make this your ${CIRCLE_ORD[s.level]}-circle rote spell`),
      on&&hasSpellMastery&&chip(roteFreeUsed.includes(s.name)?'Free cast used':'Free cast ready',!roteFreeUsed.includes(s.name),()=>toggleFreeCast(s.name),'Spell Mastery: cast once at its lowest circle without a slot; resets after a short or long rest')
    ];
  };
  const roteNote=s=>isRote(s.name)&&React.createElement('div',{style:{fontSize:'10px',color:'var(--text2)',fontStyle:'italic',marginTop:'2px',lineHeight:'1.4',whiteSpace:'normal'}},
    'Rote spell: always prepared and doesn\'t count against the number of spells you can prepare'+(hasSpellMastery?'. Spell Mastery lets you cast it once per rest without a slot.':''));

  // ── Arcanist Mastered Spell (PG2, wizard 15th): one nonritual spell of 3rd circle or lower from the
  // spellbook; always prepared, not counted, cast at lowest circle without a slot PB times per long rest.
  const totalLevel=Object.values(character.levels||{}).reduce((a,b)=>a+(parseInt(b)||0),0);
  const profBonus=2+Math.floor(Math.max(0,totalLevel-1)/4);
  const hasMastered=character.classes.includes('Wizard')&&subMap.Wizard==='Arcanist'&&wizardLevel>=15;
  const canMaster=s=>hasMastered&&!!s&&s.level>=1&&s.level<=3&&!s.isRitual;
  const activeMastered=hasMastered&&knownSpells.includes(masteredSpell)?masteredSpell:'';
  const toggleMastered=name=>{
    const nm=activeMastered===name?'':name;
    const np=nm&&!preparedSpells.includes(nm)?[...preparedSpells,nm]:preparedSpells;
    setMasteredSpell(nm);setPreparedSpells(np);setMasteredUsed(0);
    saveRef.current({masteredSpell:nm,preparedSpells:np,masteredUsed:0});
  };
  // ── Warlock Pact Magic (PG1): cast pact spells without a slot; 2 uses, 3 at 13th, 4 at 17th; short/long rest.
  const warlockLevel=parseInt((character.levels||{})['Warlock']||0);
  const pactMax=character.classes.includes('Warlock')&&!!subMap.Warlock&&warlockLevel>=3?(warlockLevel>=17?4:warlockLevel>=13?3:2):0;
  const hasShortRestFeature=pactMax>0||(hasSpellMastery&&activeRote.length>0);
  const spellFeatureControls=s=>{
    const out=[...(roteControls(s)||[])];
    if(canMaster(s)){
      const on=activeMastered===s.name;
      out.push(React.createElement('button',{key:'mastered',type:'button',title:on?'Remove mastered spell':'Make this your mastered spell',onClick:e=>{e.stopPropagation();toggleMastered(s.name);},
        style:{fontSize:'9px',fontWeight:600,padding:'2px 6px',borderRadius:'6px',cursor:'pointer',whiteSpace:'nowrap',fontFamily:'Inter,sans-serif',lineHeight:'1.3',flexShrink:0,
          border:'1px solid '+(on?'rgba(255,255,255,0.6)':'var(--border2)'),background:on?'#5a3a1a':'transparent',color:on?'#fff':'var(--text2)'}},on?'✦ Mastered':'Make Mastered'));
    }
    return out;
  };
  const masteredNote=s=>s.name===activeMastered&&React.createElement('div',{style:{fontSize:'10px',color:'var(--text2)',fontStyle:'italic',marginTop:'2px',lineHeight:'1.4',whiteSpace:'normal'}},
    'Mastered spell: always prepared, doesn\'t count against spells you can prepare, and can be cast at its lowest circle without a slot '+profBonus+' times per long rest');
  // Pip tracker used for Pact Magic and Mastered Spell
  const usePips=(label,sub,max,used,setUsed,key)=>React.createElement('div',{style:{display:'flex',alignItems:'center',justifyContent:'center',gap:'8px',marginBottom:'6px',flexWrap:'wrap'}},
    React.createElement('div',{style:{fontSize:'13px',fontWeight:700,color:'#fff'}},label,sub&&React.createElement('span',{style:{fontWeight:400,color:'rgba(255,255,255,0.65)',marginLeft:'4px'}},sub)),
    React.createElement('div',{style:{display:'flex',gap:'6px'}},
      Array.from({length:max},(_,i)=>React.createElement('button',{key:i,type:'button','aria-label':`${label} use ${i+1} ${i<used?'(used)':'(available)'}`,
        // Like spell slots: a tap only spends a use. Refills come from Short rest / Use Long Rest.
        onClick:()=>{if(used>=max)return;const v=used+1;setUsed(v);saveRef.current({[key]:v});},
        style:{width:'20px',height:'20px',borderRadius:'50%',padding:0,cursor:used>=max?'default':'pointer',border:'2px solid rgba(255,255,255,0.8)',background:i<used?'transparent':'#fff'}}))
    ),
    React.createElement('div',{style:{fontSize:'12px',color:'rgba(255,255,255,0.65)'}},`${max-used}/${max} left`)
  );
  const featureTrackers=()=>{
    const rows=[];
    if(pactMax>0) rows.push(React.createElement('div',{key:'pact'},usePips('Pact Magic','(short rest)',pactMax,Math.min(pactUsed,pactMax),setPactUsed,'pactMagicUsed')));
    if(activeMastered) rows.push(React.createElement('div',{key:'mast'},usePips('Mastered: '+activeMastered,'(long rest)',profBonus,Math.min(masteredUsed,profBonus),setMasteredUsed,'masteredUsed')));
    return rows.length?React.createElement('div',{style:{marginTop:'2px'}},...rows):null;
  };

  // Auto-count prepared spells: exclude cantrips, Cleric always-prepared domain spells, and wizard rote spells
  const autoPreparedCount=preparedObjs.filter(s=>
      !isFrozen(s,isPro)&&
      s.level>0&&
      !isSubPreparedSpell(s.name)&&
      !isRote(s.name)&&
      s.name!==activeMastered
    ).length;
  const subNote=s=>{ const g=grantOf(s.name); return !!g&&React.createElement('div',{style:{fontSize:'10px',color:'var(--text2)',fontStyle:'italic',marginTop:'2px',lineHeight:'1.4',whiteSpace:'normal'}},
    g.prepared
      ?'Always prepared from '+g.cls+' ('+g.sub+') and doesn\'t count against the number of spells you can prepare'
      :'Always known from '+g.cls+' ('+g.sub+') and doesn\'t count against the number of spells you know'); };

  // Inline slot circles — same line as circle header
  function SlotCircles({circle}){
    const idx=circle-1,total=totalSlots[idx],used=usedSlots[idx],isExp=expandedCircle===circle;
    if(!total)return null;
    const sz=isExp?22:14;
    return React.createElement('div',{
      style:{display:'flex',alignItems:'center',gap:isExp?'8px':'5px',flexShrink:0}
    },
      isExp&&React.createElement('span',{style:{fontSize:'9px',color:'var(--text3)',letterSpacing:'0.08em',textTransform:'uppercase',marginRight:'2px'}},'Slots'),
      Array.from({length:total},(_,i)=>{
        const filled=i<used;
        return React.createElement('div',{
          key:i,className:'slot-circle',
          onClick:(e)=>{e.stopPropagation();tapCircle(circle);},
          style:{width:sz,height:sz,borderRadius:'50%',cursor:'pointer',
            transition:'all 0.18s ease',flexShrink:0,
            border:`2px solid ${filled?'#1a3a5c':isExp?'rgba(200,200,255,0.9)':'rgba(255,255,255,0.45)'}`,
            background:filled?'#1a3a5c':'transparent'}
        });
      })
    );
  }

  // Level group header
  function LvlHeader({level,count,showCircles,visibility,stickyTop=0}){
    const hasSlots=showCircles&&level>0&&totalSlots[level-1]>0;
    const isExp=expandedCircle===level;
    // Right-column width matches the spell-row right column
    const rightW=72;
    return React.createElement('div',{
      className:'level-header',style:{position:'sticky',top:stickyTop,zIndex:5,padding:isExp?'8px 16px 10px':'8px 16px'}
    },
      React.createElement('div',{style:{display:'flex',alignItems:'center',width:'100%'}},
        // Left: circle name — same fixed width as right col so center is truly centered
        React.createElement('div',{style:{minWidth:rightW,flexShrink:0}},
          React.createElement('span',{className:'level-header-name',style:{whiteSpace:'nowrap'}},(CIRCLE_NAMES[level]))
        ),
        // Center: fills remaining space, circles centered inside
        React.createElement('div',{style:{flex:1,display:'flex',justifyContent:'center',alignItems:'center',cursor:hasSlots?'pointer':'default'},
          onClick:hasSlots?(e)=>{e.stopPropagation();tapCircle(level);}:undefined
        },
          hasSlots&&React.createElement('div',{style:{display:'flex',flexDirection:'column',alignItems:'center',gap:'2px'}},
            isExp&&React.createElement('span',{style:{fontSize:'9px',color:'var(--text)',letterSpacing:'0.08em',textTransform:'uppercase'}},'Slot'),
            React.createElement('div',{style:{display:'flex',gap:isExp?'12px':'5px',alignItems:'center'}},
              Array.from({length:totalSlots[level-1]},(_,i)=>{
                const filled=i<usedSlots[level-1];
                const sz=isExp?32:16;
                return React.createElement('div',{
                  key:i,className:'slot-circle',
                  style:{width:sz,height:sz,borderRadius:'50%',
                    transition:'all 0.18s ease',flexShrink:0,
                    border:`${isExp?'3px':'2px'} solid ${filled?'#1a3a5c':isExp?'#1a3a5c':'rgba(26, 58, 92,0.55)'}`,
                    background:filled?'#1a3a5c':'transparent'}
                });
              })
            )
          )
        ),
        React.createElement('div',{style:{width:rightW,flexShrink:0,display:'flex',flexDirection:'column',alignItems:'flex-end',gap:'3px'}},
          React.createElement('span',{className:'level-header-count',style:{whiteSpace:'nowrap'}},count+' Spells'),
          React.createElement(CircleToggle,{level,visibility})
        )
      )
    );
  }

  // A homebrew spell frozen when Pro ended: visible, removable, not usable
  function frozenRow(s,onRemove,removeLabel){
    return React.createElement('div',{className:'spell-row frozen',style:{paddingLeft:'10px'}},
      React.createElement('div',{className:'spell-info',onClick:()=>openPaywall('frozen'),style:{cursor:'pointer'}},
        React.createElement('div',{className:'spell-name'},s.name),
        React.createElement('div',{className:'spell-meta'},[s.school,'Homebrew'].filter(Boolean).join(' · '))),
      React.createElement('div',{className:'spell-right',style:{gap:'8px',alignItems:'center'}},
        React.createElement('span',{className:'frozen-tag'},'Frozen'),
        React.createElement('button',{type:'button','aria-label':removeLabel,title:removeLabel,onClick:onRemove,
          style:{width:'28px',height:'28px',borderRadius:'50%',background:'transparent',border:'1.5px solid #c04040',color:'#c04040',fontSize:'14px',fontWeight:700,cursor:'pointer',padding:0,lineHeight:1,flexShrink:0}},'×')));
  }
  // Full spell row matching main SpellRow layout exactly
  function SpellRowFull({s,btnLabel,btnActive,onToggle,onOpen}){
    if(isFrozen(s,isPro)) return frozenRow(s,()=>toggleKnown(s.name),`Remove ${s.name} from Known`);
    // btnLabel is always the BASE label ('Know' or 'Prepare')
    const label = btnActive ? (btnLabel==='Know' ? 'Known' : 'Prepared') : btnLabel;
    return React.createElement('div',{className:'spell-row',style:{paddingLeft:'10px',alignItems:'flex-start'}},
      React.createElement('div',{className:'spell-info',onClick:()=>onOpen(s),style:{cursor:'pointer'}},
        React.createElement('div',{className:'spell-name',style:btnLabel==='Prepare'&&(canRote(s)||canMaster(s))?{display:'flex',alignItems:'center',gap:'6px',flexWrap:'wrap'}:undefined},s.name,...(btnLabel==='Prepare'?spellFeatureControls(s):[])),
        React.createElement('div',{className:'spell-meta'},[s.school,(s.castingTime&&s.castingTime.toLowerCase().includes('bonus'))?'Bonus Action':null].filter(Boolean).join(' · ')),
        s.isConcentration&&React.createElement('div',{className:'spell-meta',style:{color:'var(--accent)',fontStyle:'italic',overflow:'visible',whiteSpace:'normal'}},'Concentration'),
        btnLabel==='Prepare'&&roteNote(s),
        btnLabel==='Prepare'&&masteredNote(s),
        btnLabel==='Prepare'&&subNote(s),
        (s.tags&&s.tags.length>0)&&React.createElement('div',{style:{display:'flex',flexWrap:'wrap',gap:'4px',marginTop:'4px'}},
          s.tags.map(t=>React.createElement('span',{key:t,style:{fontSize:'10px',fontWeight:600,letterSpacing:'0.06em',textTransform:'uppercase',background:'var(--bg2)',border:'1px solid var(--border2)',borderRadius:'20px',padding:'2px 8px',color:'var(--text2)'}},(t))))
      ),
      React.createElement('div',{className:'spell-right',style:{gap:'6px',alignItems:'center'}},
        s.isRitual&&React.createElement('span',{className:'ritual-r',onClick:()=>onOpen(s),style:{cursor:'pointer'}},'R'),
        React.createElement('div',{style:{display:'flex',flexDirection:'column',alignItems:'center',gap:'4px',flexShrink:0}},
          React.createElement('button',{
            onClick:(e)=>{e.stopPropagation();onToggle();},
            style:{
              background:btnActive?'#1a3a5c':'transparent',
              border:'1px solid '+(btnActive?'rgba(255,255,255,0.6)':'var(--border2)'),
              borderRadius:'6px',
              color:btnActive?'#fff':'var(--text2)',
              fontSize:'10px',fontWeight:600,
              padding:'3px 6px',
              cursor:'pointer',
              whiteSpace:'nowrap',
              fontFamily:'Inter,sans-serif',
              lineHeight:'1.3',
              minWidth:'54px',
              textAlign:'center',
              display:'block'
            }
          }, label),
          React.createElement('div',{className:'level-badge',onClick:()=>onOpen(s),style:{cursor:'pointer'}},
            s.level===0?'C':String(s.level)),
          btnLabel==='Prepare'&&React.createElement('button',{
            onClick:(e)=>{e.stopPropagation();toggleKnown(s.name);},
            title:'Remove from Known',
            style:{width:'18px',height:'18px',borderRadius:'50%',background:'transparent',border:'1.5px solid #c04040',color:'#c04040',fontSize:'10px',fontWeight:700,cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center',lineHeight:1,padding:0,flexShrink:0,marginTop:'2px'}
          },'×')
        )
      )
    );
  }

  // Prepared tab row — matches main SpellRow style
  function SpellRowPrepared({s,onOpen}){
    if(isFrozen(s,isPro)) return frozenRow(s,()=>togglePrepared(s.name),`Remove ${s.name} from Prepared`);
    return React.createElement('div',{className:'spell-row',style:{paddingLeft:'10px',alignItems:'flex-start'}},
      React.createElement('div',{className:'spell-info',onClick:()=>onOpen(s),style:{cursor:'pointer'}},
        React.createElement('div',{className:'spell-name',style:{display:'flex',alignItems:'center',gap:'6px',flexWrap:'wrap'}},
          s.name,
          ...spellFeatureControls(s)
        ),
        React.createElement('div',{className:'spell-meta'},[s.school,(s.castingTime&&s.castingTime.toLowerCase().includes('bonus'))?'Bonus Action':null].filter(Boolean).join(' · ')),
        s.isConcentration&&React.createElement('div',{className:'spell-meta',style:{color:'var(--accent)',fontStyle:'italic',overflow:'visible',whiteSpace:'normal'}},'Concentration'),
        roteNote(s),
        masteredNote(s),
        subNote(s),
        (s.tags&&s.tags.length>0)&&React.createElement('div',{style:{display:'flex',flexWrap:'wrap',gap:'4px',marginTop:'4px'}},
          s.tags.map(t=>React.createElement('span',{key:t,style:{fontSize:'10px',fontWeight:600,letterSpacing:'0.06em',textTransform:'uppercase',background:'var(--bg2)',border:'1px solid var(--border2)',borderRadius:'20px',padding:'2px 8px',color:'var(--text2)'}},(t))))
      ),
      React.createElement('div',{className:'spell-right',style:{gap:'6px',alignItems:'center'}},
        s.isRitual&&React.createElement('span',{className:'ritual-r',onClick:()=>onOpen(s),style:{cursor:'pointer'}},'R'),
        React.createElement('div',{style:{display:'flex',flexDirection:'column',alignItems:'center',gap:'4px',flexShrink:0}},
          React.createElement('button',{
            onClick:(e)=>{e.stopPropagation();togglePrepared(s.name);},
            style:{
              width:'32px',height:'32px',borderRadius:'50%',
              background:'rgba(200,50,50,0.12)',
              border:'2px solid #c04040',
              color:'#c04040',
              fontSize:'16px',fontWeight:700,
              cursor:'pointer',
              display:'flex',alignItems:'center',justifyContent:'center',
              lineHeight:1,
              padding:0,
              flexShrink:0
            }
          },'✕'),
          React.createElement('div',{className:'level-badge',onClick:()=>onOpen(s),style:{cursor:'pointer'}},
            s.level===0?'C':String(s.level))
        )
      )
    );
  }

  // Spell detail view (opens when tapping a spell name)
  function SpellDetailView({spell, onBack, onAdd}){
    return React.createElement('div',{style:{position:'fixed',inset:0,background:'var(--bg)',zIndex:750,display:'flex',flexDirection:'column',overflow:'hidden'}},
      React.createElement('div',{className:'m-detail-topbar'},
        React.createElement('button',{className:'m-back-btn',onClick:onBack},'← Back'),
        React.createElement('span',{className:'m-topbar-title',style:{flex:1}},spell.name),
        onAdd&&React.createElement('button',{className:'add-spell-btn',onClick:(e)=>{e.stopPropagation();onAdd(spell);}},'+')
      ),
      React.createElement('div',{className:'m-detail-body',style:{flex:1,overflowY:'auto',WebkitOverflowScrolling:'touch'}},
        React.createElement(DetailContent,{spell})
      )
    );
  }

  // Compute how much header scrolls away (everything except name bar + tabs)
  // Max scroll = full collapsible section height
  // ── KEY INSIGHT: one scroll container, tab bar is position:sticky ──
  // Header content scrolls away naturally; tab bar sticks to top when reached.

  return React.createElement('div',{style:{position:'fixed',inset:0,background:'var(--bg)',zIndex:700,display:'flex',flexDirection:'column',overflow:'hidden'}},
    // Single scroll container — everything scrolls together
    React.createElement('div',{ref:scrollRef,onScroll:handleScroll,onClick:handleListClick,
      style:{flex:1,overflowY:'auto',WebkitOverflowScrolling:'touch',background:'var(--bg)'}},

      // ── BLUE HEADER (scrolls away) ──
      React.createElement('div',{style:{background:'#1a3a5c'}},
        // Back / name row
        React.createElement('div',{style:{display:'flex',alignItems:'center',padding:'12px 16px',gap:'12px'}},
          React.createElement('button',{onClick:onBack,style:{background:'transparent',border:'none',color:'rgba(255,255,255,0.8)',fontSize:'22px',cursor:'pointer',padding:'0 4px',lineHeight:1}},'‹'),
          React.createElement('div',{style:{flex:1,textAlign:'center'}},
            React.createElement('div',{style:{fontSize:'17px',fontWeight:700,color:'#fff'}},character.name),
            React.createElement('div',{style:{fontSize:'13px',color:'rgba(255,255,255,0.7)'}},classLabel)
          ),
          React.createElement('button',{
            onClick:()=>setEditingChar(true),
            title:'Edit character',
            style:{background:'transparent',border:'none',cursor:'pointer',padding:'2px',width:'32px',display:'flex',alignItems:'center',justifyContent:'center',flexShrink:0}
          },
            React.createElement('svg',{width:22,height:22,viewBox:'0 0 24 24',fill:'none',stroke:'rgba(255,255,255,0.85)',strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round'},
              React.createElement('rect',{x:3,y:3,width:18,height:18,rx:3,ry:3,stroke:'rgba(255,255,255,0.85)',fill:'none'}),
              React.createElement('path',{d:'M14.5 6.5l3 3L10 17H7v-3L14.5 6.5z'}),
              React.createElement('path',{d:'M13 8l3 3'})
            )
          )
        ),
        // Collapsible slot section
        React.createElement('div',{ref:headerContentRef,style:{padding:'0 16px 4px'}},
          React.createElement('button',{onClick:()=>setSlotsCollapsed(c=>!c),style:{background:'transparent',border:'none',color:'#fff',fontSize:'15px',fontWeight:700,cursor:'pointer',display:'flex',alignItems:'center',gap:'6px',margin:'0 auto 8px'}},'Spell Slots',React.createElement('span',{style:{fontSize:'12px',color:'rgba(255,255,255,0.7)'}},slotsCollapsed?'▼':'▲')),
          !slotsCollapsed&&React.createElement('div',null,
            React.createElement('div',{style:{display:'flex',gap:'4px',justifyContent:'center',marginBottom:'2px'}},
              React.createElement('div',{style:{width:'66px',fontSize:'14px',fontWeight:700,color:'#fff',textAlign:'right',paddingRight:'4px',lineHeight:'22px'}},'Circle'),
              [1,2,3,4,5,6,7,8,9].map(c=>React.createElement('div',{key:c,style:{width:'28px',textAlign:'center',fontSize:'14px',fontWeight:700,color:'rgba(255,255,255,0.7)',lineHeight:'22px'}},c))
            ),
            React.createElement('div',{style:{display:'flex',gap:'4px',justifyContent:'center',marginBottom:'2px'}},
              React.createElement('div',{style:{width:'66px',fontSize:'14px',fontWeight:700,color:'#fff',textAlign:'right',paddingRight:'4px',lineHeight:'22px'}},'Slots'),
              [1,2,3,4,5,6,7,8,9].map(c=>{
                const total=totalSlots[c-1];
                return React.createElement('div',{key:c,style:{width:'28px',textAlign:'center',fontSize:'14px',fontWeight:700,color:total===0?'rgba(255,255,255,0.2)':'#fff',lineHeight:'22px'}},total===0?'—':total);
              })
            ),
            React.createElement('div',{style:{display:'flex',gap:'4px',justifyContent:'center',marginBottom:'8px'}},
              React.createElement('div',{style:{width:'66px',fontSize:'14px',fontWeight:700,color:'#fff',textAlign:'right',paddingRight:'4px',lineHeight:'22px',whiteSpace:'nowrap'}},'Slots Left'),
              [1,2,3,4,5,6,7,8,9].map(c=>{
                const total=totalSlots[c-1],used=usedSlots[c-1],avail=total-used;
                return React.createElement('div',{key:c,style:{width:'28px',textAlign:'center',fontSize:'14px',fontWeight:700,color:total===0?'rgba(255,255,255,0.2)':avail===0?'rgba(255,100,100,0.9)':'#fff',lineHeight:'22px'}},total===0?'—':avail);
              })
            ),
            featureTrackers()
          ),
        React.createElement('div',{style:{position:'relative',display:'flex',alignItems:'center',justifyContent:'center',marginBottom:'8px',padding:'0 16px'}},
          hasShortRestFeature&&React.createElement('button',{onClick:shortRest,title:'Short rest: restores Pact Magic and Spell Mastery free casts',style:{background:'transparent',border:'1px solid rgba(255,255,255,0.35)',borderRadius:'8px',color:'rgba(255,255,255,0.85)',fontSize:'13px',padding:'5px 12px',cursor:'pointer',fontFamily:'Inter,sans-serif',marginRight:'8px'}},'Short rest'),
          React.createElement('button',{onClick:resetSlots,title:'Long rest: restores all slots and features',style:{background:'transparent',border:'1px solid rgba(255,255,255,0.35)',borderRadius:'8px',color:'rgba(255,255,255,0.85)',fontSize:'13px',padding:'5px 18px',cursor:'pointer',fontFamily:'Inter,sans-serif'}},'Use Long Rest'),
          React.createElement('button',{onClick:()=>{setCdFilterOpen(o=>!o);setCdDmgOpen(false);setCdTagOpen(false);},title:cdActiveCount>0?`Filters (${cdActiveCount})`:'Filters',style:{position:'absolute',right:'16px',background:'transparent',border:'1px solid '+(cdFilterOpen||cdActiveCount>0?'var(--accent)':'rgba(255,255,255,0.35)'),borderRadius:'8px',padding:'5px 8px',cursor:'pointer',display:'flex',alignItems:'center',color:cdFilterOpen||cdActiveCount>0?'var(--accent)':'rgba(255,255,255,0.7)'}},
            appIcon('filter',18)
          )
        ),
        React.createElement('div',{style:{display:'flex',gap:'8px',marginBottom:'8px'}},
          React.createElement('div',{style:{flex:1,background:'rgba(255,255,255,0.1)',borderRadius:'10px',border:'1px solid rgba(255,255,255,0.2)',padding:'8px',textAlign:'center'}},
            React.createElement('div',{style:{color:'#fff',fontSize:'22px',fontWeight:700,lineHeight:'1.2',fontFamily:'Inter,sans-serif'}},String(autoPreparedCount)),
            React.createElement('div',{style:{fontSize:'11px',color:'rgba(255,255,255,0.6)',marginTop:'2px'}},'Spells prepared')
          ),
          [['Spell attack',spellAttack,v=>{setSpellAttack(v);saveRef.current({spellAttack:v});}],
           ['Spell save DC',spellSaveDC,v=>{setSpellSaveDC(v);saveRef.current({spellSaveDC:v});}]
          ].map(([label,val,setter])=>React.createElement('div',{key:label,style:{flex:1,background:'rgba(255,255,255,0.1)',borderRadius:'10px',border:'1px solid rgba(255,255,255,0.2)',padding:'8px',textAlign:'center'}},
            React.createElement('input',{className:'stat-input',type:'text',inputMode:'numeric',pattern:'[0-9]*',value:val===0?'':val,placeholder:'0',onChange:e=>setter(parseInt(e.target.value)||0),style:{background:'transparent',border:'none',color:'#fff',fontSize:'22px',fontWeight:700,textAlign:'center',width:'100%',outline:'none',padding:0,fontFamily:'Inter,sans-serif'}}),
            React.createElement('div',{style:{fontSize:'11px',color:'rgba(255,255,255,0.6)',marginTop:'2px'}},label)
          ))
        )
        ),
      ),

      // ── STICKY TAB BAR + FILTER PANEL ──
      React.createElement('div',{ref:stickyBarRef,style:{position:'sticky',top:0,zIndex:20,boxShadow:'0 2px 8px rgba(0,0,0,0.5)'}},
        React.createElement('div',{style:{display:'flex',background:'#1a3a5c',borderTop:'1px solid rgba(255,255,255,0.1)'}},
          ['Known','Prepared','Class'].map(t=>React.createElement('button',{key:t,onClick:()=>setSubTab(t.toLowerCase()),style:{flex:1,padding:'12px',background:'transparent',border:'none',borderBottom:subTab===t.toLowerCase()?'2px solid #fff':'2px solid transparent',color:subTab===t.toLowerCase()?'#fff':'rgba(255,255,255,0.6)',fontSize:'14px',fontWeight:600,cursor:'pointer',fontFamily:'Inter,sans-serif'}},t))
        ),
        cdFilterOpen&&React.createElement('div',{className:'cd-filter-bar',style:{background:'var(--bg2)',borderBottom:'1px solid var(--border)',padding:'8px 12px',display:'flex',flexWrap:'wrap',gap:'6px',alignItems:'center',position:'relative'}},
          (cdDmgOpen||cdTagOpen)&&React.createElement('div',{style:{position:'fixed',inset:0,zIndex:25},onClick:()=>{setCdDmgOpen(false);setCdTagOpen(false);}}),
          React.createElement('button',{className:`chip${cdConc==='yes'?' on':''}`,onClick:()=>setCdConc(c=>c==='yes'?'':'yes')},'✓ Concentration'),
          React.createElement('button',{className:`chip${cdConc==='no'?' on':''}`,onClick:()=>setCdConc(c=>c==='no'?'':'no')},'✗ Concentration'),
          ...[['reaction','Reaction'],['bonus','Bonus Action']].map(([v,label])=>React.createElement('button',{key:v,
            className:`chip${!isPro?' locked':cdCast===v?' on':''}`,'aria-disabled':!isPro||undefined,
            onClick:()=>!isPro?openPaywall('filters'):setCdCast(c=>c===v?'':v)},label,!isPro&&React.createElement(ProBadge))),
          React.createElement('button',{className:`chip${cdRitual==='yes'?' on':''}`,onClick:()=>setCdRitual(c=>c==='yes'?'':'yes')},'✓ Ritual'),
          React.createElement('button',{className:`chip${cdRitual==='no'?' on':''}`,onClick:()=>setCdRitual(c=>c==='no'?'':'no')},'✗ Ritual'),
          React.createElement('div',{style:{position:'relative',zIndex:26}},
            React.createElement('button',{ref:cdDmgBtnRef,className:`chip${cdDmg.length?' on':''}`,onClick:e=>{e.stopPropagation();const r=cdDmgBtnRef.current.getBoundingClientRect();setCdDmgAlign(r.left+r.width/2<window.innerWidth/2?'left':'right');setCdDmgOpen(o=>!o);setCdTagOpen(false);}},'Damage Type',React.createElement('span',{style:{visibility:cdDmg.length?'visible':'hidden'}},' ('+cdDmg.length+')'),' ▾'),
            cdDmgOpen&&React.createElement('div',{style:{position:'absolute',top:'calc(100% + 4px)',...(cdDmgAlign==='left'?{left:0,right:'auto'}:{right:0,left:'auto'}),zIndex:27,background:'var(--bg2)',border:'1px solid var(--border2)',borderRadius:'10px',padding:'10px',boxShadow:'0 4px 16px rgba(0,0,0,0.25)',display:'flex',flexWrap:'wrap',gap:'6px',minWidth:'200px',maxWidth:'min(300px, calc(100vw - 24px))'}},
              allDmgTypes.map(d=>React.createElement('button',{key:d,className:`chip${cdDmg.includes(d)?' on':''}`,onClick:e=>{e.stopPropagation();setCdDmg(prev=>prev.includes(d)?prev.filter(x=>x!==d):[...prev,d]);}},d))
            )
          ),
          React.createElement('div',{style:{position:'relative',zIndex:26}},
            React.createElement('button',{ref:cdTagBtnRef,className:`chip${cdTag.length?' on':''}`,onClick:e=>{e.stopPropagation();const r=cdTagBtnRef.current.getBoundingClientRect();setCdTagAlign(r.left+r.width/2<window.innerWidth/2?'left':'right');setCdTagOpen(o=>!o);setCdDmgOpen(false);}},'Tag',React.createElement('span',{style:{visibility:cdTag.length?'visible':'hidden'}},' ('+cdTag.length+')'),' ▾'),
            cdTagOpen&&React.createElement('div',{style:{position:'absolute',top:'calc(100% + 4px)',...(cdTagAlign==='left'?{left:0,right:'auto'}:{right:0,left:'auto'}),zIndex:27,background:'var(--bg2)',border:'1px solid var(--border2)',borderRadius:'10px',padding:'10px',boxShadow:'0 4px 16px rgba(0,0,0,0.25)',display:'flex',flexWrap:'wrap',gap:'6px',minWidth:'200px',maxWidth:'min(300px, calc(100vw - 24px))'}},
              allTags.map(t=>React.createElement('button',{key:t,className:`chip${cdTag.includes(t)?' on':''}`,onClick:e=>{e.stopPropagation();setCdTag(prev=>prev.includes(t)?prev.filter(x=>x!==t):[...prev,t]);}},t))
            )
          ),
          cdActiveCount>0&&React.createElement('button',{className:'chip on',style:{background:'var(--accent-bg)',borderColor:'var(--accent)',color:'var(--accent)'},onClick:()=>{setCdConc('');setCdRitual('');setCdCast('');setCdDmg([]);setCdTag([]);}},`Clear all (${cdActiveCount})`)
        )
      ),

      // ── SPELL LIST (flows below the sticky tab bar) ──
      React.createElement('div',{style:{minHeight:'100%'}},
        React.createElement('div',{style:{display:subTab==='class'?'':'none'}},
          filteredClass.length===0
            ?React.createElement('div',{style:{textAlign:'center',padding:'60px 24px',color:'var(--text3)',fontSize:'15px'}},cdActiveCount>0?'No spells match the active filters.':'No spells available.')
            :groupByLevel(filteredClass).map(g=>React.createElement('div',{key:g.level},
                React.createElement(LvlHeader,{level:g.level,count:g.spells.length,showCircles:false,visibility:classCircles,stickyTop:stickyBarH}),
                !classCircles.isHidden(g.level)&&g.spells.map(s=>React.createElement(SpellRowFull,{key:s.name,s,
                  btnLabel:'Know',
                  btnActive:knownSpells.includes(s.name),
                  onToggle:()=>toggleKnown(s.name),
                  onOpen:()=>setViewingSpell(s)}))
              ))
        ),
        React.createElement('div',{style:{display:subTab==='known'?'':'none'}},
          filteredKnown.length===0
            ?React.createElement('div',{style:{textAlign:'center',padding:'60px 24px',color:'var(--text3)',fontSize:'15px'}},cdActiveCount>0?'No spells match the active filters.':'No spells known yet. Go to Class tab to add spells.')
            :groupByLevel(filteredKnown).map(g=>React.createElement('div',{key:g.level},
                React.createElement(LvlHeader,{level:g.level,count:g.spells.length,showCircles:false,visibility:knownCircles,stickyTop:stickyBarH}),
                !knownCircles.isHidden(g.level)&&g.spells.map(s=>React.createElement(SpellRowFull,{key:s.name,s,
                  btnLabel:'Prepare',
                  btnActive:preparedSpells.includes(s.name),
                  onToggle:()=>togglePrepared(s.name),
                  onOpen:()=>setViewingSpell(s)}))
              ))
        ),
        React.createElement('div',{style:{display:subTab==='prepared'?'':'none'}},
          filteredPrepared.length===0
            ?React.createElement('div',{style:{textAlign:'center',padding:'60px 24px',color:'var(--text3)',fontSize:'15px'}},cdActiveCount>0?'No spells match the active filters.':'No spells prepared yet. Go to Known tab to prepare spells.')
            :groupByLevel(filteredPrepared).map(g=>React.createElement('div',{key:g.level},
                React.createElement(LvlHeader,{level:g.level,count:g.spells.length,showCircles:true,visibility:preparedCircles,stickyTop:stickyBarH}),
                !preparedCircles.isHidden(g.level)&&g.spells.map(s=>React.createElement(SpellRowPrepared,{key:s.name,s,onOpen:()=>setViewingSpell(s)}))
              ))
        )
      )
    ),
    viewingSpell&&React.createElement(SpellDetailView,{spell:viewingSpell,onBack:()=>setViewingSpell(null),onAdd:(s)=>setAddingSpell(s)}),
    addingSpell&&React.createElement(AddSpellPopup,{spell:addingSpell,onClose:()=>setAddingSpell(null),isMobile:true}),
    editingChar&&React.createElement(EditCharacter,{
      character,
      onClose:()=>setEditingChar(false),
      onSave:(updated)=>{
        const merged={...updated,usedSlots,knownSpells,preparedSpells,spellsPreparedCount,spellAttack,spellSaveDC,roteSpells,roteFreeUsed,pactMagicUsed:pactUsed,masteredSpell,masteredUsed};
        onUpdate(merged);
        setEditingChar(false);
      }
    })
  );
}


function CharactersPage({isMobile,selectedCharId,setSelectedCharId}) {
  const [chars,setChars]=useState(loadChars);
  const [charsVersion,setCharsVersion]=useState(0);
  useEffect(()=>{ const f=()=>{ setChars(loadChars()); setCharsVersion(v=>v+1); }; window.addEventListener('tov-characters-changed',f); return ()=>window.removeEventListener('tov-characters-changed',f); },[]);
  const [creating,setCreating]=useState(false);
  const {isPro,openPaywall}=useEntitlement();
  const hbVersion=useHomebrewVersion();
  const homebrew=useMemo(loadHomebrewSpells,[hbVersion]);
  const pickOne=needsActiveChoice(chars,isPro), pickNext=needsReplacement(chars,isPro), pickHomebrew=needsHomebrewChoice(homebrew,isPro);
  const mustChoose=pickOne||pickNext||pickHomebrew;
  const selectedChar=(!mustChoose&&chars.find(c=>c.id===selectedCharId&&!isFrozen(c,isPro)))||null;
  const atCharLimit=!isPro&&activeCount(chars)>=FREE_LIMITS.characters;
  const startCreate=()=>atCharLimit?openPaywall('characters'):setCreating(true);

  const handleSave=char=>{
    const next=[...chars,char];
    setChars(next); saveChars(next);
  };
  const handleDelete=(id,e)=>{
    e.stopPropagation();
    const gone=chars.find(c=>c.id===id);
    const opensPlace=gone&&!isFrozen(gone,isPro)&&chars.some(c=>isFrozen(c,isPro));
    if(!window.confirm(`Delete ${gone?gone.name:'this character'}? This cannot be undone.`+(opensPlace?' You can then create a new character or unfreeze one.':''))) return;
    const next=chars.filter(c=>c.id!==id);
    setChars(next); saveChars(next);
  };

  const handleUpdate=(updated)=>{
    const next=chars.map(c=>c.id===updated.id?updated:c);
    setChars(next); saveChars(next);
    setSelectedCharId(updated.id);
  };
  const classOf=c=>[...c.classes.map(cls=>`${cls}${c.levels[cls]>0?` ${c.levels[cls]}`:''}`).join(', ')].join('');

  useEffect(()=>{ if(selectedCharId){ return pushBack(()=>setSelectedCharId(null)); } },[!!selectedCharId]);
  useEffect(()=>{ if(selectedCharId&&!selectedChar) setSelectedCharId(null); },[selectedCharId,!!selectedChar]);
  if (selectedChar) return React.createElement(CharacterDetail,{key:selectedChar.id+':'+charsVersion,character:selectedChar,onBack:()=>setSelectedCharId(null),onUpdate:handleUpdate});
  return React.createElement('div',{className:isMobile?'chars-page':'chars-page-desktop'},
    React.createElement('div',{style:isMobile?{width:'100%'}:{width:'100%',maxWidth:'560px',alignSelf:'center'}},
    React.createElement('div',{className:'chars-header-row'},
      React.createElement('span',{className:'chars-title'},'Characters'),
      chars.length>0&&!mustChoose&&React.createElement('button',{className:'add-char-btn',onClick:startCreate},
        '+ New Character',atCharLimit&&React.createElement(ProBadge)
      )
    ),
    pickOne
      ? React.createElement(ChooseActiveCharacter,{key:'one',chars,onChosen:setChars})
      : pickHomebrew
      ? React.createElement(ChooseActiveHomebrew,{key:'hb',spells:homebrew})
      : pickNext
      ? React.createElement(ReplaceActiveCharacter,{key:'next',chars,onChosen:setChars,onCreate:startCreate})
      : chars.length===0
      ? React.createElement('div',{className:'chars-empty'},
          appIcon('characters',48),
          React.createElement('div',{className:'chars-empty-text'},'No characters yet'),
          React.createElement('div',{className:'chars-empty-sub'},'Tap "+ New Character" to create one'),
          React.createElement('button',{className:'add-char-btn',style:{marginTop:'8px'},onClick:startCreate},'+ New Character')
        )
      : chars.map(c=>React.createElement('div',{key:c.id,className:`char-card${isFrozen(c,isPro)?' frozen':''}`,onClick:()=>isFrozen(c,isPro)?openPaywall('frozen'):setSelectedCharId(c.id)},
          React.createElement('div',{className:'char-avatar'},c.name.charAt(0).toUpperCase()),
          React.createElement('div',{className:'char-info'},
            React.createElement('div',{className:'char-name'},c.name),
            React.createElement('div',{className:'char-sub'},
              [c.race,classOf(c),c.totalLevel>0?`Level ${c.totalLevel}`:null].filter(Boolean).join(' · ')
            )
          ),
          isFrozen(c,isPro)&&React.createElement('span',{className:'frozen-tag'},'Frozen'),
          React.createElement('button',{'aria-label':`Delete ${c.name}`,
            onClick:e=>handleDelete(c.id,e),
            style:{width:'28px',height:'28px',borderRadius:'50%',border:'2px solid var(--border2)',background:'transparent',color:'var(--text3)',cursor:'pointer',fontSize:'14px',display:'flex',alignItems:'center',justifyContent:'center',flexShrink:0,transition:'all 0.15s'}
          },'×')
        )),
    creating&&React.createElement(CreateCharacter,{onClose:()=>setCreating(false),onSave:handleSave})
    )
  );

}


// ── ADD SPELL TO CHARACTER POPUP ──────────────────────────
function AddSpellPopup({spell, onClose, isMobile}) {
  const [chars, setChars] = useState(loadChars());
  const {isPro, openPaywall} = useEntitlement();
  const [step, setStep] = useState('pick'); // 'pick' | 'added'
  const [addedTo, setAddedTo] = useState(null);

  const addToChar = (char) => {
    const known = char.knownSpells || [];
    if (known.includes(spell.name)) { setAddedTo(char.name); setStep('added'); return; }
    const updated = {...char, knownSpells: [...known, spell.name]};
    const next = chars.map(c => c.id === char.id ? updated : c);
    saveChars(next);
    try { window.dispatchEvent(new Event('tov-characters-changed')); } catch {}
    setChars(next);
    setAddedTo(char.name);
    setStep('added');
  };

  const content = React.createElement('div', {style:{display:'flex',flexDirection:'column',height:'100%'}},
    // Header
    React.createElement('div', {style:{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'16px',borderBottom:'1px solid var(--border2)',flexShrink:0}},
      React.createElement('div', null,
        React.createElement('div', {style:{fontSize:'16px',fontWeight:700,color:'var(--text)'}}, 'Add to Character'),
        React.createElement('div', {style:{fontSize:'13px',color:'var(--text3)',marginTop:'2px'}}, spell.name)
      ),
      React.createElement('button', {onClick:onClose, style:{background:'transparent',border:'none',color:'var(--text3)',fontSize:'22px',cursor:'pointer',padding:'4px',lineHeight:1}}, '×')
    ),
    step === 'added'
      ? React.createElement('div', {style:{flex:1,display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',gap:'12px',padding:'24px'}},
          React.createElement('div', {style:{fontSize:'32px'}},'✓'),
          React.createElement('div', {style:{fontSize:'16px',fontWeight:600,color:'var(--text)',textAlign:'center'}}, `Added to ${addedTo}`),
          React.createElement('div', {style:{fontSize:'14px',color:'var(--text3)',textAlign:'center'}}, `${spell.name} is now in Known spells`),
          React.createElement('button', {onClick:onClose, style:{marginTop:'8px',padding:'10px 28px',background:'var(--accent-bg)',border:'1px solid var(--accent)',borderRadius:'10px',color:'var(--accent)',fontFamily:'Inter,sans-serif',fontSize:'15px',fontWeight:600,cursor:'pointer'}}, 'Done')
        )
      : React.createElement('div', {style:{flex:1,overflowY:'auto'}},
          needsActiveChoice(chars, isPro)
            ? React.createElement('div', {style:{padding:'12px 16px'}}, React.createElement(ChooseActiveCharacter, {key:'one', chars, onChosen:setChars}))
            : needsReplacement(chars, isPro)
            ? React.createElement('div', {style:{padding:'12px 16px'}}, React.createElement(ReplaceActiveCharacter, {key:'next', chars, onChosen:setChars}))
            : chars.length === 0
            ? React.createElement('div', {style:{padding:'32px 20px',textAlign:'center',color:'var(--text3)'}},
                React.createElement('div', {style:{fontSize:'14px',marginBottom:'12px'}}, 'No characters yet.'),
                React.createElement('div', {style:{fontSize:'13px',color:'var(--text3)'}}, 'Create a character first in the Characters tab.')
              )
            : React.createElement('div', null,
                React.createElement('div', {style:{padding:'10px 16px 4px',fontSize:'12px',fontWeight:600,letterSpacing:'0.08em',color:'var(--text3)',textTransform:'uppercase'}}, 'Your Characters'),
                chars.map(c => {
                  const frozen = isFrozen(c, isPro);
                  const alreadyKnown = !frozen && (c.knownSpells||[]).includes(spell.name);
                  return React.createElement('div', {key:c.id,
                    onClick:()=>frozen?openPaywall('frozen'):!alreadyKnown&&addToChar(c),
                    style:{display:'flex',alignItems:'center',gap:'14px',padding:'14px 16px',borderBottom:'1px solid var(--border)',cursor:alreadyKnown?'default':'pointer',opacity:alreadyKnown||frozen?0.5:1,filter:frozen?'grayscale(1)':undefined}},
                    React.createElement('div', {style:{width:'40px',height:'40px',borderRadius:'50%',background:'var(--accent-bg)',border:'2px solid var(--accent2)',display:'flex',alignItems:'center',justifyContent:'center',fontSize:'17px',fontWeight:700,color:'var(--accent)',flexShrink:0}}, c.name.charAt(0).toUpperCase()),
                    React.createElement('div', {style:{flex:1,minWidth:0}},
                      React.createElement('div', {style:{fontSize:'15px',fontWeight:600,color:'var(--text)'}} , c.name),
                      React.createElement('div', {style:{fontSize:'13px',color:'var(--text3)',marginTop:'2px'}}, c.classes.join(', ') + (c.totalLevel > 0 ? ' · Level '+c.totalLevel : ''))
                    ),
                    frozen
                      ? React.createElement('span', {className:'frozen-tag'}, 'Frozen')
                      : alreadyKnown
                      ? React.createElement('span', {style:{fontSize:'12px',color:'var(--text3)'}}, 'Already known')
                      : React.createElement('span', {style:{fontSize:'20px',color:'var(--accent)'}}, '+')
                  );
                })
              )
        )
  );

  if (isMobile) {
    // Full screen on mobile
    return React.createElement('div', {style:{position:'fixed',inset:0,zIndex:800,background:'var(--bg)',display:'flex',flexDirection:'column'}}, content);
  }
  // Centered popup on desktop
  return React.createElement('div', {style:{position:'fixed',inset:0,zIndex:800,background:'rgba(0,0,0,0.5)',display:'flex',alignItems:'center',justifyContent:'center'},onClick:e=>{if(e.target===e.currentTarget)onClose();}},
    React.createElement('div', {style:{background:'var(--bg2)',borderRadius:'16px',border:'1px solid var(--border2)',width:'420px',maxWidth:'90vw',maxHeight:'70vh',display:'flex',flexDirection:'column',overflow:'hidden'}}, content)
  );
}

// ══════════════════════════════════════════════════════════════
// SPLASH SCREEN
// ══════════════════════════════════════════════════════════════
function SplashScreen({onDismiss}) {
  const [fading,setFading]=useState(false);
  const dismiss=()=>{if(fading)return;setFading(true);setTimeout(onDismiss,420);};
  useEffect(()=>{const t=setTimeout(dismiss,3500);return()=>clearTimeout(t);},[]);
  return React.createElement('div',{
    onClick:dismiss,
    style:{position:'fixed',inset:0,zIndex:9999,background:'#0d1117',display:'flex',flexDirection:'column',
      alignItems:'center',justifyContent:'center',padding:'40px 28px',textAlign:'center',cursor:'pointer',
      opacity:fading?0:1,transition:'opacity 0.42s ease'}
  },
    React.createElement('div',{style:{fontSize:'52px',color:'#c99b4a',marginBottom:'20px',lineHeight:1}},'✦'),
    React.createElement('div',{style:{fontSize:'22px',fontWeight:700,color:'#fff',letterSpacing:'0.03em',marginBottom:'4px'}},'Valiant Spell Tracker'),
    React.createElement('div',{style:{fontSize:'14px',fontStyle:'italic',color:'#f8f8f8',marginBottom:'28px'}},'Unofficial Tool for Tales of the Valiant'),
    React.createElement('div',{style:{fontSize:'13px',color:'#f8f8f8',lineHeight:'1.7',maxWidth:'340px',marginBottom:'18px'}},
      'Created by a Game Master running a ToV campaign — inspired by the Spells List 5e app and built for my players and fellow ToV fans.'
    ),
    React.createElement('div',{style:{fontSize:'11px',color:'#f8f8f8',lineHeight:'1.65',maxWidth:'320px',marginBottom:'36px'}},
      'This app is ',React.createElement('strong',{style:{color:'#f8f8f8'}},'not affiliated with, endorsed by, or connected to'),
      ' Kobold Press or Open Design LLC. ',React.createElement('em',null,'Tales of the Valiant'),
      ' and ToV are trademarks of Open Design LLC.',React.createElement('br',null),
      'Mechanical content draws from open Black Flag rules where possible.',React.createElement('br',null),
      'Made with love for the ToV community.'
    ),
    React.createElement('div',{style:{fontSize:'11px',color:'#f8f8f8',letterSpacing:'0.14em',textTransform:'uppercase'}},'Tap to continue')
  );
}

// ══════════════════════════════════════════════════════════════
// SETTINGS PAGE
// ══════════════════════════════════════════════════════════════
const THEME_MODES=[['light','Current Light'],['dark','Current Dark'],['test-light','Test Light'],['test-dark','Test Dark']];
const THEME_LABELS={system:'System',light:'Current Light',dark:'Current Dark','test-light':'Test Light','test-dark':'Test Dark'};
function themePreviewParam(){
  try{ return new URLSearchParams(location.search).get('preview'); }catch{ return null; }
}
function isThemeComparePreview(){
  const preview=themePreviewParam();
  return preview==='email-light'||preview==='email-dark';
}
function loadThemeMode(){
  try{
    const preview=themePreviewParam();
    const v=localStorage.getItem('tov_theme');
    const started=localStorage.getItem('tov_theme_compare');
    if((preview==='email-light'||preview==='email-dark') && started!=='1'){
      const start=preview==='email-dark'?'test-dark':'test-light';
      localStorage.setItem('tov_theme_compare','1');
      localStorage.setItem('tov_theme',start);
      return start;
    }
    return THEME_MODES.some(([id])=>id===v)||v==='system'?v:'system';
  }catch{ return 'system'; }
}
function saveThemeMode(mode){ try{ localStorage.setItem('tov_theme',mode); }catch{} }
function ThemePicker({mode,setMode}){
  const systemDark=!window.matchMedia||window.matchMedia('(prefers-color-scheme: dark)').matches;
  const selected=mode==='system'?(systemDark?'dark':'light'):mode;
  return React.createElement('div',{className:'theme-picker',role:'radiogroup','aria-label':'Appearance'},
    THEME_MODES.map(([id,label])=>React.createElement('button',{
      key:id,type:'button',role:'radio','aria-checked':selected===id,className:'theme-option'+(selected===id?' on':''),onClick:()=>setMode(id)
    },label))
  );
}

const SUPPORT_EMAIL='spelltracker@housergames.com';
const APP_SHARE_URL='https://christianhouser.github.io/valiant-spell-tracker/';

function SettingsAction({icon,label,description,href,onClick,disabled}) {
  return React.createElement(href?'a':'button',{
    className:'settings-action',...(href?{href}:{type:'button',onClick,disabled})
  },
    appIcon(icon,21),
    React.createElement('span',null,label,description&&React.createElement('small',null,description)),
    !disabled&&React.createElement('span',{className:'settings-chevron','aria-hidden':true},'›')
  );
}

// ── ACCOUNTS (Firebase Auth) ────────────────────────────────────
// An account alone unlocks nothing: Free with or without an account is identical.
// Accounts exist so Pro can back up and sync (sync comes in a later step).
const FIREBASE_CONFIG={
  apiKey:"AIzaSyDy-Im2DBnfLuAcma_bf8GYTQHpwzGO2Wg",
  authDomain:"auth.housergames.com",
  projectId:"valiant-spell-tracker-8f1b0",
  storageBucket:"valiant-spell-tracker-8f1b0.firebasestorage.app",
  messagingSenderId:"977259108400",
  appId:"1:977259108400:web:b033d3a551cd7aae14b5f5"
};
let _fbAuth=null;
function fbAuth(){
  if(_fbAuth) return _fbAuth;
  if(!window.firebase||!firebase.auth) return null;
  try{ if(!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG); _fbAuth=firebase.auth(); }catch(e){ return null; }
  return _fbAuth;
}
const AuthContext=React.createContext({user:null,ready:false});
function useAuth(){ return React.useContext(AuthContext); }
function useAuthState(){
  const [state,setState]=useState({user:null,ready:false});
  useEffect(()=>{
    const auth=fbAuth();
    if(!auth){ setState({user:null,ready:true}); return; }
    const stop=auth.onAuthStateChanged(user=>setState({user,ready:true}));
    // The email link is usually opened in another tab or app, so check again on return.
    let checking=false;
    const recheck=async()=>{
      const user=auth.currentUser;
      if(checking||document.visibilityState==='hidden'||!user||user.emailVerified) return;
      checking=true;
      try{ await user.reload(); if(user.emailVerified&&auth.currentUser===user) setState({user,ready:true}); }
      catch{}
      finally{ checking=false; }
    };
    document.addEventListener('visibilitychange',recheck);
    window.addEventListener('focus',recheck);
    window.addEventListener('pageshow',recheck);
    return ()=>{
      stop();
      document.removeEventListener('visibilitychange',recheck);
      window.removeEventListener('focus',recheck);
      window.removeEventListener('pageshow',recheck);
    };
  },[]);
  return state;
}
function isAndroidApp(){ const cap=window.Capacitor; return isNativeApp()&&typeof cap.getPlatform==='function'&&cap.getPlatform()==='android'; }
// Opens the Play Store page so people can rate the app. (Google asks apps not to trigger
// the in-app review popup from a button, since it may silently not appear.)
async function openStoreReview(){
  const plugin=window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.AppReview;
  try{ if(plugin){ await plugin.openAppStore(); return; } }catch{}
  window.open('https://play.google.com/store/apps/details?id=com.christianhouser.valiant','_blank');
}
function isNativeApp(){ const cap=window.Capacitor; return !!(cap&&typeof cap.isNativePlatform==='function'&&cap.isNativePlatform()); }
function authErrorMessage(e){
  const code=(e&&e.code)||'';
  const map={
    'auth/invalid-credential':'Email or password is incorrect. If you signed up with Google, use Continue with Google instead.',
    'auth/wrong-password':'Email or password is incorrect. If you signed up with Google, use Continue with Google instead.',
    'auth/user-not-found':'Email or password is incorrect. If you signed up with Google, use Continue with Google instead.',
    'auth/invalid-email':"That email address doesn't look right.",
    'auth/missing-email':'Enter your email address first.',
    'auth/email-already-in-use':'An account with this email already exists. Sign in instead, or use Continue with Google if that is how you signed up.',
    'auth/weak-password':'Choose a password with at least 6 characters.',
    'auth/missing-password':'Enter your password.',
    'auth/network-request-failed':"Can't reach the internet. Check your connection and try again.",
    'auth/too-many-requests':'Too many attempts. Wait a few minutes and try again.',
    'auth/popup-blocked':'Your browser blocked the Google window. Allow pop-ups and try again.',
    'auth/user-disabled':'This account has been disabled. Contact support.',
    'auth/account-exists-with-different-credential':'This email already uses a different sign-in method. Try email and password.',
    'auth/requires-recent-login':'For security, sign out, sign back in, then try again.',
    'auth/operation-not-allowed':"This sign-in method isn't turned on yet.",
    'auth/expired-action-code':'This reset link has expired. Request a new one from Sign In → Forgot password.',
    'auth/invalid-action-code':'This reset link was already used or is invalid. Request a new one from Sign In → Forgot password.'
  };
  return map[code]||('Something went wrong. '+((e&&e.message)||'Please try again.'));
}
// After a password reset, Firebase's page shows a Continue button back to the app.
function authActionSettings(){
  const url=isNativeApp()?APP_SHARE_URL:(location.origin+location.pathname);
  return {url,handleCodeInApp:false};
}
function readResetLink(){
  try{
    const q=new URLSearchParams(location.search);
    return q.get('mode')==='resetPassword'&&q.get('oobCode')||null;
  }catch{ return null; }
}
const AUTH_FONT='Inter,sans-serif';
const AUTH_INPUT_STYLE={display:'block',width:'100%',boxSizing:'border-box',marginTop:'6px',padding:'11px 12px',background:'var(--bg3)',color:'var(--text)',fontSize:'16px',fontFamily:AUTH_FONT,border:'1px solid var(--border2)',borderRadius:'10px'};
function authField(label,props,reveal){
  const input=React.createElement('input',{...props,required:true,
    type:reveal?(reveal.shown?'text':'password'):props.type,
    style:reveal?{...AUTH_INPUT_STYLE,paddingRight:'46px'}:AUTH_INPUT_STYLE});
  return React.createElement('label',{style:{display:'block',fontSize:'13px',fontWeight:600,color:'var(--text2)'}},label,
    reveal?React.createElement('div',{style:{position:'relative'}},input,
      React.createElement('button',{type:'button',onClick:e=>{e.preventDefault();reveal.toggle();},
        'aria-label':reveal.shown?'Hide password':'Show password','aria-pressed':reveal.shown,
        style:{position:'absolute',right:'4px',top:0,bottom:0,width:'38px',display:'flex',alignItems:'center',justifyContent:'center',background:'none',border:0,color:'var(--text3)',cursor:'pointer',padding:0}},
        appIcon(reveal.shown?'hide':'show',20))):input);
}
function authButton(label,busy,props){
  return React.createElement('button',{type:'submit',disabled:busy,...props,
    style:{width:'100%',marginTop:'4px',padding:'13px',borderRadius:'10px',border:'1px solid var(--accent)',background:'var(--accent)',color:'var(--bg2)',fontSize:'15px',fontWeight:700,fontFamily:AUTH_FONT,cursor:busy?'default':'pointer',opacity:busy?0.7:1}},label);
}

async function signInWithGoogle(){
  const auth=fbAuth();
  if(!auth) throw {code:'auth/network-request-failed'};
  if(isNativeApp()){
    const plugin=window.Capacitor.Plugins&&window.Capacitor.Plugins.FirebaseAuthentication;
    if(!plugin) throw {message:'Google sign-in in the app is coming soon. Use email for now.'};
    const result=await plugin.signInWithGoogle({skipNativeAuth:true});
    const idToken=result&&result.credential&&result.credential.idToken;
    if(!idToken) throw {message:'Google sign-in was cancelled.'};
    return auth.signInWithCredential(firebase.auth.GoogleAuthProvider.credential(idToken));
  }
  return auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
}

function AccountSection({section}) {
  const {isPro,openPaywall,openSignIn}=useEntitlement();
  const {user,ready}=useAuth();
  const [busy,setBusy]=useState(false);
  const signOut=async()=>{ const auth=fbAuth(); if(auth) await auth.signOut(); };
  const [verified,setVerified]=useState(false);
  const [verifyNote,setVerifyNote]=useState('');
  const needsVerify=!!(user&&!user.emailVerified&&!verified&&(user.providerData||[]).some(pd=>pd&&pd.providerId==='password'));
  const resendVerification=async()=>{
    if(!user||busy) return;
    setBusy(true); setVerifyNote('');
    try{
      await user.reload();
      if(user.emailVerified){ setVerified(true); return; }
      await user.sendEmailVerification();
      setVerifyNote('Sent to '+user.email+'. Check your spam folder too.');
    }catch(e){ setVerifyNote(authErrorMessage(e)); }
    finally{ setBusy(false); }
  };
  const deleteAccount=async()=>{
    if(!user||busy) return;
    if(!window.confirm('Delete your Valiant account? This cannot be undone. Characters and homebrew saved on this device are kept.')) return;
    setBusy(true);
    try{ await user.delete(); }
    catch(e){ alert(authErrorMessage(e)); }
    finally{ setBusy(false); }
  };
  const rows=[];
  if(!isPro) rows.push(React.createElement(SettingsAction,{key:'pro',icon:'pro',label:'Upgrade to Pro',
    description:'Unlock premium features, cloud backup, and cross-device syncing.',onClick:()=>openPaywall('')}));
  if(user){
    rows.push(React.createElement('div',{key:'me',className:'settings-action',style:{cursor:'default'}},
      appIcon('account',21),
      React.createElement('span',null,user.displayName||user.email||'Signed in',
        React.createElement('small',null,[user.displayName&&user.email,user.emailVerified&&'Email verified',isPro?'Pro member':'Free plan'].filter(Boolean).join(' · ')),
        isPro&&React.createElement('small',null,'Cloud sync is coming soon. Your data is saved on this device.'))));
    if(needsVerify) rows.push(React.createElement(SettingsAction,{key:'verify',icon:'contact',label:'Verify your email',disabled:busy,
      description:verifyNote||'We emailed you a link (check spam too). Tap to resend, or tap after verifying.',onClick:resendVerification}));
    rows.push(React.createElement(SettingsAction,{key:'out',icon:'signout',label:'Sign Out',onClick:signOut}));
    rows.push(React.createElement(SettingsAction,{key:'del',icon:'trash',label:busy?'Deleting…':'Delete Account',
      description:'Permanently remove your account.',onClick:deleteAccount,disabled:busy}));
  }else if(ready){
    rows.push(React.createElement(SettingsAction,{key:'in',icon:'account',label:isPro?'Sign In':'Already have Pro? Sign in',
      description:isPro?'Back up and sync your characters across devices.':'Restore your Pro membership and synced data.',
      onClick:openSignIn}));
  }
  return React.createElement(React.Fragment,null,section('Account'),...rows);
}

// One screen for both signing in and creating an account. Google and Apple handle
// both automatically; only email needs the toggle.
function SignInModal({onClose}){
  const [mode,setMode]=useState('signin');
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [confirm,setConfirm]=useState('');
  const [notice,setNotice]=useState(null);
  const [busy,setBusy]=useState(false);
  const [showPw,setShowPw]=useState(false);
  useEffect(()=>pushBack(onClose),[]);
  const creating=mode==='create';
  const forgetting=mode==='forgot';
  const [sentTo,setSentTo]=useState('');
  const goTo=m=>{ setMode(m); setConfirm(''); setPassword(''); setNotice(null); };
  const reveal={shown:showPw,toggle:()=>setShowPw(v=>!v)};
  const switchMode=()=>{ setMode(creating?'signin':'create'); setConfirm(''); setNotice(null); };
  const run=async fn=>{
    if(busy) return;
    setBusy(true); setNotice(null);
    try{ await fn(); }
    catch(e){ if(e&&(e.code==='auth/popup-closed-by-user'||e.code==='auth/cancelled-popup-request')) return; setNotice({error:true,text:e&&e.code?authErrorMessage(e):((e&&e.message)||authErrorMessage(e))}); }
    finally{ setBusy(false); }
  };
  const auth=()=>{ const a=fbAuth(); if(!a) throw {code:'auth/network-request-failed'}; return a; };
  const submit=e=>{
    e.preventDefault();
    if(creating&&password!==confirm){ setNotice({error:true,text:"Passwords don't match."}); return; }
    run(async()=>{
      if(creating){
        const cred=await auth().createUserWithEmailAndPassword(email.trim(),password);
        try{ await cred.user.sendEmailVerification(); }catch{}
      }else{
        await auth().signInWithEmailAndPassword(email.trim(),password);
      }
      onClose();
    });
  };
  const google=()=>run(async()=>{ await signInWithGoogle(); onClose(); });
  const apple=()=>setNotice({error:false,text:'Sign in with Apple is coming with the iPhone app.'});
  const sendReset=e=>{
    e.preventDefault();
    run(async()=>{
      const to=email.trim();
      if(!to) throw {code:'auth/missing-email'};
      // Say the same thing whether or not the account exists, so nobody can probe for emails.
      try{ await auth().sendPasswordResetEmail(to,authActionSettings()); }
      catch(err){ if(!err||err.code!=='auth/user-not-found') throw err; }
      setSentTo(to);
    });
  };
  const font='Inter,sans-serif';
  const provider=(label,onClick)=>React.createElement('button',{type:'button',onClick,disabled:busy,
    style:{width:'100%',padding:'12px',borderRadius:'10px',border:'1px solid var(--border2)',background:'var(--bg3)',color:'var(--text)',fontSize:'15px',fontWeight:600,fontFamily:font,cursor:busy?'default':'pointer',opacity:busy?0.6:1}},label);
  const field=(label,props,rv)=>authField(label,{...props,disabled:busy},rv);
  const link=(text,onClick)=>React.createElement('button',{type:'button',onClick,disabled:busy,
    style:{background:'none',border:0,padding:'4px',color:'var(--accent)',fontSize:'14px',fontWeight:600,fontFamily:font,cursor:'pointer'}},text);
  if(sentTo) return React.createElement('div',{style:{position:'fixed',inset:0,zIndex:9000,background:'rgba(0,0,0,0.75)',display:'flex',alignItems:'center',justifyContent:'center',padding:'20px',boxSizing:'border-box'}},
    React.createElement('div',{role:'alertdialog','aria-modal':'true','aria-labelledby':'reset-sent-title','aria-describedby':'reset-sent-text',
      style:{width:'100%',maxWidth:'380px',background:'var(--bg2)',borderRadius:'18px',padding:'28px 24px 24px',border:'2px solid var(--accent)',boxSizing:'border-box',textAlign:'center',fontFamily:font}},
      React.createElement('svg',{'aria-hidden':true,width:56,height:56,viewBox:'0 0 24 24',fill:'none',stroke:'var(--accent)',strokeWidth:1.6,strokeLinecap:'round',strokeLinejoin:'round'},
        React.createElement('rect',{x:2,y:4,width:20,height:16,rx:2}),React.createElement('path',{d:'M2.5 6l9.5 7 9.5-7'})),
      React.createElement('div',{id:'reset-sent-title',style:{fontFamily:"'Cinzel',serif",fontSize:'24px',fontWeight:600,color:'var(--text)',margin:'12px 0 10px'}},'Check Your Email'),
      React.createElement('div',{id:'reset-sent-text',style:{fontSize:'15px',color:'var(--text2)',lineHeight:1.55,marginBottom:'20px'}},
        'If an account exists for ',React.createElement('strong',{style:{color:'var(--text)',overflowWrap:'anywhere'}},sentTo),', we sent a link to reset your password. If you don\'t see it, check your spam folder.'),
      React.createElement('button',{type:'button',autoFocus:true,onClick:()=>{setSentTo('');goTo('signin');},
        style:{width:'100%',padding:'13px',borderRadius:'10px',border:'1px solid var(--accent)',background:'var(--accent)',color:'var(--bg2)',fontSize:'16px',fontWeight:700,fontFamily:font,cursor:'pointer'}},'OK')));
  return React.createElement('div',{onClick:onClose,style:{position:'fixed',inset:0,zIndex:9000,background:'rgba(0,0,0,0.7)',display:'flex',alignItems:'flex-end',justifyContent:'center'}},
    React.createElement('div',{role:'dialog','aria-modal':'true','aria-label':forgetting?'Reset Password':creating?'Create Account':'Sign In',onClick:e=>e.stopPropagation(),
      style:{width:'100%',maxWidth:'480px',background:'var(--bg2)',borderRadius:'20px 20px 0 0',padding:'24px 24px calc(24px + env(safe-area-inset-bottom, 0px))',maxHeight:'90vh',overflowY:'auto',border:'1px solid var(--border2)',boxSizing:'border-box'}},
      React.createElement('div',{style:{width:'36px',height:'4px',background:'var(--border2)',borderRadius:'2px',margin:'0 auto 18px'}}),
      React.createElement('div',{style:{fontFamily:"'Cinzel',serif",fontSize:'22px',fontWeight:600,color:'var(--text)',textAlign:'center'}},forgetting?'Reset Password':creating?'Create Account':'Sign In'),
      React.createElement('div',{style:{fontSize:'13px',color:'var(--text3)',textAlign:'center',margin:'6px 0 18px'}},forgetting?"Enter your email and we'll send you a link to choose a new password.":'Accounts are for Pro cloud backup and sync.'),
      forgetting?React.createElement('form',{key:'forgot',onSubmit:sendReset,style:{display:'flex',flexDirection:'column',gap:'12px'}},
        field('Email',{type:'email',autoComplete:'email',value:email,onChange:e=>setEmail(e.target.value)}),
        authButton(busy?'Sending…':'Send Reset Link',busy)
      ):React.createElement(React.Fragment,{key:'account'},
      React.createElement('div',{style:{display:'flex',flexDirection:'column',gap:'10px'}},
        provider('Continue with Apple',apple),
        provider('Continue with Google',google)
      ),
      React.createElement('div',{style:{display:'flex',alignItems:'center',gap:'10px',margin:'18px 0',color:'var(--text3)',fontSize:'12px'}},
        React.createElement('span',{style:{flex:1,height:'1px',background:'var(--border2)'}}),'or',
        React.createElement('span',{style:{flex:1,height:'1px',background:'var(--border2)'}})),
      React.createElement('form',{onSubmit:submit,style:{display:'flex',flexDirection:'column',gap:'12px'}},
        field('Email',{type:'email',autoComplete:'email',value:email,onChange:e=>setEmail(e.target.value)}),
        field('Password',{type:'password',autoComplete:creating?'new-password':'current-password',minLength:creating?6:undefined,value:password,onChange:e=>setPassword(e.target.value)},reveal),
        creating&&field('Confirm password',{type:'password',autoComplete:'new-password',value:confirm,onChange:e=>setConfirm(e.target.value)},reveal),
        authButton(busy?'Please wait…':(creating?'Create Account':'Sign In'),busy)
      )),
      notice&&React.createElement('div',{role:notice.error?'alert':'status',style:{marginTop:'12px',fontSize:'13px',color:notice.error?'#c04040':'var(--text2)',textAlign:'center',lineHeight:1.5}},notice.text),
      forgetting&&React.createElement('div',{style:{textAlign:'center',marginTop:'12px'}},link('Back to Sign In',()=>goTo('signin'))),
      mode==='signin'&&React.createElement('div',{style:{textAlign:'center',marginTop:'10px'}},link('Forgot password?',()=>goTo('forgot'))),
      !forgetting&&React.createElement('div',{style:{textAlign:'center',marginTop:'6px',fontSize:'14px',color:'var(--text2)'}},
        creating?'Already have an account? ':'Don\'t have an account? ',
        link(creating?'Sign in':'Create one',switchMode))
    )
  );
}

// Opened from the password reset email. Asks for the new password twice.
function ResetPasswordModal({code,onClose}){
  const [email,setEmail]=useState(null);
  const [password,setPassword]=useState('');
  const [confirm,setConfirm]=useState('');
  const [showPw,setShowPw]=useState(false);
  const [busy,setBusy]=useState(false);
  const [done,setDone]=useState(false);
  const [error,setError]=useState('');
  const [linkBad,setLinkBad]=useState(false);
  useEffect(()=>pushBack(onClose),[]);
  useEffect(()=>{
    const auth=fbAuth();
    if(!auth){ setError(authErrorMessage({code:'auth/network-request-failed'})); return; }
    auth.verifyPasswordResetCode(code).then(setEmail).catch(e=>{ setLinkBad(true); setError(authErrorMessage(e)); });
  },[code]);
  const reveal={shown:showPw,toggle:()=>setShowPw(v=>!v)};
  const submit=async e=>{
    e.preventDefault();
    if(busy) return;
    if(password!==confirm){ setError("Passwords don't match."); return; }
    setBusy(true); setError('');
    try{
      const auth=fbAuth();
      await auth.confirmPasswordReset(code,password);
      try{ await auth.signInWithEmailAndPassword(email,password); }catch{}
      setDone(true);
    }catch(err){ setError(authErrorMessage(err)); if(err&&/action-code/.test(err.code||'')) setLinkBad(true); }
    finally{ setBusy(false); }
  };
  const title=React.createElement('div',{style:{fontFamily:"'Cinzel',serif",fontSize:'22px',fontWeight:600,color:'var(--text)',textAlign:'center'}},done?'Password Updated':'Reset Password');
  const sub=text=>React.createElement('div',{style:{fontSize:'14px',color:'var(--text2)',textAlign:'center',margin:'8px 0 18px',lineHeight:1.5}},text);
  let body;
  if(done) body=[sub("You're all set and signed in."),React.createElement('form',{key:'f',onSubmit:e=>{e.preventDefault();onClose();}},authButton('Done',false))];
  else if(linkBad) body=[sub(error),React.createElement('form',{key:'f',onSubmit:e=>{e.preventDefault();onClose();}},authButton('Close',false))];
  else if(!email) body=[sub(error||'Checking your link…')];
  else body=[sub(['Choose a new password for ',React.createElement('strong',{key:'e'},email),'.']),
    React.createElement('form',{key:'f',onSubmit:submit,style:{display:'flex',flexDirection:'column',gap:'12px'}},
      authField('New password',{type:'password',autoComplete:'new-password',minLength:6,value:password,disabled:busy,onChange:e=>setPassword(e.target.value)},reveal),
      authField('Confirm new password',{type:'password',autoComplete:'new-password',value:confirm,disabled:busy,onChange:e=>setConfirm(e.target.value)},reveal),
      authButton(busy?'Please wait…':'Save New Password',busy)),
    error&&React.createElement('div',{key:'err',role:'alert',style:{marginTop:'12px',fontSize:'13px',color:'#c04040',textAlign:'center',lineHeight:1.5}},error)];
  return React.createElement('div',{style:{position:'fixed',inset:0,zIndex:10000,background:'rgba(0,0,0,0.7)',display:'flex',alignItems:'flex-end',justifyContent:'center'}},
    React.createElement('div',{role:'dialog','aria-modal':'true','aria-label':'Reset Password',
      style:{width:'100%',maxWidth:'480px',background:'var(--bg2)',borderRadius:'20px 20px 0 0',padding:'24px 24px calc(24px + env(safe-area-inset-bottom, 0px))',maxHeight:'90vh',overflowY:'auto',border:'1px solid var(--border2)',boxSizing:'border-box'}},
      React.createElement('div',{style:{width:'36px',height:'4px',background:'var(--border2)',borderRadius:'2px',margin:'0 auto 18px'}}),
      title,...body));
}

function SettingsPage({themeMode,setThemeMode,onShowAbout,onShowTutorial,desktop=false}) {
  const [shareStatus,setShareStatus]=useState('');
  async function shareApp(){
    setShareStatus('');
    if(navigator.share){
      try{
        await navigator.share({title:'Valiant Spell Tracker',url:APP_SHARE_URL});
        return;
      }catch(error){
        if(error.name==='AbortError') return;
      }
    }
    try{
      await navigator.clipboard.writeText(APP_SHARE_URL);
      setShareStatus('copied');
    }catch{
      setShareStatus('manual');
    }
  }
  const section=title=>React.createElement('h2',{className:'settings-heading'},title);
  return React.createElement('div',{
    className:desktop?'settings-panel settings-desktop':'settings-panel settings-mobile',
    onClick:desktop?event=>event.stopPropagation():undefined
  },
    React.createElement(AccountSection,{section}),
    section('Display'),
    React.createElement('div',{className:'settings-appearance'},
      React.createElement('span',null,'Appearance',React.createElement('small',null,themeMode==='system'?'Matches your device':THEME_LABELS[themeMode]||themeMode)),
      React.createElement(ThemePicker,{mode:themeMode,setMode:setThemeMode})
    ),
    React.createElement(DevProToggle),
    section('Help'),
    React.createElement(SettingsAction,{icon:'tutorial',label:'Tutorial',description:'How to use this app',onClick:onShowTutorial}),
    React.createElement(SettingsAction,{icon:'contact',label:'Contact Developer',description:SUPPORT_EMAIL,href:'mailto:'+SUPPORT_EMAIL+'?subject=Valiant%20Spell%20Tracker'}),
    section('Community'),
    isAndroidApp()&&React.createElement(SettingsAction,{
      icon:'rate',label:'Cast Your Verdict',onClick:openStoreReview,
      description:React.createElement('em',null,'From Fireball to Mass Healing Word, every review matters.')
    }),
    React.createElement(SettingsAction,{icon:'share',label:'Share with Friends',onClick:shareApp}),
    React.createElement('div',{role:'status',className:'settings-share-status'},
      shareStatus==='copied'&&'App link copied to clipboard.',
      shareStatus==='manual'&&React.createElement('label',null,'Copy this app link:',
        React.createElement('input',{readOnly:true,value:APP_SHARE_URL,onFocus:event=>event.target.select()})
      )
    ),
    section('Info'),
    React.createElement(SettingsAction,{icon:'info',label:'About Valiant Spell Tracker',onClick:onShowAbout}),
    React.createElement('div',{className:'settings-footer'},'Valiant Spell Tracker v1.0',
      desktop?' · Unofficial':React.createElement(React.Fragment,null,React.createElement('br'),'Unofficial — not affiliated with Kobold Press or Open Design LLC.')
    )
  );
}

// ══════════════════════════════════════════════════════════════
// MOBILE APP
// ══════════════════════════════════════════════════════════════
function createAppIcons(){
  const line=(...children)=>React.createElement('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':'true'},...children);
  const p=d=>React.createElement('path',{d});
  return {
    spells:React.createElement('svg',{viewBox:'0 0 24 24','aria-hidden':'true'},
      React.createElement('path',{fill:'currentColor',d:'M12 1.5c.5 5.2 2.3 9 10.5 10.5-8.2 1.5-10 5.3-10.5 10.5-.5-5.2-2.3-9-10.5-10.5C9.7 10.5 11.5 6.7 12 1.5z'})),
    characters:line(p('M14.5 17.5 3 6V3h3l11.5 11.5'),p('m13 19 6-6'),p('m16 16 4 4'),p('m19 21 2-2'),p('M14.5 6.5 18 3h3v3l-3.5 3.5'),p('m5 14 4 4'),p('m7 17-3 3'),p('m3 19 2 2')),
    settings:line(React.createElement('circle',{cx:12,cy:12,r:3}),
      p('M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z')),
    show:line(p('M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z'),React.createElement('circle',{cx:12,cy:12,r:3})),
    hide:line(p('M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24'),p('M1 1L23 23')),
    tutorial:line(p('M12 6c-3-2-6-2-10-1v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1v14')),
    contact:line(React.createElement('rect',{x:2,y:4,width:20,height:16,rx:2}),p('m3 6 9 7 9-7')),
    rate:line(p('m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.9-6.2-3.3-6.2 3.3L7 14.2 2 9.3l6.9-1Z')),
    share:line(React.createElement('circle',{cx:5,cy:12,r:3}),React.createElement('circle',{cx:18,cy:5,r:3}),React.createElement('circle',{cx:18,cy:19,r:3}),p('m7.7 10.6 7.6-4.2m-7.6 7.2 7.6 4.2')),
    info:line(React.createElement('circle',{cx:12,cy:12,r:10}),p('M12 11v6m0-10v.2')),
    account:line(React.createElement('circle',{cx:12,cy:8,r:4}),p('M4 21a8 8 0 0 1 16 0')),
    signout:line(p('M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4'),p('m16 17 5-5-5-5'),p('M21 12H9')),
    trash:line(p('M3 6h18'),p('M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6'),p('M10 11v6M14 11v6'),p('M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2')),
    pro:React.createElement('svg',{viewBox:'0 0 24 24','aria-hidden':'true'},
      React.createElement('path',{fill:'currentColor',d:'M12 1.5c.5 5.2 2.3 9 10.5 10.5-8.2 1.5-10 5.3-10.5 10.5-.5-5.2-2.3-9-10.5-10.5C9.7 10.5 11.5 6.7 12 1.5z'})),
    filter:line(React.createElement('polygon',{points:'22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3'})),
    print:line(React.createElement('polyline',{points:'6 9 6 2 18 2 18 9'}),
      p('M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2'),
      React.createElement('rect',{x:6,y:14,width:12,height:8})),
    homebrew:line(p('M4 19.5A2.5 2.5 0 0 1 6.5 17H20'),p('M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z'),p('M12 7v6M9 10h6')),
    export:line(p('M16 16l-4-4-4 4M12 12v9'),p('M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3')),
    import:line(p('M8 17l4 4 4-4M12 11v10'),p('M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3')),
    add:line(React.createElement('circle',{cx:12,cy:12,r:10}),p('M7 12h10M12 7v10')),
    slots:line(...[4,12,20].map(cx=>React.createElement('circle',{cx,cy:12,r:3,fill:cx===4?'currentColor':'none'})))
  };
}
const APP_ICONS=createAppIcons();
function appIcon(name,size,strokeWidth=1.8){
  return React.cloneElement(APP_ICONS[name],{width:size,height:size,strokeWidth});
}

function MobileTabBar({tab,onNavigate,style}) {
  const tabs=[['spells','Spells'],['characters','Characters'],['settings','Settings']];
  return React.createElement('nav',{className:'tab-bar',style},
    ...tabs.map(([id,label])=>React.createElement('button',{key:id,className:'tab-btn'+(tab===id?' active':''),'aria-current':tab===id?'page':undefined,onClick:()=>onNavigate(id)},
      React.createElement('span',{className:'tab-icon'},APP_ICONS[id]),
      React.createElement('span',{className:'tab-label'},label)
    ))
  );
}

function MobileApp({dark,themeMode,setThemeMode,search,setSearch,filters,setFilters,filtered,showTutorial,setShowTutorial,showPrint,setShowPrint,tab,setTab,selectedCharId,setSelectedCharId,showHomebrew,setShowHomebrew}) {
  const spellPool=useSpellPool();
  const [selected,setSelected]=useState(null);
  const [filterOpen,setFilterOpen]=useState(false);
  const [addSpellTarget,setAddSpellTarget]=useState(null);
  const [showAbout,setShowAbout]=useState(false);
  useEffect(()=>{ if(selected){ return pushBack(()=>setSelected(null)); } },[!!selected]);
  useEffect(()=>{ if(filterOpen){ return pushBack(()=>setFilterOpen(false)); } },[filterOpen]);
  const {selTrad,selLevel,selSchool,selClass,selSub,ritual,selBook,selComp,selTag,selSave,selDmg,selConc,selCast,selRange,selDur}=filters;
  const activeCount=(selTrad||[]).length+(selLevel||[]).length+(selSchool||[]).length+(selClass||[]).length+(selSub||[]).length+(ritual?1:0)+(selBook||[]).length+(selComp||[]).length+(selTag||[]).length+(selSave||[]).length+(selDmg||[]).length+(selConc?1:0)+(selCast||[]).length+(selRange||[]).length+(selDur||[]).length;
  const clearFilters=()=>setFilters(f=>({...f,selTrad:[],selLevel:[],selSchool:[],selClass:[],selSub:[],ritual:'',selBook:[],selComp:[],selTag:[],selSave:[],selDmg:[],selConc:'',selCast:[],selRange:[],selDur:[]}));
  const navigateToTab=nextTab=>{
    setShowHomebrew(false);
    setFilterOpen(false);
    setSelected(null);
    setTab(nextTab);
  };

  useEffect(()=>{ document.body.style.overflow=selected?'hidden':''; return ()=>{document.body.style.overflow=''}; },[selected]);

  // Shrink the title just enough to fit beside the spell count (phones with larger text).
  const logoRef=useRef(null);
  useEffect(()=>{
    const el=logoRef.current; if(!el) return;
    const fit=()=>{ let size=17; el.style.fontSize=size+'px'; while(el.scrollWidth>el.clientWidth+1&&size>11){ size-=0.5; el.style.fontSize=size+'px'; } };
    fit();
    window.addEventListener('resize',fit);
    if(document.fonts&&document.fonts.ready) document.fonts.ready.then(fit);
    return ()=>window.removeEventListener('resize',fit);
  },[tab,filtered.length,spellPool.length]);
  return React.createElement('div',{className:'mobile-layout'},
    React.createElement('header',{className:'m-header'},
      React.createElement('div',{className:'logo',ref:logoRef},'Valiant Spell Tracker',React.createElement('small',null,'')),
      tab==='spells'&&React.createElement('span',{className:'header-count'},`${filtered.length} / ${spellPool.length}`),
      tab==='spells'&&React.createElement('div',{className:'filter-badge-wrap'},
        React.createElement('button',{className:'icon-btn','aria-label':'Filters',onClick:()=>setFilterOpen(o=>!o)},
          appIcon('filter',18,2)
        ),
        activeCount>0&&React.createElement('div',{className:'filter-badge'},activeCount)
      ),
      tab==='spells'&&React.createElement('button',{className:'icon-btn',title:'Print Spell Cards',onClick:()=>setShowPrint(true),style:{marginLeft:'2px'}},
        appIcon('print',18,2)
      )
    ),
    tab==='spells'&&React.createElement('div',{className:'m-searchbar'},
      React.createElement('button',{className:'homebrew-icon-btn','aria-label':'Homebrew Spells',onClick:()=>setShowHomebrew(true)},
        appIcon('homebrew',22,2)
      ),
      React.createElement('div',{className:'search-wrap'},
        React.createElement('span',{className:'search-icon'},'⌕'),
        React.createElement('input',{className:'search-input',placeholder:'Search by name...',value:search,onChange:e=>setSearch(e.target.value)}),
        search&&React.createElement('button',{
          onClick:()=>setSearch(''),
          style:{position:'absolute',right:'10px',top:'50%',transform:'translateY(-50%)',background:'transparent',border:'none',color:'var(--text3)',fontSize:'18px',cursor:'pointer',lineHeight:1,padding:'0 2px'}
        },'×')
      )
    ),
    tab==='spells'&&React.createElement('div',{className:`m-filter-overlay${filterOpen?' open':''}`,onClick:e=>{if(e.target===e.currentTarget)setFilterOpen(false);}},
      React.createElement('div',{className:'m-filter-actions'},
        React.createElement('button',{className:'m-clear-btn',style:activeCount>0?{background:'var(--accent-bg)',borderColor:'var(--accent)',color:'var(--accent)'}:{},onClick:clearFilters},activeCount>0?`Clear all (${activeCount})`:'Clear all'),
        React.createElement('button',{className:'m-done-btn',onClick:()=>setFilterOpen(false)},'Done')
      ),
      React.createElement('div',{className:'m-filter-panel'},
        React.createElement(FilterSections,{filters,setFilters})
      )
    ),
    React.createElement('div',{className:'m-scroll',style:tab==='spells'?undefined:{display:'none'}},
      React.createElement(GroupedList,{spells:filtered,selected,onSelect:setSelected,onAddSpell:spell=>setAddSpellTarget(spell)})
    ),
    tab==='characters'&&React.createElement('div',{style:{marginTop:'56px',height:`calc(100dvh - 56px - var(--tab-total))`,overflowY:'auto'}},
      React.createElement(CharactersPage,{isMobile:true,selectedCharId,setSelectedCharId})
    ),
    // Spell detail overlay
    React.createElement('div',{className:`m-detail-overlay${selected?' open':''}`},
      selected&&React.createElement('div',{style:{display:'flex',flexDirection:'column',height:'100%'}},
        React.createElement('div',{className:'m-detail-topbar'},
          React.createElement('button',{className:'m-back-btn',onClick:()=>setSelected(null)},'← Back'),
          React.createElement('span',{className:'m-topbar-title',style:{flex:1}},selected.name),
          React.createElement('button',{
            onClick:()=>setAddSpellTarget(selected),
            style:{background:'transparent',border:'1px solid var(--accent)',borderRadius:'8px',color:'var(--accent)',fontSize:'18px',fontWeight:700,cursor:'pointer',padding:'2px 10px',flexShrink:0,lineHeight:1}
          },'+')
        ),
        React.createElement('div',{className:'m-detail-body',style:{flex:1,overflowY:'auto',WebkitOverflowScrolling:'touch'}},
          React.createElement(DetailContent,{spell:selected})
        ),
        React.createElement(MobileTabBar,{tab:'spells',onNavigate:navigateToTab,style:{position:'relative',flexShrink:0,zIndex:601}})
      )
    ),
    tab==='settings'&&React.createElement(SettingsPage,{themeMode,setThemeMode,onShowAbout:()=>setShowAbout(true),onShowTutorial:()=>setShowTutorial(true)}),
    addSpellTarget&&React.createElement(AddSpellPopup,{spell:addSpellTarget,onClose:()=>setAddSpellTarget(null),isMobile:true}),
    // About modal
    showAbout&&React.createElement('div',{
      onClick:()=>setShowAbout(false),
      style:{position:'fixed',inset:0,zIndex:8000,background:'rgba(0,0,0,0.7)',display:'flex',alignItems:'flex-end'}
    },
      React.createElement('div',{
        onClick:e=>e.stopPropagation(),
        style:{width:'100%',background:'var(--bg2)',borderRadius:'20px 20px 0 0',padding:'24px 24px 40px',maxHeight:'80vh',overflowY:'auto'}
      },
        React.createElement('div',{style:{width:'36px',height:'4px',background:'var(--border2)',borderRadius:'2px',margin:'0 auto 20px',flexShrink:0}}),
        React.createElement('div',{style:{fontSize:'52px',color:'#c99b4a',textAlign:'center',marginBottom:'12px',lineHeight:1}},'✦'),
        React.createElement('div',{style:{fontSize:'18px',fontWeight:700,color:'var(--text)',textAlign:'center',marginBottom:'4px'}},'Valiant Spell Tracker'),
        React.createElement('div',{style:{fontSize:'13px',fontStyle:'italic',color:'var(--text3)',textAlign:'center',marginBottom:'20px'}},'Unofficial Tool for Tales of the Valiant'),
        React.createElement('div',{style:{fontSize:'13px',color:'var(--text2)',lineHeight:'1.7',marginBottom:'16px'}},
          'Created by a Game Master running a ToV campaign — inspired by the Spells List 5e app and built for my players and fellow ToV fans.'
        ),
        React.createElement('div',{style:{fontSize:'12px',color:'var(--text3)',lineHeight:'1.65'}},
          'This app is ',React.createElement('strong',null,'not affiliated with, endorsed by, or connected to'),
          ' Kobold Press or Open Design LLC. ',React.createElement('em',null,'Tales of the Valiant'),
          ' and ToV are trademarks of Open Design LLC.',React.createElement('br',null),
          'Mechanical content draws from open Black Flag rules where possible.',React.createElement('br',null),
          'Made with love for the ToV community.'
        ),
        React.createElement('button',{
          onClick:()=>setShowAbout(false),
          style:{width:'100%',marginTop:'24px',padding:'12px',background:'var(--bg3)',border:'1px solid var(--border2)',borderRadius:'10px',color:'var(--text)',fontSize:'15px',fontWeight:600,cursor:'pointer',fontFamily:'Inter,sans-serif'}
        },'Close')
      )
    ),
    // Tab bar
    React.createElement(MobileTabBar,{tab,onNavigate:navigateToTab})
  );
}

// ══════════════════════════════════════════════════════════════
// RESIZE HANDLE
// ══════════════════════════════════════════════════════════════
function ResizeHandle({getWidth, setWidth, min, max, invert, onReset}) {
  const onMouseDown = (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = getWidth();
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    const onMove = (mv) => {
      const dx = mv.clientX - startX;
      setWidth(Math.min(max, Math.max(min, startW + (invert ? -dx : dx))));
    };
    const onUp = () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  };
  return React.createElement('div', {
    onMouseDown,
    onDoubleClick: onReset,
    title: 'Drag to resize · Double-click to reset',
    style: {
      width: '5px', flexShrink: 0, cursor: 'col-resize',
      background: 'var(--border)', transition: 'background 0.15s', zIndex: 10,
    },
    onMouseEnter: e => e.currentTarget.style.background = 'var(--accent2)',
    onMouseLeave: e => e.currentTarget.style.background = 'var(--border)',
  });
}

// ══════════════════════════════════════════════════════════════
// DESKTOP APP
// ══════════════════════════════════════════════════════════════
function DesktopApp({dark,themeMode,setThemeMode,search,setSearch,filters,setFilters,filtered,showTutorial,setShowTutorial,showPrint,setShowPrint,tab,setTab,selectedCharId,setSelectedCharId,showHomebrew,setShowHomebrew}) {
  const spellPool=useSpellPool();
  const [selected,setSelected]=useState(null);
  const [addSpellTarget,setAddSpellTarget]=useState(null);
  const [showSettings,setShowSettings]=useState(()=>isThemeComparePreview());
  const [showAbout,setShowAbout]=useState(false);
  const [sidebarW,setSidebarW]=useState(()=>parseInt(localStorage.getItem('tov_sidebarW')||'360'));
  const [detailW,setDetailW]=useState(()=>parseInt(localStorage.getItem('tov_detailW')||'360'));
  useEffect(()=>{ localStorage.setItem('tov_sidebarW', sidebarW); },[sidebarW]);
  useEffect(()=>{ localStorage.setItem('tov_detailW',  detailW);  },[detailW]);
  const {selTrad,selLevel,selSchool,selClass,selSub,ritual,selBook,selComp,selTag,selSave,selDmg,selConc,selCast,selRange,selDur}=filters;
  const activeCount=(selTrad||[]).length+(selLevel||[]).length+(selSchool||[]).length+(selClass||[]).length+(selSub||[]).length+(ritual?1:0)+(selBook||[]).length+(selComp||[]).length+(selTag||[]).length+(selSave||[]).length+(selDmg||[]).length+(selConc?1:0)+(selCast||[]).length+(selRange||[]).length+(selDur||[]).length;
  const [filterDropdownOpen,setFilterDropdownOpen]=useState(false);
  const [viewportW,setViewportW]=useState(()=>window.innerWidth);
  useEffect(()=>{const h=()=>setViewportW(window.innerWidth);window.addEventListener('resize',h);return()=>window.removeEventListener('resize',h);},[]);
  // Auto-hide sidebar when viewport < sum of all 3 min-widths (240+336+360+10 handles ≈ 960)
  const hideSidebar=tab==='spells'&&viewportW<960;
  const navigateToTab=nextTab=>{
    setShowHomebrew(false);
    setSelected(null);
    setFilterDropdownOpen(false);
    setShowSettings(false);
    setTab(nextTab);
  };
  const toggleSettings=()=>{
    setShowHomebrew(false);
    setSelected(null);
    setShowSettings(s=>!s);
  };

  return React.createElement('div',{className:'desktop-layout'},
    React.createElement('header',{className:'d-header'},
      React.createElement('div',{className:'logo'},'Valiant Spell Tracker',React.createElement('small',null,'')),
      React.createElement('div',{className:'d-tabs'},
        React.createElement('button',{className:`d-tab-btn${tab==='spells'?' active':''}`,onClick:()=>navigateToTab('spells')},'✦ Spells'),
        React.createElement('button',{className:`d-tab-btn${tab==='characters'?' active':''}`,onClick:()=>navigateToTab('characters')},appIcon('characters',18),'Characters')
      ),
      tab==='spells'&&React.createElement('span',{className:'header-count desktop'},`${filtered.length} / ${spellPool.length} spells`),
      React.createElement('div',{style:{display:'flex',alignItems:'center',gap:'4px',marginLeft:'8px'}},
        tab==='spells'&&hideSidebar&&React.createElement('button',{className:`icon-btn${filterDropdownOpen||activeCount>0?' on':''}`,title:activeCount>0?`Filters (${activeCount})`:'Filters',onClick:()=>setFilterDropdownOpen(o=>!o)},
          appIcon('filter',20)
        ),
        tab==='spells'&&React.createElement('button',{className:'icon-btn',title:'Homebrew Spells',onClick:()=>setShowHomebrew(true)},
          appIcon('homebrew',20)
        ),
        tab==='spells'&&React.createElement('button',{className:'icon-btn',title:'Print Spell Cards',onClick:()=>setShowPrint(true)},
          appIcon('print',20)
        ),
        React.createElement('button',{className:'icon-btn',onClick:toggleSettings,title:'Settings'},
          appIcon('settings',20)
        )
      )
    ),
    tab==='spells'&&React.createElement('div',{className:'d-body'},
      !hideSidebar&&React.createElement('aside',{className:'d-sidebar',style:{width:sidebarW+'px',minWidth:sidebarW+'px'}},
        React.createElement('div',{className:'d-sidebar-search'},
          React.createElement('div',{className:'search-wrap'},
            React.createElement('span',{className:'search-icon'},'⌕'),
            React.createElement('input',{className:'search-input',placeholder:'Search spells...',value:search,onChange:e=>setSearch(e.target.value)}),
            search&&React.createElement('button',{onClick:()=>setSearch(''),style:{position:'absolute',right:'10px',top:'50%',transform:'translateY(-50%)',background:'transparent',border:'none',color:'var(--text3)',fontSize:'18px',cursor:'pointer',lineHeight:1,padding:'0 2px'}},'×')
          )
        ),
        React.createElement('div',{className:'d-sidebar-filters'},
          React.createElement('button',{className:'d-clear-btn',style:{marginTop:0,marginBottom:'10px',...(activeCount>0?{background:'var(--accent-bg)',borderColor:'var(--accent)',color:'var(--accent)'}:{})},onClick:()=>setFilters(f=>({...f,selTrad:[],selLevel:[],selSchool:[],selClass:[],selSub:[],ritual:'',selBook:[],selComp:[],selTag:[],selSave:[],selDmg:[],selConc:'',selCast:[],selRange:[],selDur:[]}))},activeCount>0?`Clear all filters (${activeCount})`:'Clear all filters'),
          React.createElement(FilterSections,{filters,setFilters})
        )
      ),
      !hideSidebar&&React.createElement(ResizeHandle,{getWidth:()=>sidebarW,setWidth:setSidebarW,min:240,max:400,onReset:()=>setSidebarW(360)}),
      React.createElement('main',{className:'d-list-panel'},
        React.createElement('div',{className:'d-list-header'},
          React.createElement('span',{className:'d-list-count'},`${filtered.length} spell${filtered.length!==1?'s':''}`)
        ),
        React.createElement('div',{className:'d-list-scroll'},React.createElement(GroupedList,{spells:filtered,selected,onSelect:setSelected,onAddSpell:spell=>setAddSpellTarget(spell)}))
      ),
      React.createElement(ResizeHandle,{getWidth:()=>detailW,setWidth:(w)=>setDetailW(w),min:360,max:600,invert:true,onReset:()=>setDetailW(360)}),
      React.createElement('aside',{className:'d-detail',style:{width:detailW+'px',minWidth:detailW+'px'}},
        selected
          ? React.createElement('div',{className:'d-detail-inner',style:{display:'flex',flexDirection:'column',height:'100%'}},
              React.createElement('div',{style:{display:'flex',alignItems:'center',justifyContent:'flex-end',padding:'8px 16px',borderBottom:'1px solid var(--border)',flexShrink:0}},
                React.createElement('button',{
                  onClick:()=>setAddSpellTarget(selected),
                  style:{background:'var(--accent-bg)',border:'1px solid var(--accent)',borderRadius:'8px',color:'var(--accent)',fontSize:'13px',fontWeight:600,cursor:'pointer',padding:'5px 14px',fontFamily:'Inter,sans-serif'}
                },'+ Add to Character')
              ),
              React.createElement('div',{style:{flex:1,overflowY:'auto'}},React.createElement(DetailContent,{spell:selected}))
            )
          : React.createElement('div',{className:'d-detail-empty'},
              React.createElement('div',{style:{fontSize:'32px',opacity:'0.15'}},'✦'),
              React.createElement('div',{style:{fontSize:'14px',color:'var(--text3)'}},'Select a spell')
            )
      )
    ),
    tab==='characters'&&React.createElement('div',{className:'d-body'},
      React.createElement('div',{style:{flex:1,overflowY:'auto',padding:'20px'}},
        React.createElement(CharactersPage,{isMobile:false,selectedCharId,setSelectedCharId})
      )
    ),
    addSpellTarget&&React.createElement(AddSpellPopup,{spell:addSpellTarget,onClose:()=>setAddSpellTarget(null),isMobile:false}),
    // Desktop settings modal
    showSettings&&React.createElement('div',{
      onClick:()=>setShowSettings(false),
      style:{position:'fixed',inset:0,zIndex:8000,background:'rgba(0,0,0,0.5)',display:'flex',alignItems:'flex-start',justifyContent:'flex-end'}
    },
      React.createElement(SettingsPage,{
        desktop:true,themeMode,setThemeMode,
        onShowTutorial:()=>{setShowSettings(false);setShowTutorial(true);},
        onShowAbout:()=>{setShowSettings(false);setShowAbout(true);}
      })
    ),
    hideSidebar&&tab==='spells'&&filterDropdownOpen&&React.createElement('div',{className:'d-filter-backdrop',onClick:()=>setFilterDropdownOpen(false)}),
    hideSidebar&&tab==='spells'&&filterDropdownOpen&&React.createElement('div',{className:'d-filter-dropdown'},
      React.createElement('div',{className:'d-sidebar-search'},
        React.createElement('div',{className:'search-wrap'},
          React.createElement('span',{className:'search-icon'},'⌕'),
          React.createElement('input',{className:'search-input',placeholder:'Search spells...',value:search,onChange:e=>setSearch(e.target.value)}),
          search&&React.createElement('button',{onClick:()=>setSearch(''),style:{position:'absolute',right:'10px',top:'50%',transform:'translateY(-50%)',background:'transparent',border:'none',color:'var(--text3)',fontSize:'18px',cursor:'pointer',lineHeight:1,padding:'0 2px'}},'×')
        )
      ),
      React.createElement('div',{className:'d-filter-clear-bar'},
        React.createElement('button',{className:'d-clear-btn',style:{margin:0,...(activeCount>0?{background:'var(--accent-bg)',borderColor:'var(--accent)',color:'var(--accent)'}:{})},onClick:()=>setFilters(f=>({...f,selTrad:[],selLevel:[],selSchool:[],selClass:[],selSub:[],ritual:'',selBook:[],selComp:[],selTag:[],selSave:[],selDmg:[],selConc:'',selCast:[],selRange:[],selDur:[]}))},activeCount>0?`Clear all filters (${activeCount})`:'Clear all filters')
      ),
      React.createElement('div',{className:'d-filter-dropdown-scroll'},
        React.createElement(FilterSections,{filters,setFilters})
      )
    ),
    // Desktop about modal
    showAbout&&React.createElement('div',{
      onClick:()=>setShowAbout(false),
      style:{position:'fixed',inset:0,zIndex:9000,background:'rgba(0,0,0,0.65)',display:'flex',alignItems:'center',justifyContent:'center'}
    },
      React.createElement('div',{
        onClick:e=>e.stopPropagation(),
        style:{width:'440px',maxWidth:'92vw',background:'var(--bg2)',borderRadius:'16px',padding:'32px 28px',boxShadow:'0 12px 48px rgba(0,0,0,0.4)',maxHeight:'80vh',overflowY:'auto'}
      },
        React.createElement('div',{style:{fontSize:'52px',color:'#c99b4a',textAlign:'center',marginBottom:'12px',lineHeight:1}},'✦'),
        React.createElement('div',{style:{fontSize:'18px',fontWeight:700,color:'var(--text)',textAlign:'center',marginBottom:'4px'}},'Valiant Spell Tracker'),
        React.createElement('div',{style:{fontSize:'13px',fontStyle:'italic',color:'var(--text)',textAlign:'center',marginBottom:'20px'}},'Unofficial companion for Tales of the Valiant'),
        React.createElement('div',{style:{fontSize:'13px',color:'var(--text)',lineHeight:'1.7',marginBottom:'16px'}},
          'Created by a Game Master running a ToV campaign — inspired by the Spells List 5e app and built for my players and fellow ToV fans.'
        ),
        React.createElement('div',{style:{fontSize:'12px',color:'var(--text)',lineHeight:'1.65'}},
          'This app is ',React.createElement('strong',null,'not affiliated with, endorsed by, or connected to'),
          ' Kobold Press or Open Design LLC. ',React.createElement('em',null,'Tales of the Valiant'),
          ' and ToV are trademarks of Open Design LLC.',React.createElement('br',null),
          'Mechanical content draws from open Black Flag rules where possible.',React.createElement('br',null),
          'Made with love for the ToV community.'
        ),
        React.createElement('button',{
          onClick:()=>setShowAbout(false),
          style:{width:'100%',marginTop:'24px',padding:'12px',background:'var(--bg3)',border:'1px solid var(--border2)',borderRadius:'10px',color:'var(--text)',fontSize:'14px',cursor:'pointer'}
        },'Close')
      )
    )
  );
}


// ══════════════════════════════════════════════════════════════

// ══════════════════════════════════════════════════════════════
// PRINT SPELL CARDS
// ══════════════════════════════════════════════════════════════
const CARD_PRESETS = {
  standard:{ label:'Standard', sub:'Poker · 2.5"×3.5"', w:2.5, h:3.5 },
  detailed:{ label:'Detailed', sub:'Tall · 2.5"×4"',    w:2.5, h:4.0 },
  maxtext: { label:'Max Text', sub:'Index · 3"×5"',      w:3.0, h:5.0 },
  custom:  { label:'Custom',   sub:'User-defined',        w:2.75,h:4.75},
};

const CLASS_COLORS_PDF = {
  Barbarian: [139,32,32],   Bard:      [155,48,160],
  Cleric:    [184,134,11],  Druid:     [45,106,45],
  Fighter:   [92,64,51],    Mechanist: [58,90,124],
  Monk:      [124,92,58],   Paladin:   [43,78,140],
  Ranger:    [42,122,106],  Rogue:     [61,61,92],
  Sorcerer:  [42,106,140],  Theurge:   [106,58,124],
  Vanguard:  [74,42,42],    Warlock:   [42,100,120],
  Witch:     [92,42,124],   Wizard:    [80,42,140],
};
const CLASS_COLORS_HEX = {
  Barbarian:'#8B2020', Bard:'#9B30A0', Cleric:'#B8860B', Druid:'#2D6A2D',
  Fighter:'#5C4033',   Mechanist:'#3A5A7C', Monk:'#7C5C3A', Paladin:'#2B4E8C',
  Ranger:'#2A7A6A',    Rogue:'#3D3D5C', Sorcerer:'#2A6A8C', Theurge:'#6A3A7C',
  Vanguard:'#4A2A2A',  Warlock:'#2A7878', Witch:'#5C2A7C', Wizard:'#502A8C',
};

function getClassColor(spell) {
  const cls = spell && spell.classes && spell.classes[0];
  return CLASS_COLORS_PDF[cls] || [120,90,40];
}
function getClassColorHex(spell) {
  const cls = spell && spell.classes && spell.classes[0];
  return CLASS_COLORS_HEX[cls] || '#786028';
}

function calcLayout(cardW, cardH, paperSize) {
  const pw=paperSize==='a4'?8.268:8.5, ph=paperSize==='a4'?11.693:11;
  const margin=0.25, usableW=pw-2*margin, usableH=ph-2*margin;
  const cols=Math.max(1,Math.floor(usableW/cardW+0.001));
  const rows=Math.max(1,Math.floor(usableH/cardH+0.001));
  const startX=(pw-cols*cardW)/2, startY=(ph-rows*cardH)/2;
  return {cols,rows,perPage:cols*rows,startX,startY,pw,ph};
}

function drawCropMarks(doc, x, y, w, h) {
  const len=0.12,gap=0.04;
  doc.setDrawColor(180,180,180); doc.setLineWidth(0.004);
  [[x,y],[x+w,y],[x,y+h],[x+w,y+h]].forEach(([cx,cy],i)=>{
    const sx=(i===1||i===3)?1:-1, sy=(i>=2)?1:-1;
    doc.line(cx+sx*gap,cy,cx+sx*(gap+len),cy);
    doc.line(cx,cy+sy*gap,cx,cy+sy*(gap+len));
  });
}

const CLASS_ICON_PATHS={
  Barbarian:'M14 12L5.5 20.5C4.67 21.33 3.33 21.33 2.5 20.5C1.67 19.67 1.67 18.33 2.5 17.5L11 9M15 13L9 7L13 3L19 9L22 9C21.56 12.67 18.67 15.56 15 16Z',
  Bard:'M9 18L9 5L21 3L21 16M3 18C3 19.66 4.34 21 6 21C7.66 21 9 19.66 9 18C9 16.34 7.66 15 6 15C4.34 15 3 16.34 3 18ZM15 16C15 17.66 16.34 19 18 19C19.66 19 21 17.66 21 16C21 14.34 19.66 13 18 13C16.34 13 15 14.34 15 16Z',
  Cleric:'M8 12C8 14.21 9.79 16 12 16C14.21 16 16 14.21 16 12C16 9.79 14.21 8 12 8C9.79 8 8 9.79 8 12ZM12 2L12 4M12 20L12 22M4.93 4.93L6.34 6.34M17.66 17.66L19.07 19.07M2 12L4 12M20 12L22 12M6.34 17.66L4.93 19.07M19.07 4.93L17.66 6.34',
  Druid:'M11 20C7.36 20.01 4.32 17.23 4 13.6C3.69 9.97 6.21 6.71 9.8 6.1C15.5 5 17 4.48 19 2C20 4 21 6.18 21 10C21 15.5 16.22 20 11 20ZM2 21C2 18 3.85 15.64 7.08 15C9.5 14.52 12 13 13 12',
  Fighter:'M14.5 17.5L3 6L3 3L6 3L17.5 14.5M13 19L19 13M16 16L20 20M19 21L21 19',
  Mechanist:'M12 20C16.42 20 20 16.42 20 12C20 7.58 16.42 4 12 4C7.58 4 4 7.58 4 12C4 16.42 7.58 20 12 20ZM12 14C13.1 14 14 13.1 14 12C14 10.9 13.1 10 12 10C10.9 10 10 10.9 10 12C10 13.1 10.9 14 12 14ZM12 2L12 4M12 22L12 20M17 20.66L16 18.93M11 10.27L7 3.34M20.66 17L18.93 16M3.34 7L5.07 8M14 12L22 12M2 12L4 12M20.66 7L18.93 8M3.34 17L5.07 16M17 3.34L16 5.07M11 13.73L7 20.66',
  Monk:'M18 11L18 6C18 4.9 17.1 4 16 4C14.9 4 14 4.9 14 6M14 10L14 4C14 2.9 13.1 2 12 2C10.9 2 10 2.9 10 4L10 6M10 10.5L10 6C10 4.9 9.1 4 8 4C6.9 4 6 4.9 6 6L6 14M18 8C18 6.9 18.9 6 20 6C21.1 6 22 6.9 22 8L22 14C22 18.42 18.42 22 14 22L12 22C9.2 22 7.5 21.14 6.01 19.66L2.41 16.06C1.7 15.27 1.73 14.06 2.48 13.3C3.24 12.55 4.45 12.52 5.24 13.24L7 15',
  Paladin:'M20 13C20 18 16.5 20.5 12.34 21.95C12.12 22.02 11.89 22.02 11.67 21.94C7.5 20.5 4 18 4 13L4 6C4 5.45 4.45 5 5 5C7 5 9.5 3.8 11.24 2.28C11.68 1.91 12.32 1.91 12.76 2.28C14.51 3.81 17 5 19 5C19.55 5 20 5.45 20 6Z',
  Ranger:'M17 3L21 3L21 7M18.57 11.08C20 13.87 20.37 17.07 19.62 20.11C19.53 20.51 19.23 20.83 18.83 20.95C18.44 21.07 18.02 20.98 17.71 20.71L14 17M7 10L3.29 6.29C3.02 5.98 2.93 5.56 3.05 5.17C3.17 4.78 3.49 4.48 3.89 4.38C6.93 3.63 10.13 4 12.92 5.43M7 14C6.55 14 6.11 14.18 5.79 14.5L3.15 17.15C3 17.29 2.96 17.5 3.04 17.69C3.12 17.88 3.3 18 3.5 18L5 18C5.55 18 6 18.45 6 19L6 20.5C6 20.7 6.12 20.89 6.31 20.96C6.5 21.04 6.71 21 6.85 20.85L9.5 18.21C9.82 17.89 10 17.45 10 17L10 15C10 14.45 9.55 14 9 14ZM9.71 14.29L21 3',
  Rogue:'M18 11C16.5 11 15.5 11.5 15 13M4 6C2.9 6 2 6.9 2 8L2 12C2 14.76 4.24 17 7 17C8.85 17.07 10.61 17.78 12 19C13.39 17.78 15.15 17.07 17 17C19.76 17 22 14.76 22 12L22 8C22 6.9 21.1 6 20 6L17 6C15.15 6.07 13.39 6.78 12 8C10.61 6.78 8.85 6.07 7 6ZM6 11C7.5 11 8.5 11.5 9 13',
  Sorcerer:'M9.94 15.5C9.76 14.8 9.2 14.24 8.5 14.06L2.37 12.48C2.15 12.42 2 12.22 2 12C2 11.78 2.15 11.58 2.36 11.52L8.5 9.94C9.2 9.75 9.75 9.2 9.94 8.5L11.52 2.37C11.58 2.15 11.78 2 12 2C12.22 2 12.42 2.15 12.48 2.37L14.06 8.5C14.24 9.2 14.8 9.76 15.5 9.94L21.63 11.52C21.85 11.58 22 11.78 22 12C22 12.22 21.85 12.42 21.63 12.48L15.5 14.06C14.8 14.24 14.24 14.8 14.06 15.5L12.48 21.63C12.42 21.85 12.22 22 12 22C11.78 22 11.58 21.85 11.52 21.63ZM20 3L20 7M22 5L18 5M4 17L4 19M5 18L3 18',
  Theurge:'M12 7L12 21M16 12L18 12M16 8L18 8M3 18C2.45 18 2 17.55 2 17L2 4C2 3.45 2.45 3 3 3L8 3C10.21 3 12 4.79 12 7C12 4.79 13.79 3 16 3L21 3C21.55 3 22 3.45 22 4L22 17C22 17.55 21.55 18 21 18L15 18C13.34 18 12 19.34 12 21C12 19.34 10.66 18 9 18ZM6 12L8 12M6 8L8 8',
  Vanguard:'M4 15C4 15 5 14 8 14C11 14 13 16 16 16C19 16 20 15 20 15L20 3C20 3 19 4 16 4C13 4 11 2 8 2C5 2 4 3 4 3ZM4 22L4 15',
  Warlock:'M2.06 12.35C1.98 12.12 1.98 11.88 2.06 11.65C3.72 7.63 7.65 5 12 5C16.35 5 20.28 7.63 21.94 11.65C22.02 11.88 22.02 12.12 21.94 12.35C20.28 16.37 16.35 19 12 19C7.65 19 3.72 16.37 2.06 12.35M9 12C9 13.66 10.34 15 12 15C13.66 15 15 13.66 15 12C15 10.34 13.66 9 12 9C10.34 9 9 10.34 9 12Z',
  Witch:'M12 3C9.51 5.49 9.51 9.51 12 12C14.49 14.49 18.51 14.49 21 12C21 16.97 16.97 21 12 21C7.03 21 3 16.97 3 12C3 7.03 7.03 3 12 3Z',
  Wizard:'M21.64 3.64L20.36 2.36C20.13 2.13 19.82 2 19.5 2C19.18 2 18.87 2.13 18.64 2.36L2.36 18.64C2.13 18.87 2 19.18 2 19.5C2 19.82 2.13 20.13 2.36 20.36L3.64 21.64C3.87 21.87 4.18 22 4.5 22C4.82 22 5.13 21.87 5.36 21.64L21.64 5.36C21.87 5.13 22 4.82 22 4.5C22 4.18 21.87 3.87 21.64 3.64M14 7L17 10M5 6L5 10M19 14L19 18M10 2L10 4M7 8L3 8M21 16L17 16M11 3L9 3',
};

function classIconPath(cls){
  return CLASS_ICON_PATHS[cls] || CLASS_ICON_PATHS.Wizard;
}

function drawClassEmblem(doc,cls,cx,cy,radius){
  const scale=radius/12;
  doc.saveGraphicsState();
  doc.setLineCap('round'); doc.setLineJoin('round'); doc.setLineWidth(scale*1.6);
  const commands=classIconPath(cls).match(/[MLCZ][^MLCZ]*/g);
  doc.path(commands.map(command=>({
    op:command[0]==='Z'?'h':command[0].toLowerCase(),
    c:command.length===1?[]:command.slice(1).split(' ').map((value,index)=>(index%2?cy:cx)+(Number(value)-12)*scale)
  }))).stroke();
  doc.restoreGraphicsState();
}

// ── Card FRONT (spell info, Image 2 style) ─────────────────────
// ── Hash string to integer (deterministic torn-edge seed) ───────
function hashStrNum(s){let h=0;for(let i=0;i<s.length;i++)h=(Math.imul(31,h)+s.charCodeAt(i))|0;return Math.abs(h);}

// ── Parchment scroll divider (dots + lines) ──────────────────────
function drawScrollDivider(doc,x1,x2,y){
  const cx=(x1+x2)/2;
  doc.setDrawColor(90,65,35); doc.setFillColor(90,65,35); doc.setLineWidth(0.0035);
  doc.line(x1,y,cx-0.072,y); doc.line(cx+0.072,y,x2,y);
  doc.circle(cx,y,0.011,'FD'); doc.circle(cx-0.038,y,0.005,'FD'); doc.circle(cx+0.038,y,0.005,'FD');
}

// ── Card fonts ─────────────────────────────────────────────────
// Valiant = Cinzel titles (bundled, OFL) + Times text; Classic = Times; Clean = Helvetica.
function pdfFont(doc, opts, style, role) {
  const f = opts.font || 'valiant';
  if (role === 'title' && f === 'valiant' && opts._cinzel) { doc.setFont('Cinzel', 'bold'); return; }
  doc.setFont(f === 'clean' ? 'helvetica' : 'times', style);
}
let _cinzelB64 = null;
async function loadCinzelBase64() {
  if (_cinzelB64) return _cinzelB64;
  const res = await fetch('fonts/Cinzel-Bold.ttf');
  if (!res.ok) throw new Error('font ' + res.status);
  const bytes = new Uint8Array(await res.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  _cinzelB64 = btoa(bin);
  return _cinzelB64;
}
function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const CARD_POINTS={title:12,subtitle:7,label:7,value:8,small:8,medium:9,large:10};
const CARD_HEADER={title:0.225,subtitle:0.355,divider:0.415,row:0.29,label:0.53,value:0.665,bottom:0.995,body:1.05};

function planSpellCards(spells, opts) {
  if (!window.jspdf || !spells.length) return [];
  const doc=new window.jspdf.jsPDF({unit:'in'});
  const {w,h,fontSize}=opts;
  const {small,medium,large,value:statSize}=CARD_POINTS;
  const sizes={small:[small],medium:[medium],large:[large]}[fontSize] || [large,medium,small];
  const statWidth=w/2-0.14;
  const top=CARD_HEADER.body;
  function fit(spell,stats,blocks,size,allowSplit){
    const leading=size/72*1.35;
    const parts=[];
    let cursor;
    function startPart(){
      cursor=top;
      parts.push({spell,stats,statSize,size,top,leading,lines:[],part:parts.length+1});
    }
    startPart();
    for(const [text,style] of blocks){
      pdfFont(doc,opts,style); doc.setFontSize(size);
      const wrapped=doc.splitTextToSize(text.replace(/\u2212/g,'-'),w-0.22);
      if(wrapped.length>1 && cursor+leading*2>h-0.08 && cursor>top){
        if(!allowSplit) return null;
        startPart();
      }
      for(const line of wrapped){
        if(cursor+leading>h-0.08){
          if(!allowSplit) return null;
          startPart();
        }
        parts[parts.length-1].lines.push({text:line,style,baseline:cursor+size/72});
        cursor+=leading;
      }
      cursor+=leading*0.25;
    }
    return parts.map(card=>({...card,total:parts.length}));
  }
  return spells.flatMap(spell=>{
    const extra=[];
    const components=spell.components||'';
    const material=components.match(/\((.*)\)/s);
    const stats=[['Casting time',spell.castingTime],['Range',spell.range],
      ['Components',components.replace(/\(.*\)/s,'').trim()],['Duration',spell.duration]];
    pdfFont(doc,opts,'bold'); doc.setFontSize(statSize);
    for(const stat of stats){
      stat[1]=stat[1]||'\u2014';
      if(doc.getTextWidth(stat[1])>statWidth){
        extra.push(stat.join(': '));
        stat[1]='See text';
      }
    }
    if(material) extra.push('Materials: '+material[1]);
    const blocks=extra.map(text=>[text,'italic']);
    const paragraphs=(spell.description||'').split('\n').map(text=>text.trim()).filter(Boolean);
    paragraphs.forEach((text,index)=>{
      if(opts.layout==='compact' && index>0) return;
      const flavor=index===0 && (text.match(/[.!?](?:\s|$)/g)||[]).length<=1;
      blocks.push([text,text.startsWith('At Higher Circles')?'bold':flavor?'italic':'normal']);
    });
    for(const size of sizes){
      const cards=fit(spell,stats,blocks,size,size===sizes[sizes.length-1]);
      if(cards) return cards;
    }
  });
}

function cardSubtitle({spell,part,total}){
  const level=spell.level===0?'Cantrip':'Level '+spell.level;
  return [level,spell.school,total>1?part+' of '+total:null].filter(Boolean).join(' \u00b7 ');
}

function drawCardFront(doc, card, x, y, w, h, opts) {
  const {spell,stats,statSize,size,top,lines,leading}=card;
  const pad=0.1;
  const seed = hashStrNum(spell.name||'x');

  // Deterministic torn-edge perturbation
  function tr(i){const v=Math.sin(seed*9301+i*49297)*233280;return(v-Math.floor(v))*2-1;}

  // Build torn-edge polygon (absolute coords)
  const n=28, amp=0.018, m=0.004;
  const pts=[];
  for(let i=0;i<=n;i++) pts.push([x+m+(i/n)*(w-2*m), y+m+tr(i)*amp]);
  for(let i=1;i<=n;i++) pts.push([x+w-m+tr(n+i)*amp, y+m+(i/n)*(h-2*m)]);
  for(let i=1;i<=n;i++) pts.push([x+w-m-(i/n)*(w-2*m), y+h-m+tr(2*n+i)*amp]);
  for(let i=1;i<n;i++) pts.push([x+m+tr(3*n+i)*amp, y+h-m-(i/n)*(h-2*m)]);
  const rel=pts.slice(1).map((p,i)=>[p[0]-pts[i][0],p[1]-pts[i][1]]);

  // 1. Dark backing
  doc.setFillColor(18,14,10);
  doc.roundedRect(x-0.018,y-0.018,w+0.036,h+0.036,0.07,0.07,'F');

  // 2. Parchment torn paper
  doc.setFillColor(241,231,205); doc.setDrawColor(18,14,10); doc.setLineWidth(0.005);
  doc.lines(rel,pts[0][0],pts[0][1],[1,1],'FD',true);

  // 3. Wax seal (top right)
  const sealR=Math.min(w*0.085,0.13);
  const sealCX=x+w-pad*0.65-sealR, sealCY=y+pad*0.65+sealR;
  doc.setFillColor(115,28,28); doc.setDrawColor(80,15,15); doc.setLineWidth(0.004);
  doc.circle(sealCX,sealCY,sealR,'FD');
  doc.setDrawColor(150,55,55); doc.setLineWidth(0.003);
  doc.circle(sealCX,sealCY,sealR*0.78,'D');
  doc.setFont('helvetica','bold'); doc.setFontSize(Math.round(sealR*72*0.62));
  doc.setTextColor(255,245,230);
  doc.text(spell.level===0?'C':String(spell.level),sealCX,sealCY+sealR*0.22,{align:'center'});

  // 4. Spell name
  const header=CARD_HEADER, titleSize=CARD_POINTS.title;
  pdfFont(doc,opts,'bold','title'); doc.setFontSize(titleSize); doc.setTextColor(22,15,8);
  const titleWidth=w-pad*2-sealR*2-0.08;
  doc.setFontSize(titleSize*Math.min(1,titleWidth/doc.getTextWidth(spell.name)));
  doc.text(spell.name,x+pad,y+header.title);
  pdfFont(doc,opts,'italic'); doc.setFontSize(CARD_POINTS.subtitle); doc.setTextColor(90,65,35);
  const subtitle=cardSubtitle(card);
  doc.setFontSize(CARD_POINTS.subtitle*Math.min(1,titleWidth/doc.getTextWidth(subtitle)));
  doc.text(subtitle,x+pad,y+header.subtitle);
  drawScrollDivider(doc,x+pad,x+w-pad,y+header.divider);
  const midX=x+w/2;
  doc.setDrawColor(110,80,40); doc.setLineWidth(0.004);
  doc.line(midX,y+header.divider+0.03,midX,y+header.bottom-0.03);
  doc.line(x+pad,y+header.divider+header.row,x+w-pad,y+header.divider+header.row);
  stats.forEach(([label,value],index)=>{
    const center=x+pad+(index%2+0.5)*(w-2*pad)/2;
    const rowY=y+Math.floor(index/2)*header.row;
    pdfFont(doc,opts,'italic'); doc.setFontSize(CARD_POINTS.label); doc.setTextColor(105,75,40);
    doc.text(label,center,rowY+header.label,{align:'center'});
    pdfFont(doc,opts,'bold'); doc.setFontSize(statSize); doc.setTextColor(22,15,8);
    doc.text(value,center,rowY+header.value,{align:'center'});
  });
  drawScrollDivider(doc,x+pad,x+w-pad,y+header.bottom);
  doc.saveGraphicsState();
  doc.setDrawColor(231,220,192);
  drawClassEmblem(doc,spell.classes?.[0]||'Wizard',midX,y+(top+h)/2,Math.min((h-top)*0.36,w*0.3));
  doc.restoreGraphicsState();
  doc.setFontSize(size);
  for(const line of lines){
    pdfFont(doc,opts,line.style);
    doc.setTextColor(...(line.style==='normal'?[30,22,12]:[90,65,35]));
    doc.text(line.text,x+pad,y+line.baseline);
  }
  if(opts.layout==='notes'){
    doc.setDrawColor(200,185,160); doc.setLineWidth(0.003);
    const last=lines.length?lines[lines.length-1].baseline:top;
    for(let offset=last+leading*1.5;offset<h-0.08;offset+=leading*1.5) doc.line(x+pad,y+offset,x+w-pad,y+offset);
  }
}

// ── Card BACK (decorative class design, Image 1 style) ─────────
function drawCardBack(doc, cls, x, y, w, h) {
  const center=x+w/2, middle=y+h/2, radius=Math.min(w,h)*0.29;
  doc.setFillColor(...(CLASS_COLORS_PDF[cls]||[120,90,40]));
  doc.roundedRect(x,y,w,h,0.06,0.06,'F');
  doc.setDrawColor(255,255,255); doc.setLineWidth(0.008);
  doc.roundedRect(x+0.1,y+0.1,w-0.2,h-0.2,0.05,0.05,'D');
  doc.circle(center,middle,radius,'D');
  drawClassEmblem(doc,cls,center,middle,radius*0.62);
  doc.setFont('helvetica','bold'); doc.setTextColor(255,255,255);
  doc.setFontSize(6); doc.text('S P E L L   C A R D',center,y+0.29,{align:'center'});
  const name=cls.toUpperCase().split('').join(' ');
  doc.setFontSize(9); doc.setFontSize(9*Math.min(1,(w-0.35)/doc.getTextWidth(name)));
  doc.text(name,center,y+h-0.22,{align:'center'});
}

// ── PDF Generation ─────────────────────────────────────────────
async function generatePDF(cards, rawOpts) {
  if (!window.jspdf) { alert('PDF library not loaded. Please check your connection and reload.'); return null; }
  const { jsPDF } = window.jspdf;
  let opts = rawOpts;
  const { cols, rows, perPage, startX, startY } = calcLayout(opts.w, opts.h, opts.paper);
  const doc = new jsPDF({ unit:'in', format:opts.paper==='a4'?'a4':'letter', orientation:'portrait' });
  if ((opts.font || 'valiant') === 'valiant') {
    try {
      doc.addFileToVFS('Cinzel-Bold.ttf', await loadCinzelBase64());
      doc.addFont('Cinzel-Bold.ttf', 'Cinzel', 'bold');
      opts = { ...opts, _cinzel: true };
    } catch (e) { /* fall back to Times titles */ }
  }

  const totalPages = Math.ceil(cards.length/perPage);

  for (let pg=0; pg<totalPages; pg++) {
    if (pg>0) doc.addPage();
    const pageCards = cards.slice(pg*perPage, (pg+1)*perPage);

    // Front page
    pageCards.forEach((card,pos)=>{
      const col=pos%cols, row=Math.floor(pos/cols);
      const x=startX+col*opts.w, y=startY+row*opts.h;
      drawCardFront(doc, card, x, y, opts.w, opts.h, opts);
      if (opts.cropMarks) drawCropMarks(doc, x, y, opts.w, opts.h);
    });

    // Back page (if double-sided)
    if (opts.doubleSided) {
      doc.addPage();
      pageCards.forEach(({spell},pos)=>{
        const col=pos%cols, row=Math.floor(pos/cols);
        // Mirror columns for back-side alignment (flip on long edge)
        const mirrorCol = cols - 1 - col;
        const x=startX+mirrorCol*opts.w, y=startY+row*opts.h;
        const backCls = opts.backClass==='auto' ? (spell.classes?.[0]||'Wizard') : opts.backClass;
        drawCardBack(doc, backCls, x, y, opts.w, opts.h);
        if (opts.cropMarks) drawCropMarks(doc, x, y, opts.w, opts.h);
      });
    }
  }

  return { blob: doc.output('blob'), fileName: 'valiant-spell-cards.pdf' };
}

// ── Live preview card (HTML/React) ─────────────────────────────
// Scroll divider element for card preview
// Width a line takes in the PDF (inches). Phones without Times draw the preview in a wider
// substitute font, so preview lines are squeezed to this width to match the printed card.
let _measureDoc=null;
function pdfLineWidth(text,style,size,opts){
  if(!window.jspdf) return null;
  if(!_measureDoc) _measureDoc=new window.jspdf.jsPDF({unit:'in'});
  pdfFont(_measureDoc,opts,style); _measureDoc.setFontSize(size);
  return _measureDoc.getTextWidth(text);
}
function CardPreview({card,opts}){
  if(!card) return null;
  const {spell,stats,size,statSize,lines,leading,top}=card;
  const PX=90;
  const cw=opts.w*PX, ch=opts.h*PX;
  const seed=hashStrNum(spell.name||'x');

  // Torn-edge polygon (pixels)
  function tr(i){const v=Math.sin(seed*9301+i*49297)*233280;return(v-Math.floor(v))*2-1;}
  const n=28,amp=cw*0.018,m=2;
  const pts=[];
  for(let i=0;i<=n;i++) pts.push([m+(i/n)*(cw-2*m),m+tr(i)*amp]);
  for(let i=1;i<=n;i++) pts.push([cw-m+tr(n+i)*amp,m+(i/n)*(ch-2*m)]);
  for(let i=1;i<=n;i++) pts.push([cw-m-(i/n)*(cw-2*m),ch-m+tr(2*n+i)*amp]);
  for(let i=1;i<n;i++) pts.push([m+tr(3*n+i)*amp,ch-m-(i/n)*(ch-2*m)]);
  const poly=pts.map(p=>p.map(v=>v.toFixed(1)).join(',')).join(' ');


  const fonts=CARD_FONT_CSS[opts.font];
  const header=CARD_HEADER, point=PX/72;
  const titleSize=CARD_POINTS.title*point;
  const subtitle=cardSubtitle(card);
  const label=(text,left,baseline,fontSize,style={},key=text)=>React.createElement('text',{
    key,x:left*PX,y:baseline*PX,fontSize,fontFamily:fonts.body,fill:'#241a10',...style},text);
  const divider=offset=>React.createElement('line',{key:offset,x1:9,x2:cw-9,y1:offset*PX,y2:offset*PX,stroke:'#997648',strokeWidth:0.6});
  const notes=[];
  if(opts.layout==='notes'){
    const last=lines.length?lines[lines.length-1].baseline:top;
    for(let offset=last+leading*1.5;offset<opts.h-0.08;offset+=leading*1.5) notes.push(divider(offset));
  }
  return React.createElement('svg',{width:cw,height:ch,style:{background:'#17100a',borderRadius:'6px'}},
    React.createElement('polygon',{points:poly,fill:'#f1e7cd'}),
    React.createElement('path',{d:classIconPath(spell.classes?.[0]),transform:'translate('+cw/2+' '+(top+opts.h)*PX/2+') scale('+Math.min((opts.h-top)*0.36,opts.w*0.3)*PX/12+') translate(-12 -12)',
      fill:'none',stroke:'#e7dcc0',strokeWidth:1.6,strokeLinecap:'round',strokeLinejoin:'round'}),
    React.createElement('circle',{cx:cw-18,cy:18,r:12,fill:'#731c1c'}),
    label(spell.level||'C',opts.w-0.2,0.23,8,{fill:'white',textAnchor:'middle'},'level'),
    label(spell.name,0.1,header.title,Math.min(titleSize,(cw-50)/(spell.name.length*0.72)),{fontFamily:fonts.title,fontWeight:700},'title'),
    label(subtitle,0.1,header.subtitle,Math.min(CARD_POINTS.subtitle*point,(cw-50)/(subtitle.length*0.45)),{fontStyle:'italic'},'subtitle'),
    divider(header.divider),divider(header.divider+header.row),divider(header.bottom),
    React.createElement('line',{x1:cw/2,x2:cw/2,y1:(header.divider+0.03)*PX,y2:(header.bottom-0.03)*PX,stroke:'#997648',strokeWidth:0.6}),
    stats.map(([name,value],index)=>{
      const center=0.1+(index%2+0.5)*(opts.w-0.2)/2;
      const offset=Math.floor(index/2)*header.row;
      return [label(name,center,offset+header.label,CARD_POINTS.label*point,{textAnchor:'middle',fontStyle:'italic'},name),
        label(value,center,offset+header.value,statSize*point,{textAnchor:'middle',fontWeight:700},name+'Value')];
    }),
    lines.map(({text,baseline,style},index)=>{
      const width=pdfLineWidth(text,style,size,opts);
      return label(text,0.1,baseline,size*point,{
        fontStyle:style==='italic'?'italic':'normal',fontWeight:style==='bold'?700:400,
        fill:style==='normal'?'#241a10':'#5a4123',
        ...(width?{textLength:width*PX,lengthAdjust:'spacingAndGlyphs'}:{})},'line'+index);
    }),notes);
}

function CardBackPreview({cls,opts}){
  const width=opts.w*90,height=opts.h*90,radius=Math.min(width,height)*0.29;
  return React.createElement('svg',{width,height,style:{background:'rgb('+(CLASS_COLORS_PDF[cls]||[120,90,40]).join(',')+')',borderRadius:'6px',fontFamily:'Arial,sans-serif',fontWeight:700},fill:'white',textAnchor:'middle'},
    React.createElement('rect',{x:9,y:9,width:width-18,height:height-18,rx:5,stroke:'white',fill:'none'}),
    React.createElement('text',{x:width/2,y:26,fontSize:7.5},'S P E L L   C A R D'),
    React.createElement('circle',{cx:width/2,cy:height/2,r:radius,stroke:'white',fill:'none'}),
    React.createElement('path',{d:classIconPath(cls),transform:'translate('+width/2+' '+height/2+') scale('+radius*0.62/12+') translate(-12 -12)',
      fill:'none',stroke:'white',strokeWidth:1.6,strokeLinecap:'round',strokeLinejoin:'round'}),
    React.createElement('text',{x:width/2,y:height-20,fontSize:11},cls.toUpperCase().split('').join(' ')));
}

// ── Print Cards Modal ─────────────────────────────────────────
const PRINT_SETTINGS_KEY = 'tov_printSettings';
function loadPrintSettings() {
  try { return JSON.parse(localStorage.getItem(PRINT_SETTINGS_KEY)||'{}'); } catch{ return {}; }
}
function savePrintSettings(s) {
  try { localStorage.setItem(PRINT_SETTINGS_KEY, JSON.stringify(s)); } catch{}
}

const CARD_FONTS = {
  valiant:{ label:'Valiant', sub:'Cinzel titles, serif text' },
  classic:{ label:'Classic', sub:'All serif' },
  clean:  { label:'Clean',   sub:'All sans-serif' },
};
const CARD_FONT_CSS = {
  valiant:{ title:"'Cinzel',Georgia,serif", body:"'Times New Roman',Times,Georgia,serif" },
  classic:{ title:"'Times New Roman',Times,Georgia,serif", body:"'Times New Roman',Times,Georgia,serif" },
  clean:  { title:"Helvetica,Arial,sans-serif", body:"Helvetica,Arial,sans-serif" },
};
const TEXT_SIZES = [['auto','Auto','10 to 8 pt'],['small','Small','8 pt'],['medium','Medium','9 pt'],['large','Large','10 pt']];
const CARD_LAYOUTS = [['full','Full Text'],['compact','Compact'],['notes','+ Note Lines']];

function PrintCardsModal({ onClose }) {
  const allSpells=useMemo(()=>[...SPELLS_DATA,...loadHomebrewSpells().filter(sp=>!sp.frozen).map(sp=>({...sp,isHomebrew:true}))],[]);
  const {isPro,openPaywall}=useEntitlement();
  const saved = useMemo(loadPrintSettings,[]);
  const isMobile = window.innerWidth < 700;
  useEffect(()=>pushBack(onClose),[]);

  const [step,setStep]=useState(1);
  const [selectedNames, setSelectedNames] = useState(()=>new Set());
  const [source,setSource]=useState('pick');           // pick | character
  const [charId,setCharId]=useState(null);
  const [charList,setCharList]=useState('known');      // known | prepared
  const [selFilter,setSelFilter]=useState('');
  const [onlySelected,setOnlySelected]=useState(false);
  const [filterPanelOpen,setFilterPanelOpen]=useState(false);
  const [printFilters,setPrintFilters]=useState({selTrad:[],selLevel:[],selSchool:[],selClass:[],selSub:[],ritual:'',selBook:[],selComp:[],selTag:[],selSave:[],selDmg:[],selConc:'',selCast:[],selRange:[],selDur:[]});

  const [preset,setPreset]=useState(CARD_PRESETS[saved.preset]?saved.preset:'detailed');
  const [paper,setPaper]=useState(saved.paper==='a4'?'a4':'letter');
  const [customW,setCustomW]=useState(saved.customW||2.75);
  const [customH,setCustomH]=useState(saved.customH||4.75);
  const [layout,setLayout]=useState(saved.layout||'full');
  const [cropMarks,setCropMarks]=useState(!!saved.cropMarks);
  const [doubleSided,setDoubleSided]=useState(!!saved.doubleSided);
  const [backClass,setBackClass]=useState(saved.backClass||'auto');
  const [font,setFont]=useState(CARD_FONTS[saved.font]?saved.font:'valiant');
  const [fontSize,setFontSize]=useState(saved.fontSize||'auto');

  const [previewIdx,setPreviewIdx]=useState(0);
  const [previewSide,setPreviewSide]=useState('front');
  const [generating,setGenerating]=useState(false);
  const [pdfReady,setPdfReady]=useState(null);         // {blob,fileName}

  useEffect(()=>{
    savePrintSettings({preset,paper,layout,fontSize,font,cropMarks,doubleSided,backClass,customW,customH});
  },[preset,paper,layout,fontSize,font,cropMarks,doubleSided,backClass,customW,customH]);
  useEffect(()=>{ if(!doubleSided) setPreviewSide('front'); },[doubleSided]);

  const chars=useMemo(loadChars,[]);
  const spellByName=useMemo(()=>{ const m=new Map(); allSpells.forEach(s=>{ if(!m.has(s.name)) m.set(s.name,s); }); return m; },[allSpells]);

  // Free users always get the default look; Pro choices are remembered for when they upgrade.
  const effFont=isPro?font:'valiant';
  const effSize=isPro?fontSize:'auto';
  const cw=Math.min(4,Math.max(1.5,Number(customW)||2.5)), chh=Math.min(6,Math.max(2,Number(customH)||4));
  const opts={
    w:preset==='custom'?cw:CARD_PRESETS[preset].w,
    h:preset==='custom'?chh:CARD_PRESETS[preset].h,
    paper,layout,fontSize:effSize,font:effFont,cropMarks,doubleSided,backClass,
  };
  const lay=calcLayout(opts.w,opts.h,paper);
  const selectedSpells=useMemo(()=>allSpells.filter(s=>selectedNames.has(s.name)).sort((a,b)=>a.level-b.level||a.name.localeCompare(b.name)),[allSpells,selectedNames]);
  const needsLayout=step!==1;
  const cards=useMemo(()=>needsLayout?planSpellCards(selectedSpells,opts):[],[needsLayout,selectedSpells,opts.w,opts.h,layout,effSize,effFont]);
  const sheets=Math.ceil(cards.length/lay.perPage);
  const pageCount=sheets*(doubleSided?2:1);

  const printFiltered=useFiltered('',printFilters);
  const printActiveCount=[printFilters.selTrad,printFilters.selLevel,printFilters.selSchool,printFilters.selClass,printFilters.selSub,printFilters.selBook,printFilters.selComp,printFilters.selTag,printFilters.selSave,printFilters.selDmg,printFilters.selCast,printFilters.selRange,printFilters.selDur].filter(v=>v&&v.length).length+(printFilters.ritual?1:0)+(printFilters.selConc?1:0);
  const q=selFilter.trim().toLowerCase();
  const listBase=onlySelected?selectedSpells:[...printFiltered,...allSpells.filter(s=>s.isHomebrew&&printActiveCount===0)];
  const visibleSpells=q?listBase.filter(s=>s.name.toLowerCase().includes(q)||(s.classes||[]).some(c=>c.toLowerCase().includes(q))):listBase;

  const toggleSpell=name=>{ setPdfReady(null); setSelectedNames(prev=>{ const n=new Set(prev); n.has(name)?n.delete(name):n.add(name); return n; }); };
  const setSelection=names=>{ setPdfReady(null); setPreviewIdx(0); setSelectedNames(new Set(names)); };

  const applyCharacter=(id,list)=>{
    const c=chars.find(x=>x.id===id); if(!c) return;
    const names=(list==='prepared'?c.preparedSpells:c.knownSpells)||[];
    setSelection(names.filter(n=>spellByName.has(n)));
  };
  const chooseSource=s=>{
    if(s==='character'&&!isPro){ openPaywall('print'); return; }
    setSource(s);
    if(s==='character'&&chars.length===1){ setCharId(chars[0].id); applyCharacter(chars[0].id,charList); }
  };

  const doGenerate=async()=>{
    if(!selectedSpells.length||generating) return;
    setGenerating(true); setPdfReady(null);
    await new Promise(r=>setTimeout(r,30));
    try{
      const result=await generatePDF(cards,opts);
      if(!result) return;
      if(isMobile) setPdfReady(result);
      else downloadBlob(result.blob,result.fileName);
    }catch(e){ alert('PDF failed: '+(e&&e.message||e)); }
    finally{ setGenerating(false); }
  };
  const sharePdf=async()=>{
    if(!pdfReady) return;
    try{ await saveOrShareFile(pdfReady.blob,pdfReady.fileName,'Spell Cards'); }
    catch(e){ alert('Sharing failed: '+(e&&e.message||e)); }
  };

  // ── styles
  const pill=active=>({padding:'6px 12px',borderRadius:'20px',border:'1px solid '+(active?'var(--accent)':'var(--border2)'),background:active?'var(--accent-bg)':'transparent',color:active?'var(--accent)':'var(--text2)',cursor:'pointer',fontSize:'13px',fontWeight:active?600:400,fontFamily:'Inter,sans-serif',display:'inline-flex',alignItems:'center',gap:'4px'});
  const tile=active=>({...pill(active),flexDirection:'column',alignItems:'flex-start',borderRadius:'10px',padding:'8px 12px',gap:'1px',textAlign:'left'});
  const secLabel={fontSize:'11px',fontWeight:700,color:'var(--text3)',letterSpacing:'0.08em',textTransform:'uppercase',marginBottom:'8px',display:'flex',alignItems:'center'};
  const section=(label,children,badge)=>React.createElement('div',null,React.createElement('span',{style:secLabel},label,badge&&React.createElement(ProBadge)),children);
  const row=(...kids)=>React.createElement('div',{style:{display:'flex',gap:'6px',flexWrap:'wrap'}},...kids);
  const check=(checked,onChange,label)=>React.createElement('label',{style:{display:'flex',alignItems:'center',gap:'10px',cursor:'pointer',fontSize:'14px',color:'var(--text2)',padding:'4px 0'}},
    React.createElement('input',{type:'checkbox',checked,onChange:e=>onChange(e.target.checked),style:{accentColor:'var(--accent)',width:'18px',height:'18px',cursor:'pointer'}}),label);
  const numInput=(val,set,min,max,label)=>React.createElement('label',{style:{fontSize:'13px',color:'var(--text2)',display:'flex',alignItems:'center',gap:'6px'}},label,
    React.createElement('input',{type:'number',inputMode:'decimal',value:val,min,max,step:0.05,onChange:e=>{set(e.target.value);setPdfReady(null);},style:{width:'70px',padding:'6px 8px',background:'var(--bg)',border:'1px solid var(--border2)',borderRadius:'8px',color:'var(--text)',fontSize:'var(--compact-field-size)',fontFamily:'Inter,sans-serif'}}));

  // ── STEP 1: spells
  const charPicker=()=>{
    if(chars.length===0) return React.createElement('div',{style:{fontSize:'14px',color:'var(--text3)',padding:'16px 0'}},'No characters yet. Create one on the Characters tab first.');
    const c=chars.find(x=>x.id===charId);
    return React.createElement('div',{style:{display:'flex',flexDirection:'column',gap:'14px'}},
      section('Character',row(...chars.map(ch=>React.createElement('button',{key:ch.id,type:'button',style:pill(charId===ch.id),onClick:()=>{setCharId(ch.id);applyCharacter(ch.id,charList);}},ch.name)))),
      c&&section('Which spells',row(...[['known','Known',(c.knownSpells||[]).length],['prepared','Prepared',(c.preparedSpells||[]).length]].map(([v,l,n])=>
        React.createElement('button',{key:v,type:'button',style:pill(charList===v),onClick:()=>{setCharList(v);applyCharacter(c.id,v);}},`${l} (${n})`)))),
      c&&React.createElement('div',{style:{fontSize:'13px',color:'var(--text3)'}},`${selectedSpells.length} spell${selectedSpells.length===1?'':'s'} selected. Switch to "Choose spells" to add or remove any.`)
    );
  };
  const spellPicker=()=>React.createElement('div',{style:{display:'flex',flexDirection:'column',gap:'8px',minHeight:0,flex:1}},
    React.createElement('input',{placeholder:'Search spells or class…',value:selFilter,onChange:e=>setSelFilter(e.target.value),style:{width:'100%',padding:'9px 12px',background:'var(--bg3)',border:'1px solid var(--border2)',borderRadius:'10px',color:'var(--text)',fontSize:'var(--field-size)',fontFamily:'Inter,sans-serif',boxSizing:'border-box'}}),
    row(
      React.createElement('button',{type:'button',style:pill(false),onClick:()=>setSelection([...selectedNames,...visibleSpells.map(s=>s.name)])},'Select all shown'),
      React.createElement('button',{type:'button',style:pill(false),onClick:()=>setSelection([])},'Clear'),
      React.createElement('button',{type:'button',style:pill(onlySelected),onClick:()=>setOnlySelected(o=>!o)},`Selected (${selectedSpells.length})`),
      React.createElement('button',{type:'button',style:pill(filterPanelOpen||printActiveCount>0),onClick:()=>setFilterPanelOpen(o=>!o)},'Filters',printActiveCount>0?` (${printActiveCount})`:'')
    ),
    filterPanelOpen&&React.createElement('div',{style:{maxHeight:'40vh',overflowY:'auto',border:'1px solid var(--border)',borderRadius:'10px',padding:'4px 0',flexShrink:0}},
      React.createElement(FilterSections,{filters:printFilters,setFilters:setPrintFilters})),
    React.createElement('div',{style:{flex:1,minHeight:'200px',overflowY:'auto',border:'1px solid var(--border)',borderRadius:'10px'}},
      visibleSpells.length===0&&React.createElement('div',{style:{padding:'24px',textAlign:'center',color:'var(--text3)',fontSize:'14px'}},onlySelected?'Nothing selected yet.':'No spells match.'),
      visibleSpells.map(s=>React.createElement('label',{key:(s.isHomebrew?'hb-':'')+s.name,style:{display:'flex',alignItems:'center',gap:'12px',padding:'10px 12px',borderBottom:'1px solid var(--border)',cursor:'pointer'}},
        React.createElement('input',{type:'checkbox',checked:selectedNames.has(s.name),onChange:()=>toggleSpell(s.name),style:{accentColor:'var(--accent)',width:'18px',height:'18px',cursor:'pointer',flexShrink:0}}),
        React.createElement('div',{style:{flex:1,minWidth:0}},
          React.createElement('div',{style:{fontSize:'14px',fontWeight:500,color:'var(--text)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}},s.name,s.isHomebrew&&React.createElement('span',{style:{fontSize:'10px',color:'var(--accent)',marginLeft:'6px',fontWeight:700}},'HOMEBREW')),
          React.createElement('div',{style:{fontSize:'12px',color:'var(--text3)'}},(s.level===0?'Cantrip':'Circle '+s.level)+((s.traditions||[]).length?' · '+s.traditions.join('/'):''))
        )
      ))
    )
  );
  const step1=()=>React.createElement('div',{style:{display:'flex',flexDirection:'column',gap:'12px',padding:'14px 16px',flex:1,minHeight:0}},
    React.createElement('div',{role:'radiogroup',style:{display:'flex',background:'var(--bg3)',border:'1px solid var(--border2)',borderRadius:'10px',padding:'3px',gap:'2px',flexShrink:0}},
      [['pick','Choose spells'],['character',"A character's spells"]].map(([v,l])=>React.createElement('button',{key:v,type:'button',role:'radio','aria-checked':source===v,onClick:()=>chooseSource(v),
        style:{flex:1,border:'none',borderRadius:'7px',padding:'8px 6px',fontSize:'13px',fontWeight:600,cursor:'pointer',fontFamily:'Inter,sans-serif',background:source===v?'var(--accent)':'transparent',color:source===v?'var(--bg2)':'var(--text2)'}},
        l,v==='character'&&!isPro&&React.createElement(ProBadge)))
    ),
    source==='character'?charPicker():spellPicker()
  );

  // ── STEP 2: card & paper
  const pageDiagram=()=>{
    const {cols,rows,startX,startY,pw,ph}=lay;
    const cells=[];
    for(let r=0;r<rows;r++) for(let c=0;c<cols;c++) cells.push(React.createElement('rect',{key:r+'-'+c,x:startX+c*opts.w,y:startY+r*opts.h,width:opts.w,height:opts.h,rx:0.06,fill:'var(--accent-bg)',stroke:'var(--accent)',strokeWidth:0.03}));
    return React.createElement('svg',{viewBox:`0 0 ${pw} ${ph}`,style:{width:'110px',height:'auto',flexShrink:0,background:'#fff',borderRadius:'3px',boxShadow:'0 1px 6px rgba(0,0,0,0.25)'},'aria-label':`${cols} by ${rows} cards per page`},...cells);
  };
  const step2=()=>React.createElement('div',{style:{display:'flex',flexDirection:'column',gap:'20px',padding:'16px'}},
    section('Card size',React.createElement('div',{style:{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(130px,1fr))',gap:'8px'}},
      Object.entries(CARD_PRESETS).map(([key,p])=>React.createElement('button',{key,type:'button',style:tile(preset===key),onClick:()=>{setPreset(key);setPdfReady(null);}},
        React.createElement('span',{style:{fontWeight:600,fontSize:'14px'}},p.label),
        React.createElement('span',{style:{fontSize:'11px',color:preset===key?'var(--accent2)':'var(--text3)'}},p.sub))))),
    preset==='custom'&&section('Custom size (inches)',row(numInput(customW,setCustomW,1.5,4,'Width'),numInput(customH,setCustomH,2,6,'Height'))),
    section('Paper',row(...[['letter','US Letter'],['a4','A4']].map(([v,l])=>React.createElement('button',{key:v,type:'button',style:pill(paper===v),onClick:()=>{setPaper(v);setPdfReady(null);}},l)))),
    React.createElement('div',{style:{display:'flex',gap:'16px',alignItems:'center',padding:'14px',background:'var(--bg3)',borderRadius:'12px',border:'1px solid var(--border)'}},
      pageDiagram(),
      React.createElement('div',{style:{fontSize:'14px',color:'var(--text2)',lineHeight:1.7}},
        React.createElement('div',null,React.createElement('b',{style:{color:'var(--text)'}},lay.perPage),` card${lay.perPage===1?'':'s'} per page`),
        React.createElement('div',null,`${opts.w}″ × ${opts.h}″ on ${paper==='a4'?'A4':'US Letter'}`),
        React.createElement('div',null,React.createElement('b',{style:{color:'var(--accent)'}},selectedSpells.length),` spells / ${cards.length} cards → `,React.createElement('b',{style:{color:'var(--accent)'}},sheets),` sheet${sheets===1?'':'s'}`)
      )
    )
  );

  // ── STEP 3: layout, preview, print
  const cardIndex=Math.min(previewIdx,cards.length-1);
  const previewCard=cards[cardIndex];
  const previewSpell=previewCard?.spell;
  const PX=90;
  const boxW=isMobile?Math.min(window.innerWidth-48,260):240, boxH=isMobile?320:340;
  const pScale=Math.min(boxW/(opts.w*PX),boxH/(opts.h*PX),1);
  const backCls=backClass==='auto'?((previewSpell&&previewSpell.classes&&previewSpell.classes[0])||'Wizard'):backClass;
  const preview=()=>React.createElement('div',{style:{display:'flex',flexDirection:'column',alignItems:'center',gap:'10px'}},
    React.createElement('div',{style:{width:opts.w*PX*pScale+'px',height:opts.h*PX*pScale+'px',position:'relative'}},
      React.createElement('div',{style:{position:'absolute',top:0,left:0,transformOrigin:'top left',transform:`scale(${pScale})`,width:opts.w*PX+'px'}},
        doubleSided&&previewSide==='back'?React.createElement(CardBackPreview,{cls:backCls,opts}):React.createElement(CardPreview,{card:previewCard,opts}))),
    previewCard?.total>1&&React.createElement('div',{style:{fontSize:'13px',color:'var(--text2)'}},'Part '+previewCard.part+' of '+previewCard.total),
    cards.length>1&&React.createElement('div',{style:{display:'flex',alignItems:'center',gap:'10px',fontSize:'13px',color:'var(--text3)'}},
      React.createElement('button',{type:'button','aria-label':'Previous card',style:pill(false),disabled:cardIndex<=0,onClick:()=>setPreviewIdx(Math.max(0,cardIndex-1))},'←'),
      React.createElement('span',null,`${Math.min(previewIdx,cards.length-1)+1} / ${cards.length}`),
      React.createElement('button',{type:'button','aria-label':'Next card',style:pill(false),disabled:previewIdx>=cards.length-1,onClick:()=>setPreviewIdx(i=>Math.min(cards.length-1,i+1))},'→')),
    doubleSided&&row(...[['front','Front'],['back','Back']].map(([v,l])=>React.createElement('button',{key:v,type:'button',style:pill(previewSide===v),onClick:()=>setPreviewSide(v)},l)))
  );
  const proRow=(label,items,value,setValue)=>section(label,row(...items.map(([v,l,sub])=>React.createElement('button',{key:v,type:'button',
    style:sub?{...tile(isPro&&value===v),opacity:isPro?1:0.5}:{...pill(isPro&&value===v),opacity:isPro?1:0.5},
    onClick:()=>isPro?(setValue(v),setPdfReady(null)):openPaywall('print')},
    sub?[React.createElement('span',{key:'l',style:{fontWeight:600,fontSize:'14px'}},l),React.createElement('span',{key:'s',style:{fontSize:'11px',color:'var(--text3)'}},sub)]:l))),!isPro);
  const options=()=>React.createElement('div',{style:{display:'flex',flexDirection:'column',gap:'18px'}},
    section('Layout',row(...CARD_LAYOUTS.map(([v,l])=>React.createElement('button',{key:v,type:'button',style:pill(layout===v),onClick:()=>{setLayout(v);setPdfReady(null);}},l)))),
    React.createElement('div',{style:{fontSize:'13px',color:'var(--text2)'}},
      layout==='compact'?'Compact prints only the first description paragraph. ':'',
      cards.length>selectedSpells.length?(cards.length-selectedSpells.length)+' extra cards for long spells. Each part is numbered.':'Long spells continue on numbered cards.'),
    proRow('Font',Object.entries(CARD_FONTS).map(([v,f])=>[v,f.label,f.sub]),effFont,setFont),
    proRow('Text size',TEXT_SIZES,effSize,setFontSize),
    section('Printing',React.createElement('div',null,
      check(cropMarks,v=>{setCropMarks(v);setPdfReady(null);},'Crop / cut marks'),
      check(doubleSided,v=>{setDoubleSided(v);setPdfReady(null);},'Double-sided (adds card backs)'),
      doubleSided&&React.createElement('label',{style:{display:'flex',alignItems:'center',gap:'10px',fontSize:'14px',color:'var(--text2)',marginTop:'6px'}},'Card back',
        React.createElement('select',{value:backClass,onChange:e=>{setBackClass(e.target.value);setPdfReady(null);},style:{padding:'6px 8px',background:'var(--bg3)',border:'1px solid var(--border2)',borderRadius:'8px',color:'var(--text)',fontSize:'var(--compact-field-size)',fontFamily:'Inter,sans-serif'}},
          React.createElement('option',{value:'auto'},"Match each spell's class"),
          Object.keys(CLASS_COLORS_PDF).map(c=>React.createElement('option',{key:c,value:c},c))))
    ))
  );
  const step3=()=>React.createElement('div',{style:{display:'flex',flexDirection:isMobile?'column':'row',gap:'20px',padding:'16px',alignItems:isMobile?'stretch':'flex-start'}},
    React.createElement('div',{style:{flexShrink:0,display:'flex',justifyContent:'center',padding:'8px',background:'var(--bg3)',borderRadius:'12px',minWidth:isMobile?'auto':'260px'}},preview()),
    React.createElement('div',{style:{flex:1,minWidth:0}},options())
  );

  // ── frame
  const STEPS=[[1,'Spells'],[2,'Card & paper'],[3,'Layout & print']];
  const canNext=step===1?selectedSpells.length>0:true;
  const footerBtn=(primary,disabled)=>({flex:primary?2:1,padding:'13px',borderRadius:'10px',border:primary?'none':'1px solid var(--border2)',background:primary?(disabled?'var(--bg3)':'var(--accent)'):'var(--bg3)',color:primary?(disabled?'var(--text3)':'var(--bg2)'):'var(--text)',fontSize:'15px',fontWeight:700,cursor:disabled?'not-allowed':'pointer',fontFamily:'Inter,sans-serif'});
  const spellCount=selectedSpells.length+(selectedSpells.length===1?' spell':' spells');
  const summary=step===1?spellCount+' selected':!window.jspdf?'PDF library unavailable. Reload while online.':
    [spellCount,cards.length+(cards.length===1?' card':' cards'),pageCount+(pageCount===1?' page':' pages')].join(' \u00b7 ');

  return React.createElement('div',{style:{position:'fixed',inset:0,zIndex:9000,background:isMobile?'var(--bg)':'rgba(0,0,0,0.7)',display:'flex',justifyContent:'center',alignItems:'stretch'}},
    React.createElement('div',{role:'dialog','aria-modal':'true','aria-label':'Print spell cards',style:{background:'var(--bg2)',width:'100%',maxWidth:isMobile?'none':'900px',display:'flex',flexDirection:'column',height:'100%',paddingTop:'env(safe-area-inset-top, 0px)'}},
      // Header
      React.createElement('div',{style:{display:'flex',alignItems:'center',padding:'12px 16px',borderBottom:'1px solid var(--border2)',flexShrink:0,gap:'10px'}},
        React.createElement('div',{style:{fontSize:'17px',fontWeight:700,color:'var(--text)'}},'Print Spell Cards'),
        React.createElement('button',{type:'button','aria-label':'Close',onClick:onClose,style:{marginLeft:'auto',background:'transparent',border:'none',color:'var(--text3)',fontSize:'26px',cursor:'pointer',lineHeight:1,padding:'0 4px'}},'×')
      ),
      // Step indicator
      React.createElement('div',{style:{display:'flex',gap:'6px',padding:'10px 16px',borderBottom:'1px solid var(--border)',flexShrink:0}},
        STEPS.map(([n,l])=>React.createElement('button',{key:n,type:'button',disabled:n>1&&selectedSpells.length===0,'aria-current':step===n?'step':undefined,onClick:()=>setStep(n),
          style:{flex:1,display:'flex',flexDirection:'column',alignItems:'center',gap:'3px',background:'transparent',border:'none',cursor:n>1&&selectedSpells.length===0?'default':'pointer',padding:'2px 0',fontFamily:'Inter,sans-serif'}},
          React.createElement('span',{style:{width:'24px',height:'24px',borderRadius:'50%',display:'flex',alignItems:'center',justifyContent:'center',fontSize:'12px',fontWeight:700,
            background:step>=n?'var(--accent)':'var(--bg3)',color:step>=n?'var(--bg2)':'var(--text3)',border:'1px solid '+(step>=n?'var(--accent)':'var(--border2)')}},n),
          React.createElement('span',{style:{fontSize:'11px',fontWeight:step===n?700:500,color:step===n?'var(--text)':'var(--text3)'}},l)))
      ),
      // Body
      React.createElement('div',{style:{flex:1,overflowY:step===1?'hidden':'auto',display:'flex',flexDirection:'column',minHeight:0}},
        step===1?step1():step===2?step2():step3()),
      // Footer
      React.createElement('div',{style:{padding:'12px 16px calc(12px + env(safe-area-inset-bottom, 0px))',borderTop:'1px solid var(--border2)',flexShrink:0,background:'var(--bg)'}},
        pdfReady&&step===3&&React.createElement('div',{style:{marginBottom:'10px',padding:'10px 12px',borderRadius:'10px',background:'var(--accent-bg)',border:'1px solid var(--accent)',display:'flex',alignItems:'center',gap:'10px'}},
          React.createElement('div',{style:{flex:1,fontSize:'14px',color:'var(--text)'}},'Your PDF is ready.'),
          React.createElement('button',{type:'button',onClick:sharePdf,style:{...footerBtn(true,false),flex:'none',padding:'9px 16px'}},'Share / Print')),
        React.createElement('div',{style:{fontSize:'12px',color:'var(--text3)',marginBottom:'8px',textAlign:'center'}},summary),
        React.createElement('div',{style:{display:'flex',gap:'10px'}},
          step>1&&React.createElement('button',{type:'button',style:footerBtn(false),onClick:()=>setStep(s=>s-1)},'Back'),
          step<3
            ?React.createElement('button',{type:'button',disabled:!canNext,style:footerBtn(true,!canNext),onClick:()=>canNext&&setStep(s=>s+1)},step===1&&!canNext?'Select spells to continue':'Next')
            :React.createElement('button',{type:'button',disabled:generating||!selectedSpells.length,style:footerBtn(true,generating||!selectedSpells.length),onClick:doGenerate},generating?'Creating PDF…':pdfReady?'Create again':'Create PDF')
        )
      )
    )
  );
}
// TUTORIAL
// ══════════════════════════════════════════════════════════════
const TUTORIAL_STEPS = [
  {
    icon:'spells', title:'Find a spell',
    tips:[
      ['Spells', 'Search by spell name. Use the eye beside a circle to hide or show its spells in just that list.', 'hide'],
      ['Filters', 'Open the funnel or use the sidebar. Try combining Class and Circle, then choose Clear all to reset the filters.', 'filter'],
      ['Spell details', 'Open a spell to see its casting time, range, components, duration and full description. Look for R on ritual spells.']
    ]
  },
  {
    icon:'characters', title:'Characters',
    tips:[
      ['+ New Character', 'Enter a name and race or lineage. Open Classes to choose one or more classes.'],
      ['Levels and subclasses', 'Set each class level and pick a subclass when prompted. Choose Create Character to save.'],
      ['Level up', 'Open the character and use the pencil to edit their details. You can also enter Spell attack and Spell save DC directly on the character page.']
    ]
  },
  {
    icon:'add', title:'Learn and prepare spells',
    tips:[
      ['Add to Character', 'Use + beside a spell or in its details, then choose a character. The spell appears under Known.'],
      ['Class', 'On a character, browse spells available to their classes. Choose Know to add one to Known.'],
      ['Known and Prepared', 'Choose Prepare under Known. On the Prepared tab, use the red X to unprepare a spell while keeping it in Known.']
    ]
  },
  {
    icon:'slots', title:'Spell slots and rests',
    tips:[
      ['Spend a slot', 'In Prepared, tap the row of circles beside a spell level to enlarge it. Tap again to spend one slot.'],
      ['Slots Left', 'Filled circles indicate spent slots. Check the table at the top for the number remaining at each circle.'],
      ['Use Long Rest', 'Choose this to restore slots and class features. When available, Short rest refreshes Pact Magic or Spell Mastery uses.']
    ]
  },
  {
    icon:'homebrew', title:'Homebrew spells',
    tips:[
      ['Open Homebrew', 'On Spells, choose the book with a plus beside search on a phone or in the top toolbar on desktop.'],
      ['+ New Custom Spell', 'Name the spell, set its circle and classes, and enter its casting details and description. Choose Save Spell to review it.'],
      ['Edit or delete', 'Back in Homebrew, choose the pencil to edit. Deleting a spell with X also removes it from characters who know it.']
    ]
  },
  {
    icon:'filter', title:'Homebrew in your list',
    tips:[
      ['Show in spell list', 'Turn this on in Homebrew Spells to include custom spells in the main Spells tab and matching class lists.'],
      ['Book filter', 'On Spells, choose Homebrew under Book to see only your custom spells. Clear the filter to see the full list again.'],
      ['Add directly', 'Use + in Homebrew to give a character a spell even when the switch is off. Hiding homebrew keeps spells the character already knows.']
    ]
  },
  {
    icon:'homebrew', title:'Share homebrew',
    tips:[
      ['Export', 'In Homebrew Spells, choose the cloud with the up arrow. Save or share the JSON file containing all your custom spells.', 'export'],
      ['Import', 'Choose the cloud with the down arrow and select a spell file. The app skips names already in your homebrew collection.', 'import'],
      ['Moving devices', 'Send the file to your new device and import it there. The file contains spells only. Your characters stay on the original device.']
    ]
  },
  {
    icon:'print', title:'Print spell cards',
    tips:[
      ['Choose spells', 'Open the printer on Spells. Select individual spells or, with Pro, start from a character’s Known or Prepared list.'],
      ['Card and paper', 'Choose sizes, then preview the layout. Full Text continues long spells on numbered cards. Compact prints just the first paragraph.'],
      ['Create PDF', 'For class artwork, turn on Double-sided and pick a card back. Create the PDF, then use Share / Print on mobile or open the download on desktop.']
    ]
  },
  {
    icon:'settings', title:'Settings',
    tips:[
      ['Appearance', 'Open the gear and choose Light, Dark or System. System follows your device theme.'],
      ['Saved on this device', 'Your characters, custom spells and print preferences are stored locally. Export homebrew before clearing your app or browser data.'],
      ['Help', 'Revisit the Tutorial, email the developer with feedback, or open About Valiant Spell Tracker for credits.'],
      ['Share with Friends', 'Send a link to the app without sharing your characters or custom spells.']
    ]
  }
];

function TutorialOverlay({onClose}) {
  const [step,setStep]=useState(0);
  const dialogRef=useRef(null);
  const current=TUTORIAL_STEPS[step];
  const isLast=step===TUTORIAL_STEPS.length-1;
  useEffect(()=>{
    const dialog=dialogRef.current;
    dialog.showModal();
    const removeBack=pushBack(onClose);
    return ()=>{
      removeBack();
      dialog.close();
    };
  },[]);

  return React.createElement('dialog',{ref:dialogRef,className:'tutorial','aria-labelledby':'tutorial-title',onCancel:onClose},
    React.createElement('div',{className:'tutorial-top'},
      React.createElement('span',null,'Step '+(step+1)+' of '+TUTORIAL_STEPS.length),
      React.createElement('button',{type:'button','aria-label':'Close tutorial',onClick:onClose},'×')
    ),
    React.createElement('div',{className:'tutorial-body','aria-live':'polite','aria-atomic':true},
      React.createElement('section',{key:current.title,className:'tutorial-content',tabIndex:0,'aria-labelledby':'tutorial-title'},
        React.createElement('div',{className:'tutorial-icon'},appIcon(current.icon,42)),
        React.createElement('h2',{id:'tutorial-title'},current.title),
        current.tips.map(([label,text,icon])=>React.createElement('div',{key:label,className:'tutorial-tip'},
          React.createElement('h3',null,icon&&appIcon(icon,20),label),
          React.createElement('p',null,text)
        ))
      )
    ),
    React.createElement('div',{className:'tutorial-actions'},
      step>0&&React.createElement('button',{key:'previous',type:'button',onClick:()=>setStep(step-1)},'Previous'),
      React.createElement('button',{key:'next',type:'button',onClick:isLast?onClose:()=>setStep(step+1)},isLast?'Done':'Next')
    )
  );
}

// ══════════════════════════════════════════════════════════════
// HOMEBREW SPELL FORM (Create + Edit)
// ══════════════════════════════════════════════════════════════
function HomebrewSpellForm({initial,onSave,onClose}) {
  const isEdit=!!initial;
  const init=initial||{};
  const [name,setName]=useState(init.name||'');
  const [book,setBook]=useState(init.book||'');
  const [level,setLevel]=useState(init.level!=null?init.level:0);
  const [traditions,setTraditions]=useState(init.traditions||[]);
  const [school,setSchool]=useState(init.school||'');
  const [isRitual,setIsRitual]=useState(!!init.isRitual);
  const [castingTime,setCastingTime]=useState(init.castingTime||'');
  const [range,setRange]=useState(init.range||'');
  const [duration,setDuration]=useState(init.duration||'');
  const [components,setComponents]=useState(init.components||'');
  const [tags,setTags]=useState(init.tags||[]);
  const [saves,setSaves]=useState(init.saves||[]);
  const [damageTypes,setDamageTypes]=useState(init.damageTypes||[]);
  const [isConcentration,setIsConcentration]=useState(!!init.isConcentration);
  const [classes,setClasses]=useState(init.classes||[]);
  const [description,setDescription]=useState(init.description||'');

  useEffect(()=>{ return pushBack(onClose); },[]);

  const TAGS_LIST=['Damage','Utility','Buff','Control','Debuff','Summon','Healing'];
  const SAVES_LIST=['Strength','Constitution','Dexterity','Wisdom','Charisma','Intelligence'];
  const DMG_LIST=['Acid','Bludgeoning','Cold','Fire','Force','Lightning','Necrotic','Piercing','Poison','Psychic','Radiant','Slashing','Thunder'];
  const BOOKS_LIST=["Player's Guide 1","Player's Guide 2"];

  const chipRow=(options,selected,setter)=>React.createElement('div',{className:'hb-chips'},
    options.map(opt=>React.createElement('button',{key:opt,type:'button',className:'hb-chip'+(selected.includes(opt)?' active':''),onClick:()=>setter(prev=>togArr(prev,opt))},opt))
  );
  const toggleBtn=(label,val,setter)=>React.createElement('button',{type:'button',className:'hb-toggle'+(val?' active':''),onClick:()=>setter(v=>!v)},
    val
      ? React.createElement('span',null,'✓ ',React.createElement('strong',null,label))
      : React.createElement('span',{style:{color:'var(--text3)'}},label)
  );

  const handleSave=()=>{
    if(!name.trim()) return;
    const compList=components.split(/[\s,]+/).map(s=>s.trim().toUpperCase()).filter(s=>['V','S','M'].includes(s));
    const spell={
      ...(isEdit?init:{}),
      id:isEdit?init.id:Date.now(),
      name:name.trim(),
      book,source:book,
      level:Number(level),circle:CIRCLE_NAMES[Number(level)]||'Cantrip',
      traditions,school,isRitual,
      castingTime,range,duration,
      components,componentList:compList,
      tags,saves,damageTypes,
      isConcentration,classes,
      description:description.trim(),
      isHomebrew:true
    };
    onSave(spell);
  };

  return React.createElement('div',{className:'homebrew-page',style:{zIndex:210}},
    React.createElement('div',{className:'homebrew-header'},
      React.createElement('button',{className:'homebrew-back-btn','aria-label':'Back',onClick:onClose},'←'),
      React.createElement('div',{className:'homebrew-title'},isEdit?'Edit Spell':'Create your own Spell'),
      React.createElement('div',{style:{width:'40px',flexShrink:0}})
    ),
    React.createElement('div',{className:'homebrew-body'},
      React.createElement('div',{className:'create-body',style:{paddingBottom:'calc(40px + var(--tab-total))'}},
        // Name
        React.createElement('div',{className:'create-field'},
          React.createElement('input',{className:'create-input',placeholder:'Spell Name',value:name,onChange:e=>setName(e.target.value)})
        ),
        // Book
        React.createElement('div',{className:'create-field'},
          React.createElement('input',{className:'create-input',placeholder:'Book (optional)',value:book,onChange:e=>setBook(e.target.value)})
        ),
        // Circle
        React.createElement('div',{className:'create-field'},
          React.createElement(AppSelect,{value:level,onChange:v=>setLevel(Number(v)),ariaLabel:'Circle',title:'Choose a Circle',placeholder:'Circle',
            options:CIRCLE_NAMES.map((c,i)=>({value:i,label:c}))})
        ),
        // Tradition
        React.createElement('div',{className:'create-field'},
          React.createElement('div',{className:'hb-field-label'},'Tradition'),
          chipRow(TRADITIONS,traditions,setTraditions)
        ),
        // School
        React.createElement('div',{className:'create-field'},
          React.createElement(AppSelect,{value:school,onChange:setSchool,ariaLabel:'School',title:'Choose a School',placeholder:'Select a School',
            options:SCHOOLS.map(s=>({value:s,label:s}))})
        ),
        // Ritual
        React.createElement('div',{className:'create-field'},
          toggleBtn('Ritual',isRitual,setIsRitual)
        ),
        // Casting Time
        React.createElement('div',{className:'create-field'},
          React.createElement('input',{className:'create-input',placeholder:'Casting Time',value:castingTime,onChange:e=>setCastingTime(e.target.value)})
        ),
        // Range
        React.createElement('div',{className:'create-field'},
          React.createElement('input',{className:'create-input',placeholder:'Range',value:range,onChange:e=>setRange(e.target.value)})
        ),
        // Duration
        React.createElement('div',{className:'create-field'},
          React.createElement('input',{className:'create-input',placeholder:'Duration',value:duration,onChange:e=>setDuration(e.target.value)})
        ),
        // Components
        React.createElement('div',{className:'create-field'},
          React.createElement('input',{className:'create-input',placeholder:'Components (e.g. V, S, M)',value:components,onChange:e=>setComponents(e.target.value)})
        ),
        // Tag
        React.createElement('div',{className:'create-field'},
          React.createElement('div',{className:'hb-field-label'},'Tag'),
          chipRow(TAGS_LIST,tags,setTags)
        ),
        // Saving Throw
        React.createElement('div',{className:'create-field'},
          React.createElement('div',{className:'hb-field-label'},'Saving Throw'),
          chipRow(SAVES_LIST,saves,setSaves)
        ),
        // Damage Type
        React.createElement('div',{className:'create-field'},
          React.createElement('div',{className:'hb-field-label'},'Damage Type'),
          chipRow(DMG_LIST,damageTypes,setDamageTypes)
        ),
        // Concentration
        React.createElement('div',{className:'create-field'},
          toggleBtn('Concentration',isConcentration,setIsConcentration)
        ),
        // Classes
        React.createElement('div',{className:'create-field'},
          React.createElement('div',{className:'hb-field-label'},'Class'),
          chipRow(SPELL_CLASSES,classes,setClasses)
        ),
        // Description
        React.createElement('div',{className:'create-field'},
          React.createElement('textarea',{className:'create-input hb-textarea',placeholder:'Description',value:description,onChange:e=>setDescription(e.target.value)})
        ),
        // Save button
        React.createElement('button',{className:'create-btn',onClick:handleSave,style:{opacity:name.trim()?1:0.45}},
          isEdit?'Save Changes':'Save Spell'
        )
      )
    )
  );
}

// ══════════════════════════════════════════════════════════════
// HOMEBREW SPELLS PAGE
// ══════════════════════════════════════════════════════════════
function HomebrewPage({onClose}) {
  const [spells,setSpells]=useState(loadHomebrewSpells);
  const [showForm,setShowForm]=useState(false);
  const [editingSpell,setEditingSpell]=useState(null);
  const [selectedSpell,setSelectedSpell]=useState(null);
  const [hbInList,setHbInList]=useState(loadHbInList);
  const [addTarget,setAddTarget]=useState(null);
  useEffect(()=>{ return pushBack(onClose); },[]);
  useEffect(()=>{ if(selectedSpell){ return pushBack(()=>setSelectedSpell(null)); } },[selectedSpell]);

  const {isPro,openPaywall}=useEntitlement();
  useEffect(()=>{ const f=()=>setSpells(loadHomebrewSpells()); window.addEventListener('tov-homebrew-changed',f); return ()=>window.removeEventListener('tov-homebrew-changed',f); },[]);
  const mustChoose=needsHomebrewChoice(spells,isPro);
  const hbRoom=isPro?Infinity:Math.max(0,FREE_LIMITS.homebrew-activeCount(spells));
  const unfreezeSpell=id=>saveHomebrewSpells(spells.map(s=>s.id===id?thaw(s):s));
  const atHbLimit=hbRoom===0;
  const openNew=()=>{ if(atHbLimit){ openPaywall('homebrew'); return; } setEditingSpell(null); setShowForm(true); };
  const openEdit=spell=>{ setEditingSpell(spell); setShowForm(true); };
  const closeForm=()=>{ setShowForm(false); setEditingSpell(null); };
  const openDetail=spell=>isFrozen(spell,isPro)?openPaywall('frozen'):setSelectedSpell(spell);
  const closeDetail=()=>setSelectedSpell(null);

  const handleSaveSpell=spell=>{
    const before=editingSpell?spells.find(s=>s.id===spell.id):null;
    const next=editingSpell?spells.map(s=>s.id===spell.id?spell:s):[...spells,spell];
    setSpells(next); saveHomebrewSpells(next);
    if(before&&before.name&&before.name!==spell.name&&!SPELLS_DATA.some(s=>s.name===before.name)&&!next.some(s=>s.name===before.name))
      replaceSpellInCharacters(before.name,spell.name);
    closeForm();
    setSelectedSpell(spell);
  };

  const handleDelete=id=>{
    const sp=spells.find(s=>s.id===id);
    const opensPlace=sp&&!isFrozen(sp,isPro)&&spells.some(s=>isFrozen(s,isPro));
    if(!window.confirm('Delete this spell? It will also be removed from any characters that have it.'+(opensPlace?' You can then create a new spell or unfreeze one.':''))) return;
    const next=spells.filter(s=>s.id!==id);
    setSpells(next); saveHomebrewSpells(next);
    if(sp&&sp.name&&!SPELLS_DATA.some(s=>s.name===sp.name)&&!next.some(s=>s.name===sp.name)) replaceSpellInCharacters(sp.name,null);
    if(selectedSpell&&selectedSpell.id===id) setSelectedSpell(null);
  };

  const fileInputRef=useRef(null);
  const handleExport=()=>{
    if(spells.length===0){ window.alert('You have no homebrew spells to export yet.'); return; }
    exportHomebrewFile(spells);
  };
  const handleImportFile=e=>{
    const file=e.target.files&&e.target.files[0];
    e.target.value='';
    if(!file) return;
    if(file.size>HB_MAX_FILE_BYTES){ window.alert('That file is too large to be a spell export.'); return; }
    const reader=new FileReader();
    reader.onerror=()=>window.alert("Couldn't read that file.");
    reader.onload=()=>{
      let incoming;
      try{ incoming=parseHomebrewFile(String(reader.result)); }
      catch(err){ window.alert(err.message); return; }
      if(incoming.length===0){ window.alert('No usable spells were found in that file.'); return; }
      const existing=new Set(spells.map(s=>(s.name||'').toLowerCase()));
      let nextId=Math.max(Date.now(),...spells.map(s=>Number(s.id)||0))+1;
      const added=[];let skipped=0;let overLimit=0;
      incoming.forEach(sp=>{
        const key=sp.name.toLowerCase();
        if(existing.has(key)){ skipped++; return; }
        if(added.length>=hbRoom){ overLimit++; return; }
        existing.add(key);
        added.push({...sp,id:nextId++});
      });
      if(added.length){
        setSpells(prev=>{ const next=[...prev,...added]; saveHomebrewSpells(next); return next; });
      }
      const msg=[`Imported ${added.length} spell${added.length===1?'':'s'}.`];
      if(skipped) msg.push(`Skipped ${skipped} you already have (same name).`);
      if(overLimit) msg.push(`${overLimit} more didn't fit: Free includes ${FREE_LIMITS.homebrew} homebrew spells.`);
      window.alert(msg.join(' '));
      if(overLimit) openPaywall('homebrew');
    };
    reader.readAsText(file);
  };

  // Icons
  const scrollPlusSvg=appIcon('homebrew',48,1.5);
  const cloudUpSvg=appIcon('export',22,2);
  const cloudDownSvg=appIcon('import',22,2);
  const editSvg=React.createElement('svg',{width:18,height:18,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round'},
    React.createElement('rect',{x:3,y:3,width:18,height:18,rx:3,ry:3}),
    React.createElement('path',{d:'M14.5 6.5l3 3L10 17H7v-3L14.5 6.5z'}),
    React.createElement('path',{d:'M13 8l3 3'})
  );
  const deleteSvg=React.createElement('svg',{width:18,height:18,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:2.5,strokeLinecap:'round'},
    React.createElement('line',{x1:'18',y1:'6',x2:'6',y2:'18'}),
    React.createElement('line',{x1:'6',y1:'6',x2:'18',y2:'18'})
  );

  return React.createElement('div',{className:'homebrew-page'},
    // Header
    React.createElement('div',{className:'homebrew-header'},
      React.createElement('button',{className:'homebrew-back-btn','aria-label':'Back',onClick:onClose},'←'),
      React.createElement('div',{className:'homebrew-title'},'Homebrew Spells'),
      React.createElement('div',{style:{display:'flex',alignItems:'center',gap:'4px',flexShrink:0}},
        React.createElement('button',{className:'hb-action-btn',type:'button',title:'Export homebrew spells','aria-label':'Export homebrew spells',onClick:handleExport},cloudUpSvg),
        React.createElement('button',{className:'hb-action-btn',type:'button',title:'Import homebrew spells','aria-label':'Import homebrew spells',onClick:()=>fileInputRef.current&&fileInputRef.current.click()},cloudDownSvg),
        React.createElement('input',{ref:fileInputRef,type:'file',accept:'.json,application/json',style:{display:'none'},onChange:handleImportFile})
      )
    ),
    // Show-in-list toggle
    React.createElement('label',{style:{display:'flex',alignItems:'center',gap:'12px',padding:'12px 16px',borderBottom:'1px solid var(--border)',cursor:'pointer'}},
      React.createElement('div',{style:{flex:1}},
        React.createElement('div',{style:{fontSize:'15px',fontWeight:600,color:'var(--text)'}},'Show in spell list'),
        React.createElement('div',{style:{fontSize:'12px',color:'var(--text3)',marginTop:'2px'}},'Homebrew spells appear on the Spells tab, in filters (Book → Homebrew), and in class spell lists.')
      ),
      React.createElement('input',{type:'checkbox',role:'switch',checked:hbInList,onChange:e=>{setHbInList(e.target.checked);saveHbInList(e.target.checked);},style:{accentColor:'var(--accent)',width:'22px',height:'22px',cursor:'pointer',flexShrink:0}})
    ),
    // Action row — only when spells exist
    spells.length>0&&!mustChoose&&React.createElement('div',{className:'homebrew-action-row'},
      React.createElement('button',{className:'add-char-btn',onClick:openNew},'+ New Custom Spell',atHbLimit&&React.createElement(ProBadge))
    ),
    // Body
    React.createElement('div',{className:'homebrew-body'},
      mustChoose
        ? React.createElement('div',{style:{padding:'12px 16px'}},React.createElement(ChooseActiveHomebrew,{spells}))
        : spells.length===0
        ? React.createElement('div',{className:'chars-empty'},
            React.createElement('div',{className:'chars-empty-icon',style:{fontSize:'64px',opacity:0.18}},scrollPlusSvg),
            React.createElement('div',{className:'chars-empty-text'},'No homebrew spells yet'),
            React.createElement('div',{className:'chars-empty-sub'},"Tap '+ New Custom Spell' to create one"),
            React.createElement('button',{className:'add-char-btn',style:{marginTop:'8px'},onClick:openNew},'+ New Custom Spell')
          )
        : React.createElement('div',{style:{padding:'16px'}},
            spells.map(s=>React.createElement('div',{key:s.id,className:`hb-spell-row${isFrozen(s,isPro)?' frozen':''}`,onClick:()=>openDetail(s)},
              !isFrozen(s,isPro)&&React.createElement('button',{className:'add-spell-btn','aria-label':'Add '+(s.name||'spell')+' to a character',style:{marginRight:'10px'},onClick:e=>{e.stopPropagation();setAddTarget({...s,isHomebrew:true});}},'+'),
              React.createElement('div',{className:'hb-spell-info'},
                React.createElement('div',{className:'hb-spell-name'},s.name||'Unnamed Spell'),
                React.createElement('div',{className:'hb-spell-meta'},
                  [s.circle||'Cantrip',s.school,s.traditions&&s.traditions.length?s.traditions.join(', '):null].filter(Boolean).join(' · ')
                )
              ),
              React.createElement('div',{className:'hb-spell-actions'},
                isFrozen(s,isPro)&&(hbRoom>0
                  ? React.createElement('button',{type:'button',className:'add-char-btn','aria-label':`Unfreeze ${s.name}`,onClick:e=>{e.stopPropagation();unfreezeSpell(s.id);}},'Unfreeze')
                  : React.createElement('span',{className:'frozen-tag'},'Frozen')),
                !isFrozen(s,isPro)&&React.createElement('button',{className:'hb-action-btn',title:'Edit spell',onClick:e=>{e.stopPropagation();openEdit(s);}},editSvg),
                React.createElement('button',{className:'hb-action-btn danger',title:'Delete spell',onClick:e=>{e.stopPropagation();handleDelete(s.id);}},deleteSvg)
              )
            ))
          )
    ),
    selectedSpell&&React.createElement('div',{className:'m-detail-overlay open',style:{zIndex:212}},
      React.createElement('div',{style:{display:'flex',flexDirection:'column',height:'100%'}},
        React.createElement('div',{className:'m-detail-topbar'},
          React.createElement('button',{className:'m-back-btn',onClick:closeDetail},'← Back'),
          React.createElement('span',{className:'m-topbar-title',style:{flex:1}},selectedSpell.name),
          React.createElement('button',{className:'add-spell-btn','aria-label':'Add '+selectedSpell.name+' to a character',onClick:()=>setAddTarget({...selectedSpell,isHomebrew:true})},'+')
        ),
        React.createElement('div',{className:'m-detail-body',style:{flex:1,overflowY:'auto',WebkitOverflowScrolling:'touch'}},
          React.createElement(DetailContent,{spell:selectedSpell})
        )
      )
    ),
    addTarget&&React.createElement('div',{style:{position:'relative',zIndex:300}},
      React.createElement(AddSpellPopup,{spell:addTarget,onClose:()=>setAddTarget(null),isMobile:window.innerWidth<700})),
    // Form overlay
    (showForm||editingSpell)&&React.createElement(HomebrewSpellForm,{
      initial:editingSpell||null,
      onSave:handleSaveSpell,
      onClose:closeForm
    })
  );
}

// ══════════════════════════════════════════════════════════════
// ROOT
// ══════════════════════════════════════════════════════════════
function App() {
  const [themeMode,setThemeModeState]=useState(loadThemeMode);
  const [systemDark,setSystemDark]=useState(()=>!window.matchMedia||window.matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(()=>{
    if(!window.matchMedia) return;
    const mq=window.matchMedia('(prefers-color-scheme: dark)');
    const onChange=e=>setSystemDark(e.matches);
    if(mq.addEventListener) mq.addEventListener('change',onChange); else mq.addListener(onChange);
    return ()=>{ if(mq.removeEventListener) mq.removeEventListener('change',onChange); else mq.removeListener(onChange); };
  },[]);
  const setThemeMode=mode=>{ setThemeModeState(mode); saveThemeMode(mode); };
  const dark=themeMode==='system'?systemDark:(themeMode==='dark'||themeMode==='test-dark');
  const [showSplash,setShowSplash]=useState(()=>!readResetLink());
  const [showTutorial,setShowTutorial]=useState(false);
  const [showPrint,setShowPrint]=useState(false);
  const [search,setSearch]=useState('');
  const [filters,setFilters]=useState({selTrad:[],selLevel:[],selSchool:[],selClass:[],selSub:[],ritual:'',selBook:[],selComp:[],selTag:[],selSave:[],selDmg:[],selConc:'',selCast:[],selRange:[],selDur:[]});
  const [tab,setTab]=useState(()=>isThemeComparePreview()?'settings':'spells');
  const [selectedCharId,setSelectedCharId]=useState(null);
  const [showHomebrew,setShowHomebrew]=useState(false);
  const [devMode]=useState(loadDevMode);
  const [isPro,setIsPro]=useState(()=>{ const v=loadDevMode()?loadDevPro():null; return v===null?DEFAULT_PRO:v; });
  useEffect(()=>{ if(isPro) unfreezeAll(); },[isPro]);
  const [paywallReason,setPaywallReason]=useState(null);
  const [launchOffer,setLaunchOffer]=useState(false);
  const dismissSplash=()=>{ setShowSplash(false); if(!isPro&&!loadHideLaunchOffer()) setLaunchOffer(true); };
  const [showSignIn,setShowSignIn]=useState(false);
  const [resetCode,setResetCode]=useState(readResetLink);
  useEffect(()=>{ if(resetCode){ try{ history.replaceState(history.state,'',location.pathname); }catch{} } },[]);
  const pro=useMemo(()=>({isPro,devMode,openPaywall:r=>setPaywallReason(r||''),openSignIn:()=>setShowSignIn(true),setDevPro:v=>{setIsPro(v);saveDevPro(v);}}),[isPro,devMode]);
  useEffect(()=>{
    document.body.classList.toggle('light',!dark);
    document.body.classList.toggle('email-light',themeMode==='test-light');
    document.body.classList.toggle('email-dark',themeMode==='test-dark');
    document.documentElement.style.colorScheme=dark?'dark':'light';
  },[dark,themeMode]);
  const filtered=useFiltered(search,filters,isPro);
  const [isDesktop,setIsDesktop]=useState(()=>!!(window.matchMedia&&window.matchMedia('(min-width: 768px)').matches));
  useEffect(()=>{
    if(!window.matchMedia) return;
    const mq=window.matchMedia('(min-width: 768px)');
    const onChange=e=>setIsDesktop(e.matches);
    if(mq.addEventListener) mq.addEventListener('change',onChange); else mq.addListener(onChange);
    return ()=>{ if(mq.removeEventListener) mq.removeEventListener('change',onChange); else mq.removeListener(onChange); };
  },[]);
  const shared={dark,themeMode,setThemeMode,search,setSearch,filters,setFilters,filtered,showTutorial,setShowTutorial,showPrint,setShowPrint,tab,setTab,selectedCharId,setSelectedCharId,showHomebrew,setShowHomebrew};
  const authState=useAuthState();
  return React.createElement(AuthContext.Provider,{value:authState},React.createElement(ProContext.Provider,{value:pro},React.createElement('div',null,
    showSplash&&React.createElement(SplashScreen,{onDismiss:dismissSplash}),
    isDesktop?React.createElement(DesktopApp,shared):React.createElement(MobileApp,shared),
    showTutorial&&React.createElement(TutorialOverlay,{onClose:()=>setShowTutorial(false)}),
    showPrint&&React.createElement(PrintCardsModal,{onClose:()=>setShowPrint(false)}),
    showHomebrew&&React.createElement(HomebrewPage,{onClose:()=>setShowHomebrew(false)}),
    paywallReason!==null&&React.createElement(PaywallModal,{reason:paywallReason,onClose:()=>setPaywallReason(null)}),
    launchOffer&&paywallReason===null&&React.createElement(PaywallModal,{launch:true,onClose:()=>setLaunchOffer(false)}),
    showSignIn&&React.createElement(SignInModal,{onClose:()=>setShowSignIn(false)}),
    resetCode&&React.createElement(ResetPasswordModal,{code:resetCode,onClose:()=>setResetCode(null)})
  )));
}

// Android hardware back button support via History API
window.__backStack = [];
window.addEventListener('popstate', function() {
  if (window.__backStack.length > 0) {
    window.__backStack.pop()();
  }
});
function pushBack(fn) {
  try { history.pushState({tov:true},''); } catch(e) {}
  window.__backStack.push(fn);
  return function() {
    var i = window.__backStack.lastIndexOf(fn);
    if (i !== -1) window.__backStack.splice(i, 1);
  };
}
function clearBack() {
  window.__backStack = [];
}

ReactDOM.render(React.createElement(App),document.getElementById('root'));
