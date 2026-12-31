// Injected into ttyd's own page by `board up` (#19). ttyd serves on another port (7681), so the board page
// cannot see right-clicks inside the terminal. Here a right-click never reaches xterm or tmux (no browser menu,
// no tmux pane menu); its position and the xterm selection go to the board, which draws its own menu.
// Shift+right-click with nothing selected is left alone: the browser's menu (Inspect…) stays one modifier away.
// It also tells the board when the terminal gets focus, so the board can make this tab's pane the active one.
// Images dropped or pasted here go to the board (#43), which saves them and pastes their paths back: Claude Code
// turns a pasted image path into [Image #N]. Other dropped files are ignored instead of opening in the frame.
// A drag from another app is known by 'Files' (Chrome) or 'text/uri-list' (WebKitGTK lists no 'Files' and hands over no
// File objects for a drag, webkit.org/b/271957): then the file:// URIs go to the board, which copies the files (#72).
(()=>{
  // #108 (DOM renderer): xterm.js measures a glyph's width as the same character repeated 32 times; Chrome ≥123 trims
  // adjacent full-width CJK punctuation to half width by default (text-spacing-trim: normal), so "，" measures 7.75 px
  // instead of 15, gets letter-spacing 10.25 px, and in a real line renders 25.3 px instead of its two cells (18 px).
  // Every full-width punctuation mark then pushes the rest of the row right, while the preedit box and the helper
  // textarea (where fcitx puts its candidates) stay on the cell grid. No trimming in the measurer or the rows: the
  // measurement and the row agree again. Engines without the property ignore the rule.
  document.head.appendChild(Object.assign(document.createElement('style'),{textContent:
    '.xterm-width-cache-measure-container,.xterm-rows{text-spacing-trim:space-all}'}));
  if(parent===window) return;
  const BOARD=['http://127.0.0.1:7680','http://localhost:7680'];
  // #207: Shift+drag is how text gets selected here, so a right-click made before letting go of Shift is the board's
  // too while there is a selection; Shift+right-click with nothing selected still gets the browser's menu.
  const hasSel=()=>{ const t=window.term; return !!(t&&t.hasSelection()); };
  const own=e=>e.button===2&&(!e.shiftKey||hasSel());
  ['pointerdown','mousedown','pointerup','mouseup','auxclick'].forEach(t=>addEventListener(t,e=>{ if(own(e)) e.stopImmediatePropagation(); },true));
  addEventListener('contextmenu',e=>{ if(e.shiftKey&&!hasSel()) return; e.preventDefault(); e.stopImmediatePropagation();
    const t=window.term, m={cs:'ctx',x:e.clientX,y:e.clientY,w:innerWidth,sel:t&&t.hasSelection()?t.getSelection():''};
    BOARD.forEach(o=>parent.postMessage(m,o)); },true);
  // the terminal got focus: the board re-selects this tab's tmux pane, in case another tab on the same window moved it (#28)
  addEventListener('focus',()=>BOARD.forEach(o=>parent.postMessage({cs:'focusin'},o)));
  // Ctrl+Shift+W closes this tab on the board (#89). xterm.js sends nothing to the shell for Ctrl+Shift+letter, so the
  // session loses no key; plain Ctrl+W stays bash's word-rubout. Capture phase, before xterm's textarea sees it.
  addEventListener('keydown',e=>{ if(!e.ctrlKey||!e.shiftKey||e.altKey||e.metaKey||e.key.toLowerCase()!=='w') return;
    e.preventDefault(); e.stopImmediatePropagation(); BOARD.forEach(o=>parent.postMessage({cs:'closetab'},o)); },true);
  // #204: Ctrl+Shift+E shows or hides the board's Files panel, from inside a terminal too
  addEventListener('keydown',e=>{ if(!e.ctrlKey||!e.shiftKey||e.altKey||e.metaKey||e.key.toLowerCase()!=='e') return;
    e.preventDefault(); e.stopImmediatePropagation(); BOARD.forEach(o=>parent.postMessage({cs:'files'},o)); },true);
  const imgs=l=>[...(l||[])].filter(f=>/^image\//.test(f.type));
  const fileDrag=dt=>{ const t=[...((dt&&dt.types)||[])]; return t.includes('Files')||t.includes('text/uri-list'); };
  const fileURIs=dt=>{ let s=''; try{ s=dt.getData('text/uri-list')||''; }catch(_){} return s.split(/\r?\n/).map(x=>x.trim()).filter(x=>/^file:\/\//i.test(x)); };
  addEventListener('dragover',e=>{ if(!fileDrag(e.dataTransfer)) return; e.preventDefault(); e.stopImmediatePropagation();
    e.dataTransfer.dropEffect='copy'; },true);
  addEventListener('drop',e=>{ if(!fileDrag(e.dataTransfer)) return; e.preventDefault(); e.stopImmediatePropagation();
    const f=imgs(e.dataTransfer.files), u=f.length?[]:fileURIs(e.dataTransfer);   // both empty in WebKitGTK: the board asks its shell
    BOARD.forEach(o=>parent.postMessage({cs:'images',files:f,uris:u},o)); },true);
  const SHELL=/BoardShell\//.test(navigator.userAgent);
  // #77 / #83 (shell host): WebKitGTK 2.54.0 hands the paste event less than the clipboard holds. A pasted screenshot or
  // a file copied in the file manager gives it no Files and no readable text (DataTransfer::allowsFileAccess is false off
  // Cocoa, #77); copied spreadsheet or browser cells, which carry text AND a picture of it, give it text/html but a
  // blank getData('text/plain') (webkit.org/b/325114, fixed upstream in 2.54.1; #83). The frame has no shell bridge, so
  // it hands such a paste to the board, which reads the clipboard through its shell and answers:
  //   text/plain  Files  other types            -> handled by
  //   yes         any    any                    -> xterm (text wins over a picture of it)
  //   no          yes    any                    -> board {cs:'images', files}            (Chrome and the shell alike)
  //   no          no     text/html or image/*   -> board {cs:'paste', clip:true, html}   (#83: GTK text, else the html's text, back as {cs:'paste', text} for xterm's own paste)
  //   no          no     none or text/uri-list  -> board {cs:'images', clip:true}        (#77: the shell's file URIs, else async-clipboard image blobs)
  addEventListener('paste',e=>{ const c=e.clipboardData, f=imgs(c&&c.files), T=[...(c?c.types:[])];
    if(SHELL) console.log('#77 term paste: types=['+T.join(',')+'] files='+((c&&c.files)||[]).length+' images='+f.length+' target='+(e.target&&e.target.tagName));
    if(f.length){ if(c.getData('text/plain')) return;   // text wins over a picture of it
      e.preventDefault(); e.stopImmediatePropagation(); BOARD.forEach(o=>parent.postMessage({cs:'images',files:f},o)); return; }
    if(!SHELL||!c||c.getData('text/plain')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const blanked=T.some(t=>t==='text/html'||/^image\//.test(t)); let html=''; if(blanked) try{ html=c.getData('text/html')||''; }catch(_){}
    BOARD.forEach(o=>parent.postMessage(blanked?{cs:'paste',clip:true,html:html}:{cs:'images',clip:true},o)); },true);
  // WebKitGTK (the board's shell window, #69): an input-method commit made with no composition open (fcitx's full-width
  // punctuation) arrives as input(insertFromComposition) + compositionend with NO compositionstart. xterm.js then takes
  // the start of the PREVIOUS composition and re-sends the textarea from there ("打字，" became "打字，字，"). Chrome
  // always opens a composition first. So, in the shell only: a synthetic compositionstart right before such a commit,
  // so xterm's start is the current end of the textarea and only the committed text is sent.
  // #86 (shell host): the board's shell pokes a fresh frame with one synthetic left press on its top-left corner, the
  // user gesture WebKitGTK wants before focus() may work here. Swallowed before xterm sees it (no selection, nothing to
  // tmux's mouse mode); the terminal takes focus instead. A real click on those 3 px is the padding corner anyway.
  if(/BoardShell\//.test(navigator.userAgent)){ const corner=e=>e.button===0&&e.clientX<3&&e.clientY<3;
    ['pointerdown','mousedown','pointerup','mouseup','click'].forEach(t=>addEventListener(t,e=>{ if(!corner(e)) return;
      e.preventDefault(); e.stopImmediatePropagation(); if(t==='mousedown'&&window.term) window.term.focus(); },true)); }
  if(/BoardShell\//.test(navigator.userAgent)){ let open=false;
    addEventListener('compositionstart',()=>{ open=true; },true); addEventListener('compositionend',()=>{ open=false; },true);
    addEventListener('beforeinput',e=>{ if(open||e.inputType!=='insertFromComposition'||!e.target||e.target.tagName!=='TEXTAREA') return;
      e.target.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''})); },true); }
  // File paths become links (#71). On hover, the path-like words of the line go to the board, which keeps the existing
  // files, not folders (relative ones against the pane's directory); a click asks the board to open the file.
  // A word: ~/…, /…, ./…, a/b…, or name.ext. Columns are counted per cell, so wide (CJK) characters before it are fine.
  // A click: a file under the workspace root opens in a file tab on the board (#222), any other in its default app.
  const WORD=/[\w.~\/@+%=-]+/g, NAME=/^[\w@+-][\w.@+-]*\.[A-Za-z]\w{0,7}$/, seen=new Map(), wait=new Map(); let ids=0;
  const cand=w=>w.length>1&&w.length<=1024&&!w.startsWith('//')&&/\w/.test(w)&&(w.includes('/')||NAME.test(w));
  const ask=ps=>new Promise(done=>{ const id=++ids, tm=setTimeout(()=>{ wait.delete(id); done({}); },1500);
    wait.set(id,f=>{ clearTimeout(tm); done(f); }); BOARD.forEach(o=>parent.postMessage({cs:'paths',id,paths:ps},o)); });
  async function found(ps){   // remembered for 10 s, so moving the mouse along a line does not ask again
    const now=Date.now(), need=ps.filter(p=>!(seen.get(p)?.t>now-10000));
    if(need.length){ const f=await ask(need); need.forEach(p=>seen.set(p,{t:now,ok:!!f[p]})); if(seen.size>2000) seen.clear(); }
    return ps.filter(p=>seen.get(p)?.ok);
  }
  // <pathrun> #222: a path that runs off the end of a row goes on in the next one. xterm marks its own soft wrap
  // (isWrapped); Claude Code (Ink) breaks a word too long for the width with a real newline and indents the rest
  // (a list item: "- 总览:/Users/…/shots/" + "  overview-ABCD.png"), at the width the reply was printed at, which is not
  // the terminal's width once the window has been resized (rows printed earlier do not reflow). So rows are joined where
  // one reaches at least MINW cells and ends in a path character and the next (after its indent) starts with one. The
  // board still checks every candidate, and the piece on the row alone is asked too, so a wrong join costs nothing.
  // Pure (test/ttyd-paths.test.mjs evals this block): a row is {s, col, wrapped}; get(r) -> row or null.
  const PCH=/[\w.~\/@+%=-]/, MINW=30, RUN=4;
  function cont(a,b){   // where row b resumes a word that row a ends with: index in b.s, or -1
    if(!a||!b) return -1; if(b.wrapped) return 0;
    const t=a.s.replace(/\s+$/,''); if(!t||!PCH.test(t[t.length-1])||a.col[t.length-1]<MINW-1) return -1;
    const k=b.s.search(/\S/); return k>=0&&PCH.test(b.s[k])?k:-1;
  }
  function run(get,y){  // row y with the rows its words run into: the text, and each character's {r, x}
    let a=y; for(let n=0;n<RUN&&cont(get(a-1),get(a))>=0;n++) a--;
    let s='', at=[];
    for(let r=a;r<=y+RUN;r++){ const row=get(r); if(!row) break; let k=0;
      if(r>a){ k=cont(get(r-1),row); if(k<0) break; if(!row.wrapped) while(s.endsWith(' ')){ s=s.slice(0,-1); at.pop(); } }
      for(let i=k;i<row.s.length;i++){ s+=row.s[i]; at.push({r,x:row.col[i]}); }
      if(r>=y&&cont(row,get(r+1))<0) break; }
    return {s,at};
  }
  // the path-like words with a character on row y: {w, a, b} (a..b: their characters on row y), plus the piece on row y
  // alone when a word spans rows (in case the join was wrong)
  function words(s,at,y){
    const out=[]; let m; WORD.lastIndex=0;
    while((m=WORD.exec(s))&&out.length<64){ const w=m[0].replace(/[.,:;]+$/,''), i=m.index, pre=s[i-1];
      if(pre===':'&&/\w/.test(s[i-2]||'')||!cand(w)) continue;   // host:/x, scheme:…; not 总览:/x (#222)
      let a=-1,b=-1; for(let j=i;j<i+w.length;j++) if(at[j].r===y){ if(a<0) a=j; b=j; }
      if(a<0) continue; const o={w,a,b}; if(at[i].r!==y||at[i+w.length-1].r!==y){ const p=s.slice(a,b+1); if(cand(p)) o.p=p; }
      out.push(o); }
    return out;
  }
  // </pathrun>
  function rowOf(l){ let s='', col=[];
    for(let x=0;x<l.length;x++){ const c=l.getCell(x); if(!c||!c.getWidth()) continue; const ch=c.getChars()||' '; s+=ch; for(const _ of ch) col.push(x); }
    return {s,col,wrapped:!!l.isWrapped}; }
  function provideLinks(y,cb){
    const t=window.term, B=t&&t.buffer.active; if(!B||!B.getLine(y-1)) return cb(undefined);
    const rows=new Map(), get=r=>{ if(!rows.has(r)){ const l=B.getLine(r); rows.set(r,l?rowOf(l):null); } return rows.get(r); };
    const {s,at}=run(get,y-1), ws=words(s,at,y-1);
    if(!ws.length) return cb(undefined);
    found([...new Set(ws.flatMap(o=>o.p?[o.w,o.p]:[o.w]))]).then(ok=>{
      const ls=ws.map(o=>({o,text:ok.includes(o.w)?o.w:o.p&&ok.includes(o.p)?o.p:null})).filter(x=>x.text).map(({o,text})=>({text,
        decorations:{underline:true,pointerCursor:true},range:{start:{x:at[o.a].x+1,y},end:{x:at[o.b].x+1,y}},
        activate:(e,text)=>BOARD.forEach(b=>parent.postMessage({cs:'open',path:text},b))}));
      cb(ls.length?ls:undefined); });
  }
  // Session names become links too (#143): a controller's reply names the staff session to go to ("点 line2-standby").
  // Bare words of the line (letters, digits, _ and -, not part of a path) go to the board, which keeps the names of this
  // workspace's sessions; a click goes to that session's tab, or opens one. Answers are remembered for 10 s, as above.
  const SW=/[\w.~\/@+%=-]+/g, SNAME=/^[A-Za-z][\w-]{1,63}$/, nseen=new Map(), nwait=new Map();
  const askN=ns=>new Promise(done=>{ const id=++ids, tm=setTimeout(()=>{ nwait.delete(id); done({}); },1500);
    nwait.set(id,f=>{ clearTimeout(tm); done(f); }); BOARD.forEach(o=>parent.postMessage({cs:'names',id,names:ns},o)); });
  function provideSess(y,cb){
    const t=window.term, l=t&&t.buffer.active.getLine(y-1); if(!l) return cb(undefined);
    let s='', col=[];
    for(let x=0;x<l.length;x++){ const c=l.getCell(x); if(!c||!c.getWidth()) continue; const ch=c.getChars()||' '; s+=ch; for(const _ of ch) col.push(x); }
    const ws=[]; let m; SW.lastIndex=0;
    while((m=SW.exec(s))&&ws.length<64){ const w=m[0].replace(/[.,:;]+$/,''); if(SNAME.test(w)) ws.push({w,i:m.index}); }
    if(!ws.length) return cb(undefined);
    const now=Date.now(), all=[...new Set(ws.map(o=>o.w))], need=all.filter(n=>!(nseen.get(n)?.t>now-10000));
    (need.length?askN(need).then(f=>{ need.forEach(n=>nseen.set(n,{t:now,ok:!!f[n]})); if(nseen.size>2000) nseen.clear(); }):Promise.resolve()).then(()=>{
      const ls=ws.filter(o=>nseen.get(o.w)?.ok).map(o=>({text:o.w,decorations:{underline:true,pointerCursor:true},
        range:{start:{x:col[o.i]+1,y},end:{x:col[o.i+o.w.length-1]+1,y}},
        activate:(e,text)=>BOARD.forEach(b=>parent.postMessage({cs:'sess',name:text,fresh:!!(e&&(e.ctrlKey||e.metaKey))},b))}));
      cb(ls.length?ls:undefined); });
  }
  (function hook(n){ const t=window.term; if(t&&t.registerLinkProvider){ t.registerLinkProvider({provideLinks:provideSess}); return t.registerLinkProvider({provideLinks}); }
    if(n<100) setTimeout(()=>hook(n+1),100); })(0);
  addEventListener('message',e=>{ const t=window.term, d=e.data||{};
    if(e.source!==parent||!BOARD.includes(e.origin)) return;
    if(d.cs==='paths'){ const f=wait.get(d.id); if(f){ wait.delete(d.id); f(d.found||{}); } return; }
    if(d.cs==='names'){ const f=nwait.get(d.id); if(f){ nwait.delete(d.id); f(d.found||{}); } return; }
    if(!t) return;
    if(d.cs==='paste') t.paste(String(d.text||''));
    if(d.cs==='focus') t.focus(); });
})();
