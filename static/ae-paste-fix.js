(function(){
  'use strict';
  const STYLE_ID = 'ae-paste-format-fix-style';
  const ALLOWED = new Set(['P','DIV','BR','B','STRONG','I','EM','U','S','OL','UL','LI','H1','H2','H3','H4','BLOCKQUOTE','SPAN','A']);
  const BLOCKS = new Set(['P','DIV','H1','H2','H3','H4','BLOCKQUOTE','LI']);
  const DROP = new Set(['SCRIPT','STYLE','META','LINK','OBJECT','IFRAME','SVG','IMG','CANVAS','VIDEO','AUDIO']);

  function ensureStyle(){
    if(document.getElementById(STYLE_ID)) return;
    const css = `
      #app [contenteditable="true"] *,
      #app .note-editor *,
      #app .notes-editor *,
      #app .editor-notas * {
        background: transparent !important;
        background-color: transparent !important;
        color: inherit !important;
        font-family: inherit !important;
      }
      #app [contenteditable="true"] table,
      #app [contenteditable="true"] tbody,
      #app [contenteditable="true"] tr,
      #app [contenteditable="true"] td,
      #app [contenteditable="true"] th {
        display: block !important;
        border: 0 !important;
        padding: 0 !important;
        margin: 0 !important;
        width: auto !important;
      }
      #app [contenteditable="true"] ol,
      #app [contenteditable="true"] ul {
        margin: .45rem 0 .45rem 1.35rem !important;
        padding-left: 1.1rem !important;
      }
      #app [contenteditable="true"] li { margin: .22rem 0 !important; }
      #app [contenteditable="true"] h1,
      #app [contenteditable="true"] h2,
      #app [contenteditable="true"] h3,
      #app [contenteditable="true"] h4 {
        margin: .65rem 0 .35rem !important;
        line-height: 1.2 !important;
      }
    `;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = css;
    document.head.appendChild(style);
  }

  function htmlEscape(value){
    return String(value || '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  }

  function isEditorTarget(target){
    if(!target || !(target instanceof Element)) return null;
    const editor = target.closest('[contenteditable="true"], .note-editor, .notes-editor, .editor-notas, #noteEditor, #notesEditor, #modalPauta');
    if(editor && editor.isContentEditable) return editor;
    return null;
  }

  function styleHas(styleText, pattern){
    return pattern.test(String(styleText || '').replace(/\s+/g, ' ').toLowerCase());
  }

  function sanitizeNode(node){
    if(node.nodeType === Node.TEXT_NODE){
      return htmlEscape(node.nodeValue || '');
    }
    if(node.nodeType !== Node.ELEMENT_NODE){
      return '';
    }

    const originalTag = node.tagName.toUpperCase();
    if(DROP.has(originalTag)) return '';

    if(originalTag === 'TABLE'){
      return Array.from(node.querySelectorAll('tr')).map(tr => {
        const cells = Array.from(tr.children).map(td => sanitizeChildren(td)).filter(Boolean).join(' ');
        return cells ? `<div>${cells}</div>` : '';
      }).join('');
    }

    let tag = ALLOWED.has(originalTag) ? originalTag.toLowerCase() : (BLOCKS.has(originalTag) ? 'div' : 'span');
    if(['FONT','CENTER','SECTION','ARTICLE'].includes(originalTag)) tag = 'div';

    const children = sanitizeChildren(node);
    if(originalTag === 'BR') return '<br>';
    if(!children && !['br'].includes(tag)) return '';

    let html = '';
    if(tag === 'a'){
      const href = node.getAttribute('href') || '';
      const safeHref = /^(https?:|mailto:|tel:)/i.test(href) ? ` href="${htmlEscape(href)}" target="_blank" rel="noopener"` : '';
      html = `<a${safeHref}>${children}</a>`;
    } else {
      html = `<${tag}>${children}</${tag}>`;
    }

    const style = node.getAttribute('style') || '';
    const className = node.getAttribute('class') || '';
    const isBold = ['B','STRONG'].includes(originalTag) || styleHas(style, /font-weight\s*:\s*(bold|[6-9]00)/) || /bold/i.test(className);
    const isItalic = ['I','EM'].includes(originalTag) || styleHas(style, /font-style\s*:\s*italic/) || /italic/i.test(className);
    const isUnderline = originalTag === 'U' || styleHas(style, /text-decoration[^;]*underline/) || /underline/i.test(className);

    if(isUnderline && tag !== 'u') html = `<u>${html}</u>`;
    if(isItalic && !['i','em'].includes(tag)) html = `<em>${html}</em>`;
    if(isBold && !['b','strong'].includes(tag)) html = `<strong>${html}</strong>`;
    return html;
  }

  function sanitizeChildren(node){
    return Array.from(node.childNodes || []).map(sanitizeNode).join('');
  }

  function sanitizeHtml(html){
    const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    doc.querySelectorAll('[style]').forEach(el => {
      const style = el.getAttribute('style') || '';
      const keep = [];
      if(/font-weight\s*:\s*(bold|[6-9]00)/i.test(style)) keep.push('font-weight:bold');
      if(/font-style\s*:\s*italic/i.test(style)) keep.push('font-style:italic');
      if(/text-decoration[^;]*underline/i.test(style)) keep.push('text-decoration:underline');
      if(keep.length) el.setAttribute('style', keep.join(';'));
      else el.removeAttribute('style');
    });
    const cleaned = sanitizeChildren(doc.body)
      .replace(/(<br>\s*){3,}/gi, '<br><br>')
      .replace(/<div>\s*<\/div>/gi, '')
      .trim();
    return cleaned;
  }

  function plainTextToHtml(text){
    const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
    return lines.map(line => line.trim() ? htmlEscape(line) : '').join('<br>');
  }

  function insertHtmlAtCursor(html){
    if(!html) return;
    try{
      document.execCommand('insertHTML', false, html);
      return;
    }catch(e){}
    const selection = window.getSelection && window.getSelection();
    if(!selection || !selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    range.deleteContents();
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const fragment = tpl.content;
    const last = fragment.lastChild;
    range.insertNode(fragment);
    if(last){
      range.setStartAfter(last);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
    }
  }

  function onPaste(event){
    const editor = isEditorTarget(event.target);
    if(!editor) return;
    const data = event.clipboardData || window.clipboardData;
    if(!data) return;
    const html = data.getData('text/html');
    const text = data.getData('text/plain');
    const clean = html ? sanitizeHtml(html) : plainTextToHtml(text);
    if(!clean) return;
    event.preventDefault();
    editor.focus();
    insertHtmlAtCursor(clean);
  }

  function normalizeExistingEditors(){
    document.querySelectorAll('#app [contenteditable="true"]').forEach(editor => {
      editor.querySelectorAll('[style], font, center').forEach(el => {
        if(el.tagName === 'FONT' || el.tagName === 'CENTER') return;
        const style = el.getAttribute('style') || '';
        const keep = [];
        if(/font-weight\s*:\s*(bold|[6-9]00)/i.test(style)) keep.push('font-weight:bold');
        if(/font-style\s*:\s*italic/i.test(style)) keep.push('font-style:italic');
        if(/text-decoration[^;]*underline/i.test(style)) keep.push('text-decoration:underline');
        if(keep.length) el.setAttribute('style', keep.join(';'));
        else el.removeAttribute('style');
      });
    });
  }

  function boot(){
    ensureStyle();
    document.addEventListener('paste', onPaste, true);
    const observer = new MutationObserver(() => normalizeExistingEditors());
    observer.observe(document.documentElement, {childList:true, subtree:true});
    setTimeout(normalizeExistingEditors, 300);
  }

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, {once:true});
  else boot();
})();
