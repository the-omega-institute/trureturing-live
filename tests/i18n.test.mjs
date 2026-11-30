import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

const html=await readFile(new URL('../site/index.html',import.meta.url),'utf8');
const source=await readFile(new URL('../site/assets/i18n.js',import.meta.url),'utf8');
const app=await readFile(new URL('../site/assets/app.mjs',import.meta.url),'utf8');
const storageKey='trureturing-lang-v1';
function boot({url='https://live.trureturing.org/',saved,storageDenied=false}={}){
  const dom=new JSDOM(html,{url,runScripts:'outside-only'});
  if(saved)dom.window.localStorage.setItem(storageKey,saved);
  if(storageDenied)Object.defineProperty(dom.window,'localStorage',{get(){throw new Error('Storage denied');}});
  dom.window.eval(source);
  return dom;
}

test('HTML and fresh visitors start in English, including loading states and accessible labels',()=>{
  const dom=boot();try{
    const {document:doc,TrureI18n:api}=dom.window;
    assert.equal(new JSDOM(html).window.document.documentElement.lang,'en');
    assert.equal(api.getLang(),'en');
    assert.equal(doc.documentElement.dataset.lang,'en');
    assert.equal(doc.querySelector('[data-lang-btn="en"]').getAttribute('aria-pressed'),'true');
    assert.equal(doc.querySelector('nyx-assistant').lang,'en');
    for(const node of doc.querySelectorAll('body *')){
      if(node.closest('.lang-switcher'))continue;
      if(!node.children.length)assert.doesNotMatch(node.textContent,/\p{Script=Han}/u,node.outerHTML.slice(0,200));
      for(const attr of ['title','aria-label'])assert.doesNotMatch(node.getAttribute(attr)||'',/\p{Script=Han}/u,node.outerHTML.slice(0,200));
    }
    assert.doesNotMatch(doc.querySelector('meta[name="description"]').content,/\p{Script=Han}/u);
  }finally{dom.window.close();}
});

test('language precedence is explicit URL, saved choice, then English, including denied storage',()=>{
  for(const [options,expected] of [
    [{saved:'zh'},'zh'],[{saved:'en'},'en'],[{saved:'unsupported'},'en'],
    [{url:'https://live.trureturing.org/?lang=EN',saved:'zh'},'en'],
    [{url:'https://live.trureturing.org/?lang=zh',saved:'en'},'zh'],
    [{url:'https://live.trureturing.org/?lang=fr',saved:'zh'},'zh'],
    [{storageDenied:true},'en'],
    [{url:'https://live.trureturing.org/?lang=zh',storageDenied:true},'zh']
  ]){
    const dom=boot(options);try{assert.equal(dom.window.TrureI18n.getLang(),expected,JSON.stringify(options));}finally{dom.window.close();}
  }
});

test('both dictionaries cover every localized HTML field and never fall back to the other language',()=>{
  const dom=boot();try{
    const {document:doc,TrureI18n:api}=dom.window;
    for(const lang of ['zh','en']){
      api.setLang(lang);
      for(const [,key] of app.matchAll(/\btr\('([^']+)'/g))assert.notEqual(api.t(key),key,`${lang}: missing dynamic label ${key}`);
      for(const node of doc.querySelectorAll('*')){
        for(const attr of ['data-i18n','data-i18n-title','data-i18n-aria','data-i18n-content']){
          const key=node.getAttribute(attr);
          if(key)assert.notEqual(api.t(key),key,`${lang}: missing ${key}`);
        }
      }
      assert.equal(api.t('missing_key',null,'Local fallback'),'Local fallback');
    }
    api.setLang('zh');
    assert.equal(doc.querySelector('.layer-switcher').getAttribute('aria-label'),'空间图层');
    assert.equal(doc.querySelector('.ib-frame').title,'内置浏览器网页');
    assert.equal(doc.querySelector('nyx-assistant').lang,'zh-CN');
    api.setLang('en');
    assert.equal(doc.querySelector('.layer-switcher').getAttribute('aria-label'),'Spatial layers');
    assert.equal(doc.querySelector('.ib-frame').title,'Embedded web page');
    assert.equal(doc.querySelector('nyx-assistant').lang,'en');
  }finally{dom.window.close();}
});

test('switching language updates the link and survives reload without dropping scene parameters',()=>{
  const dom=boot({url:'https://live.trureturing.org/?preview=growth&lang=zh#institute'});try{
    dom.window.TrureI18n.setLang('en');
    const url=new URL(dom.window.location.href);
    assert.equal(url.searchParams.get('lang'),'en');
    assert.equal(url.searchParams.get('preview'),'growth');
    assert.equal(url.hash,'#institute');
    assert.equal(dom.window.localStorage.getItem(storageKey),'en');
    const reload=boot({url:url.href,saved:'zh'});
    try{assert.equal(reload.window.TrureI18n.getLang(),'en');}finally{reload.window.close();}
    dom.window.TrureI18n.setLang('unsupported');
    assert.equal(dom.window.TrureI18n.getLang(),'en');
  }finally{dom.window.close();}
});
